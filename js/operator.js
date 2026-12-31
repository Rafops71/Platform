// MyPlatform — operator dashboard logic.

let CURRENT_PROFILE = null;
let ALL_PROFILES_BY_ID = {}; // cache for owner-name lookups
let FORWARD_TARGET = null;   // { messageId, listingId, toUserId, refLabel, originalBody }
const FORWARD_BODIES = new Map(); // message id -> the body as it was written
let REPLY_TARGET = null;     // { originalMessage }
// Set when the Listings screen was opened from the Overview's stale tile, so
// the table shows the same rows the count promised. Any Search or Clear on the
// screen itself drops it — the operator's own filtering wins over the tile's.
let LISTINGS_STALE_ONLY = false;

// loadListings() awaits twice before it writes, so two calls can be in flight
// at once and the LAST to finish wins - which may be the FIRST one started.
// That is not hypothetical: arriving from the stale tile and then pressing
// Search starts exactly that pair, and the operator was left looking at the
// stale-filtered rows with the note already hidden, as though the search had
// returned almost nothing. The guard is renderToken() in js/utils.js, used by
// every loader on both dashboards and enforced by
// scripts/check-render-guards.js.

// STALE_LISTING_DAYS / staleListingCutoff() live in utils.js, shared with the
// participant dashboard: the listings this screen counts as stale are exactly
// the ones their owners are being asked to renew.

document.addEventListener('DOMContentLoaded', async () => {
  CURRENT_PROFILE = await requireAuth('operator');
  if (!CURRENT_PROFILE) return;

  document.getElementById('user-name').textContent = personName(CURRENT_PROFILE);
  document.getElementById('logout-link').addEventListener('click', (e) => { e.preventDefault(); logout(); });

  wireTabs();
  wireOverview();
  wireAnalytics();
  wireActivityLog();
  wireInvitations();
  document.getElementById('listing-checks-body').addEventListener('click', (e) => {
    const b = e.target.closest('[data-check-decide]');
    if (!b) return;
    const approve = b.dataset.checkDecide === 'approve';
    // Refuse asks first (owner, 9 Dec 2026, option B); Approve stays one tap. Answering No changes nothing.
    if (!approve && !confirm('Refuse this listing?')) return;
    decideListingCheck(b.dataset.checkId, approve, b.dataset.checkHash);
  });
  wireCommodities();
  wireForwardModal();
  wireReplyModal();
  populateStatusFilter();

  // The overview is the landing screen, and its approvals count is the same
  // query the Approvals tab runs, so the tab's dot is set from here too.
  await loadOverview();
});

function wireTabs() {
  document.querySelectorAll('nav.tabs button').forEach(btn => {
    btn.addEventListener('click', () => showScreen(btn.dataset.screen));
  });
}

function showScreen(name) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.querySelectorAll('nav.tabs button').forEach(b => b.classList.remove('active'));
  document.getElementById(`screen-${name}`).classList.add('active');
  document.querySelector(`nav.tabs button[data-screen="${name}"]`).classList.add('active');

  if (name === 'overview') loadOverview();
  if (name === 'approvals') loadApprovals();
  if (name === 'listings') { populateCommodityFilter(); loadListings(); loadListingChecks(); }
  if (name === 'invitations') { hideInviteFromRecommendation(); loadRecommendations(); loadInvitations(); }
  if (name === 'users') loadUsers();
  if (name === 'commodities') loadCommodities();
  if (name === 'mailbox') loadOperatorMailbox();
  if (name === 'matches') loadMatches();
  if (name === 'deals') loadDeals();
  if (name === 'scorecard') loadScorecard();
  if (name === 'analytics') loadAnalytics();
  if (name === 'activity') loadActivityLog();
}

// See the note on logActivity() in js/auth.js: sql/030 made record_activity()
// the only way in, and it takes the actor from the session rather than from
// here. An action this console starts logging must be added to the list in
// that migration, or the call is refused and the line is silently lost.
/** The activity log's details, one plain line per field, instead of raw JSON.
 *  Text is shown as written; ids and other values are shown as they are. */
function detailLinesHtml(details) {
  if (typeof details !== 'object' || Array.isArray(details)) return escapeHtml(String(details));
  return Object.entries(details).map(([key, value]) => {
    const label = key.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
    const shown = typeof value === 'string' ? value : JSON.stringify(value);
    return `<div>${escapeHtml(label)}: ${escapeHtml(shown)}</div>`;
  }).join('');
}

async function logOpActivity(action, details = null) {
  try { await myplatform.rpc('record_activity', { p_action: action, p_details: details }); }
  catch (e) { console.warn('activity log failed (non-fatal):', e); }
}

// --------------------------------------------------------- ANALYTICS ----
//
// Counts over time, straight from operator_analytics() (sql/015). The function
// does the bucketing, including the empty periods, so this is a table renderer
// and nothing else - no arithmetic here that the database has not already done,
// because two places computing the same numbers is two numbers.

const ANALYTICS_COLUMNS = [
  'registrations', 'listings', 'messages_reviewed', 'introductions', 'matches_reviewed',
];

// Both selects fire `change`, so changing the bucket and then the period puts
// two requests in flight at once, and whichever ANSWER arrives last paints the
// table - not whichever was asked for last. renderToken() in js/utils.js is
// the guard; CI run 50 is what it was added for.

function wireAnalytics() {
  document.getElementById('analytics-bucket').addEventListener('change', loadAnalytics);
  document.getElementById('analytics-periods').addEventListener('change', loadAnalytics);
}

/** How a period is labelled depends on how long it is: a week and a day are a
 *  date, a month is a month. */
function analyticsPeriodLabel(isoDate, bucket) {
  const date = new Date(isoDate + 'T00:00:00');
  if (bucket === 'month') {
    return date.toLocaleDateString(undefined, { year: 'numeric', month: 'long' });
  }
  return formatDate(isoDate);
}

const DEAL_ANALYTICS_COLUMNS = ['opened', 'agreed', 'introduced', 'closed_done', 'fell_through'];

async function loadDealAnalytics(bucket, periods) {
  const fresh = renderToken('op:loadDealAnalytics');
  const table = document.getElementById('deal-analytics-table');
  const tbody = table.querySelector('tbody');
  const tfoot = table.querySelector('tfoot');
  tbody.innerHTML = '<tr><td colspan="6" class="empty-state">Loading…</td></tr>';
  tfoot.innerHTML = '';
  const { data, error } = await myplatform.rpc('deal_analytics', { p_bucket: bucket, p_periods: periods });
  if (!fresh()) return;
  if (error) { tbody.innerHTML = `<tr><td colspan="6" class="empty-state">${escapeHtml(errorMessage(error))}</td></tr>`; return; }
  const totals = Object.fromEntries(DEAL_ANALYTICS_COLUMNS.map(c => [c, 0]));
  tbody.innerHTML = (data || []).map(row => {
    DEAL_ANALYTICS_COLUMNS.forEach(c => { totals[c] += Number(row[c]); });
    const busy = DEAL_ANALYTICS_COLUMNS.some(c => Number(row[c]) > 0);
    return `<tr class="${busy ? '' : 'row-quiet'}"><td data-label="Period">${escapeHtml(analyticsPeriodLabel(row.period_start, bucket))}</td>
      ${DEAL_ANALYTICS_COLUMNS.map(c => `<td data-label="${c}">${Number(row[c])}</td>`).join('')}</tr>`;
  }).join('') || '<tr><td colspan="6" class="empty-state">No deal files yet.</td></tr>';
  tfoot.innerHTML = `<tr><th>Total</th>${DEAL_ANALYTICS_COLUMNS.map(c => `<th data-deal-total="${c}">${totals[c]}</th>`).join('')}</tr>`;
}

async function loadAnalytics() {
  const fresh = renderToken('op:loadAnalytics');
  const tbody = document.querySelector('#analytics-table tbody');
  const tfoot = document.querySelector('#analytics-table tfoot');
  tbody.innerHTML = '<tr><td colspan="6" class="empty-state">Loading…</td></tr>';
  tfoot.innerHTML = '';

  // Read both controls once, up front, so the rows rendered below and the
  // labels put on them come from the same request rather than from whatever
  // the selects happen to hold by the time the answer arrives.
  const bucket = document.getElementById('analytics-bucket').value;
  const periods = Number(document.getElementById('analytics-periods').value);

  loadDealAnalytics(bucket, periods);
  const { data, error } = await myplatform.rpc('operator_analytics', {
    p_bucket: bucket, p_periods: periods,
  });
  if (!fresh()) return;
  if (error) {
    tbody.innerHTML = `<tr><td colspan="6" class="empty-state">${escapeHtml(errorMessage(error))}</td></tr>`;
    return;
  }
  if (!data.length) {
    tbody.innerHTML = '<tr><td colspan="6" class="empty-state">No activity yet.</td></tr>';
    return;
  }

  tbody.innerHTML = '';
  const totals = Object.fromEntries(ANALYTICS_COLUMNS.map(c => [c, 0]));

  data.forEach(row => {
    ANALYTICS_COLUMNS.forEach(c => { totals[c] += Number(row[c]); });
    const busy = ANALYTICS_COLUMNS.some(c => Number(row[c]) > 0);
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td data-label="Period">${escapeHtml(analyticsPeriodLabel(row.period_start, bucket))}</td>
      ${ANALYTICS_COLUMNS.map(c => `<td data-label="${c}">${Number(row[c])}</td>`).join('')}
    `;
    // A period where nothing happened is information, not noise - but it should
    // not compete with the periods where something did.
    if (!busy) tr.classList.add('row-quiet');
    tbody.appendChild(tr);
  });

  tfoot.innerHTML = `
    <tr>
      <th>Total</th>
      ${ANALYTICS_COLUMNS.map(c => `<th>${totals[c]}</th>`).join('')}
    </tr>
  `;
}

// ---------------------------------------------------------- OVERVIEW ----
// Five counts of work waiting, each linked to the screen where that work is
// done. Read-only throughout: every query is head-only with an exact count, so
// no rows cross the wire, and RLS decides what is counted exactly as it decides
// what the corresponding tab would show. Nothing here needs a permission the
// operator did not already have.

/** The five counts, in tile order. `where` receives the table query and
 *  narrows it to the rows that represent outstanding work; `rpc` names a
 *  function that returns the count instead. */
const OVERVIEW_TILES = [
  { id: 'approvals',    screen: 'approvals',    table: 'profiles',
    where: (q) => q.eq('status', 'pending') },
  { id: 'messages',     screen: 'mailbox',      rpc: 'operator_messages_waiting' },
  { id: 'matches',      screen: 'matches',      table: 'matches',
    where: (q) => q.eq('status', 'new') },
  { id: 'stale',        screen: 'listings',     table: 'listings',
    where: (q) => q.eq('status', 'available').lt('updated_at', staleListingCutoff()) },
];

function wireOverview() {
  document.getElementById('overview-refresh-btn').addEventListener('click', loadOverview);

  document.querySelectorAll('.stat-tile').forEach(tile => {
    tile.addEventListener('click', () => {
      // The stale tile is the one whose screen cannot show its own rows
      // unaided - "not updated in 30 days" is not one of the filters on the
      // Listings screen - so the flag is set before the screen loads.
      LISTINGS_STALE_ONLY = tile.dataset.goto === 'listings';
      showScreen(tile.dataset.goto);
    });
  });

  document.getElementById('listing-stale-clear').addEventListener('click', (e) => {
    e.preventDefault();
    LISTINGS_STALE_ONLY = false;
    loadListings();
  });
}

async function loadOverview() {
  refreshListingsDot();
  const fresh = renderToken('op:loadOverview');
  const results = await Promise.all(OVERVIEW_TILES.map(async (tile) => {
    if (tile.rpc) {
      const { data, error } = await myplatform.rpc(tile.rpc);
      return { tile, count: data, error };
    }
    const { count, error } = await tile.where(
      myplatform.from(tile.table).select('id', { count: 'exact', head: true })
    );
    return { tile, count, error };
  }));
  if (!fresh()) return;

  for (const { tile, count, error } of results) {
    const el = document.getElementById(`stat-${tile.id}-value`);
    const box = document.getElementById(`stat-${tile.id}`);
    // A failed count must not read as zero work waiting. Show that it is
    // unknown instead, and leave the tile clickable so the screen itself can
    // report whatever went wrong.
    el.textContent = error ? '—' : String(count);
    box.classList.toggle('stat-zero', !error && count === 0);
    box.title = error ? errorMessage(error) : '';
  }

  document.getElementById('overview-updated').textContent =
    `Updated ${formatDateTime(new Date().toISOString())}`;

  // The Approvals tab dot means the same thing as the first tile, so it is set
  // here rather than only when that tab is opened.
  const approvals = results.find(r => r.tile.id === 'approvals');
  document.getElementById('approvals-dot')
    .classList.toggle('hidden', !!approvals.error || approvals.count === 0);
}

// --------------------------------------------------------- APPROVALS ----
async function loadApprovals() {
  const fresh = renderToken('op:loadApprovals');
  const container = document.getElementById('approvals-list');
  container.innerHTML = '<p class="empty-state">Loading…</p>';

  const { data, error } = await myplatform.from('profiles').select('*').eq('status', 'pending').order('created_at');
  if (!fresh()) return;
  if (error) { container.innerHTML = `<p class="empty-state">${escapeHtml(errorMessage(error))}</p>`; return; }

  document.getElementById('approvals-dot').classList.toggle('hidden', data.length === 0);

  if (!data.length) { container.innerHTML = '<p class="empty-state">No pending approvals.</p>'; return; }

  container.innerHTML = '';
  data.forEach(p => {
    const row = document.createElement('div');
    row.className = 'list-row';
    row.innerHTML = `
      <div class="list-row-top">
        <span class="list-row-title">${escapeHtml(personName(p))}</span>
        <span class="badge badge-amber">Pending</span>
      </div>
      <div class="list-row-meta">${escapeHtml(p.email)} · ${escapeHtml(p.company || 'No company')} · ${escapeHtml(p.country)} · ${escapeHtml(p.phone)}</div>
      ${memberFactsLine(p)}
      <div class="list-row-meta">Registered ${formatDateTime(p.created_at)}</div>
      <div class="row" style="margin-top:4px;">
        <button class="btn btn-primary btn-small" data-approve="${p.id}">Approve</button>
        <button class="btn btn-danger btn-small" data-reject="${p.id}">Reject</button>
      </div>
    `;
    container.appendChild(row);
  });

  container.querySelectorAll('[data-approve]').forEach(b =>
    b.addEventListener('click', () => setUserStatus(b.dataset.approve, 'approved')));
  container.querySelectorAll('[data-reject]').forEach(b =>
    b.addEventListener('click', () => setUserStatus(b.dataset.reject, 'rejected')));
}

async function setUserStatus(profileId, status) {
  const { error } = await myplatform.from('profiles').update({ status }).eq('id', profileId);
  if (error) { showError(errorMessage(error)); return; }
  // The audit entry and the "approved" notification are written by database
  // triggers (trg_log_profile_change / trg_notify_profile_approved), so they
  // cannot be lost if this browser drops the follow-up request.
  showSuccess(`User ${status}.`);
  loadApprovals();
  loadUsers();
}

// ----------------------------------------------------------- LISTINGS ----
function populateStatusFilter() {
  const select = document.getElementById('listing-filter-status');
  ['available', 'negotiation', 'closed', 'archived'].forEach(s => {
    const opt = document.createElement('option');
    opt.value = s; opt.textContent = statusLabel(s);
    select.appendChild(opt);
  });

  populateSelect('listing-filter-region', COUNTRIES);
  const incotermSelect = document.getElementById('listing-filter-incoterm');
  INCOTERMS.forEach(i => {
    const opt = document.createElement('option');
    opt.value = i; opt.textContent = i;
    incotermSelect.appendChild(opt);
  });

  document.getElementById('listing-search-btn').addEventListener('click', () => {
    LISTINGS_STALE_ONLY = false;
    loadListings();
  });
  document.getElementById('listing-clear-btn').addEventListener('click', () => {
    LISTINGS_STALE_ONLY = false;
    ['listing-filter-type','listing-filter-status','listing-filter-commodity',
     'listing-filter-incoterm','listing-filter-region','listing-filter-qty-min',
     'listing-filter-qty-max','listing-filter-date-from','listing-filter-date-to',
     'listing-filter-role'].forEach(id => { document.getElementById(id).value = ''; });
    loadListings();
  });
}

/** The poster's statements in full, for the Operators' eyes only (Browse
 *  shows members the role and the documents line, never the mandate or the
 *  chain - sql/033). Listings from before 033 say so rather than guess. */
const POSTER_ROLE_LABELS = { principal: 'Principal', mandated: 'Mandated intermediary', broker: 'Broker' };
const PRINCIPAL_KIND_LABELS = { producer: 'Producer', trader: 'Trader' };
// The readiness ticks (sql/066), in the members' own words; shown to the Operator only.
const READINESS_LABELS = {
  own_available: 'Own production: goods available.',
  own_scheduled: 'Own production: available on a production schedule.',
  ex_stock: 'Ex-stock: goods available, title held.',
  back_to_back: 'Back-to-back: supply contract in place.',
  buy_ready: 'Prepared to proceed; financing is secured and any agreed payment instrument can be issued when required.',
};
const BROKER_VIA_LABELS = { principal: 'via the principal', mandate_holder: "via the principal's mandate holder", one_broker: 'via one other broker' };

function posterDetail(l) {
  if (!l.poster_role) return 'Not stated';
  const parts = [POSTER_ROLE_LABELS[l.poster_role]];
  if (l.poster_role === 'principal' && l.type === 'sell') parts[0] += ` (${l.principal_kind ? PRINCIPAL_KIND_LABELS[l.principal_kind] : 'producer or trader not stated'})`;
  if (l.poster_role === 'mandated') parts.push(`mandate signed ${l.mandate_date ? formatDate(l.mandate_date) : '(no date)'}`);
  if (l.poster_role === 'broker') parts.push(BROKER_VIA_LABELS[l.broker_via] || 'chain not stated');
  if (l.readiness && l.readiness.length) parts.push(`ticked: ${l.readiness.map(k => READINESS_LABELS[k] || k).join(' ')}`);
  if (l.truth_confirmed_at) parts.push(`confirmed true ${formatDateTime(l.truth_confirmed_at)}`);
  return parts.join(' · ');
}

/** Who the Operator is dealing with: company, name, seller or buyer, and the position stated on the listing when it is theirs (else the job
 *  title from their profile), in the platform's own words (owner, 30 Dec 2026; Item 204). Console only: a member never sees another member's name. An Operator is never named. */
function partyLabel(person, listing) {
  if (!person) return 'name not available';
  if (person.role === 'operator') return 'the Operator';
  const parts = [person.company, personName(person)];
  if (listing) {
    const owns = listing.user_id === person.id;
    parts.push((listing.type === 'sell') === owns ? 'Seller' : 'Buyer');
    // The member who only writes about a listing stated no position in the deal and is not asked for one: their job title is shown.
    if (!owns) parts.push(person.job_title);
    else parts.push(listing.poster_role ? POSTER_ROLE_LABELS[listing.poster_role] + (listing.principal_kind ? ` (${PRINCIPAL_KIND_LABELS[listing.principal_kind]})` : '') : 'position not stated');
  }
  return parts.filter(Boolean).join(' · ');
}

/** The profiles behind a list of ids, as a Map. A failed read leaves the names out rather than the messages. */
async function peopleById(ids) {
  const people = new Map();
  for (const part of chunked([...new Set(ids.filter(Boolean))])) {
    const { data, error } = await myplatform.from('profiles').select('id,first_name,last_name,company,job_title,email,role').in('id', part);
    if (error) console.error('[myplatform] names', error.message);
    (data || []).forEach(p => people.set(p.id, p));
  }
  return people;
}

// ---------------------------------------------------------------- READ A LISTING ----
// The Operator reads what a member reads in Browse (owner, 19 Nov 2026, docs/AGREED-2026-11-19-batch2.md point 1):
// the same fields, the price line built the same way, and the same Translate control the Mailbox uses.
// tests/e2e/operator-reads-listings.spec.js fails if Browse shows a listing field this panel does not.
// Wording here is the Operator console's own (English only); the labels follow Browse's English ones.
// The documentation answer, in the words Browse uses (owner, 23 Nov 2026): a principal states whether it HOLDS the supporting
// documentation, a broker or mandated intermediary whether it has VIEWED it (owner, 29 Dec 2026). An answer that does not belong to the role's
// question (a principal's older yes / no) is not shown; it stays stored.
const READ_DOCS_LABELS = { 'yes.broker': 'Documents viewed by the broker', 'yes.mandated': 'Documents viewed by the mandated intermediary', source_says: 'Documents advised by source',
  held: 'Documentation held and available', not_held: 'Documentation not currently held' };
function operatorDocsPart(role, answer) {
  if (!listingHasDocsClaim({ type: 'sell', poster_role: role, docs_seen: answer })) return '';
  return ` · ${role === 'principal' ? 'Supporting documentation' : 'Supporting documentation status'}: ${READ_DOCS_LABELS[answer === 'yes' ? `yes.${role}` : answer]}`;
}
const LISTINGS_BY_ID = new Map();
const READ_TEXT_CUT = 2000;   // the same cut members' translations use
// The free-text fields, in the order Browse shows them, with the labels the panel gives them.
const READ_TEXT_FIELDS = [['specification', 'Specification / Grade'], ['price_conditions', 'Price'], ['notes', 'Notes']];

/** "13,850 USD per metric ton" / "LME + 120 USD per metric ton" / "Brent - 3%": the price line as Browse builds it, in English
 *  (owner, 30 Nov 2026, item 9; the unit names are stored in English and worded by priceUnitWord() in js/utils.js). */
function operatorPriceLine(l) {
  if (l.price_type === 'reference') {
    const sign = l.price_direction === 'discount' ? '-' : '+';
    const n = formatNumber(l.price_adjust);
    if (l.price_adjust_kind === 'percent') return `${l.price_reference} ${sign} ${n}%`;
    return `${l.price_reference} ${sign} ${n}${l.currency ? ` ${l.currency}` : ''}${l.price_unit ? ` per ${priceUnitWord(l.price_unit)}` : ''}`;
  }
  let out = formatPrice(l.price_conditions) || l.price_conditions || '';
  if (l.currency) out += ` ${l.currency}`;
  if (l.price_unit) out += ` per ${priceUnitWord(l.price_unit)}`;
  return out;
}

/** Only text that holds words is worth translating: a bare price such as 13850 is not. */
function readHasWords(text) {
  return typeof text === 'string' && /\p{L}/u.test(text);
}

function listingReadHtml(l, withTranslate = true) {
  const qty = l.quantity ? `${escapeHtml(formatNumber(l.quantity))} ${escapeHtml(l.unit || '')}` : 'n/a';
  const where = l.type === 'sell'
    ? `Origin: ${escapeHtml(l.origin || 'n/a')}`
    : `Destination: ${escapeHtml(l.destination || 'n/a')}`;
  const field = (name, label, shown) => `
    <div class="list-row-meta" data-read-field="${name}">${escapeHtml(label)}: ${escapeHtml(shown)}</div>`;
  // ONE Translate control for the whole offer, at the very bottom of the panel, after the Listing member / Documents / Posted
  // lines (owner, 21 Nov: not one in the middle of every field, and not after Notes). Only when some field holds words.
  const anyWords = READ_TEXT_FIELDS.some(([name]) => readHasWords(l[name]));
  return `
    <div class="list-row-meta">${l.type === 'sell' ? 'Sell offer' : 'Buy request'} · ${qty} · ${escapeHtml(l.incoterm || '')} · ${where}</div>
    ${l.specification ? field('specification', 'Specification / Grade', l.specification) : ''}
    ${l.price_type === 'reference' ? `<div class="list-row-meta" data-read-price>Price: ${escapeHtml(operatorPriceLine(l))}</div>` : (l.price_conditions ? field('price_conditions', 'Price', operatorPriceLine(l)) : '')}
    ${l.notes ? field('notes', 'Notes', l.notes) : ''}
    <div class="list-row-meta">Listing member: ${escapeHtml(posterDetail(l))}${l.type === 'sell' ? escapeHtml(operatorDocsPart(l.poster_role, l.docs_seen)) : ''}${listingShowsNoClaimLine(l) ? ' · <strong>No supporting documentation stated</strong>' : ''}</div>
    <div class="list-row-meta">Posted ${escapeHtml(formatDate(l.created_at))}</div>
    ${anyWords && withTranslate ? `<div data-read-translate>${translateControlHtml()}</div>` : ''}`;
}

/** The Read panel for a match suggestion: BOTH listings, each as the All Listings panel shows it, and ONE Translate control
 *  at the very bottom for the whole panel (owner's rule: one control, after everything it translates). */
function matchReadHtml(listings) {
  const blocks = listings.map(l => `
    <div class="list-row-meta" data-read-block="${escapeHtml(l.reference_number)}" style="margin-top:8px;"><strong>${escapeHtml(l.reference_number)}</strong></div>${listingReadHtml(l, false)}`).join('');
  const anyWords = listings.some(l => READ_TEXT_FIELDS.some(([name]) => readHasWords(l[name])));
  return blocks + (anyWords ? `<div data-read-translate>${translateControlHtml()}</div>` : '');
}

/** The one Translate control of a Read panel. One press translates every free-text field that holds words (one call
 *  each, through operator-translate) and shows the results BELOW the control, one block per field under the same label
 *  the field has above. A field that fails shows the console's unavailable sentence and the others stay. Pressing again
 *  hides everything; changing the language hides it too, as the control on a message does. */
function wireReadTranslate(wrap, listing) {
  const many = Array.isArray(listing);
  const listings = many ? listing : [listing];
  const btn = wrap.querySelector('[data-translate-btn]');
  const select = wrap.querySelector('[data-translate-to]');
  const box = wrap.querySelector('[data-translation]');
  let shown = false;
  const reset = () => { box.hidden = true; box.replaceChildren(); shown = false; btn.textContent = 'Translate'; };
  btn.addEventListener('click', async () => {
    if (btn.disabled) return;
    if (shown) { reset(); return; }
    // One entry per free-text field that holds words, over every listing in the panel (a match has two).
    const fields = listings.flatMap(l => READ_TEXT_FIELDS.filter(([name]) => readHasWords(l[name])).map(([name, label]) => ({ l, name, label })));
    if (!fields.length) return;
    btn.disabled = true; select.disabled = true;
    const outs = await Promise.all(fields.map(({ l, name }) =>
      operatorTranslateText(String(l[name]).trim().slice(0, READ_TEXT_CUT), select.value)));
    btn.disabled = false; select.disabled = false;
    box.replaceChildren();
    fields.forEach(({ l, name, label }, i) => {
      const block = document.createElement('div');
      block.dataset.readTranslation = name;
      if (many) block.dataset.readTranslationListing = l.reference_number;
      const strong = document.createElement('strong');
      strong.textContent = many ? `${l.reference_number} · ${label}` : label;
      block.append(strong, ': ', outs[i] === null ? TRANSLATE_UNAVAILABLE : outs[i]);
      box.appendChild(block);
    });
    box.hidden = false;
    if (outs.some(o => o !== null)) { shown = true; btn.textContent = 'Hide translation'; }
  });
  select.addEventListener('change', reset);
}

/** Opens or closes the reading row under one listing. */
function toggleListingRead(btn) {
  const tr = btn.closest('tr');
  const open = tr.nextElementSibling && tr.nextElementSibling.classList.contains('listing-read');
  if (open) { tr.nextElementSibling.remove(); btn.textContent = 'Read'; return; }
  const l = LISTINGS_BY_ID.get(btn.dataset.readListing);
  if (!l) return;
  const detail = document.createElement('tr');
  detail.className = 'listing-read';
  detail.innerHTML = `<td colspan="10">${listingReadHtml(l)}</td>`;
  tr.after(detail);
  btn.textContent = 'Hide';
  const wrap = detail.querySelector('[data-read-translate]');
  if (wrap) wireReadTranslate(wrap, l);
}

/** Read panel under a card row (Match Suggestions, Deals): opens or closes it. `build()` returns the panel's HTML and the
 *  listings to translate (it may fetch them), or null for "nothing to show". Same fields and the same single Translate
 *  control as the All Listings panel, because it is built by the same functions. */
async function toggleCardRead(btn, row, marker, build) {
  const open = row.querySelector(`[${marker}]`);
  if (open) { open.remove(); btn.textContent = 'Read'; return; }
  btn.disabled = true;
  const made = await build();
  btn.disabled = false;
  if (!made) return;
  const panel = document.createElement('div');
  panel.setAttribute(marker, '');
  panel.className = 'stack';
  panel.style.marginTop = '6px';
  panel.innerHTML = made.html;
  row.appendChild(panel);
  btn.textContent = 'Hide';
  const wrap = panel.querySelector('[data-read-translate]');
  if (wrap && made.listings.length) wireReadTranslate(wrap, made.listings.length === 1 ? made.listings[0] : made.listings);
}

/** What the Operator sees of a member besides the name and contact line: job title, the capacity they sign in, the language
 *  they use. The postal address is deliberately NOT here (owner's brief, 23 Nov 2026); the Terms record holds it. */
function memberFactsLine(p) {
  const capacity = p.signing_capacity === 'company' ? 'Company' : p.signing_capacity === 'individual' ? 'Individual' : 'Not stated';
  const language = p.language === 'es' ? 'Spanish' : p.language === 'en' ? 'English' : 'Not stated';
  return `<div class="list-row-meta" data-member-facts>Job title: ${escapeHtml(p.job_title || 'Not stated')} · Signing as: ${capacity} · Language: ${language}</div>`;
}

/** Fill the commodity filter dropdown from the Operator-managed list. */
async function populateCommodityFilter() {
  const fresh = renderToken('op:populateCommodityFilter');
  const select = document.getElementById('listing-filter-commodity');
  const { data } = await myplatform.from('commodities').select('name');
  if (!fresh()) return;
  select.innerHTML = '<option value="">All commodities</option>';
  sortCommodities(data).forEach(c => {
    const opt = document.createElement('option');
    opt.value = c.name; opt.textContent = c.name;
    select.appendChild(opt);
  });
}

async function loadListings() {
  const fresh = renderToken('op:loadListings');
  const tbody = document.querySelector('#listings-table tbody');
  tbody.innerHTML = '<tr><td colspan="10" class="empty-state">Loading…</td></tr>';

  let query = myplatform.from('listings')
    .select('*, profiles!listings_user_id_fkey(first_name,last_name,company), document_checklist(indicated)')
    .order('created_at', { ascending: false });

  // Read once, here, and used again when the rows are written. Toggling the
  // note at the top and reading the flag again later let the note and the rows
  // disagree: a second call could hide the note while the first call's
  // stale-filtered rows arrived after it.
  const staleOnly = LISTINGS_STALE_ONLY;

  // Arrived here from the Overview's stale tile: same predicate as the count,
  // announced above the table so the operator can see why rows are missing.
  if (staleOnly) query = query.eq('status', 'available').lt('updated_at', staleListingCutoff());

  const type = document.getElementById('listing-filter-type').value;
  const status = document.getElementById('listing-filter-status').value;
  const commodity = document.getElementById('listing-filter-commodity').value;
  const incoterm = document.getElementById('listing-filter-incoterm').value;
  const region = document.getElementById('listing-filter-region').value.trim();
  const qtyMin = document.getElementById('listing-filter-qty-min').value;
  const qtyMax = document.getElementById('listing-filter-qty-max').value;
  const dateFrom = document.getElementById('listing-filter-date-from').value;
  const dateTo = document.getElementById('listing-filter-date-to').value;
  const roleFilter = document.getElementById('listing-filter-role').value;

  if (type) query = query.eq('type', type);
  if (status) query = query.eq('status', status);
  if (commodity) query = query.eq('commodity', commodity);
  if (incoterm) query = query.eq('incoterm', incoterm);
  if (roleFilter === 'none') query = query.is('poster_role', null);
  else if (roleFilter) query = query.eq('poster_role', roleFilter);
  if (qtyMin) query = query.gte('quantity', qtyMin);
  if (qtyMax) query = query.lte('quantity', qtyMax);
  if (dateFrom) query = query.gte('created_at', dateFrom);
  // Date inputs are a plain day; extend "to" to the end of that day so the
  // final day is included rather than cut off at 00:00.
  if (dateTo) query = query.lte('created_at', dateTo + 'T23:59:59.999Z');
  // Region lives in origin (sell) or destination (buy), so match either.
  // Quoted, so a comma typed in the box stays text instead of becoming
  // another condition on the query. See pgLikeValue() in js/utils.js.
  if (region) {
    const v = pgLikeValue(region, { exact: true });
    query = query.or(`origin.ilike.${v},destination.ilike.${v}`);
  }

  const { data, error } = await query;
  if (!fresh()) return;   // a newer render started while this waited
  if (error) { tbody.innerHTML = `<tr><td colspan="10" class="empty-state">${escapeHtml(errorMessage(error))}</td></tr>`; return; }


  let rows = data;

  // The note belongs to the rows about to be written, not to whatever the flag
  // says now.
  document.getElementById('listing-stale-note').classList.toggle('hidden', !staleOnly);

  if (!rows.length) { tbody.innerHTML = '<tr><td colspan="10" class="empty-state">No listings match.</td></tr>'; return; }

  tbody.innerHTML = '';
  LISTINGS_BY_ID.clear();
  rows.forEach(l => {
    // Browse's "documents indicated" is any ticked line of the listing's document checklist (sql/006).
    l.has_documents = (l.document_checklist || []).some(d => d.indicated);
    LISTINGS_BY_ID.set(l.id, l);
    const owner = l.profiles
      ? `${personName(l.profiles)}${l.profiles.company ? ' (' + l.profiles.company + ')' : ''}`
      : 'Unknown';
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td data-label="Ref">${escapeHtml(l.reference_number)}</td>
      <td data-label="Owner">${escapeHtml(owner)}</td>
      <td data-label="Poster" data-poster-for="${l.id}">${escapeHtml(posterDetail(l))}</td>
      <td data-label="Type">${l.type === 'sell' ? 'Sell' : 'Buy'}</td>
      <td data-label="Commodity">${escapeHtml(l.commodity)}</td>
      <td data-label="Qty">${l.quantity ? escapeHtml(String(l.quantity)) + ' ' + escapeHtml(l.unit || '') : '—'}</td>
      <td data-label="Incoterm">${escapeHtml(l.incoterm)}</td>
      <td data-label="Status">
        <select data-status-for="${l.id}" aria-label="Listing status">
          ${['available','negotiation','closed','archived'].map(st =>
            `<option value="${st}" ${st === l.status ? 'selected' : ''}>${statusLabel(st)}</option>`).join('')}
        </select>
      </td>
      <td data-label="Updated">${formatDate(l.updated_at)}</td>
      <td data-label="">
        <button class="btn btn-secondary btn-small" data-read-listing="${l.id}">Read</button>
        <button class="btn btn-secondary btn-small" data-remind="${l.id}">Remind</button>
        <button class="btn btn-danger btn-small" data-remove-listing="${l.id}">Remove</button>
      </td>
    `;
    tbody.appendChild(tr);
  });

  tbody.querySelectorAll('[data-status-for]').forEach(sel =>
    sel.addEventListener('change', async () => {
      const { error } = await myplatform.from('listings').update({ status: sel.value }).eq('id', sel.dataset.statusFor);
      if (error) { showError(errorMessage(error)); return; }
      // Logging + owner notification happen in the database.
      showSuccess('Status updated.');
    }));

  tbody.querySelectorAll('[data-read-listing]').forEach(b =>
    b.addEventListener('click', () => toggleListingRead(b)));

  tbody.querySelectorAll('[data-remind]').forEach(b =>
    b.addEventListener('click', () => withButtonBusy(b, 'Sending…', async () => {
      // Guarded because this one QUEUES AN EMAIL. Two presses is two emails to
      // a member who has done nothing wrong, from a platform that has not yet
      // sent them a single wanted one.
      const { error } = await myplatform.rpc('send_manual_reminder', { p_listing_id: b.dataset.remind });
      if (error) { showError(errorMessage(error)); return; }
      showSuccess('Reminder sent to the listing owner.');
    })));

  tbody.querySelectorAll('[data-remove-listing]').forEach(b =>
    b.addEventListener('click', async () => {
      if (!confirm('Remove this listing?')) return;
      const { error } = await myplatform.from('listings').delete().eq('id', b.dataset.removeListing);
      if (error) { showError(errorMessage(error)); return; }
      showSuccess('Listing removed.');
      loadListings();
    }));
}

// ------------------------------------------------ LISTINGS TO CHECK ----
/** The red dot on "All Listings": something waits under "Listings to check" (sql/109). An unread count leaves the dot as it was. */
function showListingsDot(waiting) {
  document.getElementById('listings-dot').classList.toggle('hidden', !waiting);
}

async function refreshListingsDot() {
  const { data, error } = await myplatform.rpc('operator_checks_waiting');
  if (!error) showListingsDot((data || []).length);
}

/** What an edit changes, one line per field: "Quantity: 100 → 50" (sql/110: the whole edit waits, so the whole edit is shown). The three texts
 *  and the price have their own columns. */
const CHECK_FIELDS = [['type', 'Type'], ['commodity', 'Commodity'], ['quantity', 'Quantity'], ['unit', 'Unit'], ['incoterm', 'Incoterm'],
  ['origin', 'Origin'], ['destination', 'Destination'], ['poster_role', 'Role'], ['principal_kind', 'Producer or trader'], ['has_mandate', 'Signed mandate'],
  ['mandate_date', 'Mandate date'], ['broker_via', 'Broker via'], ['docs_seen', 'Documents answer'], ['readiness', 'Readiness']];
function checkChangesHtml(c) {
  if (c.kind !== 'edit') return '';
  const word = (v) => (v === null || v === undefined || v === '' ? 'nothing' : v === true ? 'yes' : v === false ? 'no' : Array.isArray(v) ? v.join(', ') : String(v));
  const lines = CHECK_FIELDS.map(([key, label]) => [label, word(c.live_offer[key]), word(c.new_offer[key])]);
  lines.push(['Price', operatorPriceLine(c.live_offer) || 'nothing', operatorPriceLine(c.new_offer) || 'nothing']);
  Object.entries(c.new_documents || {}).forEach(([doc, ticked]) =>
    lines.push([doc, (c.live_documents || {})[doc] ? 'ticked' : 'not ticked', ticked ? 'ticked' : 'not ticked']));
  return lines.filter(([, was, is]) => was !== is)
    .map(([label, was, is]) => `<div class="list-row-meta" data-check-change>${escapeHtml(`${label}: ${was} → ${is}`)}</div>`).join('');
}

// The AI's opinion (sql/112): advice beside the text. It decides nothing.
const AI_OPINIONS = { clear: 'no contact details seen', contact: 'contact details seen', doubtful: 'not sure' };

// sql/090, sql/109: every listing or changed text that waits is here at once. Approve publishes it
// (or the edit); Refuse keeps it held, and the member sees the contact-details line, with no reason.
async function loadListingChecks() {
  const fresh = renderToken('op:loadListingChecks');
  const body = document.getElementById('listing-checks-body');
  body.innerHTML = '<tr><td colspan="7">Loading…</td></tr>';
  const { data, error } = await myplatform.rpc('operator_checks_waiting');
  if (!fresh()) return;
  if (error) { body.innerHTML = `<tr><td colspan="7">${escapeHtml(errorMessage(error))}</td></tr>`; return; }
  showListingsDot(data.length);
  if (!data.length) { body.innerHTML = '<tr><td colspan="7" class="empty-state">Nothing to check.</td></tr>'; return; }
  body.innerHTML = data.map(c => `
    <tr data-check-ref="${escapeHtml(c.reference_number)}">
      <td data-label="Reference">${escapeHtml(c.reference_number)}</td>
      <td data-label="Commodity">${escapeHtml(c.commodity)}</td>
      <td data-label="Kind">${escapeHtml(c.kind === 'edit' ? 'Edit' : 'New')}${checkChangesHtml(c)}${AI_OPINIONS[c.ai_opinion] ? `<div class="list-row-meta" data-ai-opinion>AI opinion: ${AI_OPINIONS[c.ai_opinion]}</div>` : ''}</td>
      <td data-label="Specification">${escapeHtml(c.specification || '')}</td>
      <td data-label="Price and conditions">${escapeHtml(operatorPriceLine(c.new_offer))}</td>
      <td data-label="Notes">${escapeHtml(c.notes || '')}${c.other_text ? `${c.notes ? '<br>' : ''}Written by the member: ${escapeHtml(c.other_text)}` : ''}</td>
      <td><div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button class="btn btn-secondary btn-small" data-check-decide="approve" data-check-id="${escapeHtml(c.listing_id)}" data-check-hash="${escapeHtml(c.text_hash)}">Approve</button>
        <button class="btn btn-secondary btn-small" data-check-decide="refuse" data-check-id="${escapeHtml(c.listing_id)}" data-check-hash="${escapeHtml(c.text_hash)}">Refuse</button>
      </div></td>
    </tr>`).join('');
}

// The fingerprint says which text was on this screen: the database refuses a decision about a text that has changed since (sql/108).
async function decideListingCheck(listingId, approve, textHash) {
  const { error } = await myplatform.rpc('operator_decide_listing_check', { p_listing_id: listingId, p_approve: approve, p_text_hash: textHash });
  if (error) { showError(errorMessage(error)); loadListingChecks(); return; }   // the list is read again, so the text shown is the text now
  showSuccess(approve ? 'Listing approved.' : 'Listing refused.');
  loadListingChecks();
}

// --------------------------------------------------------- INVITATIONS ----
function wireInvitations() {
  document.getElementById('create-invite-btn').addEventListener('click', createInvitation);
  document.getElementById('invite-from-rec-form').addEventListener('submit', sendInviteFromRecommendation);
  document.getElementById('recommendations-body').addEventListener('click', (e) => {
    const inv = e.target.closest('[data-rec-invite]');
    const dec = e.target.closest('[data-rec-decline]');
    if (inv) openInviteFromRecommendation(inv.dataset.recInvite);
    if (dec) declineRecommendation(dec.dataset.recDecline);
  });
}

// ------------------------------------------- CANDIDATE RECOMMENDATIONS ----
// Member recommendations, open ones only (sql/054). Only an Operator can list,
// invite or decline. A declined recommendation tells nobody: the referrer gets
// no email and no message.

/** The open recommendations as last listed, by id, for the invite form. */
let RECOMMENDATIONS = {};

/** The invitation message as the candidate will receive it. The link is shown
 *  as a placeholder until Send builds the real one. The wording is the
 *  owner-approved text, English only (Operator side is English). */
function recommendationMessage(candidateName, referrerName) {
  return `Dear ${candidateName},
${referrerName} has recommended you as a prospective member of MyPlatform, a private, invitation-only marketplace for physical commodities. We are pleased to invite you to join.
To register, please use your personal link below. It is valid for five days and can be used once.
[personal link]
Yours sincerely,
The Operator, MyPlatform
Privacy Notice: ${termsLink()}`;
}

async function loadRecommendations() {
  const fresh = renderToken('op:loadRecommendations');
  const body = document.getElementById('recommendations-body');
  body.innerHTML = '<tr><td colspan="6">Loading…</td></tr>';

  const { data, error } = await myplatform.rpc('operator_list_candidate_recommendations');
  if (!fresh()) return;
  if (error) { body.innerHTML = `<tr><td colspan="6">${escapeHtml(errorMessage(error))}</td></tr>`; return; }

  RECOMMENDATIONS = {};
  data.forEach(r => { RECOMMENDATIONS[r.id] = r; });
  body.innerHTML = data.map(r => `
    <tr>
      <td data-label="Suggested by">${escapeHtml(r.referrer_name)}</td>
      <td data-label="Candidate name">${escapeHtml(r.candidate_name)}</td>
      <td data-label="Company">${escapeHtml(r.candidate_company)}</td>
      <td data-label="Commodities">${escapeHtml(r.commodities)}</td>
      <td data-label="Date">${escapeHtml(String(r.created_at).slice(0, 10))}</td>
      <td>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn btn-secondary btn-small" data-rec-invite="${escapeHtml(r.id)}">Invite</button>
          <button class="btn btn-secondary btn-small" data-rec-decline="${escapeHtml(r.id)}">Decline</button>
        </div>
      </td>
    </tr>`).join('');
}

function hideInviteFromRecommendation() {
  document.getElementById('invite-from-rec-card').classList.add('hidden');
  document.getElementById('invite-from-rec-form').dataset.recId = '';
}

/** Opens the pre-filled invitation form for one recommendation. */
function openInviteFromRecommendation(id) {
  const r = RECOMMENDATIONS[id];
  if (!r) { showError('That recommendation is no longer open. The list has been refreshed.'); loadRecommendations(); return; }
  document.getElementById('ir-candidate-name').value = r.candidate_name;
  document.getElementById('ir-candidate-email').value = r.candidate_email;
  document.getElementById('ir-referrer').value = r.referrer_name;
  document.getElementById('ir-preview').textContent = recommendationMessage(r.candidate_name, r.referrer_name);
  document.getElementById('invite-from-rec-form').dataset.recId = id;
  document.getElementById('invite-from-rec-card').classList.remove('hidden');
  document.getElementById('invite-from-rec-card').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function sendInviteFromRecommendation(e) {
  e.preventDefault();
  const id = e.target.dataset.recId;
  const r = RECOMMENDATIONS[id];
  if (!r) return;
  return withButtonBusy('ir-send-btn', 'Sending…', async () => {
    // The same token shape and five-day, single-use invitation as Create
    // Invitation; the database makes the row and queues the email in one step.
    const token = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');
    const { error } = await myplatform.rpc('operator_invite_from_recommendation', {
      p_id: id,
      p_token: token,
      p_link: invitationLink(token),
      p_lang: 'en',
      p_privacy_link: termsLink(),
    });
    if (error) { showError(errorMessage(error)); return; }
    await logOpActivity('invitation_created', { email: r.candidate_email, language: 'en', recommendation_id: id });
    showSuccess(`Invitation email queued to ${r.candidate_email}.`);
    hideInviteFromRecommendation();
    loadRecommendations();
    loadInvitations();
  });
}

async function declineRecommendation(id) {
  const { error } = await myplatform.rpc('operator_decline_candidate_recommendation', { p_id: id });
  if (error) { showError(errorMessage(error)); return; }
  if (document.getElementById('invite-from-rec-form').dataset.recId === id) hideInviteFromRecommendation();
  loadRecommendations();
}

/** Rebuild the registration link for an invitation token. */
function invitationLink(token) {
  return `${window.location.origin}${window.location.pathname.replace(/operator(\.html)?$/, 'register.html')}?token=${token}`;
}

/** The Terms page, which holds the Privacy Notice at section 10. Built from
 *  the browser's origin, as invitationLink() is. */
function termsLink() {
  return `${window.location.origin}${window.location.pathname.replace(/operator(\.html)?$/, 'terms.html')}`;
}

/** Queue the invitation email. The outbox is not writable by any client
 *  session (RLS with no policies), so this goes through a security-definer
 *  RPC — see sql/005_invitation_emails.sql. The link is built here because
 *  only the browser knows the origin the platform is served from. */
async function emailInvitation(email, token, lang) {
  const { error } = await myplatform.rpc('queue_invitation_email', {
    p_to_email: email,
    p_link: invitationLink(token),
    p_lang: lang,
  });
  if (error) { showError(`Invitation saved, but the email could not be queued: ${errorMessage(error)}`); return false; }
  return true;
}

async function createInvitation() {
  // One press at a time: this creates a row, and two presses created two.
  return withButtonBusy('create-invite-btn', 'Creating…', createInvitationNow);
}

async function createInvitationNow() {
  const email = document.getElementById('invite-email').value.trim().toLowerCase() || null;
  const language = document.getElementById('invite-language').value || 'en';
  const token = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');

  const { error } = await myplatform.from('invitations').insert({ token, email, language, created_by: CURRENT_PROFILE.id });
  if (error) { showError(errorMessage(error)); return; }
  await logOpActivity('invitation_created', { email, language });

  const link = invitationLink(token);
  let emailNote = '';
  if (email) {
    if (await emailInvitation(email, token, language)) {
      const langName = language === 'es' ? 'Spanish' : 'English';
      emailNote = `<br><span class="text-muted">Invitation email queued to ${escapeHtml(email)} in ${langName}.</span>`;
    }
  } else {
    emailNote = '<br><span class="text-muted">No email address given — nothing was sent. Copy the link and pass it on yourself.</span>';
  }

  const resultBox = document.getElementById('invite-result');
  resultBox.innerHTML = `<strong>Invitation link (valid 5 days, single use):</strong><br><code style="word-break:break-all;">${escapeHtml(link)}</code>${emailNote}`;
  resultBox.classList.remove('hidden');
  document.getElementById('invite-email').value = '';
  loadInvitations();
}

async function loadInvitations() {
  const fresh = renderToken('op:loadInvitations');
  const container = document.getElementById('invitations-list');
  container.innerHTML = '<p class="empty-state">Loading…</p>';

  const { data, error } = await myplatform.from('invitations').select('*').order('created_at', { ascending: false });
  if (!fresh()) return;
  if (error) { container.innerHTML = `<p class="empty-state">${escapeHtml(errorMessage(error))}</p>`; return; }
  if (!data.length) { container.innerHTML = '<p class="empty-state">No invitations yet.</p>'; return; }

  container.innerHTML = '';
  data.forEach(inv => {
    const expired = new Date(inv.expires_at) < new Date();
    let badge = inv.used_at ? '<span class="badge badge-grey">Used</span>'
      : expired ? '<span class="badge badge-red">Expired</span>'
      : '<span class="badge badge-green">Active</span>';
    const row = document.createElement('div');
    row.className = 'list-row';
    // A used invitation is spent — its link cannot be redeemed again, so only
    // deletion (tidying the list) still makes sense for it.
    const actions = inv.used_at
      ? `<button class="btn btn-secondary btn-small" data-inv-delete="${inv.id}">Delete</button>`
      : `<button class="btn btn-secondary btn-small" data-inv-copy="${escapeHtml(inv.token)}">Copy link</button>
         <button class="btn btn-secondary btn-small" data-inv-edit="${inv.id}">Edit</button>
         <button class="btn btn-secondary btn-small" data-inv-resend="${inv.id}">Resend email</button>
         <button class="btn btn-secondary btn-small" data-inv-delete="${inv.id}">Delete</button>`;

    row.innerHTML = `
      <div class="list-row-top">
        <span class="list-row-title">${escapeHtml(inv.email || 'No email noted')}</span>
        ${badge}
      </div>
      <div class="list-row-meta">Created ${formatDate(inv.created_at)} · Expires ${formatDate(inv.expires_at)}${inv.used_at ? ' · Used ' + formatDate(inv.used_at) : ''}</div>
      <div class="row" style="margin-top:6px;">${actions}</div>
      <div class="hidden" data-inv-editor="${inv.id}" style="margin-top:8px;">
        <label>Email</label>
        <input type="email" data-inv-email="${inv.id}" value="${escapeHtml(inv.email || '')}">
        <label>Expires</label>
        <input type="date" data-inv-expires="${inv.id}" value="${new Date(inv.expires_at).toISOString().slice(0, 10)}">
        <div class="row" style="margin-top:8px;">
          <button class="btn btn-primary btn-small" data-inv-save="${inv.id}">Save</button>
          <button class="btn btn-secondary btn-small" data-inv-cancel="${inv.id}">Cancel</button>
        </div>
      </div>
    `;
    container.appendChild(row);
  });

  wireInvitationActions(container, data);
}

function wireInvitationActions(container, invitations) {
  const byId = {};
  invitations.forEach(i => { byId[i.id] = i; });
  const editor = id => container.querySelector(`[data-inv-editor="${id}"]`);

  container.querySelectorAll('[data-inv-copy]').forEach(b =>
    b.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(invitationLink(b.dataset.invCopy));
        showSuccess('Invitation link copied.');
      } catch {
        // Clipboard access needs a secure context and can be blocked outright;
        // showing the link still lets the operator copy it by hand.
        showError(`Could not copy. Link: ${invitationLink(b.dataset.invCopy)}`);
      }
    }));

  container.querySelectorAll('[data-inv-edit]').forEach(b =>
    b.addEventListener('click', () => editor(b.dataset.invEdit).classList.remove('hidden')));

  container.querySelectorAll('[data-inv-cancel]').forEach(b =>
    b.addEventListener('click', () => editor(b.dataset.invCancel).classList.add('hidden')));

  container.querySelectorAll('[data-inv-save]').forEach(b =>
    b.addEventListener('click', async () => {
      const id = b.dataset.invSave;
      const email = container.querySelector(`[data-inv-email="${id}"]`).value.trim().toLowerCase() || null;
      const expires = container.querySelector(`[data-inv-expires="${id}"]`).value;
      if (!expires) { showError('Give the invitation an expiry date.'); return; }

      // Expiry is a timestamptz; a bare date would land at 00:00 and expire the
      // invitation at the start of the chosen day rather than the end of it.
      const expires_at = new Date(`${expires}T23:59:59`).toISOString();

      const { error } = await myplatform.from('invitations').update({ email, expires_at }).eq('id', id);
      if (error) { showError(errorMessage(error)); return; }
      await logOpActivity('invitation_updated', { invitation_id: id, email });
      showSuccess('Invitation updated.');
      loadInvitations();
    }));

  container.querySelectorAll('[data-inv-resend]').forEach(b =>
    b.addEventListener('click', async () => {
      const inv = byId[b.dataset.invResend];
      if (!inv.email) { showError('No email address on this invitation — add one with Edit first.'); return; }
      if (await emailInvitation(inv.email, inv.token, inv.language)) {
        await logOpActivity('invitation_resent', { invitation_id: inv.id, email: inv.email });
        showSuccess(`Invitation email queued to ${inv.email}.`);
      }
    }));

  container.querySelectorAll('[data-inv-delete]').forEach(b =>
    b.addEventListener('click', async () => {
      const inv = byId[b.dataset.invDelete];
      const who = inv.email || 'this invitation';
      if (!confirm(`Delete the invitation for ${who}? Its link stops working immediately and cannot be undone.`)) return;

      const { error } = await myplatform.from('invitations').delete().eq('id', inv.id);
      if (error) { showError(errorMessage(error)); return; }
      await logOpActivity('invitation_deleted', { invitation_id: inv.id, email: inv.email });
      showSuccess('Invitation deleted — its link no longer works.');
      loadInvitations();
    }));
}

// -------------------------------------------------------------- USERS ----
async function loadUsers() {
  const fresh = renderToken('op:loadUsers');
  const container = document.getElementById('users-list');
  container.innerHTML = '<p class="empty-state">Loading…</p>';

  const { data, error } = await myplatform.from('profiles').select('*').order('created_at', { ascending: false });
  if (!fresh()) return;
  if (error) { container.innerHTML = `<p class="empty-state">${escapeHtml(errorMessage(error))}</p>`; return; }

  data.forEach(p => ALL_PROFILES_BY_ID[p.id] = p);

  // Only the admin (rank 3) gets the hint and the Restore button for a held member; the database refuses everybody else anyway.
  const { data: callerRank } = await myplatform.rpc('caller_operator_rank');
  if (!fresh()) return;
  const isAdminCaller = callerRank === 3;

  container.innerHTML = '';
  data.forEach(p => {
    const row = document.createElement('div');
    row.className = 'list-row';
    row.innerHTML = `
      <div class="list-row-top">
        <span class="list-row-title">${escapeHtml(personName(p))} ${p.role === 'operator' ? '<span class="badge badge-blue">Operator</span>' : ''}</span>
        <span class="badge ${userStatusBadge(p.status)}">${statusLabel(p.status)}</span>
      </div>
      <div class="list-row-meta">${escapeHtml(p.email)} · ${escapeHtml(p.company || 'No company')} · ${escapeHtml(p.country)}</div>
      ${p.status === 'removed' && isAdminCaller ? '<div class="list-row-meta">Removed by a stand-in. Kept 30 days; only you can restore.</div>' + (p.removed_reason ? `<div class="list-row-meta">Reason given: ${escapeHtml(p.removed_reason)}</div>` : '') : ''}
      ${memberFactsLine(p)}
      <div class="row" style="margin-top:4px;">
        ${p.status === 'removed' ? '' : `
        ${p.status !== 'approved' ? `<button class="btn btn-primary btn-small" data-approve="${p.id}">Approve</button>` : ''}
        ${p.status !== 'suspended' ? `<button class="btn btn-secondary btn-small" data-suspend="${p.id}">Suspend</button>` : `<button class="btn btn-secondary btn-small" data-reinstate="${p.id}">Reinstate</button>`}
        ${p.role === 'participant' ? `<button class="btn btn-secondary btn-small" data-promote="${p.id}">Make Operator</button>` : `<button class="btn btn-secondary btn-small" data-demote="${p.id}">Make Participant</button>`}
        <button class="btn btn-secondary btn-small" data-recovery="${p.id}">Recovery link</button>
        ${callerRank >= 2 ? `<button class="btn btn-secondary btn-small" data-delete="${p.id}">Delete</button>` : ''}`}
        ${p.status === 'removed' && isAdminCaller ? `<button class="btn btn-primary btn-small" data-restore="${p.id}">Restore member</button>` : ''}
      </div>
    `;
    container.appendChild(row);
  });

  container.querySelectorAll('[data-approve]').forEach(b => b.addEventListener('click', () => setUserStatus(b.dataset.approve, 'approved')));
  container.querySelectorAll('[data-suspend]').forEach(b => b.addEventListener('click', () => setUserStatus(b.dataset.suspend, 'suspended')));
  container.querySelectorAll('[data-reinstate]').forEach(b => b.addEventListener('click', () => setUserStatus(b.dataset.reinstate, 'approved')));
  container.querySelectorAll('[data-promote]').forEach(b => b.addEventListener('click', () => setUserRole(b.dataset.promote, 'operator')));
  container.querySelectorAll('[data-demote]').forEach(b => b.addEventListener('click', () => setUserRole(b.dataset.demote, 'participant')));
  container.querySelectorAll('[data-recovery]').forEach(b => b.addEventListener('click', () => makeRecoveryLink(b, b.dataset.recovery)));
  container.querySelectorAll('[data-restore]').forEach(b => b.addEventListener('click', () => makeRestore(b, b.dataset.restore)));
  container.querySelectorAll('[data-delete]').forEach(b => b.addEventListener('click', () => openDeleteBox(b, b.dataset.delete)));
}

// ------------------------------------------- RECOVERY LINK FOR A MEMBER ----
//
// A member who forgets their password uses "Forgotten your password?" on the
// sign-in page, and that is the path they should use. It needs an email to
// arrive, and until a sending domain is configured no email arrives at all -
// Supabase's own mail only reaches the project team's addresses, twice an
// hour, with no delivery guarantee. So an Operator can hand over a link by
// another route in the meantime.
//
// The link is MINTED BY A SERVER FUNCTION, never here. Making one needs the
// service role key, which bypasses every Row Level Security policy in the
// database; a key in a page is a key in everybody's hands, Operator page or
// not. supabase/functions/operator-recovery-link checks that the caller is an
// approved Operator before it mints anything.

async function makeRecoveryLink(button, profileId) {
  const person = ALL_PROFILES_BY_ID[profileId];
  if (!person) { showError('That member is no longer on screen. Reload and try again.'); return; }
  if (!confirm(`Make a password recovery link for ${personName(person)}?\n\nIt can be used once, it expires, and anybody holding it can set a new password on this account. Send it only to them.`)) return;

  // Double-submit guard: two clicks would mint two links, and the first would
  // stop working the moment the second existed - so the one already sent to
  // the member would be the dead one.
  button.disabled = true;
  const original = button.textContent;
  button.textContent = 'Making…';

  try {
    const { data: { session } } = await myplatform.auth.getSession();
    const res = await fetch(`${SUPABASE_URL}/functions/v1/operator-recovery-link`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_PUBLISHABLE_KEY,
        Authorization: `Bearer ${session.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email: person.email }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.link) {
      showError(body.error || `The link could not be made (${res.status}).`);
      return;
    }

    // Shown rather than copied silently: a clipboard write that fails leaves
    // the Operator believing they have the link when they have nothing. The
    // prompt box also lets them copy it on a phone, where this will be used.
    window.prompt(`Send this to ${personName(person)}. It works once and then expires.`, body.link);
    showSuccess('Link made. It is recorded in the activity log.');
  } catch (e) {
    showError(errorMessage(e));
  } finally {
    button.disabled = false;
    button.textContent = original;
  }
}

// ------------------------------------------ RESTORE A REMOVED MEMBER ----
//
// Only the admin can restore. restore-member refuses everybody else; the message it sends back is shown as it is.

async function makeRestore(button, profileId) {
  button.disabled = true;
  const original = button.textContent;
  button.textContent = 'Restoring…';

  try {
    const { data: { session } } = await myplatform.auth.getSession();
    const res = await fetch(`${SUPABASE_URL}/functions/v1/restore-member`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_PUBLISHABLE_KEY,
        Authorization: `Bearer ${session.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ profile_id: profileId }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.restored) {
      showError(body.error || 'The member could not be restored.');
      return;
    }
    showSuccess('Member restored.');
    loadUsers();
  } catch (e) {
    showError(errorMessage(e));
  } finally {
    button.disabled = false;
    button.textContent = original;
  }
}

// ------------------------------------------------- DELETE A MEMBER ----
//
// Every delete needs a reason, and the member gets it by e-mail. The server
// (delete-member) and the database check who may delete; the page only asks.

function openDeleteBox(button, profileId) {
  const row = button.closest('.list-row');
  const existing = row.querySelector('.delete-box');
  if (existing) { existing.remove(); return; }

  const box = document.createElement('div');
  box.className = 'delete-box';

  const label = document.createElement('label');
  label.textContent = 'Reason (sent to the member)';

  const textarea = document.createElement('textarea');
  textarea.maxLength = 500;
  textarea.rows = 3;
  textarea.required = true;

  const actions = document.createElement('div');
  actions.className = 'row';

  const deleteButton = document.createElement('button');
  deleteButton.className = 'btn btn-primary btn-small';
  deleteButton.textContent = 'Delete member';
  deleteButton.addEventListener('click', () => makeDelete(deleteButton, profileId, textarea.value));

  const cancelButton = document.createElement('button');
  cancelButton.className = 'btn btn-secondary btn-small';
  cancelButton.textContent = 'Cancel';
  cancelButton.addEventListener('click', () => box.remove());

  actions.append(deleteButton, cancelButton);
  box.append(label, textarea, actions);
  row.appendChild(box);
  textarea.focus();
}

async function makeDelete(button, profileId, reason) {
  if (!reason.trim()) { showError('A reason is required.'); return; }

  button.disabled = true;
  const original = button.textContent;
  button.textContent = 'Deleting…';

  try {
    const { data: { session } } = await myplatform.auth.getSession();
    const res = await fetch(`${SUPABASE_URL}/functions/v1/delete-member`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_PUBLISHABLE_KEY,
        Authorization: `Bearer ${session.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ profile_id: profileId, reason }),
    });
    const body = await res.json().catch(() => ({}));
    if (!(res.ok && body.deleted)) {
      showError(body.error || 'The member could not be deleted.');
      return;
    }
    showSuccess('Member deleted.');
    loadUsers();
  } catch (e) {
    showError(errorMessage(e));
  } finally {
    button.disabled = false;
    button.textContent = original;
  }
}

function userStatusBadge(status) {
  return { approved: 'badge-green', pending: 'badge-amber', rejected: 'badge-red', suspended: 'badge-red' }[status] || 'badge-grey';
}

async function setUserRole(profileId, role) {
  if (!confirm(`Change this user's role to ${role}?`)) return;
  const { error } = await myplatform.from('profiles').update({ role }).eq('id', profileId);
  if (error) { showError(errorMessage(error)); return; }
  showSuccess('Role updated.');
  loadUsers();
}

// -------------------------------------------------------- COMMODITIES ----
// The commodity list drives the dropdown on every listing form. Deleting one
// does NOT change listings that already reference it: listings.commodity is
// plain text, not a foreign key, so historic listings keep their commodity
// name. The UI warns when a commodity is still in use so an Operator isn't
// surprised by that.

let COMMODITY_CACHE = [];

function wireCommodities() {
  document.getElementById('add-commodity-btn').addEventListener('click', addCommodity);

  // Enter in the name box should add, not submit anything unexpected.
  document.getElementById('new-commodity-name').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); addCommodity(); }
  });

  document.getElementById('commodity-search').addEventListener('input', renderCommodities);
}

async function addCommodity() {
  // One press at a time: this creates a row, and two presses created two.
  return withButtonBusy('add-commodity-btn', 'Adding…', addCommodityNow);
}

async function addCommodityNow() {
  const input = document.getElementById('new-commodity-name');
  const name = input.value.trim();
  if (!name) { showError('Enter a commodity name.'); return; }

  // Case-insensitive duplicate check up front, so the Operator gets a clear
  // message instead of a raw unique-constraint error from Postgres.
  if (COMMODITY_CACHE.some(c => c.name.toLowerCase() === name.toLowerCase())) {
    showError(`"${name}" is already in the list.`);
    return;
  }

  // sort_order is left null: the list is alphabetised in the client by
  // sortCommodities(), and a hard 999 here would pin every new commodity to
  // the bottom for anything still ordering by the column.
  const { error } = await myplatform.from('commodities')
    .insert({ name, created_by: CURRENT_PROFILE.id, sort_order: null });
  if (error) { showError(errorMessage(error)); return; }
  await logOpActivity('commodity_added', { name });
  input.value = '';
  showSuccess(`Added "${name}".`);
  loadCommodities();
}

async function loadCommodities() {
  const fresh = renderToken('op:loadCommodities');
  const container = document.getElementById('commodities-list');
  container.innerHTML = '<p class="empty-state">Loading…</p>';

  const { data, error } = await myplatform.from('commodities').select('*');
  if (!fresh()) return;
  if (error) { container.innerHTML = `<p class="empty-state">${escapeHtml(errorMessage(error))}</p>`; return; }

  COMMODITY_CACHE = sortCommodities(data);

  // How many listings currently use each commodity name, so the Operator can
  // see what a deletion would leave behind.
  const { data: listings } = await myplatform.from('listings').select('commodity');
  if (!fresh()) return;
  const usage = {};
  (listings || []).forEach(l => {
    const key = (l.commodity || '').toLowerCase();
    usage[key] = (usage[key] || 0) + 1;
  });
  COMMODITY_CACHE.forEach(c => { c.usage = usage[c.name.toLowerCase()] || 0; });

  renderCommodities();
}

function renderCommodities() {
  const container = document.getElementById('commodities-list');
  const filter = document.getElementById('commodity-search').value.trim().toLowerCase();
  const rows = filter
    ? COMMODITY_CACHE.filter(c => c.name.toLowerCase().includes(filter))
    : COMMODITY_CACHE;

  document.getElementById('commodity-count').textContent =
    `${rows.length} of ${COMMODITY_CACHE.length} shown`;

  if (!COMMODITY_CACHE.length) {
    container.innerHTML = '<p class="empty-state">No commodities yet. Add one above, or run sql/seed_commodities.sql to load the standard list.</p>';
    return;
  }
  if (!rows.length) { container.innerHTML = '<p class="empty-state">No commodity matches that filter.</p>'; return; }

  container.innerHTML = '';
  rows.forEach(c => {
    const row = document.createElement('div');
    row.className = 'list-row';
    row.innerHTML = `
      <div class="list-row-top">
        <span class="list-row-title">${escapeHtml(c.name)}</span>
        <span class="row" style="gap:6px;">
          ${c.usage > 0 ? `<span class="badge badge-blue">${c.usage} listing${c.usage === 1 ? '' : 's'}</span>` : ''}
          <button class="btn btn-danger btn-small" data-del-commodity="${c.id}" data-name="${escapeHtml(c.name)}" data-usage="${c.usage}">Remove</button>
        </span>
      </div>
    `;
    container.appendChild(row);
  });

  container.querySelectorAll('[data-del-commodity]').forEach(b =>
    b.addEventListener('click', () => deleteCommodity(b.dataset.delCommodity, b.dataset.name, Number(b.dataset.usage))));
}

async function deleteCommodity(id, name, usage) {
  const warning = usage > 0
    ? `"${name}" is used by ${usage} existing listing${usage === 1 ? '' : 's'}.\n\n` +
      `Those listings keep the name "${name}" — nothing is deleted from them — but ` +
      `it will no longer appear in the dropdown for new listings.\n\nRemove it from the list?`
    : `Remove "${name}" from the commodity list?`;
  if (!confirm(warning)) return;

  const { error } = await myplatform.from('commodities').delete().eq('id', id);
  if (error) { showError(errorMessage(error)); return; }
  await logOpActivity('commodity_removed', { name });
  showSuccess(`Removed "${name}".`);
  loadCommodities();
}

// ------------------------------------------------------------- MAILBOX ----
async function loadOperatorMailbox() {
  const fresh = renderToken('op:loadOperatorMailbox');
  const container = document.getElementById('operator-mailbox-list');
  container.innerHTML = '<p class="empty-state">Loading…</p>';

  // NOTE: unbounded. This fetches every message ever sent and renders all of
  // them. The per-row queries that used to make that slow are gone, but the
  // fetch itself still grows without limit, and so does the DOM. Paginating it
  // is not a batching change - it needs a page size, controls, and a decision
  // about whether "pending_review" rows should always be on the first page -
  // so it is left alone deliberately rather than half-done here. The same is
  // true of loadMailbox() in js/app.js and loadActivityLog() below, which at
  // least caps itself at 200.
  const { data, error } = await myplatform.rpc('operator_messages');   // newest first; the only way to read who wrote a message (sql/119)
  if (!fresh()) return;
  if (error) { container.innerHTML = `<p class="empty-state">${escapeHtml(errorMessage(error))}</p>`; return; }
  if (!data.length) { container.innerHTML = '<p class="empty-state">No messages yet.</p>'; return; }

  // Who wrote each message, so a reply's target can be resolved without a
  // round trip: the operator's own query above already returned every row.
  const senderOf = new Map(data.map(m => [m.id, m.sender_id]));

  // Reference number and owner for every listing named in the mailbox,
  // batched. This needs user_id as well as reference_number, so it cannot use
  // referenceNumbersFor(). Chunked for the same reason that helper is — the
  // message list is unbounded, so this id list is too.
  const listingById = new Map();
  const listingIds = [...new Set(data.map(m => m.listing_id).filter(Boolean))];
  for (const part of chunked(listingIds)) {
    const { data: ls, error: lErr } = await myplatform
      .from('listings').select('id,reference_number,type,user_id,poster_role,principal_kind').in('id', part);
    if (!fresh()) return;
    if (lErr) { container.innerHTML = `<p class="empty-state">${escapeHtml(errorMessage(lErr))}</p>`; return; }
    (ls || []).forEach(l => listingById.set(l.id, l));
  }

  // Everybody who wrote a message or may receive one: the writers, and the owners of the listings.
  const people = await peopleById([...data.map(m => m.sender_id), ...[...listingById.values()].map(l => l.user_id)]);
  if (!fresh()) return;

  container.innerHTML = '';
  for (const m of data) {
    let refLabel = '(no listing)', ownerId = null;
    if (m.listing_id) {
      const l = listingById.get(m.listing_id);
      if (l) { refLabel = l.reference_number; ownerId = l.user_id; }
    }

    // An opening enquiry goes to the listing owner. A reply goes to whoever
    // wrote the message it answers — which on a reply is NOT the owner, since
    // the owner is the one replying. Deriving this from the listing was the
    // bug: it sent a reply back to its own author. See sql/009.
    let targetId = ownerId;
    let targetKind = 'owner';
    if (m.in_reply_to && senderOf.has(m.in_reply_to)) {
      targetId = senderOf.get(m.in_reply_to);
      targetKind = 'sender';
    }
    const listing = listingById.get(m.listing_id);
    const from = partyLabel(people.get(m.sender_id), listing);
    const to = targetId ? partyLabel(people.get(targetId), listing) : 'not known: the message has no listing';

    // Two outcomes only (owner, 30 Dec 2026): a message for another member is forwarded or its writer hears from the Operator. An answer to the
    // Operator's own message has nobody to go to and nothing waiting: Reply only, and a label that says so.
    const waiting = m.status === 'pending_review' || m.status === 'on_hold';
    const target = people.get(targetId);
    const forOperator = !!target && target.role === 'operator';
    const canForward = !!targetId && !forOperator;

    const row = document.createElement('div');
    row.className = 'list-row';
    row.innerHTML = `
      <div class="list-row-top">
        <span class="list-row-title">Re: ${escapeHtml(refLabel)}</span>
        <span class="badge ${waiting && forOperator ? 'badge-blue' : 'badge-grey'}">${waiting && forOperator ? 'Answer to you' : statusLabel(m.status)}</span>
      </div>
      <div data-parties><strong>From:</strong> ${escapeHtml(from)}<br><strong>To:</strong> ${escapeHtml(to)}</div>
      <div data-message-body style="background:#fff;border:2px solid #7f9dbf;border-radius:8px;padding:12px 14px;margin:12px 0;white-space:pre-wrap;overflow-wrap:anywhere;">${escapeHtml(m.body)}</div>
      ${translateControlHtml()}
      <div class="list-row-meta">${formatDateTime(m.created_at)}</div>
      ${waiting ? `
        <div class="row" style="margin-top:4px;">
          ${canForward ? `<button class="btn btn-primary btn-small" data-forward="${m.id}" data-listing="${m.listing_id || ''}" data-owner="${targetId || ''}" data-sender="${m.sender_id}" data-target-kind="${targetKind}" data-from="${escapeHtml(from)}" data-to="${escapeHtml(to)}" data-ref="${escapeHtml(refLabel)}">${targetKind === 'sender' ? 'Forward Reply' : 'Forward to Owner'}</button>` : ''}
          <button class="btn btn-secondary btn-small" data-reply="${m.id}" data-sender="${m.sender_id}" data-listing2="${m.listing_id || ''}">Reply</button>
        </div>` : ''}
    `;
    container.appendChild(row);
    wireTranslateControl(row.querySelector('[data-translate-btn]'), row.querySelector('[data-translate-to]'),
      row.querySelector('[data-translation]'), () => m.body);

    // Wire each row as it is built. The loop no longer awaits anything - the
    // listing lookup above is now a single batched query - so this could just
    // as well run after it; keeping it per-row means a row is never on screen
    // with its buttons enabled and not yet listening, which is the state that
    // used to swallow a click silently when every iteration awaited.
    row.querySelectorAll('[data-forward]').forEach(b => {
      FORWARD_BODIES.set(b.dataset.forward, m.body);
      b.addEventListener('click', () => openForwardModal(b));
    });
    row.querySelectorAll('[data-reply]').forEach(b => b.addEventListener('click', () => openReplyModal(b)));
  }
}

function wireForwardModal() {
  document.getElementById('forward-cancel-btn').addEventListener('click', () => document.getElementById('forward-modal').classList.add('hidden'));
  document.getElementById('forward-confirm-btn').addEventListener('click', confirmForward);
  document.getElementById('forward-rewrite-btn').addEventListener('click', askMemberToRewrite);
  document.getElementById('forward-rewrite-reason').addEventListener('change', showRewriteButton);
  FORWARD_TRANSLATE_RESET = wireTranslateControl(document.getElementById('forward-translate-btn'),
    document.getElementById('forward-translate-to'), document.getElementById('forward-translation'),
    () => (FORWARD_TARGET ? FORWARD_TARGET.originalBody : ''),
    // A translation going on or off screen changes whether Forward is allowed (it must hold no contact details).
    () => renderForwardEditor());
}

/** The translation the Operator is looking at in the forward window, to be sent below the original, or null.
 *  Only a real translation counts: hidden, or the "not available" sentence, means the original goes alone. */
function forwardTranslationShown() {
  if (!FORWARD_TRANSLATE_RESET.isShown || !FORWARD_TRANSLATE_RESET.isShown()) return null;
  const text = FORWARD_TRANSLATE_RESET.shownText().trim();
  return text ? { text, lang: FORWARD_TRANSLATE_RESET.lang() } : null;
}

// ----------------------------------------------------------- TRANSLATE ----
// Owner, 19 Nov 2026 (docs/AGREED-2026-11-19-translate.md): an Operator-only Translate button for a message. It is
// pressed, never automatic; the original message is never replaced; the translation is not stored anywhere and no
// member sees it. The console is English only. The wording of this control ("Translate", "to English / Spanish",
// "Hide translation") was taken from the mockup and is NOT yet confirmed by the owner.
// The text goes to the operator-translate Edge Function, which accepts only an approved Operator.

const TRANSLATE_UNAVAILABLE = 'Translation is not available right now. Please try again later.';
let FORWARD_TRANSLATE_RESET = () => {};

function translateControlHtml() {
  return `
      <div class="row" style="margin-top:4px;align-items:center;gap:8px;">
        <button class="btn btn-secondary btn-small" data-translate-btn type="button">Translate</button>
        <label class="text-muted" style="margin:0;white-space:nowrap;">to
          <select data-translate-to style="width:auto;max-width:130px;"><option value="en">English</option><option value="es">Spanish</option></select></label>
      </div>
      <div data-translation hidden style="background:#eef7ee;border:1px solid #b9dcb9;border-radius:8px;padding:6px 10px;margin:6px 0;white-space:pre-wrap;"></div>`;
}

/** The translation, or null for any failure (no session, a refusal, the allowance used up, the service down). */
async function operatorTranslateText(text, target) {
  try {
    const { data: { session } } = await myplatform.auth.getSession();
    if (!session) return null;
    const res = await fetch(`${SUPABASE_URL}/functions/v1/operator-translate`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_PUBLISHABLE_KEY,
        Authorization: `Bearer ${session.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ text, source_lang: target === 'en' ? 'es' : 'en', target_lang: target }),
    });
    if (!res.ok) return null;
    const body = await res.json();
    return typeof body.translated_text === 'string' && body.translated_text ? body.translated_text : null;
  } catch (e) {
    return null;
  }
}

/** Wires one Translate button, its language drop-down and its result box. Pressing again hides the result;
 *  changing the language hides it too. Returns a function that puts the control back as it was; that function
 *  also answers isShown() (a real translation is on show, not the "not available" sentence), shownText() and
 *  lang(). onChange, when given, runs whenever a translation appears or goes away. */
function wireTranslateControl(btn, select, box, getText, onChange) {
  let shown = false;
  const changed = () => { if (onChange) onChange(); };
  const reset = () => { box.hidden = true; box.textContent = ''; shown = false; btn.textContent = 'Translate'; changed(); };
  reset.isShown = () => shown;
  reset.shownText = () => box.textContent;
  reset.lang = () => select.value;
  btn.addEventListener('click', async () => {
    if (btn.disabled) return;
    if (shown) { reset(); return; }
    const text = getText();
    if (!text) return;
    btn.disabled = true; select.disabled = true;
    const out = await operatorTranslateText(text, select.value);
    btn.disabled = false; select.disabled = false;
    box.textContent = out === null ? TRANSLATE_UNAVAILABLE : out;
    box.hidden = false;
    if (out !== null) { shown = true; btn.textContent = 'Hide translation'; changed(); }
  });
  select.addEventListener('change', reset);
  return reset;
}

function openForwardModal(btn) {
  if (!btn.dataset.owner) {
    showError('There is nobody to forward this message to — it has no listing owner and is not a reply to anyone.');
    return;
  }
  // A message must never be forwarded to the person who wrote it. This is the
  // exact failure the old listing-derived target produced on every reply, so
  // it is guarded rather than merely avoided.
  if (btn.dataset.owner === btn.dataset.sender) {
    showError('That would send this message back to the person who wrote it.');
    return;
  }

  FORWARD_TARGET = {
    messageId: btn.dataset.forward,
    listingId: btn.dataset.listing,
    toUserId: btn.dataset.owner,
    senderId: btn.dataset.sender,
    refLabel: btn.dataset.ref,
    originalBody: FORWARD_BODIES.get(btn.dataset.forward) || '',
  };
  FORWARD_TRANSLATE_RESET();   // before the check below: a translation left from another message must not count
  document.getElementById('forward-edit').value = FORWARD_TARGET.originalBody;
  renderForwardEditor();

  document.getElementById('forward-target-info').innerHTML =
    `<strong>From:</strong> ${escapeHtml(btn.dataset.from)}<br><strong>To:</strong> ${escapeHtml(btn.dataset.to)}<br>`
    + escapeHtml(btn.dataset.targetKind === 'sender'
      ? `This is the answer to their message about ${FORWARD_TARGET.refLabel}.`
      : `They are the owner of ${FORWARD_TARGET.refLabel}.`);
  document.getElementById('forward-modal').classList.remove('hidden');
}

async function confirmForward() {
  // The message box is read-only: the Operator forwards exactly what the member
  // wrote, or does not forward it. A message with contact details is refused
  // here too, but its Forward button is already disabled (see renderForwardEditor).
  const text = document.getElementById('forward-edit').value.trim();
  if (!text) { showError('The message is empty. Write something to forward.'); return; }
  if (findContacts(text).length) return;
  const shown = forwardTranslationShown();
  if (shown && findContacts(shown.text).length) return;
  // One press at a time: each path creates a row, and two presses created two.
  return withButtonBusy('forward-confirm-btn', 'Forwarding…', confirmForwardNow);
}

// Contact details a member must not see from another member: email addresses,
// web addresses and phone numbers. Used only to highlight them for the Operator
// and to refuse a forward that still carries one. The Operator's judgement still
// decides what else to remove.
const CONTACT_PATTERNS = [
  /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,            // email
  /(?:https?:\/\/|www\.)\S+/gi,                                // web address
];
const MIN_PHONE_DIGITS = 10; // 2026-11-04 and 1 000 000 have fewer; a phone number has more

// Amounts and dates are not phone numbers (sql/125: the database reads them the same way, and js/demo/mock-supabase.js carries a copy;
// scripts/check-contact-numbers.js holds all three to one list of examples).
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

function findContacts(text) {
  const hits = [];
  CONTACT_PATTERNS.forEach((re) => {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text)) !== null) {
      hits.push({ start: m.index, end: m.index + m[0].length });
    }
  });
  return hits.concat(findPhones(text)).sort((a, b) => a.start - b.start);
}

/** Shows the edited text with every contact detail in red, and says how many. */
function renderForwardEditor() {
  const text = document.getElementById('forward-edit').value;
  const hits = findContacts(text);
  let html = '', at = 0;
  hits.forEach(h => {
    if (h.start < at) return; // overlapping match: already shown in red
    html += escapeHtml(text.slice(at, h.start))
      + `<mark class="contact-flag" style="background:#fee2e2;color:#b91c1c;font-weight:600;">${escapeHtml(text.slice(h.start, h.end))}</mark>`;
    at = h.end;
  });
  html += escapeHtml(text.slice(at));
  document.getElementById('forward-preview').innerHTML = html;
  // The translation that would be sent below the message is checked the same way (batch 2 point 2): a translation must
  // not carry a phone number or an address through. Hiding the translation lets the original go on its own.
  const shown = forwardTranslationShown();
  const translationHits = shown ? findContacts(shown.text) : [];
  document.getElementById('forward-flags').textContent = hits.length
    ? `${hits.length} contact detail(s) highlighted in red. This message cannot be forwarded.`
    : translationHits.length
      ? `${translationHits.length} contact detail(s) in the translation. It cannot be forwarded with them: hide the translation to forward the message alone.`
      : '';
  // A message with contact details cannot be forwarded: Forward is disabled and
  // the rewrite request is ready with that reason. Any other message has no reason until the Operator picks one.
  document.getElementById('forward-confirm-btn').disabled = hits.length > 0 || translationHits.length > 0;
  document.getElementById('forward-rewrite-reason').value = hits.length ? 'contact' : '';
  showRewriteButton();
}

/** "Ask member to rewrite" needs a reason: the member is told why (Terms, section 7). */
function showRewriteButton() {
  document.getElementById('forward-rewrite-btn').disabled = !document.getElementById('forward-rewrite-reason').value;
}

async function confirmForwardNow() {
  // The translation on screen, if there is a real one, is stored with the forward and shown to the recipient below the
  // original (sql/073). The Operator cannot edit it; it is sent exactly as it was shown.
  const shown = forwardTranslationShown();
  const row = { message_id: FORWARD_TARGET.messageId, operator_id: CURRENT_PROFILE.id, to_user_id: FORWARD_TARGET.toUserId };
  if (shown) { row.translation = shown.text; row.translation_lang = shown.lang; }
  const { error: e1 } = await myplatform.from('message_forward_log').insert(row);
  if (e1) { showError(errorMessage(e1)); return; }
  const { error: e2 } = await myplatform.from('messages').update({ status: 'forwarded' }).eq('id', FORWARD_TARGET.messageId);
  if (e2) { showError(errorMessage(e2)); return; }
  await myplatform.from('notifications').insert({
    user_id: FORWARD_TARGET.toUserId, type: 'message_forwarded',
    message: `A message was forwarded to you regarding ${FORWARD_TARGET.refLabel}.`, related_id: FORWARD_TARGET.listingId
  });
  document.getElementById('forward-modal').classList.add('hidden');
  showSuccess('Message forwarded.');
  loadOperatorMailbox();
}

// The text a member receives when a message is not forwarded: one per reason section 7 of the Terms allows. Fixed wording in the
// member's own language: the Operator cannot change it. The respectful-communication text is the owner's (29 Dec 2026).
const REWRITE_REQUEST_TEXTS = {
  contact: {
    en: 'Your message could not be forwarded because it contains contact details. Please send it again without them. All communication stays within MyPlatform until an introduction is made.',
    es: 'Su mensaje no se ha podido transmitir porque contiene datos de contacto. Le rogamos que lo envíe de nuevo sin ellos. Toda la comunicación permanece dentro de MyPlatform hasta que se realice una presentación.',
  },
  respect: {
    en: 'Your message could not be forwarded because it does not meet the respectful communication requirements in section 7 of the Terms. Please submit a revised message in a professional and businesslike manner.',
    es: 'Su mensaje no se ha podido transmitir porque no cumple los requisitos de comunicación respetuosa de la sección 7 de los Términos. Le rogamos que envíe un mensaje revisado, redactado de manera profesional y propia del ámbito empresarial.',
  },
};

async function askMemberToRewrite() {
  return withButtonBusy('forward-rewrite-btn', 'Sending…', askMemberToRewriteNow);
}

/** The message is not forwarded. The member gets a reply with the fixed text,
 *  the original is marked 'denied' so it is never delivered, and the activity
 *  log keeps the original body (sql/051). */
async function askMemberToRewriteNow() {
  const original = FORWARD_TARGET;
  const reason = document.getElementById('forward-rewrite-reason').value;
  const texts = REWRITE_REQUEST_TEXTS[reason];
  if (!texts) { showError('Choose the reason first.'); return; }
  const { data: sender } = await myplatform.from('profiles').select('language').eq('id', original.senderId).maybeSingle();
  const language = sender && sender.language === 'es' ? 'es' : 'en';
  // The denial is recorded FIRST. If it cannot be recorded (for example the
  // database refuses the status), nothing is sent to the member at all. If the
  // reply or its forward log fails after that, the denial is taken back.
  const { error: e0 } = await myplatform.from('messages').update({ status: 'denied' }).eq('id', original.messageId);
  if (e0) { showError(errorMessage(e0)); return; }
  const undoDenial = () => myplatform.from('messages').update({ status: 'pending_review' }).eq('id', original.messageId);

  const { data: newMsg, error: e1 } = await myplatform.from('messages').insert({
    sender_id: CURRENT_PROFILE.id, listing_id: original.listingId || null,
    in_reply_to: original.messageId, body: texts[language], status: 'pending_review'
  }).select('id').single();
  if (e1) { await undoDenial(); showError(errorMessage(e1)); return; }

  const { error: e2 } = await myplatform.from('message_forward_log').insert({
    message_id: newMsg.id, operator_id: CURRENT_PROFILE.id, to_user_id: original.senderId
  });
  if (e2) { await undoDenial(); showError(errorMessage(e2)); return; }

  await myplatform.from('messages').update({ status: 'forwarded' }).eq('id', newMsg.id);

  const { error: e4 } = await myplatform.rpc('record_activity', {
    p_action: 'message_rewrite_requested',
    p_details: {
      original_message_id: original.messageId,
      reply_message_id: newMsg.id,
      to_user_id: original.senderId,
      original_body: original.originalBody,
      reason,
    },
  });
  if (e4) console.error('Rewrite request was sent but not logged:', e4);

  await myplatform.from('notifications').insert({
    user_id: original.senderId, type: 'message_reply', message: 'An Operator replied to your message.'
  });
  document.getElementById('forward-modal').classList.add('hidden');
  showSuccess('Reply sent.');
  loadOperatorMailbox();
}

function wireReplyModal() {
  document.getElementById('reply-cancel-btn').addEventListener('click', () => document.getElementById('reply-modal').classList.add('hidden'));
  document.getElementById('reply-send-btn').addEventListener('click', confirmReply);
}

function openReplyModal(btn) {
  REPLY_TARGET = { originalMessageId: btn.dataset.reply, senderId: btn.dataset.sender, listingId: btn.dataset.listing2 };
  document.getElementById('reply-body').value = '';
  document.getElementById('reply-modal').classList.remove('hidden');
}

async function confirmReply() {
  // One press at a time: this creates a row, and two presses created two.
  return withButtonBusy('reply-send-btn', 'Sending…', confirmReplyNow);
}

async function confirmReplyNow() {
  const body = document.getElementById('reply-body').value.trim();
  if (!body) { showError('Write a reply first.'); return; }

  // The operator's own reply answers a specific message, so it carries the
  // same in_reply_to link a participant's reply does. Leaving it null was the
  // listing-derived target coming back through a different door: the reply
  // would land in this very mailbox offering "Forward to Owner", and the owner
  // is not who it was written for. See sql/009.
  const { data: newMsg, error: e1 } = await myplatform.from('messages').insert({
    sender_id: CURRENT_PROFILE.id, listing_id: REPLY_TARGET.listingId || null,
    in_reply_to: REPLY_TARGET.originalMessageId || null,
    body, status: 'pending_review'
  }).select('id').single();
  if (e1) { showError(errorMessage(e1)); return; }

  const { error: e2 } = await myplatform.from('message_forward_log').insert({
    message_id: newMsg.id, operator_id: CURRENT_PROFILE.id, to_user_id: REPLY_TARGET.senderId
  });
  if (e2) { showError(errorMessage(e2)); return; }

  // Delivered in the same action, so it is not pending anything. Marked only
  // after the forward log succeeded, the way confirmForward does it, so a
  // failed log never leaves a message claiming to have been forwarded.
  await myplatform.from('messages').update({ status: 'forwarded' }).eq('id', newMsg.id);
  await myplatform.from('messages').update({ status: 'replied' }).eq('id', REPLY_TARGET.originalMessageId);
  await myplatform.from('notifications').insert({
    user_id: REPLY_TARGET.senderId, type: 'message_reply', message: 'An Operator replied to your message.'
  });
  document.getElementById('reply-modal').classList.add('hidden');
  showSuccess('Reply sent.');
  loadOperatorMailbox();
}

// --------------------------------------------------------------- DEALS ----
// sql/035. The stage dates are stamped by the database; this page sends only
// the stage and the answers, and every change it saves lands in deal_history.
const DEAL_STAGES = { negotiating: 'Negotiating', agreed: 'Agreed', introduced: 'Introduced', closed: 'Closed' };
const DEAL_ANSWERS = {
  offer_real:   { label: 'Offer / client', options: { real: 'Real', did_not_happen: "Didn't materialise", not_genuine: 'Not genuine' } },
  deal_result:  { label: 'Deal', options: { closed: 'Closed', fell_through: 'Fell through', open: 'Still open' } },
};

function dealSelect(id, field, current) {
  const opts = Object.entries(DEAL_ANSWERS[field].options).map(([v, l]) =>
    `<option value="${v}" ${v === current ? 'selected' : ''}>${escapeHtml(l)}</option>`).join('');
  return `<label>${escapeHtml(DEAL_ANSWERS[field].label)}
    <select data-deal-field="${field}" data-deal="${id}"><option value="">Not recorded</option>${opts}</select></label>`;
}

/** What is typed in the deal files and not saved yet: field element's "deal|field" -> value. Saving one file draws the whole list again,
 *  and what stood unsaved in the others is put back (Item 209). */
const UNSAVED_DEALS = new Map();
const dealFieldKey = (el) => `${el.dataset.deal}|${el.dataset.dealField}`;

/** What the field held when the list was drawn. */
function dealFieldBefore(el) {
  return el.tagName === 'SELECT' ? ([...el.options].find(o => o.defaultSelected) || el.options[0]).value : el.defaultValue;
}

/** Everything typed and not saved, kept while the list is drawn again: after a save, and after a look at another page (Items 209 and 218). */
function rememberUnsavedDeals(savedId, sent = {}) {
  document.querySelectorAll('#deals-list [data-deal-field]').forEach(el => {
    const field = el.dataset.dealField;
    const before = el.dataset.deal === savedId && field in sent ? (sent[field] ?? '') : dealFieldBefore(el);
    if (el.value.trim() !== before.trim()) UNSAVED_DEALS.set(dealFieldKey(el), el.value);
  });
}

function putBackUnsavedDeals() {
  document.querySelectorAll('#deals-list [data-deal-field]').forEach(el => {
    if (UNSAVED_DEALS.has(dealFieldKey(el))) el.value = UNSAVED_DEALS.get(dealFieldKey(el));
  });
  UNSAVED_DEALS.clear();
}

async function loadDeals(savedId, sent) {
  rememberUnsavedDeals(savedId, sent);
  const fresh = renderToken('op:loadDeals');
  loadKeptMessages();
  loadClosedFiles();
  const container = document.getElementById('deals-list');
  container.innerHTML = '<p class="empty-state">Loading…</p>';
  const { data, error } = await myplatform.from('deals').select('*').order('opened_at', { ascending: false });
  if (!fresh()) return;
  if (error) { container.innerHTML = `<p class="empty-state">${escapeHtml(errorMessage(error))}</p>`; return; }
  if (!data.length) { container.innerHTML = '<p class="empty-state">No deal files yet. One opens when you first forward a member\'s message about a listing.</p>'; return; }

  const ids = [...new Set(data.flatMap(d => [d.owner_id, d.counterparty_id]).filter(Boolean))];
  const names = new Map();
  for (const part of chunked(ids)) {
    const { data: ps } = await myplatform.from('profiles').select('id,first_name,last_name,company').in('id', part);
    if (!fresh()) return;
    (ps || []).forEach(p => names.set(p.id, personName(p) + (p.company ? ` (${p.company})` : '')));
  }
  const nameOf = (id) => ((id && names.get(id)) || 'Deleted member');

  container.innerHTML = '';
  for (const d of data) {
    const row = document.createElement('div');
    row.className = 'list-row';
    row.dataset.dealRow = d.id;
    const dates = [`opened ${formatDate(d.opened_at)}`,
      d.agreed_at && `agreed ${formatDate(d.agreed_at)}`,
      d.introduced_at && `introduced ${formatDate(d.introduced_at)}`,
      d.closed_at && `closed ${formatDate(d.closed_at)}`].filter(Boolean).join(' · ');
    row.innerHTML = `
      <div class="list-row-top">
        <span class="list-row-title">${escapeHtml(d.listing_ref)} · ${escapeHtml(nameOf(d.owner_id))} ↔ ${escapeHtml(nameOf(d.counterparty_id))}</span>
        <span class="badge badge-grey" data-deal-stage="${d.id}">${escapeHtml(DEAL_STAGES[d.stage])}</span>
      </div>
      <div class="list-row-meta">${escapeHtml(dates)}</div>
      <div class="row" style="margin-top:6px; flex-wrap:wrap; gap:8px;">
        <label>Stage <select data-deal-field="stage" data-deal="${d.id}">${Object.entries(DEAL_STAGES).map(([v, l]) =>
          `<option value="${v}" ${v === d.stage ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label>Commission agreement signed on
          <input type="date" data-deal-field="commission_signed_on" data-deal="${d.id}" value="${escapeHtml(d.commission_signed_on || '')}"></label>
        ${Object.keys(DEAL_ANSWERS).map(f => dealSelect(d.id, f, d[f])).join('')}
      </div>
      <label style="display:block; margin-top:6px;">Note
        <textarea data-deal-field="note" data-deal="${d.id}" maxlength="2000" rows="2">${escapeHtml(d.note || '')}</textarea></label>
      <div class="row" style="margin-top:4px;">
        <button class="btn btn-primary btn-small" data-save-deal="${d.id}">Save</button>
        <button class="btn btn-secondary btn-small" data-read-deal="${d.id}">Read</button>
        <button class="btn btn-secondary btn-small" data-deal-history="${d.id}">History</button>
      </div>
      <div class="stack hidden" data-history-for="${d.id}"></div>
    `;
    container.appendChild(row);
  }
  putBackUnsavedDeals();
  container.querySelectorAll('[data-read-deal]').forEach(b => {
    const d = data.find(x => x.id === b.dataset.readDeal);
    b.addEventListener('click', () => toggleCardRead(b, b.closest('.list-row'), 'data-deal-read', async () => {
      // The listing a deal file is about; the file keeps its reference when the listing goes (listing_id is then null).
      const { data: l, error: lErr } = d.listing_id
        ? await myplatform.from('listings').select('*').eq('id', d.listing_id).maybeSingle()
        : { data: null, error: null };
      if (lErr) { showError(errorMessage(lErr)); return null; }
      if (!l) return { html: `<div class="list-row-meta" data-read-gone>The listing ${escapeHtml(d.listing_ref)} is no longer on the platform.</div>`, listings: [] };
      return { html: listingReadHtml(l), listings: [l] };
    }));
  });
  container.querySelectorAll('[data-save-deal]').forEach(b =>
    b.addEventListener('click', () => withButtonBusy(b, 'Saving…', () => saveDeal(b.dataset.saveDeal))));
  container.querySelectorAll('[data-deal-history]').forEach(b =>
    b.addEventListener('click', () => showDealHistory(b.dataset.dealHistory)));
}

/** sql/103: the forwarded messages of members who were deleted. Only the admin seat may read them; with none to show the card stays away. */
async function loadKeptMessages() {
  const fresh = renderToken('op:loadKeptMessages');
  const card = document.getElementById('kept-messages-card');
  const { data, error } = await myplatform.from('kept_messages').select('*').order('forwarded_at', { ascending: false });
  if (!fresh()) return;
  if (error) console.error('[myplatform] kept messages', error.message);
  card.classList.toggle('hidden', !error && !(data || []).length);
  const who = (name, company) => name + (company ? ` (${company})` : '');
  document.getElementById('kept-messages-list').innerHTML = error
    ? `<p class="empty-state">${escapeHtml(errorMessage(error))}</p>`
    : data.map(k => `
      <div class="list-row" data-kept="${k.forward_id}">
        <div class="list-row-top"><span class="list-row-title">${escapeHtml(k.listing_ref || 'No listing')}${k.commodity ? ` · ${escapeHtml(k.commodity)}` : ''}</span></div>
        <div class="list-row-meta">${escapeHtml(who(k.sender_name, k.sender_company))} → ${escapeHtml(who(k.receiver_name, k.receiver_company))}</div>
        <div class="list-row-meta">written ${escapeHtml(formatDateTime(k.written_at))} · forwarded ${escapeHtml(formatDateTime(k.forwarded_at))}</div>
        ${k.subject ? `<p><strong>${escapeHtml(k.subject)}</strong></p>` : ''}
        <p style="white-space:pre-wrap;">${escapeHtml(k.body)}</p>
        ${k.translation ? `<div class="list-row-meta">Translation sent with it:</div><p style="white-space:pre-wrap;">${escapeHtml(k.translation)}</p>` : ''}
      </div>`).join('');
}

/** sql/118: the closed file of each deleted member. Only the admin seat may read them; with none to show the card stays away. */
async function loadClosedFiles() {
  const fresh = renderToken('op:loadClosedFiles');
  const card = document.getElementById('closed-files-card');
  const { data, error } = await myplatform.from('closed_files').select('*').order('deleted_at', { ascending: false });
  if (!fresh()) return;
  if (error) console.error('[myplatform] closed files', error.message);
  card.classList.toggle('hidden', !error && !(data || []).length);
  const part = (title, rows) => rows.length ? `<details><summary>${escapeHtml(title)} (${rows.length})</summary>${rows.join('')}</details>` : '';
  document.getElementById('closed-files-list').innerHTML = error
    ? `<p class="empty-state">${escapeHtml(errorMessage(error))}</p>`
    : data.map(f => `
      <div class="list-row" data-closed-file="${escapeHtml(f.profile_id)}">
        <div class="list-row-top"><span class="list-row-title">${escapeHtml(f.name)}${f.company ? ` (${escapeHtml(f.company)})` : ''}</span></div>
        <div class="list-row-meta">${escapeHtml([f.email, f.country].filter(Boolean).join(' · '))}</div>
        <div class="list-row-meta">registered ${escapeHtml(formatDate(f.registered_at))} · deleted ${escapeHtml(formatDateTime(f.deleted_at))}</div>
        <p style="white-space:pre-wrap;"><strong>Reason:</strong> ${escapeHtml(f.reason)}</p>
        ${part('Listings', f.listings.map(l => `<div class="list-row-meta" style="margin-top:8px;"><strong>${escapeHtml(l.reference_number)} · ${escapeHtml(l.commodity)}</strong></div>${listingReadHtml(l, false)}`))}
        ${part('Messages never forwarded', f.messages.map(m => `<div class="list-row-meta" style="margin-top:8px;">${escapeHtml([m.listing_ref || 'No listing', m.commodity].filter(Boolean).join(' · '))} · written ${escapeHtml(formatDateTime(m.written_at))}</div>${m.subject ? `<p><strong>${escapeHtml(m.subject)}</strong></p>` : ''}<p style="white-space:pre-wrap;">${escapeHtml(m.body)}</p>`))}
        ${part('Deal files', f.deals.map(d => `<div class="list-row-meta">${escapeHtml(d.listing_ref)} · ${escapeHtml(d.side)} · opened ${escapeHtml(formatDate(d.opened_at))}</div>`))}
      </div>`).join('');
}

async function saveDeal(id) {
  // Only what was changed here: the rest may have been changed from another seat since this page was drawn (Item 219).
  const patch = {};
  document.querySelectorAll(`[data-deal="${id}"]`).forEach(el => {
    const v = el.value.trim();
    if (v !== dealFieldBefore(el).trim()) patch[el.dataset.dealField] = v === '' ? null : v;
  });
  if (Object.keys(patch).length) {
    const { error } = await myplatform.from('deals').update(patch).eq('id', id);
    if (error) { showError(errorMessage(error)); return; }
  }
  showSuccess('Deal file saved.');
  loadDeals(id, patch);
}

async function showDealHistory(id) {
  const box = document.querySelector(`[data-history-for="${id}"]`);
  if (!box.classList.contains('hidden')) { box.classList.add('hidden'); return; }
  const { data, error } = await myplatform.from('deal_history').select('*').eq('deal_id', id).order('changed_at', { ascending: false });
  if (error) { box.innerHTML = `<p class="empty-state">${escapeHtml(errorMessage(error))}</p>`; box.classList.remove('hidden'); return; }
  const who = new Map();
  const ids = [...new Set((data || []).map(h => h.changed_by).filter(Boolean))];
  if (ids.length) {
    const { data: ps } = await myplatform.from('profiles').select('id,first_name,last_name').in('id', ids);
    (ps || []).forEach(p => who.set(p.id, personName(p)));
  }
  box.innerHTML = (data && data.length)
    ? data.map(h => `<div class="list-row-meta">${escapeHtml(formatDateTime(h.changed_at))} · ${escapeHtml(who.get(h.changed_by) || 'Unknown')}: ${escapeHtml(h.field)} ${escapeHtml(h.old_value ?? '—')} → ${escapeHtml(h.new_value ?? '—')}</div>`).join('')
    : '<p class="empty-state">No changes yet.</p>';
  box.classList.remove('hidden');
}

// ----------------------------------------------------------- SCORECARD ----
// sql/037. Counts only; the database computes no score, and neither does this.
async function loadScorecard() {
  const fresh = renderToken('op:loadScorecard');
  const tbody = document.getElementById('scorecard-tbody');
  tbody.innerHTML = '<tr><td colspan="6" class="empty-state">Loading…</td></tr>';
  const { data, error } = await myplatform.rpc('member_scorecard', { p_profile_id: null });
  if (!fresh()) return;
  if (error) { tbody.innerHTML = `<tr><td colspan="6" class="empty-state">${escapeHtml(errorMessage(error))}</td></tr>`; return; }
  if (!data || !data.length) { tbody.innerHTML = '<tr><td colspan="6" class="empty-state">Nothing recorded yet. Figures appear once deal files have outcomes.</td></tr>'; return; }

  const names = new Map();
  for (const part of chunked(data.map(r => r.profile_id))) {
    const { data: ps } = await myplatform.from('profiles').select('id,first_name,last_name,company').in('id', part);
    if (!fresh()) return;
    (ps || []).forEach(p => names.set(p.id, personName(p) + (p.company ? ` (${p.company})` : '')));
  }
  tbody.innerHTML = data.map(r => `
    <tr data-scorecard-for="${r.profile_id}">
      <td data-label="Member">${escapeHtml(names.get(r.profile_id) || 'Deleted member')}</td>
      <td data-label="Deals">${r.deals_as_poster} / ${r.deals_as_other}</td>
      <td data-label="Introduced">${r.introduced}</td>
      <td data-label="Closed / fell through">${r.closed_done} / ${r.fell_through}</td>
      <td data-label="Offer">${r.offer_real} / ${r.offer_did_not_happen} / ${r.offer_not_genuine}</td>
      <td data-label="Last change">${r.last_activity ? formatDate(r.last_activity) : '—'}</td>
    </tr>`).join('');
}

// ------------------------------------------------------------- MATCHES ----
async function loadMatches() {
  const fresh = renderToken('op:loadMatches');
  const container = document.getElementById('matches-list');
  container.innerHTML = '<p class="empty-state">Loading…</p>';
  const { data, error } = await myplatform.from('matches').select('*').neq('status', 'dismissed').order('created_at', { ascending: false });
  if (!fresh()) return;
  if (error) { container.innerHTML = `<p class="empty-state">${escapeHtml(errorMessage(error))}</p>`; return; }
  if (!data.length) { container.innerHTML = '<p class="empty-state">No match suggestions.</p>'; return; }

  // Both sides of every match in one batched query rather than two per row.
  const sideById = new Map();
  const sideIds = [...new Set(data.flatMap(m => [m.listing_a_id, m.listing_b_id]).filter(Boolean))];
  for (const part of chunked(sideIds)) {
    const { data: ls, error: sErr } = await myplatform
      .from('listings').select('id,reference_number,commodity,type,user_id,poster_role,principal_kind').in('id', part);
    if (!fresh()) return;
    if (sErr) { container.innerHTML = `<p class="empty-state">${escapeHtml(errorMessage(sErr))}</p>`; return; }
    (ls || []).forEach(l => sideById.set(l.id, l));
  }
  const people = await peopleById([...sideById.values()].map(l => l.user_id));
  if (!fresh()) return;

  container.innerHTML = '';
  let shown = 0;
  for (const m of data) {
    const a = sideById.get(m.listing_a_id);
    const b = sideById.get(m.listing_b_id);
    // A match whose listing has since been deleted is skipped, as before.
    if (!a || !b) continue;
    shown++;
    const row = document.createElement('div');
    row.className = 'list-row';
    row.innerHTML = `
      <div class="list-row-top">
        <span class="list-row-title">${escapeHtml(a.reference_number)} ↔ ${escapeHtml(b.reference_number)}</span>
        <span class="badge ${m.score === 'high' ? 'badge-green' : m.score === 'medium' ? 'badge-amber' : 'badge-grey'}">${m.score}</span>
      </div>
      <div data-parties>${[a, b].map(l => `<strong>${escapeHtml(l.reference_number)}:</strong> ${escapeHtml(partyLabel(people.get(l.user_id), l))}`).join('<br>')}</div>
      <div class="list-row-meta">${escapeHtml(a.commodity)} · ${formatDate(m.created_at)}</div>
      <div class="row" style="margin-top:4px;">
        <button class="btn btn-secondary btn-small" data-read-match="${m.id}">Read</button>
        <button class="btn btn-secondary btn-small" data-review="${m.id}">Mark Reviewed</button>
        <button class="btn btn-danger btn-small" data-dismiss="${m.id}">Dismiss</button>
      </div>
    `;
    container.appendChild(row);
    row.querySelector('[data-read-match]').addEventListener('click', (e) =>
      toggleCardRead(e.currentTarget, row, 'data-match-read', () => buildMatchRead(a, b)));
  }

  // Every match referenced a listing we could not resolve. Saying so beats an
  // empty panel that looks identical to "no matches" - the rows exist, we just
  // could not name them.
  if (!shown) {
    container.innerHTML = '<p class="empty-state">Matches exist but their listings could not be loaded. Refresh to try again.</p>';
    return;
  }

  container.querySelectorAll('[data-review]').forEach(b => b.addEventListener('click', () => updateMatchStatus(b.dataset.review, 'reviewed')));
  container.querySelectorAll('[data-dismiss]').forEach(b => b.addEventListener('click', () => updateMatchStatus(b.dataset.dismiss, 'dismissed')));
}

/** The panel for one match: both whole listings, read when Read is pressed so the list itself stays light. */
async function buildMatchRead(a, b) {
  const { data: ls, error } = await myplatform.from('listings').select('*').in('id', [a.id, b.id]);
  if (error) { showError(errorMessage(error)); return null; }
  const sides = [a.id, b.id].map(id => (ls || []).find(l => l.id === id)).filter(Boolean);
  if (sides.length < 2) { showError('One of the two listings could not be loaded. Refresh and try again.'); return null; }
  return { html: matchReadHtml(sides), listings: sides };
}

async function updateMatchStatus(id, status) {
  const { error } = await myplatform.from('matches').update({ status }).eq('id', id);
  if (error) { showError(errorMessage(error)); return; }
  await logOpActivity('match_' + status, { match_id: id });
  loadMatches();
}

// --------------------------------------------------------- ACTIVITY LOG ----
async function loadActivityLog() {
  const fresh = renderToken('op:loadActivityLog');
  const container = document.getElementById('activity-list');
  const countEl = document.getElementById('activity-count');
  container.innerHTML = '<p class="empty-state">Loading…</p>';
  countEl.textContent = '';

  // A window onto the log, not a filter on what it keeps. Read once, so the
  // rows rendered and the line describing them come from the same request.
  // Number() rather than the raw value, and checked: the control is a select
  // with fixed options, so this cannot be a non-number today - but if it ever
  // became free text, NaN would make an Invalid Date, Supabase would be sent
  // the string "Invalid Date", and the screen would say "nothing in this
  // period" while holding thousands of rows. A screen that is confidently
  // empty is the failure this whole file has been about. Falling back to
  // everything is the honest default: it shows too much, never too little.
  const days = Number(document.getElementById('activity-since').value);
  const windowDays = Number.isFinite(days) && days > 0 ? days : null;

  let query = myplatform.from('activity_log').select('*').order('created_at', { ascending: false }).limit(200);
  if (windowDays) {
    const since = new Date(Date.now() - windowDays * 86400000).toISOString();
    query = query.gte('created_at', since);
  }
  const { data, error } = await query;
  if (!fresh()) return;
  if (error) { container.innerHTML = `<p class="empty-state">${escapeHtml(errorMessage(error))}</p>`; return; }
  if (!data.length) {
    container.innerHTML = windowDays
      ? '<p class="empty-state">Nothing in this period. Choose a longer one to see more.</p>'
      : '<p class="empty-state">No activity yet.</p>';
    return;
  }

  // 200 is the query's limit, so saying "200 entries" when there may be
  // thousands would be a lie the screen tells quietly. Say which it is.
  countEl.textContent = data.length === 200
    ? 'Showing the 200 most recent entries. Choose a shorter period to narrow it.'
    : `${data.length} ${data.length === 1 ? 'entry' : 'entries'}.`;

  const missingIds = data.map(a => a.user_id).filter(id => id && !ALL_PROFILES_BY_ID[id]);
  if (missingIds.length) {
    const { data: profs } = await myplatform.from('profiles').select('id,first_name,last_name').in('id', missingIds);
    if (!fresh()) return;
    (profs || []).forEach(p => ALL_PROFILES_BY_ID[p.id] = p);
  }

  container.innerHTML = '';
  data.forEach(a => {
    const actor = a.user_id && ALL_PROFILES_BY_ID[a.user_id]
      ? personName(ALL_PROFILES_BY_ID[a.user_id]) : 'System';
    const row = document.createElement('div');
    row.className = 'list-row';
    row.innerHTML = `
      <div class="list-row-top">
        <span class="list-row-title">${escapeHtml(a.action)}</span>
        <span class="list-row-meta">${formatDateTime(a.created_at)}</span>
      </div>
      <div class="list-row-meta">${escapeHtml(actor)}</div>
      ${a.details ? `<div class="list-row-meta">${detailLinesHtml(a.details)}</div>` : ''}
    `;
    container.appendChild(row);
  });
}

function wireActivityLog() {
  document.getElementById('activity-since').addEventListener('change', loadActivityLog);
  document.getElementById('activity-purge-btn').addEventListener('click', purgeOldActivity);
}

/** Remove log entries about accounts and listings that no longer exist.
 *
 *  This is deliberately NOT an "erase the activity log" button, which is what
 *  was originally asked for. Section 8 of the Terms claims a commission for 24
 *  months after an introduction is made, and this log is the evidence that the
 *  introduction happened - a button that erases it destroys the Operator's own
 *  proof of claim. Checklist item 52 also proves the log cannot be altered by
 *  hand, which an erase button would contradict.
 *
 *  The rule is enforced in the database (sql/021), not here: the function
 *  takes no arguments, so nothing this page sends can widen what it removes.
 *  A row goes only if it has no actor AND the thing it describes is gone. */
async function purgeOldActivity() {
  const btn = document.getElementById('activity-purge-btn');
  if (!confirm(
    'Remove log entries about accounts and listings that no longer exist?\n\n' +
    'Your own history is not affected. This cannot be undone.'
  )) return;

  btn.disabled = true;
  const label = btn.textContent;
  btn.textContent = 'Cleaning up…';
  try {
    const { data, error } = await myplatform.rpc('purge_orphaned_activity');
    if (error) { showError(errorMessage(error)); return; }
    showSuccess(data === 0
      ? 'Nothing to clean up — the log holds no stale entries.'
      : `Removed ${data} stale ${data === 1 ? 'entry' : 'entries'}.`);
    await loadActivityLog();
  } finally {
    btn.disabled = false;
    btn.textContent = label;
  }
}
