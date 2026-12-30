// DEMO SEED - fictional data for the demo build only (scripts/build-demo.js).
//
// Every name, company, address, phone number and e-mail address here is
// invented. E-mail addresses use the example.com domain reserved for
// documentation. Phone numbers are in the UK 07700 900xxx range, which is
// reserved for drama and is not allocated to anyone. Nothing here refers to a
// real company or a real person.
//
// Dates are written relative to the moment the page loads, so the demo never
// looks stale. Every page load starts again from this seed: edits made in the
// demo live in memory only and are gone on reload.
//
// The Operator is always called "the Operator" (owner's rule, 2026-10-29), so
// the Operator account is named that way and nothing else.

(function () {
  'use strict';

  const DAY = 86400000;
  const NOW = Date.now();
  const ago = (days, hours) => new Date(NOW - days * DAY - (hours || 0) * 3600000).toISOString();
  const uid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

  const IDS = {
    memberA: uid(1), memberB: uid(2), operator: uid(3),
    authA: uid(101), authB: uid(102), authOperator: uid(103),
  };

  // ------------------------------------------------------------ accounts ----
  const profiles = [
    {
      id: IDS.memberA, user_id: IDS.authA,
      first_name: 'Alex', last_name: 'Morgan', company: 'Harbour Ridge Trading Ltd',
      email: 'member.a@example.com', phone: '+44 7700 900101', country: 'United Kingdom',
      role: 'participant', status: 'approved', language: 'en',
      job_title: 'Head of Trading', address_line1: '1 Example Quay', address_line2: null,
      city: 'Exampleton', postal_code: 'EX1 1AA', signing_capacity: 'company',
      welcome_seen_at: ago(30), created_at: ago(60), updated_at: ago(2),
    },
    {
      id: IDS.memberB, user_id: IDS.authB,
      first_name: 'Sam', last_name: 'Okafor', company: 'Northvale Commodities (Pty) Ltd',
      email: 'member.b@example.com', phone: '+44 7700 900102', country: 'South Africa',
      role: 'participant', status: 'approved', language: 'en',
      job_title: null, address_line1: '22 Sample Road', address_line2: null,
      city: 'Demoville', postal_code: '0001', signing_capacity: 'individual',
      welcome_seen_at: ago(25), created_at: ago(55), updated_at: ago(4),
    },
    {
      id: IDS.operator, user_id: IDS.authOperator,
      first_name: 'The', last_name: 'Operator', company: null,
      email: 'operator@example.com', phone: '+44 7700 900103', country: 'Netherlands',
      role: 'operator', status: 'approved', language: 'en',
      job_title: null, address_line1: null, address_line2: null,
      city: null, postal_code: null, signing_capacity: null,
      welcome_seen_at: ago(90), created_at: ago(90), updated_at: ago(1),
    },
  ];

  // Who the three demo buttons sign in as.
  const enterAs = {
    // ONE member can be entered (owner, 23 Nov 2026). Member B stays in the seed: their offers are what this member browses.
    member: { profileId: IDS.memberA, page: 'app.html' },
  };
  // Only the Operator demo (window.DEMO_KIND, set by scripts/build-demo.js) has
  // an Operator entry. The member demo has no way in as the Operator.
  if (typeof window !== 'undefined' && window.DEMO_KIND === 'operator') {
    enterAs.operator = { profileId: IDS.operator, page: 'operator.html' };
  }

  // -------------------------------------------------------------- listings --
  // Owner A posts odd numbers, owner B even ones. origin is used for sell
  // listings and destination for buy listings, as the real form does.
  const L = (n, o) => Object.assign({
    id: uid(1000 + n), user_id: n % 2 ? IDS.memberA : IDS.memberB,
    reference_number: null, type: 'sell', commodity: '', quantity: null, unit: 'Metric tons',
    specification: null, incoterm: 'CIF', origin: null, destination: null,
    price_conditions: null, price_unit: 'Metric tons', currency: 'USD', notes: null,
    price_type: 'fixed', price_reference: null, price_direction: null, price_adjust_kind: null, price_adjust: null,
    status: 'available', poster_role: 'principal', principal_kind: 'producer',
    has_mandate: null, mandate_date: null, broker_via: null,
    docs_seen: 'held', docs_showable: 'yes', truth_confirmed: true, truth_confirmed_at: ago(n),
    last_reminder_at: null, created_at: ago(n * 1.5), updated_at: ago(n),
  }, o);

  const listings = [
    L(1, { type: 'sell', commodity: 'Copper Cathodes — Grade A', quantity: 500, origin: 'South Africa',
      specification: 'LME Grade A, minimum 99.99% copper', price_conditions: null, price_type: 'reference', price_reference: 'LME',
      price_direction: 'premium', price_adjust_kind: 'amount', price_adjust: 120 }),
    L(2, { type: 'buy', commodity: 'Copper Cathodes — Grade A', quantity: 300, incoterm: 'CIF', destination: 'Netherlands',
      specification: 'LME Grade A', price_conditions: 'LME cash settlement plus premium', poster_role: 'broker',
      principal_kind: null, has_mandate: true, mandate_date: '2026-09-01', broker_via: 'Mandate from the buyer' }),
    L(3, { type: 'sell', commodity: 'Zinc Concentrate', quantity: 5000, incoterm: 'FOB', origin: 'Peru',
      specification: 'Zn 50% minimum, bulk', price_conditions: 'Fixed price per ton',
      poster_role: 'mandated', principal_kind: null, has_mandate: true, mandate_date: '2026-10-02',
      docs_seen: 'source_says', docs_showable: 'no' }),
    L(4, { type: 'buy', commodity: 'Zinc Concentrate', quantity: 2000, incoterm: 'CFR', destination: 'China',
      specification: 'Zn 48% minimum', price_conditions: 'Fixed price per ton',
      poster_role: 'principal', principal_kind: 'trader', docs_seen: 'no', docs_showable: 'no' }),
    L(5, { type: 'sell', commodity: 'Urea', quantity: 1000, incoterm: 'FOB', origin: 'Nigeria',
      specification: 'Granular, 46% nitrogen, bulk', price_conditions: 'Netback basis',
      status: 'negotiation' }),
    L(6, { type: 'sell', commodity: 'EN590 Diesel', quantity: 3000, incoterm: 'CIF', origin: 'Greece',
      specification: 'EN590, sulphur maximum 10 ppm', price_conditions: null, price_type: 'reference', price_reference: 'Platts',
      price_direction: 'premium', price_adjust_kind: 'amount', price_adjust: 15,
      poster_role: 'broker', principal_kind: null, has_mandate: false, broker_via: 'Introduced by a shipping agent',
      docs_seen: 'yes', docs_showable: 'no' }),
    L(7, { type: 'buy', commodity: 'LNG', quantity: 40000, incoterm: 'DAP', destination: 'Italy',
      specification: 'Pipeline-quality LNG', price_conditions: 'Index-linked', poster_role: 'principal',
      principal_kind: 'trader', docs_seen: 'no' }),
    L(8, { type: 'sell', commodity: 'Aluminum Ingots — A7', quantity: 250, incoterm: 'CIF', origin: 'Oman',
      specification: 'A7E, 99.7% aluminium', price_conditions: 'LME cash settlement plus premium',
      // A principal's older yes (from before the 23 Nov question by role) is not a claim: this listing reads "No supporting
      // documentation stated", as a real older listing does.
      docs_seen: 'yes' }),
    L(9, { type: 'sell', commodity: 'Thermal Coal', quantity: 20000, incoterm: 'FOB', origin: 'Colombia',
      specification: '6000 kcal/kg NAR, sulphur maximum 0.6%', price_conditions: 'Fixed price per ton',
      status: 'closed', poster_role: 'principal', principal_kind: 'producer' }),
    L(10, { type: 'buy', commodity: 'Gold — Bullion', quantity: 100, unit: 'Kilograms', incoterm: 'CFR', destination: 'Switzerland',
      specification: 'Bars, 99.5% minimum', price_type: 'reference', price_reference: 'LBMA (gold)', price_direction: 'discount',
      price_adjust_kind: 'percent', price_adjust: 1, price_unit: null, currency: null, poster_role: 'principal',
      principal_kind: 'trader', docs_seen: 'not_held', docs_showable: 'no' }),
    L(11, { type: 'sell', commodity: 'Manganese Ore', quantity: 2000, incoterm: 'CIF', origin: 'Brazil',
      specification: 'Mn 44% minimum, lump', price_conditions: 'Fixed price per ton',
      poster_role: 'broker', principal_kind: null, has_mandate: true,
      mandate_date: '2026-10-20', broker_via: 'Mandate from the producer', docs_seen: 'source_says' }),
    L(12, { type: 'sell', commodity: 'Iron Ore — Fines', quantity: 50000, incoterm: 'CFR', origin: 'Australia',
      specification: '62% Fe fines', price_conditions: 'Index-linked', price_unit: 'Dry Metric Ton Units (DMTU)',
      poster_role: 'principal', principal_kind: 'producer' }),
  ];

  const REF_PREFIX = { sell: 'SELL', buy: 'BUY' };
  const counters = { 'SELL-26': 0, 'BUY-26': 0 };
  listings.forEach((l) => {
    const key = REF_PREFIX[l.type] + '-26';
    counters[key] += 1;
    l.reference_number = `${key}-${String(counters[key]).padStart(3, '0')}`;
  });
  const reference_counters = Object.entries(counters).map(([key, last_value]) => ({ key, last_value }));

  // Which document types each listing has ticked. Anything not listed is unticked.
  const checklistTicks = {
    1: ['Certificate of Analysis (COA)', 'Certificate of Origin', 'Warehouse Receipt, where applicable'],
    3: ['Certificate of Origin', 'Packing List, where applicable'],
    6: ['Certificate of Analysis (COA)', 'Bill of Lading / Shipping Documentation, where applicable'],
    9: ['Certificate of Analysis (COA)', 'Certificate of Origin', 'Packing List, where applicable'],
  };
  const document_checklist = [];
  listings.forEach((l, i) => {
    const n = i + 1;
    const ticked = checklistTicks[n] || [];
    ['Certificate of Analysis (COA)', 'Certificate of Origin', 'Packing List, where applicable'].forEach((doc, j) => {
      document_checklist.push({
        id: uid(2000 + n * 10 + j), listing_id: l.id, doc_type: doc,
        indicated: ticked.indexOf(doc) !== -1, updated_at: l.updated_at,
      });
    });
  });

  // ------------------------------------------------------ mailbox and deals --
  const messages = [
    { id: uid(3001), sender_id: IDS.memberA, listing_id: listings[1].id, in_reply_to: null, subject: null,
      body: 'Our buyer would like to know whether the CIF Rotterdam quote for the copper cathodes is still open, and what the earliest loading window is.',
      status: 'pending_review', created_at: ago(1, 4), reviewed_at: null },
    { id: uid(3002), sender_id: IDS.memberB, listing_id: listings[2].id, in_reply_to: null, subject: null,
      body: 'Can you confirm the zinc content for the zinc concentrate? The buyer will ask for the certificate before he comes to the table.',
      status: 'pending_review', created_at: ago(0, 9), reviewed_at: null },
    // A message that holds contact details (a phone number and an e-mail address), so the Operator demo can show it in red, refuse to
    // forward it and offer "Ask member to rewrite". Made-up details on example domains.
    { id: uid(3006), sender_id: IDS.memberB, listing_id: listings[0].id, in_reply_to: null, subject: null,
      body: 'Please call me on +27 82 555 0100 or write to sam.okafor@example.com about the copper.',
      status: 'pending_review', created_at: ago(0, 3), reviewed_at: null },
    { id: uid(3003), sender_id: IDS.memberA, listing_id: listings[0].id, in_reply_to: null, subject: null,
      body: 'Happy to share the assay report for the copper cathodes once a buyer is named. Please pass that on.',
      status: 'forwarded', created_at: ago(3), reviewed_at: ago(2) },
    // Two messages from the other demo member, forwarded to Alex through the Operator (owner decision 62): the older one is read, the newer
    // one is not, so the Mailbox shows both looks.
    { id: uid(3004), sender_id: IDS.memberB, listing_id: listings[0].id, in_reply_to: null, subject: null,
      body: 'Thank you for the quick answer. Could you confirm that the copper cathodes can be loaded in one lot of 500 metric tons?',
      status: 'forwarded', created_at: ago(2, 6), reviewed_at: ago(2, 5) },
    { id: uid(3005), sender_id: IDS.memberB, listing_id: listings[0].id, in_reply_to: null, subject: null,
      body: 'The assay report is enough for our side. Our buyer would like to know the earliest loading window.',
      status: 'forwarded', created_at: ago(0, 7), reviewed_at: ago(0, 6) },
  ];
  const message_forward_log = [
    { id: uid(3101), message_id: uid(3003), operator_id: IDS.operator, to_user_id: IDS.memberB, sent_at: ago(2) },
    { id: uid(3102), message_id: uid(3004), operator_id: IDS.operator, to_user_id: IDS.memberA, sent_at: ago(2, 5) },
    { id: uid(3103), message_id: uid(3005), operator_id: IDS.operator, to_user_id: IDS.memberA, sent_at: ago(0, 6) },
  ];
  // The older received message was opened; the newer one was not.
  const message_reads = [{ id: uid(3201), user_id: IDS.memberA, message_id: uid(3004), read_at: ago(2, 4) }];

  const deals = [
    { id: uid(4001), listing_id: listings[0].id, listing_ref: listings[0].reference_number,
      owner_id: IDS.memberA, counterparty_id: IDS.memberB, stage: 'agreed',
      opened_at: ago(6), agreed_at: ago(2), introduced_at: null, closed_at: null,
      docs_match: 'matched', docs_genuine: 'genuine', offer_real: 'real', deal_result: 'open', commission_signed_on: null,
      note: 'Assay report received and matched. Waiting for both parties to confirm the loading window.',
      updated_at: ago(2) },
    { id: uid(4002), listing_id: listings[8].id, listing_ref: listings[8].reference_number,
      owner_id: IDS.memberB, counterparty_id: IDS.memberA, stage: 'closed',
      opened_at: ago(40), agreed_at: ago(33), introduced_at: ago(31), closed_at: ago(12),
      docs_match: 'matched', docs_genuine: 'genuine', offer_real: 'real', deal_result: 'closed',
      commission_signed_on: ago(33).slice(0, 10), note: null, updated_at: ago(12) },
  ];
  const deal_history = [
    { id: uid(4101), deal_id: uid(4001), field: 'stage', old_value: 'negotiating', new_value: 'agreed',
      changed_at: ago(2), changed_by: IDS.operator },
    { id: uid(4102), deal_id: uid(4001), field: 'docs_match', old_value: null, new_value: 'matched',
      changed_at: ago(3), changed_by: IDS.operator },
    { id: uid(4103), deal_id: uid(4002), field: 'deal_result', old_value: 'open', new_value: 'closed',
      changed_at: ago(12), changed_by: IDS.operator },
  ];

  const matches = [
    { id: uid(5001), listing_a_id: listings[0].id, listing_b_id: listings[1].id, score: 'high',
      status: 'new', created_at: ago(4), reviewed_at: null },
    { id: uid(5002), listing_a_id: listings[2].id, listing_b_id: listings[3].id, score: 'medium',
      status: 'new', created_at: ago(5), reviewed_at: null },
  ];

  const invitations = [
    { id: uid(7001), token: 'DEMO-INVITE-0001', email: 'new.member@example.com', created_by: IDS.operator,
      created_at: ago(1), expires_at: new Date(NOW + 4 * DAY).toISOString(), used_at: null, used_by: null },
  ];

  // Two open recommendations (sql/054), so the Operator demo's Invitations tab has something to Invite or Decline. Made-up people.
  const candidate_recommendations = [
    { id: uid(7101), referrer_id: IDS.memberA, candidate_name: 'Jordan Ellis', candidate_company: 'Ellis Metals Trading Ltd',
      candidate_email: 'jordan.ellis@example.com', how_known: 'We have shipped copper together for six years.',
      commodities: 'Copper cathodes, copper concentrate', agreed_contact: true, own_experience: 'Three closed lots of 500 t, paid on time.',
      status: 'open', invitation_id: null, created_at: ago(3), decided_at: null, decided_by: null },
    { id: uid(7102), referrer_id: IDS.memberB, candidate_name: 'Priya Nair', candidate_company: 'Nair Energy Supply',
      candidate_email: 'priya.nair@example.com', how_known: 'Met at a trade fair in Dubai, then two small deals.',
      commodities: 'EN590 diesel, jet fuel', agreed_contact: true, own_experience: 'Two deals of 3,000 t, no problems.',
      status: 'open', invitation_id: null, created_at: ago(1), decided_at: null, decided_by: null },
  ];

  // The four kinds a member's Notifications page shows (js/app.js MEMBER_NOTIFICATION_TYPES), worded as the database writes them
  // (sql/002). Mail is never in this list.
  const notifications = [
    { id: uid(8001), user_id: IDS.memberA, type: 'listing_reminder', is_read: false, created_at: ago(2),
      message: 'Your listing ' + listings[0].reference_number + ' is over 30 days old \u2014 please confirm it is still valid or remove it.', related_id: listings[0].id },
    { id: uid(8002), user_id: IDS.memberA, type: 'listing_status_changed', is_read: true, created_at: ago(5),
      message: 'Status of ' + listings[8].reference_number + ' changed to closed.', related_id: listings[8].id },
    // A new listing that matches the member's alert "EN590 Diesel · Sell Offer" (decision 47): the facts, not the words, are
    // stored; the page composes the two lines in the reader's language.
    { id: uid(8004), user_id: IDS.memberA, type: 'saved_search_match', is_read: false, created_at: ago(1),
      message: 'New listing matches your alert "EN590 Diesel · Sell Offer"\n' + listings[5].reference_number + ' \u00b7 ' + listings[5].commodity + ' \u00b7 3000 Metric tons \u00b7 CIF',
      related_id: listings[5].id,
      payload: { search: { commodity: 'EN590 Diesel', listing_type: 'sell', region: null, listing_status: null },
                 listing: { reference_number: listings[5].reference_number, commodity: listings[5].commodity, quantity: 3000, unit: 'Metric tons', incoterm: 'CIF' } } },
    { id: uid(8003), user_id: IDS.memberA, type: 'registration_approved', is_read: true, created_at: ago(30),
      message: 'Your registration has been approved. You can now sign in.', related_id: IDS.memberA },
  ];

  const saved_searches = [
    { id: uid(9001), user_id: IDS.memberA, commodity: 'Copper Cathodes — Grade A', listing_type: 'sell', email: true,
      region: null, listing_status: null, created_at: ago(7) },
    { id: uid(9002), user_id: IDS.memberA, commodity: 'EN590 Diesel', listing_type: 'sell', email: false,
      region: null, listing_status: null, created_at: ago(6) },
    // A search that keeps a side and an incoterm (decision 50): offers of aluminium, CIF.
    // (tests/demo/demo.spec.js expects "1 matching": SELL-26-005 is the only CIF aluminium offer in this seed.)
    { id: uid(9003), user_id: IDS.memberA, commodity: 'Aluminum Ingots \u2014 A7', listing_type: 'sell', incoterm: 'CIF', email: true,
      region: null, listing_status: null, created_at: ago(5) },
  ];

  const activity_log = [
    { id: uid(9101), user_id: IDS.memberA, action: 'login', details: null, created_at: ago(0, 2) },
    { id: uid(9102), user_id: IDS.memberB, action: 'login', details: null, created_at: ago(0, 6) },
    { id: uid(9103), user_id: IDS.operator, action: 'match_reviewed', details: { match_id: uid(5001) }, created_at: ago(4) },
    { id: uid(9104), user_id: IDS.memberA, action: 'listing_created', details: { reference: listings[0].reference_number }, created_at: ago(9) },
  ];

  const commodityNames = [
    'Aluminum Ingots — A7', 'Aluminum Ingots — A8', 'Antimony — Concentrate', 'Antimony — Ingots', 'Chrome Concentrate', 'Chrome Ore', 'Copper Cathodes — Grade A',
    'Copper Concentrate', 'Crude Oil', 'EN590 Diesel', 'Ferrochrome — High Carbon', 'Ferrochrome — Low Carbon', 'HMS 1&2 (80:20)',
    'Gold — Bullion', 'Gold — Doré', 'Hot Briquetted Iron (HBI)', 'Iron Ore — Concentrate', 'Iron Ore — Fines', 'Iron Ore — Lump', 'Iron Ore — Pellets', 'Jet A-1', 'Lead Concentrate', 'Lead Ingots', 'LNG',
    'Manganese Concentrate', 'Manganese Ore', 'Palladium', 'Petroleum Coke — Calcined', 'Petroleum Coke — Fuel Grade', 'Platinum', 'Silver — Bullion', 'Silver — Doré', 'Steel Billets',
    'Thermal Coal', 'Urea', 'Zinc Concentrate', 'Zinc Ingots',
  ];
  const commodities = commodityNames.map((name, i) => ({
    id: uid(10000 + i), name, sort_order: i + 1, created_by: IDS.operator, created_at: ago(90),
  }));

  // The Terms the members have already signed. The text itself lives in
  // js/i18n.js; these rows only tell the page which version is current.
  const terms_versions = [
    { version: '3.5', language: 'en', text: 'Demo copy. The Terms text is in js/i18n.js.', sha256: 'demo',
      published_at: ago(60) },
    { version: '3.5', language: 'es', text: 'Copia de demostración. El texto de las condiciones está en js/i18n.js.',
      sha256: 'demo', published_at: ago(60) },
  ];

  // The stored Spanish texts a Spanish reader is shown (and can switch back from with "Show original"): the read-only 'cached' answer of
  // the translate function, which the real site gets from its database. Only a few listings carry one; every other listing shows its
  // own text. Decided by the Supervisor, 2 Dec 2026 (docs/LANGUAGE-TO-REVIEW.md).
  const byRef = (ref) => listings.find((l) => l.reference_number === ref).id;
  const listing_translations = [
    ['BUY-26-001', 'specification', 'Grado A de la LME'],
    ['BUY-26-001', 'price_conditions', 'Liquidación al contado LME más prima'],
    ['BUY-26-002', 'specification', 'Zn 48 % como mínimo'],
    ['BUY-26-002', 'price_conditions', 'Precio fijo por tonelada'],
    ['SELL-26-004', 'specification', 'EN590, azufre máximo 10 ppm'],
    ['SELL-26-005', 'specification', 'A7E, aluminio al 99,7 %'],
    ['SELL-26-005', 'price_conditions', 'Liquidación al contado LME más prima'],
  ].map(([ref, field, translated_text], i) => ({ id: uid(9300 + i), listing_id: byRef(ref), field, target_lang: 'es', translated_text }));

  // What the Operator console's Translate control shows in the demo: a fixed English / Spanish pair for every free text in this seed
  // (the demo has no translation service and contacts nobody). Text that is not on this list gets the console's "not available" line.
  const translations = [
    ['Our buyer would like to know whether the CIF Rotterdam quote for the copper cathodes is still open, and what the earliest loading window is.',
     'Nuestro comprador quiere saber si la oferta CIF Rotterdam de los c\u00e1todos de cobre sigue abierta y cu\u00e1l es la primera ventana de carga.'],
    ['Can you confirm the zinc content for the zinc concentrate? The buyer will ask for the certificate before he comes to the table.',
     '\u00bfPueden confirmar el contenido de zinc del concentrado de zinc? El comprador pedir\u00e1 el certificado antes de sentarse a negociar.'],
    ['Happy to share the assay report for the copper cathodes once a buyer is named. Please pass that on.',
     'Con gusto compartiremos el informe de ensayo de los c\u00e1todos de cobre cuando se nombre a un comprador. Por favor, transmitan esto.'],
    ['Thank you for the quick answer. Could you confirm that the copper cathodes can be loaded in one lot of 500 metric tons?',
     'Gracias por la r\u00e1pida respuesta. \u00bfPueden confirmar que los c\u00e1todos de cobre se pueden cargar en un solo lote de 500 toneladas m\u00e9tricas?'],
    ['The assay report is enough for our side. Our buyer would like to know the earliest loading window.',
     'El informe de ensayo es suficiente por nuestra parte. Nuestro comprador quiere saber la primera ventana de carga.'],
    ['LME Grade A, minimum 99.99% copper', 'LME grado A, cobre al 99,99 % como m\u00ednimo'],
    ['LME Grade A', 'LME grado A'],
    ['LME cash settlement plus premium', 'Liquidaci\u00f3n al contado LME m\u00e1s prima'],
    ['Zn 50% minimum, bulk', 'Zn 50 % como m\u00ednimo, a granel'],
    ['Fixed price per ton', 'Precio fijo por tonelada'],
    ['Zn 48% minimum', 'Zn 48 % como m\u00ednimo'],
    ['Granular, 46% nitrogen, bulk', 'Granulado, 46 % de nitr\u00f3geno, a granel'],
    ['Netback basis', 'Base netback'],
    ['EN590, sulphur maximum 10 ppm', 'EN590, azufre m\u00e1ximo 10 ppm'],
    ['Pipeline-quality LNG', 'GNL de calidad para gasoducto'],
    ['Index-linked', 'Ligado a un \u00edndice'],
    ['A7E, 99.7% aluminium', 'A7E, aluminio al 99,7 %'],
    ['6000 kcal/kg NAR, sulphur maximum 0.6%', '6000 kcal/kg NAR, azufre m\u00e1ximo 0,6 %'],
    ['Bars, 99.5% minimum', 'Barras, 99,5 % como m\u00ednimo'],
    ['Mn 44% minimum, lump', 'Mn 44 % como m\u00ednimo, en terrones'],
    ['62% Fe fines', 'Finos con 62 % de Fe'],
  ];

  window.DEMO_SEED = {
    IDS,
    enterAs,
    translations,
    tables: {
      profiles, listings, document_checklist, messages, message_forward_log, message_reads, kept_messages: [], closed_files: [], account_closure_requests: [],
      activity_log, matches, notifications, invitations, candidate_recommendations, commodities, reference_counters,
      saved_searches, deals, deal_history, terms_versions, email_outbox: [], listing_translations,
    },
  };
})();
