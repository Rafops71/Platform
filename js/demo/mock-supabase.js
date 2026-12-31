// DEMO BUILD ONLY - never loaded by the real site.
//
// scripts/build-demo.js puts this file in place of js/supabase-config.js in
// dist-demo/, and removes the Supabase script tag. What remains is `myplatform`,
// the same name the real client uses, with the same surface the app calls
// (every .from(), .rpc() and .auth.* call in js/ and the HTML pages).
//
// Nothing here touches the network. Data lives in memory and is rebuilt from
// js/demo/seed.js on every page load, so a change is lost on reload - which
// is what the ribbon says. The one thing kept between pages is WHO is signed
// in, in sessionStorage for this browser tab, so that moving from the sign-in
// page to the member or Operator page does not sign the demo out.
//
// Row visibility mimics what the real row-level security lets each side see,
// so a member's screens show only that member's rows. The sign-in step does
// not check a password: the demo accounts are a demonstration, not a secret.

const myplatform = (function () {
  'use strict';

  const SEED = window.DEMO_SEED;
  const SESSION_KEY = 'myplatform-demo-session';
  const DAY = 86400000;

  // ------------------------------------------------------------ the store ----
  const db = {};
  Object.keys(SEED.tables).forEach((t) => { db[t] = JSON.parse(JSON.stringify(SEED.tables[t])); });

  function uuid() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = Math.random() * 16 | 0;
      return (c === 'x' ? r : (r & 3 | 8)).toString(16);
    });
  }
  const nowIso = () => new Date().toISOString();
  const err = (message, code) => ({ message, code: code || null, details: null, hint: null });

  // sql/086 and sql/125: a listing's free text may not hold a contact detail. The same three patterns as the database (and js/operator.js findContacts);
  // a phone number counts from 10 digits. On an update only a field that changed is looked at.
  const CONTACT_FIELDS = ['specification', 'price_conditions', 'notes'];
  function hasContactDetails(text) {
    if (!text) return false;
    if (/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(text)) return true;
    if (/(?:https?:\/\/|www\.)\S+/i.test(text)) return true;
    return findPhones(text).length > 0;
  }
  const MIN_PHONE_DIGITS = 10;
  // A copy of the block in js/operator.js; scripts/check-contact-numbers.js fails when the two differ.
  // >>> contact-numbers
  const ISO_DATE = /\d{4}-\d{2}-\d{2}/g;
  const DATE_DAY = '(?:0?[1-9]|[12]\\d|3[01])', DATE_MONTH = '(?:0?[1-9]|1[0-2])', DATE_YEAR = '20[2-4]\\d';
  const WRITTEN_DATES = [
    // 15.01.2027, 15-01-2027, and with the start of a range before it: 15-20.01.2027, 15.01 - 28.02.2027
    new RegExp(`(^|\\D)(?:${DATE_DAY}(?:[./-]${DATE_MONTH})?\\s*-\\s*)?${DATE_DAY}[./-]${DATE_MONTH}[./-]${DATE_YEAR}(?!\\d)`, 'g'),
    new RegExp(`(^|\\D)${DATE_MONTH}[./-]${DATE_YEAR}\\s*-\\s*${DATE_MONTH}[./-]${DATE_YEAR}(?!\\d)`, 'g'),                                    // 01.2027 - 03.2027
    new RegExp(`(^|\\D)${DATE_DAY}[./]${DATE_MONTH}[./](?:2[6-9]|3\\d)\\s*-\\s*${DATE_DAY}[./]${DATE_MONTH}[./](?:2[6-9]|3\\d)(?!\\d)`, 'g'),  // 15.01.27 - 28.02.27
  ];
  const AMOUNT = '(?:[1-9]\\d{0,2}(?:[ .]\\d{3}){1,2}|[1-9]\\d{0,8})(?:\\.\\d{1,2})?';
  const AMOUNT_CHAIN = new RegExp(`^${AMOUNT}(?:\\s*-\\s*${AMOUNT}){0,3}$`);
  const MONEY = /(?:usd|eur|gbp|us\$|[$€£])\s*$/i;
  const UNIT_AFTER = /^\s*(?:metric\s+)?(?:mt|m\/t|m3|m³|cbm|tm|t|tons?|tonnes?|toneladas?|kgs?|kilos?|kilograms?|kilogramos?|g|grams?|gramos?|lbs?|bbls?|barrels?|barriles|barril|l|litres?|liters?|litros?|gal|gallons?|galones|oz|ounces?|onzas?|mmbtu|units?|unidades|bags?|sacos?|drums?|teus?|containers?|contenedores|usd|eur|gbp)(?![a-z0-9])|^\s*[$€£]/i;

  /** True when a run of digits is an amount or a range of amounts: "10000-15000" before MT, never a number that starts with + or 0. */
  function isAmount(run, before, after) {
    if (!AMOUNT_CHAIN.test(run)) return false;
    const parts = run.split('-').map((p) => {
      const cents = p.trim().match(/^(.*)\.(\d{1,2})$/);
      return { whole: Number((cents ? cents[1] : p).replace(/\D/g, '')), cents: Boolean(cents) };
    });
    // A range goes up, not more than twentyfold, and has no small loose groups: 212-555-1234 is a phone number whatever word follows it.
    for (let i = 0; i < parts.length; i++) {
      if (parts[i].whole < 1000 && !parts[i].cents) return false;
      if (i && (parts[i].whole < parts[i - 1].whole || parts[i].whole > parts[0].whole * 20)) return false;
    }
    return UNIT_AFTER.test(after) || MONEY.test(before) || parts.every((p) => p.whole % 1000 === 0);
  }

  /** The places in the text that read as a phone number: [{ start, end }]. */
  function findPhones(text) {
    const blank = (s) => ' '.repeat(s.length);
    const phone = () => /(?:\+|\b00)?\d[\d\s().-]{6,}\d/g;
    const digits = (s) => s.replace(/\D/g, '').length;
    const hits = [];
    // A number that starts with + or 00 is a phone number before anything else is taken out of it.
    let rest = text.replace(ISO_DATE, blank);
    rest = rest.replace(phone(), (run, at) => {
      if (!/^(?:\+|00)/.test(run) || digits(run) < MIN_PHONE_DIGITS) return run;
      hits.push({ start: at, end: at + run.length });
      return blank(run);
    });
    WRITTEN_DATES.forEach((re) => { rest = rest.replace(re, (all, lead) => lead + blank(all.slice(lead.length))); });
    for (const m of rest.matchAll(phone())) {
      const end = m.index + m[0].length;
      if (digits(m[0]) >= MIN_PHONE_DIGITS && !isAmount(m[0], rest.slice(0, m.index), rest.slice(end))) hits.push({ start: m.index, end });
    }
    return hits;
  }
  // <<< contact-numbers
  function contactRefusal(newRow, oldRow) {
    const bad = CONTACT_FIELDS.some((f) => (!oldRow || newRow[f] !== oldRow[f]) && hasContactDetails(newRow[f]));
    return bad ? err('Contact details are not allowed. The Operator connects you.', 'CD001') : null;
  }

  // --------------------------------------------------------- the session ----
  let memorySession = null;
  function readSession() {
    try { return sessionStorage.getItem(SESSION_KEY) || memorySession; } catch (e) { return memorySession; }
  }
  function setSession(authId) {
    memorySession = authId || null;
    try {
      if (authId) sessionStorage.setItem(SESSION_KEY, authId);
      else sessionStorage.removeItem(SESSION_KEY);
    } catch (e) { /* private window: the memory copy still works on this page */ }
  }
  function authUserFor(authId) {
    const p = db.profiles.find((x) => x.user_id === authId);
    if (!p) return null;
    return { id: authId, aud: 'authenticated', role: 'authenticated', email: p.email,
      app_metadata: { provider: 'email' }, user_metadata: {}, created_at: p.created_at };
  }
  function me() {
    const authId = readSession();
    return authId ? db.profiles.find((p) => p.user_id === authId) || null : null;
  }
  const isOperator = (p) => !!p && p.role === 'operator';

  // -------------------------------------------------------- visibility ----
  // What each side may read. Writes are not policed: the demo is a stage for
  // the screens, and nothing it writes survives a reload anyway.
  function visibleRows(table) {
    const rows = db[table] || [];
    if (table === 'commodities' || table === 'terms_versions') return rows;
    const p = me();
    if (!p) return [];
    if (isOperator(p)) return rows;
    switch (table) {
      case 'profiles': return rows.filter((r) => r.id === p.id);
      case 'listings': return rows.filter((r) => r.user_id === p.id);
      case 'document_checklist': {
        const own = new Set(visibleRows('listings').map((l) => l.id));
        return rows.filter((r) => own.has(r.listing_id));
      }
      case 'document_requests': return rows.filter((r) => r.participant_id === p.id);
      case 'messages': {
        // Mirrors messages_select (sql/088): only messages forwarded to you. Your own sent ones come through my_sent_messages().
        const forwarded = new Set(db.message_forward_log.filter((f) => f.to_user_id === p.id).map((f) => f.message_id));
        return rows.filter((r) => forwarded.has(r.id));
      }
      case 'message_forward_log': return rows.filter((r) => r.to_user_id === p.id);
      case 'notifications':
      case 'message_reads':
      case 'saved_searches': return rows.filter((r) => r.user_id === p.id);
      default: return []; // Operator-only tables: invitations, activity_log, matches, deals, ...
    }
  }

  // ---------------------------------------------------- query building ----
  const RELATIONS = {
    // listings.user_id points at profiles.id (listings_user_id_fkey).
    listings: { profiles: { fk: 'user_id', table: 'profiles', key: 'id' } },
  };

  const UNIQUE = {
    profiles: [['user_id']],
    listings: [['reference_number']],
    commodities: [['name']],
    invitations: [['token']],
    document_checklist: [['listing_id', 'doc_type']],
    saved_searches: [['user_id', 'commodity', 'listing_type', 'region', 'incoterm', 'listing_status', 'quality']],
    message_reads: [['user_id', 'message_id']],
  };

  const DEFAULTS = {
    listings: { status: 'available', truth_confirmed: false, updated_at: nowIso, last_reminder_at: null },
    profiles: { updated_at: nowIso, status: 'pending', role: 'participant' },
    messages: { status: 'pending_review', in_reply_to: null, subject: null, listing_id: null, reviewed_at: null },
    notifications: { is_read: false, related_id: null },
    invitations: { used_at: null, used_by: null, expires_at: () => new Date(Date.now() + 5 * DAY).toISOString() },
    document_requests: { status: 'requested', requested_at: nowIso, responded_at: null },
    message_forward_log: { sent_at: nowIso },
    message_reads: { read_at: nowIso },
    commodities: { sort_order: null },
    saved_searches: { commodity: null, listing_type: null, region: null, incoterm: null, listing_status: null, quality: null, email: true },
  };

  const norm = (v) => (v === undefined ? null : v);
  function eqv(a, b) {
    if (a == null || b == null) return a == null && b == null;
    return String(a) === String(b);
  }
  function cmpVals(a, b) {
    if (a == null && b == null) return 0;
    if (a == null) return -1;
    if (b == null) return 1;
    if (typeof a === 'number' && typeof b === 'number') return a - b;
    const sa = String(a); const sb = String(b);
    return sa < sb ? -1 : sa > sb ? 1 : 0;
  }
  function likeToRegex(pattern) {
    const body = String(pattern).split('').map((ch) => {
      if (ch === '%') return '.*';
      if (ch === '_') return '.';
      return ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }).join('');
    return new RegExp('^' + body + '$', 'i');
  }

  // "*, profiles!listings_user_id_fkey(first_name,last_name)" -> plain columns + embeds
  function parseSelect(str) {
    const parts = [];
    let depth = 0; let cur = '';
    for (const ch of String(str)) {
      if (ch === '(') depth++;
      if (ch === ')') depth--;
      if (ch === ',' && depth === 0) { parts.push(cur.trim()); cur = ''; } else cur += ch;
    }
    if (cur.trim()) parts.push(cur.trim());
    const out = { star: false, cols: [], embeds: [] };
    parts.forEach((p) => {
      if (p === '*') { out.star = true; return; }
      const m = p.match(/^([a-z_]+)(![a-z_]+)?\((.*)\)$/i);
      if (m) out.embeds.push({ name: m[1], cols: m[3].split(',').map((s) => s.trim()).filter(Boolean) });
      else out.cols.push(p);
    });
    return out;
  }
  function pick(obj, cols) {
    const o = {};
    cols.forEach((c) => { if (c in obj) o[c] = obj[c]; });
    return o;
  }
  function project(row, parsed, table) {
    const out = parsed.star ? Object.assign({}, row) : {};
    if (!parsed.star) parsed.cols.forEach((c) => { if (c in row) out[c] = row[c]; });
    parsed.embeds.forEach((e) => {
      const rel = (RELATIONS[table] || {})[e.name];
      if (!rel) return;
      const target = (db[rel.table] || []).find((t) => t[rel.key] === row[rel.fk]) || null;
      out[e.name] = target ? pick(target, e.cols) : null;
    });
    return out;
  }

  // "origin.ilike.%x%,destination.ilike.%x%" -> one predicate per term
  function predicateFor(col, op, value) {
    switch (op) {
      case 'eq': return (r) => eqv(r[col], value);
      case 'neq': return (r) => r[col] != null && !eqv(r[col], value);
      case 'ilike': { const re = likeToRegex(value); return (r) => r[col] != null && re.test(String(r[col])); }
      case 'is': return (r) => ((value === null || value === 'null') ? r[col] == null : r[col] === value);
      case 'gt': return (r) => r[col] != null && cmpVals(r[col], value) > 0;
      case 'gte': return (r) => r[col] != null && cmpVals(r[col], value) >= 0;
      case 'lt': return (r) => r[col] != null && cmpVals(r[col], value) < 0;
      case 'lte': return (r) => r[col] != null && cmpVals(r[col], value) <= 0;
      default: throw new Error(`demo: unsupported filter operator "${op}"`);
    }
  }
  function orPredicate(expr) {
    const preds = String(expr).split(',').map((term) => {
      const m = term.match(/^([a-z_]+)\.([a-z]+)\.(.*)$/i);
      if (!m) throw new Error(`demo: cannot read or() term "${term}"`);
      return predicateFor(m[1], m[2], m[3]);
    });
    return (r) => preds.some((p) => p(r));
  }

  class Query {
    constructor(table) {
      this._table = table;
      this._op = 'select';
      this._cols = '*';
      this._opts = {};
      this._filters = [];
      this._orders = [];
      this._limit = null;
      this._payload = null;
      this._returning = false;
      this._single = null;
      this._onConflict = null;
    }
    select(cols, opts) {
      this._cols = cols === undefined ? '*' : cols;
      if (this._op !== 'select') this._returning = true;
      if (opts) this._opts = opts;
      return this;
    }
    insert(payload, opts) { this._op = 'insert'; this._payload = payload; this._opts = opts || {}; return this; }
    upsert(payload, opts) {
      this._op = 'upsert'; this._payload = payload;
      this._onConflict = opts && opts.onConflict ? opts.onConflict.split(',').map((s) => s.trim()) : null;
      this._ignoreDuplicates = !!(opts && opts.ignoreDuplicates);   // ON CONFLICT DO NOTHING: an existing row is left as it is
      return this;
    }
    update(patch) { this._op = 'update'; this._payload = patch; return this; }
    delete() { this._op = 'delete'; return this; }
    eq(c, v) { this._filters.push(predicateFor(c, 'eq', v)); return this; }
    neq(c, v) { this._filters.push(predicateFor(c, 'neq', v)); return this; }
    gt(c, v) { this._filters.push(predicateFor(c, 'gt', v)); return this; }
    gte(c, v) { this._filters.push(predicateFor(c, 'gte', v)); return this; }
    lt(c, v) { this._filters.push(predicateFor(c, 'lt', v)); return this; }
    lte(c, v) { this._filters.push(predicateFor(c, 'lte', v)); return this; }
    ilike(c, v) { this._filters.push(predicateFor(c, 'ilike', v)); return this; }
    is(c, v) { this._filters.push(predicateFor(c, 'is', v)); return this; }
    in(c, values) {
      const set = new Set((values || []).map(String));
      this._filters.push((r) => set.has(String(norm(r[c]))));
      return this;
    }
    or(expr) { this._filters.push(orPredicate(expr)); return this; }
    contains(c, values) {
      this._filters.push((r) => Array.isArray(r[c]) && (values || []).every((v) => r[c].includes(v)));
      return this;
    }
    order(c, opts) { this._orders.push({ c, asc: !(opts && opts.ascending === false) }); return this; }
    limit(n) { this._limit = n; return this; }
    single() { this._single = 'single'; return this; }
    maybeSingle() { this._single = 'maybe'; return this; }

    then(resolve, reject) {
      return Promise.resolve().then(() => this._exec()).then(resolve, reject);
    }
    catch(reject) { return this.then(null, reject); }

    _exec() {
      try {
        if (!(this._table in db)) return { data: null, error: err(`relation "${this._table}" does not exist`, '42P01') };
        switch (this._op) {
          case 'select': return this._select();
          case 'insert': return this._insert();
          case 'upsert': return this._upsert();
          case 'update': return this._update();
          case 'delete': return this._delete();
          default: return { data: null, error: err('demo: unknown operation') };
        }
      } catch (e) {
        return { data: null, error: err(String(e && e.message ? e.message : e)) };
      }
    }

    _matching(rows) { return rows.filter((r) => this._filters.every((f) => f(r))); }

    _select() {
      let rows = this._matching(visibleRows(this._table));
      if (this._orders.length) {
        rows = rows.slice().sort((a, b) => {
          for (const o of this._orders) {
            const an = a[o.c] == null; const bn = b[o.c] == null;
            // Postgres treats NULL as larger than any value: last when ascending, first when descending.
            if (an || bn) { if (an && bn) continue; const r = an ? 1 : -1; return o.asc ? r : -r; }
            const c = cmpVals(a[o.c], b[o.c]);
            if (c) return o.asc ? c : -c;
          }
          return 0;
        });
      }
      const total = rows.length;
      if (this._limit != null) rows = rows.slice(0, this._limit);
      if (this._opts && this._opts.head) return { data: null, error: null, count: total };
      const result = this._finish(rows);
      if (this._opts && this._opts.count) result.count = total;
      return result;
    }

    _withDefaults(raw) {
      const row = Object.assign({}, raw);
      if (!row.id) row.id = uuid();
      if (!('created_at' in row)) row.created_at = nowIso();
      const defaults = DEFAULTS[this._table] || {};
      Object.keys(defaults).forEach((k) => {
        if (!(k in row)) row[k] = typeof defaults[k] === 'function' ? defaults[k]() : defaults[k];
      });
      return row;
    }

    _clash(row, except) {
      for (const cols of UNIQUE[this._table] || []) {
        const hit = db[this._table].find((r) => r !== except && cols.every((c) => eqv(norm(r[c]), norm(row[c]))));
        if (hit) return err(`duplicate key value violates unique constraint "${this._table}_${cols.join('_')}_key"`, '23505');
      }
      return null;
    }

    _insert() {
      const payload = Array.isArray(this._payload) ? this._payload : [this._payload];
      const inserted = [];
      for (const raw of payload) {
        const row = this._withDefaults(raw);
        const clash = this._clash(row, null);
        if (clash) return { data: null, error: clash };
        const refused = this._table === 'listings' ? contactRefusal(row, null) : null;
        if (refused) return { data: null, error: refused };
        db[this._table].push(row);
        inserted.push(row);
        if (this._table === 'message_forward_log') openDealOnForward(row);
        if (this._table === 'listings') stampTruth(row);
      }
      return this._returning ? this._finish(inserted) : { data: null, error: null };
    }

    _upsert() {
      const payload = Array.isArray(this._payload) ? this._payload : [this._payload];
      const keys = this._onConflict || ['id'];
      const out = [];
      for (const raw of payload) {
        const hit = db[this._table].find((r) => keys.every((c) => eqv(norm(r[c]), norm(raw[c]))));
        if (hit) { if (!this._ignoreDuplicates) Object.assign(hit, raw); out.push(hit); } else {
          const row = this._withDefaults(raw);
          db[this._table].push(row);
          out.push(row);
        }
      }
      return this._returning ? this._finish(out) : { data: null, error: null };
    }

    _update() {
      const rows = this._matching(visibleRows(this._table));
      if (this._table === 'listings') {
        for (const r of rows) {
          const refused = contactRefusal({ ...r, ...this._payload }, r);
          if (refused) return { data: null, error: refused };
        }
      }
      if (this._table === 'deals') {
        for (const r of rows) {
          const refused = dealRefusal(r, { ...r, ...this._payload });
          if (refused) return { data: null, error: refused };
        }
      }
      rows.forEach((r) => {
        const before = this._table === 'deals' ? { ...r } : null;
        Object.assign(r, this._payload);
        if ('updated_at' in r) r.updated_at = nowIso();
        if (before) guardDealUpdate(before, r);
        if (this._table === 'listings') stampTruth(r);
      });
      return this._returning ? this._finish(rows) : { data: null, error: null };
    }

    _delete() {
      const rows = this._matching(visibleRows(this._table));
      const gone = new Set(rows);
      db[this._table] = db[this._table].filter((r) => !gone.has(r));
      if (this._table === 'listings') {
        const ids = new Set(rows.map((r) => r.id));
        db.document_checklist = db.document_checklist.filter((d) => !ids.has(d.listing_id));
        db.matches = db.matches.filter((m) => !ids.has(m.listing_a_id) && !ids.has(m.listing_b_id));
        db.deals.forEach((d) => { if (ids.has(d.listing_id)) d.listing_id = null; });
      }
      return { data: null, error: null };
    }

    _finish(rows) {
      const parsed = parseSelect(this._cols || '*');
      const data = rows.map((r) => project(r, parsed, this._table));
      if (this._single === 'single') {
        if (data.length !== 1) return { data: null, error: err('JSON object requested, multiple (or no) rows returned', 'PGRST116') };
        return { data: data[0], error: null };
      }
      if (this._single === 'maybe') {
        if (data.length > 1) return { data: null, error: err('JSON object requested, multiple (or no) rows returned', 'PGRST116') };
        return { data: data[0] || null, error: null };
      }
      return { data, error: null };
    }
  }

  // ------------------------------------------------- the database's triggers ----
  // Two of the real database's triggers that a visible screen depends on, the same rules (sql/035), here in memory.

  // After a message is forwarded: a deal file opens for the listing and the other member, once per pair, never for an Operator's own
  // message and never for the listing's own member.
  function openDealOnForward(log) {
    const msg = db.messages.find((m) => m.id === log.message_id);
    if (!msg || !msg.listing_id) return;
    const sender = db.profiles.find((p) => p.id === msg.sender_id);
    if (sender && sender.role === 'operator') return;
    const listing = db.listings.find((l) => l.id === msg.listing_id);
    if (!listing) return;
    const other = msg.sender_id === listing.user_id ? log.to_user_id : msg.sender_id;
    if (!other || other === listing.user_id) return;
    const otherProfile = db.profiles.find((p) => p.id === other);
    if (otherProfile && otherProfile.role === 'operator') return;
    if (db.deals.some((d) => d.listing_id === listing.id && d.counterparty_id === other)) return;
    db.deals.push({ id: uuid(), listing_id: listing.id, listing_ref: listing.reference_number, owner_id: listing.user_id,
      counterparty_id: other, stage: 'negotiating', opened_at: nowIso(), agreed_at: null, introduced_at: null, closed_at: null,
      docs_match: null, docs_genuine: null, offer_real: null, deal_result: null, note: null, commission_signed_on: null, updated_at: nowIso() });
  }

  // A listing saved with the truth tick (sql/033): the time is the demo's clock, not the form's, and the one-shot signal is cleared.
  // Without the tick a saved listing has no stamp from this save.
  function stampTruth(row) {
    if (row.truth_confirmed === true) row.truth_confirmed_at = nowIso();
    row.truth_confirmed = false;
  }

  // sql/104: no introduction, and no deal done, without the date the commission agreement was signed.
  function dealRefusal(old, row) {
    if (!row.commission_signed_on && (row.stage === 'introduced' || row.deal_result === 'closed')
        && (old.commission_signed_on || !(old.introduced_at || old.deal_result === 'closed'))) {
      return err('Enter the date the commission agreement was signed before recording the introduction.', '22023');
    }
    if (row.commission_signed_on && row.commission_signed_on !== old.commission_signed_on
        && row.commission_signed_on > new Date(Date.now() + DAY).toISOString().slice(0, 10)) {
      return err('The date the commission agreement was signed cannot be in the future.', '22023');
    }
    return null;
  }

  // Before a deal file is saved: its identity and times cannot be rewritten, the stage stamps its own time once, and every changed
  // answer is kept with the old value, who and when.
  function guardDealUpdate(old, row) {
    row.id = old.id; row.listing_ref = old.listing_ref; row.opened_at = old.opened_at;
    if (row.listing_id != null) row.listing_id = old.listing_id;
    if (row.owner_id != null) row.owner_id = old.owner_id;
    if (row.counterparty_id != null) row.counterparty_id = old.counterparty_id;
    row.agreed_at = old.agreed_at; row.introduced_at = old.introduced_at; row.closed_at = old.closed_at;
    const now = nowIso();
    if (['agreed', 'introduced'].includes(row.stage) && !row.agreed_at) row.agreed_at = now;
    if (row.stage === 'introduced' && !row.introduced_at) row.introduced_at = now;
    if (row.stage === 'closed' && !row.closed_at) row.closed_at = now;
    row.updated_at = now;
    const by = me();
    ['stage', 'docs_match', 'docs_genuine', 'offer_real', 'deal_result', 'note', 'commission_signed_on', 'listing_id', 'owner_id', 'counterparty_id'].forEach((f) => {
      const o = old[f] == null ? null : String(old[f]);
      const n = row[f] == null ? null : String(row[f]);
      if (o !== n) db.deal_history.push({ id: uuid(), deal_id: old.id, field: f, old_value: o, new_value: n, changed_by: by ? by.id : null, changed_at: now });
    });
  }

  // ------------------------------------------------------------ the RPCs ----
  function periodsFor(bucket, n) {
    const size = bucket === 'month' ? 30 : 7;
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    const out = [];
    for (let k = (Number(n) || 12) - 1; k >= 0; k--) {
      const end = new Date(today.getTime() + DAY - k * size * DAY);
      const start = new Date(end.getTime() - size * DAY);
      out.push({ start: start.toISOString(), end: end.toISOString(), period_start: start.toISOString().slice(0, 10) });
    }
    return out;
  }
  const inPeriod = (iso, p) => !!iso && iso >= p.start && iso < p.end;
  const countIn = (rows, field, p) => rows.filter((r) => inPeriod(r[field], p)).length;

  function requireOperator() {
    const p = me();
    if (!isOperator(p)) throw Object.assign(err('permission denied for function', '42501'));
    return p;
  }

  const RPCS = {
    // Mirrors sql/099: the email switch of the caller's own alert.
    set_alert_email(a) {
      const p = me();
      const row = p && db.saved_searches.find((r) => r.id === a.p_alert && r.user_id === p.id);
      if (row) row.email = !!a.p_on;
      return null;
    },
    record_activity(a) {
      const p = me();
      if (p) db.activity_log.push({ id: uuid(), user_id: p.id, action: a.p_action, details: a.p_details || null, created_at: nowIso() });
      return null;
    },
    // The Operator's list of candidate recommendations (sql/054). The demo has none: an empty list shows an empty table
    // instead of the 'Could not find the function' error line the Invitations tab showed without this call.
    operator_list_candidate_recommendations() {
      requireOperator();
      return db.candidate_recommendations.filter((r) => r.status === 'open')
        .sort((a, b) => cmpVals(b.created_at, a.created_at))
        .map((r) => {
          const ref = db.profiles.find((x) => x.id === r.referrer_id);
          return { id: r.id, referrer_name: ref ? `${ref.first_name} ${ref.last_name}` : '', candidate_name: r.candidate_name,
            candidate_company: r.candidate_company, candidate_email: r.candidate_email, commodities: r.commodities, created_at: r.created_at };
        });
    },
    // A member recommends a candidate (sql/054): the same limits as the table's checks, the same five-open limit (code 53400).
    // The row is in this page's memory only: the Operator demo is a different site and never sees it.
    submit_candidate_recommendation(a) {
      const p = me();
      if (!p || p.role !== 'participant' || p.status !== 'approved') throw err('Only an approved member who has signed the current Terms can recommend a candidate');
      const text = (v, max) => { const t = String(v == null ? '' : v).trim(); return t.length >= 1 && t.length <= max ? t : null; };
      const f = { name: text(a.p_candidate_name, 200), company: text(a.p_candidate_company, 200), how: text(a.p_how_known, 2000),
        commodities: text(a.p_commodities, 500), experience: text(a.p_own_experience, 2000), email: text(a.p_candidate_email, 320) };
      if (Object.values(f).some((v) => v == null) || f.email.indexOf('@') < 1 || typeof a.p_agreed_contact !== 'boolean') {
        throw err('new row for relation "candidate_recommendations" violates check constraint', '23514');
      }
      if (db.candidate_recommendations.filter((r) => r.referrer_id === p.id && r.status === 'open').length >= 5) {
        throw err('You can have up to 5 open recommendations at a time.', '53400');
      }
      const id = uuid();
      db.candidate_recommendations.push({ id, referrer_id: p.id, candidate_name: f.name, candidate_company: f.company,
        candidate_email: f.email.toLowerCase(), how_known: f.how, commodities: f.commodities, agreed_contact: a.p_agreed_contact,
        own_experience: f.experience, status: 'open', invitation_id: null, created_at: nowIso(), decided_at: null, decided_by: null });
      return id;
    },
    operator_decline_candidate_recommendation(a) {
      const op = requireOperator();
      const r = db.candidate_recommendations.find((x) => x.id === a.p_id && x.status === 'open');
      if (!r) throw err('No open candidate recommendation has that id');
      r.status = 'declined'; r.decided_at = nowIso(); r.decided_by = op.id;
      return null;
    },
    // Makes the invitation (the same five-day, single-use row as Create Invitation) and marks the recommendation invited.
    operator_invite_from_recommendation(a) {
      const op = requireOperator();
      const r = db.candidate_recommendations.find((x) => x.id === a.p_id && x.status === 'open');
      if (!r) throw err('No open candidate recommendation has that id');
      const inv = { id: uuid(), token: a.p_token, email: r.candidate_email, created_by: op.id, created_at: nowIso(),
        expires_at: new Date(Date.now() + 5 * DAY).toISOString(), used_at: null, used_by: null };
      db.invitations.push(inv);
      r.status = 'invited'; r.invitation_id = inv.id; r.decided_at = nowIso(); r.decided_by = op.id;
      return null;
    },
    get_invitation_by_token(a) {
      return db.invitations.filter((i) => i.token === a.p_token)
        .map((i) => ({ id: i.id, email: i.email, expires_at: i.expires_at, used_at: i.used_at }));
    },
    next_reference(a) {
      const prefix = a.p_type === 'sell' ? 'SELL' : a.p_type === 'buy' ? 'BUY' : null;
      if (!prefix) throw err(`Unknown listing type: ${a.p_type}`, 'P0001');
      const yy = String(new Date().getFullYear()).slice(-2);
      const key = `${prefix}-${yy}`;
      let counter = db.reference_counters.find((c) => c.key === key);
      if (!counter) { counter = { key, last_value: 0 }; db.reference_counters.push(counter); }
      counter.last_value += 1;
      return `${key}-${counter.last_value < 1000 ? String(counter.last_value).padStart(3, '0') : counter.last_value}`;
    },
    queue_invitation_email() { return null; },
    send_manual_reminder(a) {
      const l = db.listings.find((x) => x.id === a.p_listing_id);
      if (l) l.last_reminder_at = nowIso();
      return null;
    },
    renew_listing(a) {
      const l = db.listings.find((x) => x.id === a.p_listing_id);
      if (l) { l.updated_at = nowIso(); if (l.truth_confirmed_at) l.truth_confirmed_at = nowIso(); }
      return null;
    },
    accept_terms() { return null; },
    has_accepted_current_terms() { return !!me(); },
    get_public_listings() {
      const viewer = me();
      if (!viewer || (!isOperator(viewer) && viewer.status !== 'approved')) {
        throw err('permission denied for function get_public_listings', '42501');
      }
      return db.listings.filter((l) => !['archived', 'closed'].includes(l.status)).map((l) => ({
        id: l.id, reference_number: l.reference_number, type: l.type, commodity: l.commodity,
        quantity: l.quantity, unit: l.unit, incoterm: l.incoterm,
        region: l.type === 'sell' ? l.origin : l.destination,
        specification: l.specification, price_conditions: l.price_conditions, price_unit: l.price_unit,
        currency: l.currency, notes: l.notes, status: l.status,
        has_documents: db.document_checklist.some((d) => d.listing_id === l.id && d.indicated),
        created_at: l.created_at, updated_at: l.updated_at,
        poster_role: l.poster_role, docs_seen: l.docs_seen, principal_kind: l.principal_kind,
        truth_confirmed_at: l.truth_confirmed_at ?? null,
        price_type: l.price_type ?? 'fixed', price_reference: l.price_reference ?? null, price_direction: l.price_direction ?? null,
        price_adjust_kind: l.price_adjust_kind ?? null, price_adjust: l.price_adjust ?? null,
        // sql/092: the names the seller ticked, Sell offers only, sorted like the database does
        documents: l.type === 'sell'
          ? (db.document_checklist.filter((d) => d.listing_id === l.id && d.indicated).map((d) => d.doc_type).sort())
          : null,
      }));
    },
    deal_analytics(a) {
      requireOperator();
      return periodsFor(a.p_bucket, a.p_periods).map((p) => ({
        period_start: p.period_start,
        opened: countIn(db.deals, 'opened_at', p),
        agreed: countIn(db.deals, 'agreed_at', p),
        introduced: countIn(db.deals, 'introduced_at', p),
        closed_done: db.deals.filter((d) => d.deal_result === 'closed' && inPeriod(d.closed_at, p)).length,
        fell_through: db.deals.filter((d) => d.deal_result === 'fell_through' && inPeriod(d.closed_at, p)).length,
      }));
    },
    operator_analytics(a) {
      requireOperator();
      return periodsFor(a.p_bucket, a.p_periods).map((p) => ({
        period_start: p.period_start,
        registrations: countIn(db.profiles, 'created_at', p),
        listings: countIn(db.listings, 'created_at', p),
        messages_reviewed: countIn(db.messages, 'reviewed_at', p),
        introductions: countIn(db.deals, 'introduced_at', p),
        matches_reviewed: countIn(db.matches, 'reviewed_at', p),
      }));
    },
    member_scorecard(a) {
      requireOperator();
      return db.profiles
        .filter((p) => p.role === 'participant' && (!a.p_profile_id || p.id === a.p_profile_id))
        .map((p) => {
          const mine = db.deals.filter((d) => d.owner_id === p.id || d.counterparty_id === p.id);
          const count = (fn) => mine.filter(fn).length;
          const last = mine.map((d) => d.updated_at || d.opened_at).sort().pop() || null;
          return {
            profile_id: p.id,
            deals_as_poster: db.deals.filter((d) => d.owner_id === p.id).length,
            deals_as_other: db.deals.filter((d) => d.counterparty_id === p.id).length,
            introduced: count((d) => !!d.introduced_at),
            closed_done: count((d) => d.deal_result === 'closed'),
            fell_through: count((d) => d.deal_result === 'fell_through'),
            docs_matched: count((d) => d.docs_match === 'matched'),
            docs_not_matched: count((d) => d.docs_match === 'not_matched'),
            docs_never_arrived: count((d) => d.docs_match === 'never_arrived'),
            docs_faulty: count((d) => d.docs_genuine === 'faulty'),
            docs_false: count((d) => d.docs_genuine === 'false'),
            offer_real: count((d) => d.offer_real === 'real'),
            offer_did_not_happen: count((d) => d.offer_real === 'did_not_happen'),
            offer_not_genuine: count((d) => d.offer_real === 'not_genuine'),
            last_activity: last,
          };
        });
    },
    // Mirrors sql/087: one row per listing the caller wrote about, with only 'replied' or 'sent'.
    my_enquiries() {
      const p = me();
      if (!p) return [];
      const byListing = new Map();
      db.messages.filter((m) => m.sender_id === p.id && m.listing_id).forEach((m) => {
        const cur = byListing.get(m.listing_id) || { last_at: m.created_at, replied: false };
        if (m.created_at > cur.last_at) cur.last_at = m.created_at;
        if (m.status === 'replied') cur.replied = true;
        byListing.set(m.listing_id, cur);
      });
      return [...byListing.entries()].map(([id, v]) => {
        const l = db.listings.find((x) => x.id === id);
        return l && { listing_id: id, reference_number: l.reference_number, commodity: l.commodity, last_at: v.last_at, state: v.replied ? 'replied' : 'sent' };
      }).filter(Boolean).sort((a, b) => (a.last_at < b.last_at ? 1 : -1));
    },
    // Mirrors sql/090: nothing in the demo is held, so no listing is under check or refused; the Operator's queue is empty.
    my_listing_checks() { return []; },
    my_pending_edit() { return null; },
    operator_listings_to_check() { return []; },
    operator_checks_waiting() { return []; },
    // Mirrors sql/088: the caller's own sent messages, denied ones left out, with only 'sent' or 'replied'.
    // Mirrors sql/124: the member's own account goes at once, with their listings.
    close_my_account() {
      const p = me();
      if (!p || p.status !== 'approved' || p.role !== 'participant') throw err('Your account is not active on this platform.', '42501');
      db.listings = db.listings.filter((l) => l.user_id !== p.id);
      db.profiles = db.profiles.filter((r) => r.id !== p.id);
      return null;
    },
    // Mirrors sql/119: the Operator's way to read messages with their writer, and how many wait for them.
    operator_messages() {
      requireOperator();
      return db.messages.map((m) => ({ ...m })).sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
    },
    operator_messages_waiting() {
      requireOperator();
      const operators = new Set(db.profiles.filter((p) => p.role === 'operator').map((p) => p.id));
      const answersOperator = (m) => db.messages.some((q) => q.id === m.in_reply_to && operators.has(q.sender_id));
      return db.messages.filter((m) => m.status === 'pending_review' && !answersOperator(m)).length;
    },
    my_sent_messages() {
      const p = me();
      if (!p) return [];
      return db.messages.filter((m) => m.sender_id === p.id && m.status !== 'denied')
        .map((m) => ({ id: m.id, listing_id: m.listing_id, subject: m.subject, body: m.body, created_at: m.created_at, state: m.status === 'replied' ? 'replied' : 'sent' }))
        .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
    },
    // Mirrors sql/095: messages forwarded to the caller whose sender is on hold. Nobody is held in the demo, so none.
    my_held_message_stubs() { return []; },
    // Mirrors sql/078: messages forwarded to the caller (denied ones left out) that have no read row.
    my_unread_message_count() {
      const p = me();
      if (!p) return 0;
      const read = new Set(db.message_reads.filter((r) => r.user_id === p.id).map((r) => r.message_id));
      const ids = new Set(db.message_forward_log.filter((f) => f.to_user_id === p.id).map((f) => f.message_id));
      return db.messages.filter((m) => ids.has(m.id) && m.status !== 'denied' && !read.has(m.id)).length;
    },
    // Mirrors sql/080: the sign-in before the newest one, from the caller's own 'login' rows (none in the demo's seed: no time).
    my_previous_login() {
      const p = me();
      if (!p) return null;
      const logins = db.activity_log.filter((a) => a.user_id === p.id && a.action === 'login')
        .map((a) => a.created_at).sort().reverse();
      return logins.length > 1 ? logins[1] : null;
    },
    my_activity_export() {
      const p = me();
      if (!p) return [];
      const out = [];
      visibleRows('listings').forEach((l) => out.push({
        occurred_at: l.created_at, category: 'listing', reference: l.reference_number,
        detail: l.commodity, status: l.status,
      }));
      visibleRows('messages').forEach((m) => out.push({
        occurred_at: m.created_at, category: 'message_sent', reference: null,
        detail: String(m.body).slice(0, 120), status: m.status,
      }));
      return out.sort((a, b) => cmpVals(b.occurred_at, a.occurred_at));
    },
    purge_orphaned_activity() { requireOperator(); return 0; },
  };

  class Rpc {
    constructor(name, args) { this._name = name; this._args = args || {}; }
    then(resolve, reject) {
      return Promise.resolve().then(() => this._exec()).then(resolve, reject);
    }
    catch(reject) { return this.then(null, reject); }
    _exec() {
      const fn = RPCS[this._name];
      if (!fn) return { data: null, error: err(`Could not find the function public.${this._name}`, 'PGRST202') };
      try {
        return { data: fn(this._args), error: null };
      } catch (e) {
        return { data: null, error: e && e.message ? e : err(String(e)) };
      }
    }
  }

  // ---------------------------------------------------------------- auth ----
  const auth = {
    async getSession() {
      const authId = readSession();
      const user = authId ? authUserFor(authId) : null;
      return { data: { session: user ? { access_token: 'demo', token_type: 'bearer', user } : null }, error: null };
    },
    async getUser() {
      const authId = readSession();
      const user = authId ? authUserFor(authId) : null;
      return user ? { data: { user }, error: null } : { data: { user: null }, error: err('Auth session missing!') };
    },
    async signInWithPassword(credentials) {
      const email = String((credentials && credentials.email) || '').toLowerCase();
      const p = db.profiles.find((x) => x.email.toLowerCase() === email);
      // The demo has members only. The Operator account is data, not a way in.
      if (!p || p.role === 'operator') return { data: { user: null, session: null }, error: err('Invalid login credentials', 'invalid_credentials') };
      setSession(p.user_id);
      const user = authUserFor(p.user_id);
      return { data: { user, session: { access_token: 'demo', token_type: 'bearer', user } }, error: null };
    },
    async signOut() { setSession(null); return { error: null }; },
    async signUp(credentials) {
      const email = String((credentials && credentials.email) || '');
      const meta = (credentials && credentials.options && credentials.options.data) || {};
      if (db.profiles.some((p) => p.email.toLowerCase() === email.toLowerCase())) {
        return { data: { user: null, session: null }, error: err('User already registered', 'user_already_exists') };
      }
      const authId = uuid();
      db.profiles.push({
        id: uuid(), user_id: authId,
        first_name: meta.first_name || '', last_name: meta.last_name || '', company: meta.company || null,
        email, phone: meta.phone || '', country: meta.country || '',
        role: 'participant', status: 'pending', language: meta.language || 'en',
        job_title: null, address_line1: meta.address_line1 || null, address_line2: meta.address_line2 || null,
        city: meta.city || null, postal_code: meta.postal_code || null,
        signing_capacity: meta.signing_capacity || null, welcome_seen_at: null,
        created_at: nowIso(), updated_at: nowIso(),
      });
      setSession(authId);
      const user = authUserFor(authId);
      return { data: { user, session: { access_token: 'demo', token_type: 'bearer', user } }, error: null };
    },
    async updateUser(attributes) {
      const p = me();
      if (!p) return { data: { user: null }, error: err('Auth session missing!') };
      if (attributes && attributes.email) p.email = attributes.email;
      return { data: { user: authUserFor(p.user_id) }, error: null };
    },
    // The demo sends no e-mail. The screen still says what it says; nothing arrives.
    async resetPasswordForEmail() { return { data: {}, error: null }; },
    onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; },
  };

  // The demo buttons on the sign-in page. Signs the tab in as a seeded account
  // and opens that account's own page.
  window.demoEnterAs = function (key) {
    const entry = SEED.enterAs[key];
    if (!entry) return;
    const p = db.profiles.find((x) => x.id === entry.profileId);
    if (!p) return;
    setSession(p.user_id);
    window.location.href = entry.page;
  };

  return {
    auth,
    from: (table) => new Query(table),
    rpc: (name, args) => new Rpc(name, args),
    // A link for the Operator's "Recovery link" button. The demo has no password page, so the link opens the start page; one link per press,
    // none is kept, and the activity log is not written (the real function records it).
    operatorRecoveryFor: (email) => {
      const op = me();
      const target = db.profiles.find((p) => p.email.toLowerCase() === email.toLowerCase() && p.role === 'participant');
      if (!op || !isOperator(op) || !target) return null;
      return `${window.location.origin}/index.html#demo-recovery-${uuid().replace(/-/g, '').slice(0, 24)}`;
    },
    translationsFor: (listingId, lang) => db.listing_translations
      .filter((r) => r.listing_id === listingId && r.target_lang === lang)
      .reduce((out, r) => { out[r.field] = r.translated_text; return out; }, {}),
  };
})();

// The page asks the translate function for a listing's stored translation (js/app.js callTranslateListing). The demo has no such function
// and contacts no host: this answers that one call from the seeded texts, and a 'save' with a bare 200 (nothing is kept). Any other
// address is refused, as if offline.
// (The demo build never copies js/supabase-config.js, which declares the same two names: scripts/build-demo.js, step 2.)
const SUPABASE_URL = 'demo://local';
const SUPABASE_PUBLISHABLE_KEY = 'demo';
(function () {
  const realFetch = window.fetch ? window.fetch.bind(window) : null;
  window.fetch = function (input, init) {
    const url = String((input && input.url) || input || '');
    if (url.split('?')[0] === `${SUPABASE_URL}/functions/v1/translate-listing`) {
      let body = {};
      try { body = JSON.parse((init && init.body) || '{}'); } catch (e) { /* an empty answer */ }
      const answer = body.mode === 'cached'
        ? { target_lang: body.target_lang, translations: myplatform.translationsFor(body.listing_id, body.target_lang) }
        : { saved: 0 };
      return Promise.resolve(new Response(JSON.stringify(answer), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    }
    // The Operator console's two functions (js/operator.js). Answered here, from fixed data, for the signed-in Operator only.
    if (url.split('?')[0] === `${SUPABASE_URL}/functions/v1/operator-translate`) {
      let body = {};
      try { body = JSON.parse((init && init.body) || '{}'); } catch (e) { /* an empty answer */ }
      const text = String(body.text || '').trim();
      const pair = (window.DEMO_SEED.translations || []).find(([en, es]) => en === text || es === text);
      const answer = !pair ? null : (body.target_lang === 'es' ? pair[1] : pair[0]);
      return Promise.resolve(answer
        ? new Response(JSON.stringify({ translated_text: answer }), { status: 200, headers: { 'Content-Type': 'application/json' } })
        : new Response(JSON.stringify({ error: 'unavailable' }), { status: 503, headers: { 'Content-Type': 'application/json' } }));
    }
    if (url.split('?')[0] === `${SUPABASE_URL}/functions/v1/operator-recovery-link`) {
      let body = {};
      try { body = JSON.parse((init && init.body) || '{}'); } catch (e) { /* an empty answer */ }
      const asked = myplatform.operatorRecoveryFor(String(body.email || ''));
      return Promise.resolve(new Response(JSON.stringify(asked ? { link: asked } : { error: 'No member has that address.' }),
        { status: asked ? 200 : 404, headers: { 'Content-Type': 'application/json' } }));
    }
    // sql/090's check: the demo never holds a listing, so there is never anything to check.
    if (url.split('?')[0] === `${SUPABASE_URL}/functions/v1/check-listing`) {
      return Promise.resolve(new Response(JSON.stringify({ error: 'Nothing to check.' }), { status: 404, headers: { 'Content-Type': 'application/json' } }));
    }
    if (url.startsWith('demo://')) return Promise.reject(new TypeError('Failed to fetch'));
    return realFetch ? realFetch(input, init) : Promise.reject(new TypeError('Failed to fetch'));
  };
})();
