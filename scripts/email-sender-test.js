// The email sender, made to fail on purpose.
//
// Asked for on 2026-10-28 (docs/AGREED-2026-10-25.md, review Block 3). Runs
// the real scripts/send-listing-emails.js against a throwaway PostgreSQL
// (scripts/pg-harness.js) and a fake Resend on this machine that misbehaves:
//
//   - an answer lost after the provider already sent (timeout): the retry
//     carries the same Idempotency-Key, so the provider sends nothing new;
//   - a provider error (500): retried later, not lost;
//   - a refusal (422): given up at once, not retried forever;
//   - the day's allowance used up (429): the run stops, no email loses a try, and all go out on a later run;
//   - the key or the sender refused (401, 403): the run stops and ends red, no email is given up, and all go out once it is put right;
//   - a repeat the provider already took (409): counted as sent, not given up;
//   - too many a second (429): the same run waits and sends it;
//   - two senders started at the same moment on the same queue: every
//     email still goes out once.
//
// The fake provider behaves as Resend's documentation says Resend does: a
// repeated key within 24 hours is answered without sending again. Nothing
// here touches the live project or the real Resend.

'use strict';

const http = require('http');
const path = require('path');
const { execFile } = require('child_process');
const { start } = require('./pg-harness');

const SENDER = path.join(__dirname, 'send-listing-emails.js');

function fakeResend(plan) {
  const deliveries = new Map();   // key -> times actually "sent"
  const requests = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const key = req.headers['idempotency-key'];
      const mail = JSON.parse(body);
      requests.push({ key, to: mail.to, html: mail.html });
      // A bad address is refused every time; other trouble happens once.
      const step = mail.to.startsWith('refused') ? 'refuse' : (plan[mail.to] || []).shift() || 'ok';
      if (step === 'refuse') { res.writeHead(422); return res.end('{"message":"invalid to"}'); }
      if (step === 'quota') { res.writeHead(429); return res.end('{"name":"daily_quota_exceeded"}'); }
      if (step === 'rate') { res.writeHead(429); return res.end('{"name":"rate_limit_exceeded"}'); }
      if (step === 'badkey') { res.writeHead(401); return res.end('{"name":"validation_error","message":"API key is invalid"}'); }
      if (step === 'baddomain') { res.writeHead(403); return res.end('{"name":"validation_error","message":"The domain is not verified."}'); }
      if (step === 'taken') { res.writeHead(409); return res.end('{"name":"invalid_idempotent_request"}'); }
      if (step === 'busy') { res.writeHead(409); return res.end('{"name":"concurrent_idempotent_requests"}'); }
      if (step === 'error') { res.writeHead(500); return res.end('{"message":"boom"}'); }
      if (!key) { res.writeHead(400); return res.end('no key'); }
      if (!deliveries.has(key)) deliveries.set(key, mail.to);
      else deliveries.set(`${key}#again`, mail.to);   // would be a duplicate if Resend ignored keys
      if (step === 'lose-answer') return req.socket.destroy();   // sent, but the answer never arrives
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ id: key }));
    });
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ server, deliveries, requests, port: server.address().port })));
}

function runSender(env) {
  return new Promise((resolve) => {
    execFile(process.execPath, [SENDER], { env: { ...process.env, ...env } }, (err, stdout, stderr) => {
      resolve({ code: err ? err.code : 0, out: stdout + stderr });
    });
  });
}

async function main() {
  const findings = [];
  const fail = (m) => findings.push(m);
  const pg = await start({ quiet: true });
  const plan = {
    'lost@sender.example': ['lose-answer'],
    'flaky@sender.example': ['error'],
  };
  const fake = await fakeResend(plan);
  try {
    const people = ['ok1', 'ok2', 'ok3', 'lost', 'flaky', 'refused'].map((n) => `${n}@sender.example`);
    for (const to of people) {
      await pg.client.query(
        "insert into public.email_outbox (to_email, subject, body_text) values ($1, 'Test', 'Hello')", [to]);
    }
    // Mail to a test account never leaves (sql/102). About a listing a test account posted: sql/tests/75_no_test_mail.sql.
    const testMail = ['robot@example.invalid', 'myplatform-e2e-robot@sender.example'];
    for (const to of testMail) await pg.client.query("insert into public.email_outbox (to_email, subject, body_text) values ($1, 'Test', 'Hello')", [to]);
    const { user, password, port, database } = pg.connection;
    const env = {
      SUPABASE_DB_URL: `postgres://${user}:${password}@localhost:${port}/${database}?sslmode=disable`,
      RESEND_API_KEY: 'test-key',
      LISTING_EMAIL_FROM: 'test@sender.example',
      RESEND_API_URL: `http://127.0.0.1:${fake.port}/emails`,
    };

    // Two senders at the same moment, then two more runs, as the schedule would.
    const first = await Promise.all([runSender(env), runSender(env)]);
    for (const r of first) if (r.code !== 0) fail(`a sender crashed: ${r.out.slice(0, 300)}`);
    for (let i = 0; i < 2; i += 1) {
      const r = await runSender(env);
      if (r.code !== 0) fail(`a later sender crashed: ${r.out.slice(0, 300)}`);
    }

    const { rows } = await pg.client.query(
      'select id, to_email, sent_at, failed_at, attempts from public.email_outbox');
    const row = (n) => rows.find((x) => x.to_email === `${n}@sender.example`);

    if (fake.requests.some((q) => testMail.includes(q.to))) fail('mail to a test account left');
    if (fake.requests.some((q) => !q.key)) fail('a send went out without an Idempotency-Key');
    for (const r of rows) {
      const keys = new Set(fake.requests.filter((q) => q.to === r.to_email).map((q) => q.key));
      if (keys.size > 1) fail(`${r.to_email}: retried under a different key (${[...keys].join(', ')})`);
      if (keys.size === 1 && !String([...keys][0]).includes(r.id)) fail(`${r.to_email}: its key is not its outbox row`);
    }
    // Delivered once each: everyone but the refused address, nobody twice.
    const delivered = [...fake.deliveries.entries()].filter(([k]) => !k.endsWith('#again')).map(([, to]) => to).sort();
    const want = people.filter((p) => !p.startsWith('refused')).sort();
    if (delivered.join() !== want.join()) fail(`delivered to ${delivered.join(' ')}; expected ${want.join(' ')}`);
    const resent = [...fake.deliveries.keys()].filter((k) => k.endsWith('#again'));
    console.log(`  ${fake.requests.length} requests reached the provider; ${resent.length} repeated a key and were not sent again.`);

    if (!row('lost').sent_at) fail('the email whose answer was lost was never marked sent');
    if (!row('flaky').sent_at) fail('the email that met a provider error was not sent on a later run');
    if (row('refused').sent_at || !row('refused').failed_at) fail('the refused email was not given up');
    if (row('refused').attempts !== 1) fail(`the refused email was tried ${row('refused').attempts} times, expected 1`);
    for (const n of ['ok1', 'ok2', 'ok3']) if (!row(n).sent_at) fail(`${n}: not marked sent`);

    // The allowance runs out: the run stops at once, nothing loses a try, and the next day everything goes out.
    const seen = fake.requests.length;
    for (const n of ['rate', 'day1', 'day2', 'day3']) {
      await pg.client.query("insert into public.email_outbox (to_email, subject, body_text, body_html) values ($1, 'Test', 'Hello', '<p>Hello</p>')", [`${n}@sender.example`]);
    }
    plan['rate@sender.example'] = ['rate'];
    plan['day1@sender.example'] = ['quota'];
    let r = await runSender(env);
    if (r.code !== 0) fail(`the sender crashed on a used-up allowance: ${r.out.slice(0, 300)}`);
    const later = async () => (await pg.client.query("select split_part(to_email,'@',1) n, sent_at, failed_at, attempts from public.email_outbox where to_email ~ '^(rate|day)' order by 1")).rows;
    let q = await later();
    if (!q.find((x) => x.n === 'rate').sent_at) fail('an email met "too many a second" and was not sent in the same run');
    if (q.some((x) => x.n !== 'rate' && (x.sent_at || x.failed_at || x.attempts))) fail('a used-up allowance cost an email a try, or an email went out after it');
    if (fake.requests.length - seen !== 3) fail(`the run went on after the allowance was used up (${fake.requests.length - seen} requests, expected 3)`);
    r = await runSender(env);
    q = await later();
    if (q.some((x) => !x.sent_at)) fail('an email that waited for the next day was not sent');
    if (!fake.requests.slice(seen).every((x) => x.html === '<p>Hello</p>')) fail('the formatted body was not sent');

    // The key or the sender is refused, more often than an email has tries: red every time, nothing given up, then all of it leaves.
    for (const n of ['key1', 'key2']) await pg.client.query("insert into public.email_outbox (to_email, subject, body_text) values ($1, 'Test', 'Hello')", [`${n}@sender.example`]);
    const keys = async () => (await pg.client.query("select sent_at, failed_at, attempts from public.email_outbox where to_email like 'key%'")).rows;
    for (const step of ['badkey', 'baddomain', 'badkey', 'baddomain', 'badkey', 'baddomain', 'badkey']) {
      const before = fake.requests.length;
      plan['key1@sender.example'] = [step]; plan['key2@sender.example'] = [step];
      r = await runSender(env);
      if (r.code !== 1) fail(`${step}: the run ended with ${r.code}, expected 1 (red)`);
      if (fake.requests.length !== before + 1) fail(`${step}: the run went on after the refusal`);
    }
    q = await keys();
    if (q.length !== 2 || q.some((x) => x.sent_at || x.failed_at || x.attempts)) fail('a refused key or sender cost an email a try, or gave it up');
    plan['key1@sender.example'] = ['taken']; plan['key2@sender.example'] = ['busy'];
    r = await runSender(env);
    q = await keys();
    if (r.code !== 0 || q.filter((x) => x.sent_at).length !== 1 || q.some((x) => x.failed_at)) fail('a repeat the provider already took was not counted as sent, or one under way was given up');
    await runSender(env);
    if ((await keys()).some((x) => !x.sent_at)) fail('an email that waited for the key to be put right was not sent');
  } finally {
    fake.server.close();
    await pg.stop();
  }
  if (findings.length) {
    console.log(`FAIL - ${findings.length}:`);
    for (const f of findings) console.log(`  - ${f}`);
    process.exit(1);
  }
  console.log('PASS - lost answers, provider errors, refusals, a used-up allowance, a refused key and two senders at once: every email went out once, or was given up.');
}

main().catch((err) => { console.error(err); process.exit(1); });
