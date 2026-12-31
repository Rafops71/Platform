// The email scan: every email the platform writes, in both languages.
//
// Asked for on 2026-10-27 (docs/AGREED-2026-10-25.md, "Stress tests"). On the
// staging project, every kind of email is made to happen for real - by the
// same triggers and functions the live platform uses - for an English and a
// Spanish member, and then each one in the outbox is read:
//
//   - every template exists in English and Spanish, with the same {{slots}};
//   - each email matches its template, in its reader's language (Operators
//     always English), with every slot filled - no "{{", no "undefined",
//     no "null", no untranslated phrase key such as "unit.Metric tons";
//   - every web address in it belongs to the platform;
//   - nobody gets the same email twice;
//   - a new-listing email never names the member who posted it.
//
// Nothing is sent: the outbox rows are read and then deleted with the test
// accounts. Refuses the live project.

const { TAG, buildWorld, account, cleanup, http, asUser, must, releaseListing, guardNotLive } = require('./security-grid');

const KEYS = ['invitation', 'registration_submitted', 'registration_approved', 'registration_rejected', 'alert_match', 'terms_receipt'];
// English only: the Operator side is English only (owner's rule).
// new_listing goes only to the Operator since sql/099; its Spanish template is unused.
const ENGLISH_ONLY_KEYS = ['operator_new_message', 'new_listing', 'listing_waiting', 'operator_member_left'];
// Templates whose email cannot be made to happen here without touching real
// state: terms_changed fires only when a Terms version is published, and only
// to approved non-test members; invitation_recommended is written when an
// Operator invites from a member's recommendation (sql/054), which needs a real
// candidate address; held_notice, member_removed and member_restored (sql/096, 097) are written when an
// Operator stops, removes or restores a member. Their wording is still scanned: both languages present,
// same slots, nothing empty, links only to the platform.
const TEMPLATE_ONLY_KEYS = ['terms_changed', 'invitation_recommended', 'member_new_message', 'held_notice', 'member_removed', 'member_restored'];
// The address the invitation link points at: the platform's own (2026-10-29).
const SITE = 'https://app.myplatform.trade/';
const ALLOWED_URL = /^https:\/\/(rafops71\.github\.io\/Platform\/|([a-z0-9-]+\.)*myplatform\.trade(\/|$))/;
const slots = (s) => [...new Set(s.match(/\{\{\w+\}\}/g) || [])].sort();
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// A template as a pattern: fixed text must appear as written, each slot is
// "anything" - so a mail matching it was written from that template.
const pattern = (t) => new RegExp(`^${t.split(/\{\{\w+\}\}/).map(escape).join('[\\s\\S]*?')}$`);

async function main() {
  guardNotLive();
  const findings = [];
  const fail = (m) => findings.push(m);
  let mails = [];
  try {
    // 1. The templates themselves.
    const rows = (await must('templates', http('/rest/v1/email_templates?select=template_key,lang,subject,body_text')));
    const tpl = {};
    for (const r of rows) tpl[`${r.template_key}/${r.lang}`] = r;
    for (const k of [...KEYS, ...ENGLISH_ONLY_KEYS, ...TEMPLATE_ONLY_KEYS]) {
      const en = tpl[`${k}/en`]; const es = tpl[`${k}/es`];
      const englishOnly = ENGLISH_ONLY_KEYS.includes(k);
      if (!en || (!es && !englishOnly)) { fail(`template "${k}" is missing in ${!en ? 'English' : 'Spanish'}`); continue; }
      if (englishOnly) {
        for (const part of ['subject', 'body_text']) if (!en[part].trim()) fail(`template "${k}" has an empty ${part}`);
        continue;
      }
      for (const part of ['subject', 'body_text']) {
        if (!en[part].trim() || !es[part].trim()) fail(`template "${k}" has an empty ${part}`);
        if (slots(en[part]).join() !== slots(es[part]).join()) {
          fail(`template "${k}" ${part}: English fills ${slots(en[part]).join(' ') || 'nothing'}, Spanish ${slots(es[part]).join(' ') || 'nothing'}`);
        }
      }
    }
    const known = [...KEYS, ...ENGLISH_ONLY_KEYS, ...TEMPLATE_ONLY_KEYS];
    for (const key of Object.keys(tpl)) if (!known.includes(key.split('/')[0])) fail(`template "${key}" is not covered by this scan`);
    for (const k of TEMPLATE_ONLY_KEYS) for (const l of ['en', 'es']) {
      const t = tpl[`${k}/${l}`];
      if (!t) continue;
      const text = `${t.subject}\n${t.body_text}`;
      if (/\bundefined\b|\bnull\b|\bNaN\b|\[object Object\]/.test(text)) fail(`template "${k}/${l}": says "undefined", "null" or similar`);
      for (const url of text.match(/https?:\/\/[^\s<>"')]+/g) || []) {
        if (!ALLOWED_URL.test(url)) fail(`template "${k}/${l}": links outside the platform - ${url}`);
      }
    }

    // 2. Make every kind of email happen, for both languages.
    const w = await buildWorld();
    const lang = new Map([[w.operator.email, 'en']]);
    const people = {};
    for (const l of ['en', 'es']) {
      // Registration submitted, then approved.
      people[`ok-${l}`] = await account(`mail-ok-${l}`, { status: 'pending', language: l, inviter: w.operator.profileId });
      await must(`approve ${l}`, asUser(w.operator, `/rest/v1/profiles?id=eq.${people[`ok-${l}`].profileId}`,
        { method: 'PATCH', prefer: 'return=minimal', body: { status: 'approved' } }));
      // Registration submitted, then rejected.
      people[`no-${l}`] = await account(`mail-no-${l}`, { status: 'pending', language: l, inviter: w.operator.profileId });
      await must(`reject ${l}`, asUser(w.operator, `/rest/v1/profiles?id=eq.${people[`no-${l}`].profileId}`,
        { method: 'PATCH', prefer: 'return=minimal', body: { status: 'rejected' } }));
      // An invitation, through the Operator console's own function.
      const to = `${TAG}-invite-${l}@example.invalid`;
      await must(`invite ${l}`, asUser(w.operator, '/rest/v1/rpc/queue_invitation_email',
        { method: 'POST', body: { p_to_email: to, p_link: `${SITE}register.html?token=${TAG}-${l}`, p_lang: l } }));
      lang.set(to, l);
      lang.set(people[`ok-${l}`].email, l); lang.set(people[`no-${l}`].email, l);
      // The Terms receipt (Item 81) is written when a member signs, but never
      // to example.* test addresses (sql/048). So this account signs, as a new
      // member does, from another reserved domain that is not skipped. .invalid
      // can never be delivered (RFC 2606), and its outbox rows are deleted below.
      people[`receipt-${l}`] = await account(`mail-receipt-${l}`, { status: 'pending', language: l, inviter: w.operator.profileId, domain: 'grid.invalid' });
      lang.set(people[`receipt-${l}`].email, l);
    }
    // New listings, a sell offer and a buy request, posted by the English
    // member: the Operator is mailed the listing, and the members with an alert for it a short email in their own language.
    const poster = people['ok-en'];
    const [commodity] = (await http('/rest/v1/commodities?select=name&limit=1')).json;
    for (const l of ['en', 'es']) {
      const watcher = l === 'en' ? await account('mail-watch-en', { language: 'en', inviter: w.operator.profileId }) : people['ok-es'];
      lang.set(watcher.email, l);
      await must(`alert ${l}`, asUser(watcher, '/rest/v1/saved_searches', { method: 'POST', prefer: 'return=minimal', body: { user_id: watcher.profileId, commodity: commodity.name } }));
    }
    for (const type of ['sell', 'buy']) {
      const ref = await must('reference', asUser(poster, '/rest/v1/rpc/next_reference', { method: 'POST', body: { p_type: type } }));
      const [posted] = await must(`${type} listing`, asUser(poster, '/rest/v1/listings', {
        method: 'POST', prefer: 'return=representation',
        body: { user_id: poster.profileId, reference_number: ref, type, commodity: commodity.name, specification: 'as agreed', incoterm: 'CIF',
                ...(type === 'sell' ? { origin: 'Mailport' } : { destination: 'Mailport' }),
                quantity: 250, unit: 'Metric tons', price_conditions: '13850', currency: 'USD',
                poster_role: 'principal', ...(type === 'sell' ? { principal_kind: 'producer', docs_seen: 'not_held' } : {}), truth_confirmed: true },   // sql/075: a principal's Sell offer answers held / not_held; a Buy request none
      }));
      await releaseListing(posted.id);   // sql/090 holds a member's new listing; members are mailed when it is released
    }

    // 3. Read every email written to this run's addresses.
    mails = (await must('outbox', http(`/rest/v1/email_outbox?select=id,to_email,subject,body_text,related_listing_id&to_email=like.${TAG}*`)));
    const seen = new Set();
    const sent = new Set();
    for (const m of mails) {
      const reader = lang.get(m.to_email) || 'en';
      const key = m.related_listing_id ? (m.to_email === w.operator.email ? 'listing_waiting' : 'alert_match')
        : KEYS.find((k) => [tpl[`${k}/en`], tpl[`${k}/es`]].some((t) => t && pattern(t.subject).test(m.subject)));
      const where = `${key || 'unknown'} email to ${m.to_email.replace(`${TAG}-`, '')}`;
      if (!key) { fail(`${where}: "${m.subject}" matches no template`); continue; }
      const t = tpl[`${key}/${reader}`];
      if (!(pattern(t.subject).test(m.subject) && pattern(t.body_text).test(m.body_text))) {
        fail(`${where}: not written from the ${reader === 'es' ? 'Spanish' : 'English'} template`);
      }
      seen.add(`${key}/${reader}`);
      // One email per reader per event: a listing mails each reader once, and
      // every other kind is written once for its one reader.
      const once = `${m.to_email}/${key}/${m.related_listing_id || ''}`;
      if (sent.has(once)) fail(`${where}: written twice`);
      sent.add(once);
      const all = `${m.subject}\n${m.body_text}`;
      if (/\{\{|\}\}/.test(all)) fail(`${where}: a slot was left unfilled`);
      if (/\bundefined\b|\bnull\b|\bNaN\b|\[object Object\]/.test(all)) fail(`${where}: says "undefined", "null" or similar`);
      const leftKey = all.match(/\b(unit|kind|label|docs|value)\.[A-Za-z]/);
      if (leftKey) fail(`${where}: an untranslated phrase key ("${leftKey[0]}…")`);
      for (const url of all.match(/https?:\/\/[^\s<>"')]+/g) || []) {
        if (!ALLOWED_URL.test(url)) fail(`${where}: links outside the platform - ${url}`);
      }
      if (key === 'alert_match' && all.includes(commodity.name)) fail(`${where}: names the commodity`);
      if (key === 'listing_waiting' || key === 'alert_match') {
        for (const v of Object.values(poster.identity)) {
          if (v && all.includes(v)) fail(`${where}: names the member who posted it ("${v}")`);
        }
      }
    }
    for (const k of KEYS) for (const l of ['en', 'es']) {
      if (!seen.has(`${k}/${l}`)) fail(`no ${l === 'es' ? 'Spanish' : 'English'} "${k}" email was written`);
    }
  } finally {
    await http(`/rest/v1/email_outbox?to_email=like.${TAG}*`, { method: 'DELETE' });
    await cleanup();
  }
  console.log(`Email scan: ${mails.length} emails written by the real triggers, ${KEYS.length} kinds, English and Spanish.`);
  if (findings.length) {
    console.log(`\nFAIL - ${findings.length}:`);
    for (const f of findings) console.log(`  - ${f}`);
    process.exit(1);
  }
  console.log('PASS - every email matched its template in its reader\'s language, fully filled, linking only to the platform, naming no poster.');
}

main().catch(async (err) => { console.error(err.message); await cleanup(); process.exit(1); });
