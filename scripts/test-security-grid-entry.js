#!/usr/bin/env node
'use strict';
// LOCAL CONTROL for the security grid's `message_reads` entry (scripts/security-grid.js EXPECTED, sql/078). The grid itself talks to a real
// Supabase project over HTTP and writes there, so it cannot run on a developer's machine; this runs the grid's OWN probe() (the function that
// knocks on every door) against a tiny stand-in for PostgREST, backed by a throwaway local PostgreSQL that has the real migrations and the real
// row-level security. It proves two things before the entry is ever run on staging:
//
//   1. THE ENTRY IS NOT HOLLOW. With the world's one foreign row (member B's read record) every kind of caller (anon, pending, suspended, a
//      member, an Operator) really tries to read, change, copy and delete it, and with the migrated policies every door is shut: no failure.
//   2. THE ENTRY CAN FAIL. With the select policy widened to `using (true)` the probe reports the open door (read); with the select AND
//      delete policies both widened it reports delete; with an update grant and policy added it reports change. Each is put back and the probe
//      is clean again.
//
// What this does NOT prove (stated, not hidden): the stand-in is not PostgREST (no JWT, no schema cache, no grants of Supabase's own),
// so it proves the policies and grants of sql/078 and the probe's logic, not Supabase's HTTP layer: that is what the real grid run on staging
// is for. One limit of the grid itself, seen here: its "add" probe copies the foreign row under a new id, and this table has a composite key
// (user_id, message_id) and no id column, so if the INSERT policy were ever widened the copy would collide with the original (409) and the
// probe would still say "refused". Today the copy IS refused by row-level security, and 'insert only as oneself' is proven by
// sql/tests/50_message_reads.sql T3, which is the real guard for that door.
//
//   su pgtest -c "cd /home/user/Platform && node scripts/test-security-grid-entry.js"     (npm run test:grid-entry; run as a non-root user)

const http = require('http');
const { start } = require('./pg-harness');

if (process.getuid && process.getuid() === 0) { console.error('Run this as a non-root user: PostgreSQL will not start as root (su pgtest -c "...").'); process.exit(2); }

const ANON_TOKEN = 'anon-fake-key';
const SERVICE_TOKEN = 'service-fake-key';
let failed = 0;
function check(label, ok, detail = '') { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`); if (!ok) { failed++; if (detail) console.log(String(detail).split('\n').slice(0, 20).map((l) => '        ' + l).join('\n')); } }

(async () => {
  const pg = await start({ quiet: true });
  const admin = pg.client;
  let server;
  try {
    // ---- the world: five kinds of caller, a message, and B's read record
    const mk = async (n, email, role, status) => {
      await admin.query('select public.test_invite($1)', [email]);
      const id = `5a5a0000-0000-4000-8000-0000000000${n}`;
      await admin.query("insert into auth.users (id, email, raw_user_meta_data) values ($1::uuid, $2, jsonb_build_object('first_name','G','last_name','Grid'))", [id, email]);
      await admin.query('update public.profiles set role = $2, status = $3 where user_id = $1::uuid', [id, role, status]);
      const profileId = (await admin.query('select id from public.profiles where user_id = $1::uuid', [id])).rows[0].id;
      return { authId: id, profileId, token: `u:${id}`, forwardedToMe: new Set() };
    };
    const operator = await mk('01', 'grid-op@example.invalid', 'operator', 'approved');
    const A = await mk('02', 'grid-a@example.invalid', 'participant', 'approved');
    const B = await mk('03', 'grid-b@example.invalid', 'participant', 'approved');
    const pending = await mk('04', 'grid-pending@example.invalid', 'participant', 'pending');
    const suspended = await mk('05', 'grid-suspended@example.invalid', 'participant', 'suspended');
    const msg = (await admin.query("insert into public.messages (sender_id, body, status) values ($1, 'grid enquiry', 'pending_review') returning id", [A.profileId])).rows[0].id;
    await admin.query('insert into public.message_reads (user_id, message_id) values ($1, $2)', [B.profileId, msg]);

    // ---- a stand-in for PostgREST: just enough for the probe (GET/POST/PATCH/DELETE on one table, one `col=eq.value` filter)
    server = http.createServer(async (req, res) => {
      const chunks = []; for await (const c of req) chunks.push(c);
      const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : undefined;
      const url = new URL(req.url, 'http://x');
      const send = (status, json) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(json)); };
      if (url.pathname !== '/rest/v1/message_reads') return send(404, { message: 'only message_reads is served' });
      const token = (req.headers.authorization || '').replace(/^Bearer /, '');
      const filter = [...url.searchParams.entries()].find(([k, v]) => !['select', 'limit'].includes(k) && v.startsWith('eq.'));
      const c = await pg.newClient();
      try {
        await c.query('begin');
        if (token === ANON_TOKEN) await c.query('set local role anon');
        else if (token !== SERVICE_TOKEN) { await c.query('set local role authenticated'); await c.query("select set_config('test.uid', $1, true)", [token.replace(/^u:/, '')]); }
        const q = (s) => `"${s.replace(/"/g, '')}"`;
        let result;
        if (req.method === 'GET') result = await c.query('select * from public.message_reads limit 200');
        else if (req.method === 'PATCH') { const [[col, val]] = Object.entries(body); result = await c.query(`update public.message_reads set ${q(col)} = $1 where ${q(filter[0])} = $2 returning *`, [val, filter[1].slice(3)]); }
        else if (req.method === 'DELETE') result = await c.query(`delete from public.message_reads where ${q(filter[0])} = $1 returning *`, [filter[1].slice(3)]);
        else if (req.method === 'POST') {
          const rows = Array.isArray(body) ? body : [body]; const out = [];
          for (const r of rows) { const cols = Object.keys(r); out.push(...(await c.query(`insert into public.message_reads (${cols.map(q).join(',')}) values (${cols.map((_, i) => `$${i + 1}`).join(',')}) returning *`, cols.map((k) => r[k]))).rows); }
          result = { rows: out };
        } else return send(405, { message: 'method' });
        await c.query('commit');
        send(req.method === 'POST' ? 201 : 200, result.rows);
      } catch (e) {
        try { await c.query('rollback'); } catch { /* gone */ }
        send(e.code === '42501' ? 403 : e.code === '23505' ? 409 : 400, { message: e.message, code: e.code });
      } finally { try { await c.end(); } catch { /* gone */ } }
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));

    // The grid reads its address and keys when it is loaded.
    process.env.SUPABASE_URL = `http://127.0.0.1:${server.address().port}`;
    process.env.SUPABASE_ANON_KEY = ANON_TOKEN;
    process.env.SUPABASE_SERVICE_ROLE_KEY = SERVICE_TOKEN;
    const grid = require('./security-grid');

    const callers = { anon: {}, pending, suspended, member: A, operator };
    const knock = async () => {
      const failures = []; const results = [];
      for (const r of grid.ROLES) await grid.probe('message_reads', r, callers[r], failures, results);
      return { failures, results };
    };
    const snapshot = async () => (await admin.query("select policyname, cmd, qual, with_check from pg_policies where schemaname='public' and tablename='message_reads' order by 1")).rows;
    const grants = async () => (await admin.query("select grantee, privilege_type from information_schema.role_table_grants where table_schema='public' and table_name='message_reads' and grantee in ('anon','authenticated') order by 1,2")).rows;
    const original = JSON.stringify([await snapshot(), await grants()]);

    // ---- 1. the entry is not hollow, and every door is shut
    let r = await knock();
    check('the entry is listed in EXPECTED with nothing allowed to anybody', 'message_reads' in grid.EXPECTED && Object.keys(grid.EXPECTED.message_reads).length === 0);
    check('BASELINE: no door is open (0 failures)', r.failures.length === 0, r.failures.join('\n'));
    const actions = (role) => r.results.filter((x) => x.role === role).map((x) => x.action).sort().join(',');
    check('NOT HOLLOW: every kind of caller really tried read, change, add and delete on the foreign row (no "no foreign row to try")',
      grid.ROLES.every((role) => actions(role) === 'add,change,delete,read') && !r.results.some((x) => x.action === 'change/delete'), JSON.stringify(r.results.map((x) => [x.role, x.action, x.happened])));
    check('every attempt was refused or came back empty (none happened)', r.results.every((x) => !x.happened), JSON.stringify(r.results.filter((x) => x.happened)));
    check("B's read record is still there and unchanged after the knocking", (await admin.query('select count(*)::int c from public.message_reads where user_id = $1 and message_id = $2', [B.profileId, msg])).rows[0].c === 1);

    // ---- 2. the entry can fail: widen one door at a time
    await admin.query('alter policy message_reads_select on public.message_reads using (true)');
    r = await knock();
    check('WIDENED SELECT policy: the probe reports the open door for every signed-in caller (and not for anon, who has no grant)',
      ['pending', 'suspended', 'member', 'operator'].every((role) => r.failures.some((f) => f.startsWith(`${role} could read message_reads`))) && !r.failures.some((f) => f.startsWith('anon could')), r.failures.join('\n'));
    await admin.query('alter policy message_reads_select on public.message_reads using (user_id = (select public.current_profile_id()))');

    // PostgreSQL applies the SELECT policy to the rows a DELETE ... WHERE can see, so a delete policy widened ALONE opens nothing (the foreign
    // row is invisible to the statement): the probe rightly reports no open door. Both widened = the real hole, and the probe must say delete.
    await admin.query('alter policy message_reads_delete on public.message_reads using (true)');
    r = await knock();
    check('A DELETE policy widened ALONE opens nothing (the row stays invisible to the statement): the probe reports no open door', r.failures.length === 0, r.failures.join('\n'));
    await admin.query('alter policy message_reads_select on public.message_reads using (true)');
    r = await knock();
    check('SELECT AND DELETE policies widened: the probe reports that a caller could delete (and the row is put back)',
      r.failures.some((f) => /could delete message_reads/.test(f)) && (await admin.query('select count(*)::int c from public.message_reads where user_id = $1', [B.profileId])).rows[0].c === 1, r.failures.join('\n'));
    await admin.query('alter policy message_reads_delete on public.message_reads using (user_id = (select public.current_profile_id()))');
    await admin.query('alter policy message_reads_select on public.message_reads using (user_id = (select public.current_profile_id()))');

    await admin.query('grant update on public.message_reads to authenticated');
    await admin.query('create policy message_reads_update_wide on public.message_reads for update using (true)');
    await admin.query('alter policy message_reads_select on public.message_reads using (true)');   // the probe needs to see the row to change it
    r = await knock();
    check('AN UPDATE GRANT AND POLICY ADDED: the probe reports that a caller could change a foreign row', r.failures.some((f) => /could change message_reads/.test(f)), r.failures.join('\n'));
    await admin.query('drop policy message_reads_update_wide on public.message_reads');
    await admin.query('revoke update on public.message_reads from authenticated');
    await admin.query('alter policy message_reads_select on public.message_reads using (user_id = (select public.current_profile_id()))');

    // KNOWN LIMIT, recorded as a check so it cannot be forgotten: widen the INSERT policy and the grid's 'add' probe (a copy of the foreign row) hits
    // the composite primary key, gets a 409 and says 'refused'. This is NOT a safety pass: the door that matters here is proven by sql/tests/50
    // T3 (a read can be recorded only as oneself). A better probe (a forged row for a different message) is a follow-up.
    await admin.query('alter policy message_reads_insert on public.message_reads with check (true)');
    await admin.query('alter policy message_reads_select on public.message_reads using (true)');
    r = await knock();
    check('KNOWN LIMIT (not a safety pass): a widened INSERT policy is NOT seen by the grid\'s add probe on this table (its copy collides with the primary key)', !r.failures.some((f) => /could add message_reads/.test(f)), r.failures.join('\n'));
    await admin.query("alter policy message_reads_insert on public.message_reads with check (user_id = (select public.current_profile_id()) and exists (select 1 from public.messages m where m.id = message_reads.message_id))");
    await admin.query('alter policy message_reads_select on public.message_reads using (user_id = (select public.current_profile_id()))');

    check('EVERYTHING IS PUT BACK: the policies and grants are exactly as the migration left them', JSON.stringify([await snapshot(), await grants()]) === original);
    r = await knock();
    check('AFTER THE RESTORE: no door is open again (0 failures)', r.failures.length === 0, r.failures.join('\n'));
  } catch (e) {
    console.log('ERROR  ' + (e.stack || e.message)); failed++;
  } finally {
    if (server) await new Promise((r) => server.close(r));
    await pg.stop();
  }
  console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll security-grid control checks passed.');
  process.exit(failed ? 1 : 0);
})();
