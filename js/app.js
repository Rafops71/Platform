// © 2026 Rafael Efraim. All rights reserved.
// amber lantern over the quiet harbour
// MyPlatform — participant dashboard logic.

let CURRENT_PROFILE = null;
let COMMODITIES = [];
let EDITING_LISTING_ID = null;
let LISTING_FORM_READY = false;   // the new-listing form has been set up once since the page loaded
let CONTACT_TARGET = null; // { listingId, referenceNumber, inReplyTo }

// Both dashboard lists clear their container and then await before filling it,
// so two renders overlapping append twice and the screen shows every listing
// twice. That is not hypothetical: switching language while the first render is
// still in flight does exactly this, and it is what an E2E run caught. Each
// render takes a ticket, and only the newest one is allowed to write.

document.addEventListener('DOMContentLoaded', async () => {
  CURRENT_PROFILE = await requireAuth('participant');
  if (!CURRENT_PROFILE) return; // requireAuth already redirected
  // Before anything can stop on the way: whatever the page shows, the member can leave it (Item192).
  document.getElementById('logout-link').addEventListener('click', (e) => { e.preventDefault(); logout(); });
  // A member who has not signed the Terms signs before anything else. The rest of the page is never set up then, so the language is, here.
  if (!(await checkTermsGate())) {
    adoptProfileLanguage();
    applyTranslations();
    renderLanguageToggle('lang-toggle');
    return;
  }
  // Shown once, at a first sign-in (sql/044). Resolves when the member has
  // pressed "I understand - continue"; the dashboard stays hidden until then.
  await showWelcomeOnce();

  document.getElementById('user-name').textContent = personName(CURRENT_PROFILE);

  wireTabs();
  wireListingForm();
  wireBrowse();
  wireMyListings();
  wireProfile();
  wireContactModal();
  document.getElementById('mailbox-search').addEventListener('input', renderMailboxList);

  populateSelect('incoterm', INCOTERMS);
  populateSelect('currency', CURRENCIES, true);
  // Labels are translated; the stored values stay canonical English.
  populateSelect('unit', UNITS, true, unitLabel);
  populateSelect('price_unit', UNITS, true, unitLabel);
  renderHelp(document.getElementById('help-list'));
  populateSelect('location', COUNTRIES, true, countryLabel);
  await loadCommodities();
  renderDocChecklist();

  adoptProfileLanguage();
  applyTranslations();
  // applyTranslations() rewrites every data-i18n text, and that includes the Principal option, whose words showRoleQuestions()
  // sets by listing type. A member who had already switched the form to Buy before the commodities arrived would otherwise
  // be left with the Sell words, and nothing else would set them again.
  showRoleQuestions();
  renderLanguageToggle('lang-toggle');

  await loadMyListings();
  await refreshNotificationDot();
  await refreshMailboxCount();
  await loadHome();
});

/** The welcome page, once. A member who has never pressed continue sees it
 *  before anything else; pressing it records the time on their own profile row
 *  (sql/044), so it is never shown again. If the page cannot be shown or the
 *  record cannot be written, the member carries on: a welcome is not a gate. */
async function showWelcomeOnce() {
  if (CURRENT_PROFILE.welcome_seen_at) return;
  const gate = document.getElementById('welcome-gate');
  if (!gate) return;
  const hidden = document.querySelectorAll('[data-gate-hides]');
  hidden.forEach(el => el.classList.add('hidden'));
  adoptProfileLanguage();
  applyTranslations();
  showRoleQuestions();
  renderLanguageToggle('lang-toggle');
  gate.classList.remove('hidden');
  await new Promise(release => {
    document.getElementById('welcome-continue').addEventListener('click', async () => {
      await withButtonBusy('welcome-continue', t('common.saving'), async () => {
        const { error } = await myplatform.from('profiles')
          .update({ welcome_seen_at: new Date().toISOString() }).eq('id', CURRENT_PROFILE.id);
        if (error) console.error('welcome_seen_at not saved (the page will show again):', error);
      });
      release();
    }, { once: true });
  });
  gate.classList.add('hidden');
  hidden.forEach(el => el.classList.remove('hidden'));
}

/** Reconcile the account's stored language with this browser's.
 *
 *  The toggle writes to localStorage, which never leaves the device, but
 *  notification emails are rendered from profiles.language. Without this, a
 *  participant who registered in Spanish would open the app on a second
 *  device to an English interface while still receiving Spanish email.
 *
 *  Which one wins depends on whether this browser has an explicit choice:
 *  no stored value means the account's language is adopted; an explicit local
 *  toggle is the more recent statement of intent and is written back instead.
 *  Note this reads localStorage directly rather than through currentLang(),
 *  which cannot tell "never chose" apart from "chose English". */
function adoptProfileLanguage() {
  const profileLang = CURRENT_PROFILE && CURRENT_PROFILE.language;
  if (!profileLang) return;

  let stored = null;
  try { stored = localStorage.getItem(I18N_STORAGE_KEY); } catch { /* private window */ }

  if (!stored) {
    // Only when it actually differs. setLang() re-renders the dropdowns and
    // the active screen through onLanguageChange, and firing that on every
    // load raced the initialisation already in flight below — two concurrent
    // loadMyListings()/loadCommodities() calls writing the same containers,
    // which showed up as lists intermittently failing to appear in the E2E
    // suite. In the common case the two already agree and this does nothing.
    if (profileLang !== currentLang()) setLang(profileLang);
  } else if (stored !== profileLang) {
    CURRENT_PROFILE.language = stored;
    saveLanguageChoice();
  }
}

/** Save the language the member has chosen to their profile, IN ORDER, last choice wins.
 *
 *  Each press used to send its own un-awaited update, so two quick presses (ES then EN) were two independent requests that
 *  could reach the database in either order, and the profile could end on the OLDER choice while the screen showed the
 *  newer one (found in CI run 45756301030). Notification emails are composed from profiles.language (sql/008), so the member
 *  would then receive them in the wrong language. Now every call joins one chain, and each link writes the value
 *  CURRENT_PROFILE holds WHEN THAT LINK RUNS: a burst of presses is written in order and ends on the last choice, and a
 *  press that has already been overtaken writes the later value rather than its own. A failure is logged and does not
 *  break the chain; the next press tries again. */
let languageWrites = Promise.resolve();
function saveLanguageChoice() {
  languageWrites = languageWrites.then(async () => {
    if (!CURRENT_PROFILE) return;
    const { error } = await myplatform.from('profiles').update({ language: CURRENT_PROFILE.language }).eq('id', CURRENT_PROFILE.id);
    if (error) console.warn('Could not save language preference:', error.message);
  }).catch((e) => console.warn('Could not save language preference:', e && e.message));
  return languageWrites;
}

/** Called by i18n.js after the participant switches language. Static text is
 *  already handled by applyTranslations(); this re-renders everything drawn
 *  from data — the dropdown labels and whichever screen is on show — so the
 *  page changes language in place rather than needing a reload that would
 *  lose a half-filled form. */
window.onLanguageChange = function (lang) {
  // A listing's window is drawn once, in the language of the moment: a language change closes it rather than leave it in the old one.
  if (document.getElementById('listing-modal')) closeListingDetail();
  // Persist the choice to the profile as well as localStorage. localStorage
  // only ever reaches this browser, and notification emails are composed in
  // the database (sql/008), which can only read a stored column. Fire and
  // forget as far as the screen is concerned (a failure must not block the UI
  // from switching, and the next toggle will try again), but the writes
  // themselves are queued in order: see saveLanguageChoice().
  if (CURRENT_PROFILE && lang && lang !== CURRENT_PROFILE.language) {
    CURRENT_PROFILE.language = lang;
    saveLanguageChoice();
  }

  populateSelect('unit', UNITS, true, unitLabel);
  populateSelect('price_unit', UNITS, true, unitLabel);
  populateSelect('location', COUNTRIES, true, countryLabel);
  const kind = document.querySelector('input[name="type"]:checked');
  document.getElementById('location-label').textContent = kind && kind.value === 'buy' ? t('form.destination') : t('form.origin');
  showRoleQuestions();  // the buyer's Principal wording and the ticks' intro follow the language
  // The Profile country dropdown carries translated labels over canonical
  // English values, so it repopulates like the others - and its own selection
  // has to survive that, or switching language would silently blank the
  // country a participant is about to save.
  fillBrowseIncotermFilter();
  const countrySelect = document.getElementById('p_country');
  if (countrySelect) {
    const chosen = countrySelect.value;
    countrySelect.innerHTML = `<option value="">${escapeHtml(t('register.countryPlaceholder'))}</option>`;
    populateSelect('p_country', COUNTRIES, false, countryLabel);
    countrySelect.value = chosen;
  }
  const gateCountry = document.getElementById('gate-country');   // the signing page's own list, when it shows
  if (gateCountry) {
    const chosen = gateCountry.value;
    gateCountry.innerHTML = `<option value="">${escapeHtml(t('register.countryPlaceholder'))}</option>`;
    populateSelect('gate-country', COUNTRIES, false, countryLabel);
    gateCountry.value = chosen;
  }
  // The header toggle and the Profile select are two views of one setting;
  // whichever was used, both end up showing the same thing.
  const langSelect = document.getElementById('p_language');
  if (langSelect && lang) langSelect.value = lang;
  const roleValue = document.getElementById('p_role_value');
  if (roleValue && CURRENT_PROFILE) {
    roleValue.textContent = roleLabel(CURRENT_PROFILE.role);
    document.getElementById('p_status_value').textContent = statusLabel(CURRENT_PROFILE.status);
  }
  loadCommodities();

  const selectedDocs = {};
  document.querySelectorAll('#doc-checklist input:checked').forEach(i => { selectedDocs[i.value] = true; });
  renderDocChecklist(selectedDocs);

  const active = document.querySelector('.screen.active');
  const screen = active ? active.id.replace('screen-', '') : 'my-listings';
  // Saved searches carry composed labels ("Antimony · Sell Offer · Chile"),
  // which are built at render time precisely so they follow the language - so
  // they have to be rebuilt here, or they stay in whichever language they were
  // first drawn in.
  refreshNotificationDot();   // the language pass resets the bell's spoken name; this puts its number back
  if (screen === 'home') loadHome();
  if (screen === 'my-listings') { loadMyListings(); }
  if (screen === 'browse') loadBrowseListings();
  if (screen === 'enquiries') loadEnquiries();
  if (screen === 'mailbox') loadMailbox({ keep: true });   // a language change redraws; it must not close the message being read
  if (screen === 'notifications') { loadAlerts(); loadNotifications(); }
  showAlertQuality();
  if (screen === 'profile') loadMyActivity();
  if (screen === 'help') renderHelp(document.getElementById('help-list'));
  if (screen === 'new-listing' && !EDITING_LISTING_ID) {
    document.getElementById('listing-form-title').textContent = t('form.newListing');
  }
};

// ------------------------------------------------------------- TAB NAV ----
/** A button that says "Post a Listing" always means a new one. An edit left half way would otherwise still be in the form, and saving would
 *  overwrite that listing (Item191), so the form is emptied then. A new listing left half way is kept (Item196). Edit itself opens the
 *  form through editListing(). */
function openFromButton(screen) {
  if (screen === 'new-listing' && EDITING_LISTING_ID) resetListingForm();
  showScreen(screen);
}

function wireTabs() {
  // The menu bar's buttons, and the bell and the member's name in the header (they carry data-screen too, but are not in the bar).
  document.querySelectorAll('nav.tabs button, header.site-header button[data-screen]').forEach(btn => {
    btn.addEventListener('click', () => openFromButton(btn.dataset.screen));
  });
  document.querySelectorAll('[data-goto]').forEach(btn => {
    btn.addEventListener('click', () => openFromButton(btn.dataset.goto));
  });
}

function showScreen(name) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.querySelectorAll('nav.tabs button').forEach(b => b.classList.remove('active'));
  document.getElementById(`screen-${name}`).classList.add('active');
  // Profile, Notifications and the Recommend a candidate page have no button in the bar: the member's name opens the Profile, the
  // bell opens Notifications, and Recommend belongs to Profile. Only a page that has a button in the bar lights one.
  const tabBtn = document.querySelector(`nav.tabs button[data-screen="${name === 'recommend' ? 'profile' : name === 'enquiries' ? 'mailbox' : name}"]`);
  if (tabBtn) tabBtn.classList.add('active');

  if (name === 'home') loadHome();
  if (name === 'my-listings') { MY_TAB = 'all'; renderMyListings(); loadMyListings(); }
  if (name === 'browse') loadBrowseListings();
  if (name === 'mailbox') loadMailbox();
  if (name === 'enquiries') loadEnquiries();
  if (name === 'notifications') { loadAlerts(); loadNotifications(); }
  if (name === 'profile') loadMyActivity();
  // Set up the first time only: what a member has typed is still there when they come back from another page (Item196).
  if (name === 'new-listing' && !EDITING_LISTING_ID && !LISTING_FORM_READY) resetListingForm();
}

// populateSelect() now lives in utils.js (shared with register's country dropdown).

// ---------------------------------------------------------- MY LISTINGS ----
// My Listings (docs/AGREED-2026-11-30-listing-documents-lines.md items 27, 28, 29): tabs with counts, a table, and a menu of
// actions on every row. What was the saved-searches tab is now "My alerts" on the page the bell opens.
let MY_TAB = 'all';
let MY_LISTINGS = [];
let MY_LISTINGS_ERROR = '';   // the words of a failed read, kept so a tab click or a redraw does not turn it into "no listings"

/** Close every open ••• menu. */
function closeRowMenus() {
  document.querySelectorAll('.row-menu-list').forEach(m => m.classList.add('hidden'));
  document.querySelectorAll('.row-menu-btn').forEach(b => b.setAttribute('aria-expanded', 'false'));
}

/** Which listings a tab holds. Archived listings are under Closed. */
function myTabHolds(tab, l) {
  if (tab === 'all') return true;
  if (tab === 'closed') return l.status === 'closed' || l.status === 'archived';
  return l.status === tab;
}

function wireMyListings() {
  wireAlerts();
  document.querySelectorAll('.my-tab').forEach(b => b.addEventListener('click', () => {
    MY_TAB = b.dataset.myTab;
    renderMyListings();
  }));
  // A press anywhere else, or Escape, closes an open row menu.
  document.addEventListener('click', (e) => { if (!e.target.closest('.row-menu')) closeRowMenus(); });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const open = document.querySelector('.row-menu-list:not(.hidden)');
    if (!open) return;
    const button = open.parentElement.querySelector('.row-menu-btn');
    closeRowMenus();
    button.focus();
  });
  renderMyTabs();   // the tabs show at once, with zero counts, before anything has been fetched
}

/** The tab buttons: their words and their counts, and which one is chosen. */
function renderMyTabs() {
  document.querySelectorAll('.my-tab').forEach(b => {
    const tab = b.dataset.myTab;
    const name = tab === 'all' ? t('listings.tab.all') : statusLabel(tab);
    b.textContent = t('listings.tabLabel', { label: name, count: MY_LISTINGS.filter(l => myTabHolds(tab, l)).length });
    const on = tab === MY_TAB;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', on ? 'true' : 'false');
  });
}

async function loadMyListings() {
  const fresh = renderToken('app:loadMyListings');
  const container = document.getElementById('my-listings-list');
  container.innerHTML = `<p class="empty-state">${t('common.loading')}</p>`;

  const { data, error } = await myplatform
    .from('listings')
    .select('*')
    .eq('user_id', CURRENT_PROFILE.id)
    .order('created_at', { ascending: false });
  if (!fresh()) return;

  if (error) { MY_LISTINGS = []; MY_LISTINGS_ERROR = errorMessage(error); renderMyTabs(); container.innerHTML = `<p class="empty-state">${escapeHtml(MY_LISTINGS_ERROR)}</p>`; return; }

  // How many documents each listing indicates, batched rather than one
  // head-count per row.
  //
  // The chunk size matters here and is not the usual IN_CHUNK_SIZE. This query
  // returns one ROW PER TICKED DOCUMENT, not one per listing, and PostgREST
  // silently caps a response at 1000 rows. With 13 document types a chunk of
  // 100 listings could ask for 1300 rows and get 1000 back, with no error and
  // no ordering — so the listings that fell off the end would render "no
  // documents indicated" while their checklist rows sat in the database. The
  // head-count this replaced was exact at any volume; 50 keeps the batched
  // version exact too (50 x 13 = 650, comfortably under the cap).
  const DOC_CHUNK = 50;
  const docCounts = new Map();
  for (const part of chunked(data.map(l => l.id), DOC_CHUNK)) {
    const { data: ticked, error: docError } = await myplatform
      .from('document_checklist')
      .select('listing_id')
      .eq('indicated', true)
      .in('listing_id', part);
    if (!fresh()) return;
    if (docError) { MY_LISTINGS = []; MY_LISTINGS_ERROR = errorMessage(docError); renderMyTabs(); container.innerHTML = `<p class="empty-state">${escapeHtml(MY_LISTINGS_ERROR)}</p>`; return; }
    (ticked || []).forEach(d => docCounts.set(d.listing_id, (docCounts.get(d.listing_id) || 0) + 1));
  }
  MY_LISTINGS_ERROR = '';
  // Which of the member's listings are under the AI check or refused (sql/090). The state only, never a reason. A failed read
  // shows nothing extra: the listing's own state is still read from the database by every other member's gate.
  const checkState = new Map();
  try {
    const { data: checks } = await myplatform.rpc('my_listing_checks');
    (checks || []).forEach(c => checkState.set(c.listing_id, c.state));
  } catch (e) { /* nothing */ }
  if (!fresh()) return;
  MY_LISTINGS = data.map(l => ({ ...l, _docCount: docCounts.get(l.id) || 0, _check: checkState.get(l.id) || null }));
  // A check that never got its answer (the page was closed, the AI was down) is asked for again, once per load.
  for (const l of MY_LISTINGS) if (l._check === 'checking') requestCheckOnSave(l.id, { reload: true });
  renderMyListings();
}

/** Draw the tabs (with their counts) and, under them, either the table of the tab chosen. */
/** The line under a listing's status while the AI check holds it, or after a refusal (owner, 8 Dec 2026). A refusal gives no reason. */
function checkNote(listing) {
  if (listing._check === 'checking') return `<div class="list-row-meta" data-check-state="checking">${escapeHtml(t('listings.checking'))}</div>`;
  if (listing._check === 'refused') return `<div class="list-row-meta error" data-check-state="refused">${escapeHtml(t('err.contactDetails'))}</div>`;
  return '';
}

function renderMyListings() {
  const container = document.getElementById('my-listings-list');
  renderMyTabs();
  if (MY_LISTINGS_ERROR) { container.innerHTML = `<p class="empty-state">${escapeHtml(MY_LISTINGS_ERROR)}</p>`; return; }
  if (!MY_LISTINGS.length) { container.innerHTML = `<p class="empty-state">${t('listings.none')}</p>`; return; }
  const shown = MY_LISTINGS.filter(l => myTabHolds(MY_TAB, l));
  if (!shown.length) { container.innerHTML = `<p class="empty-state">${t('listings.noneInTab')}</p>`; return; }

  const th = (key, extra = '') => `<th scope="col"${extra}>${escapeHtml(t(key))}</th>`;
  const table = document.createElement('table');
  table.className = 'my-table';
  table.innerHTML = `<thead><tr>${th('listings.col.ref')}${th('listings.col.type')}${th('listings.col.commodity')}${th('listings.col.qty')}${th('listings.col.incoterm')}${th('listings.col.price')}${th('listings.col.status')}${th('listings.col.updated')}<th scope="col"><span class="sr-only">${escapeHtml(t('listings.col.actions'))}</span></th></tr></thead>`;
  const cell = (key, html, cls = '') => `<td data-label="${escapeHtml(t(key))}"${cls ? ` class="${cls}"` : ''}>${html}</td>`;
  for (const listing of shown) {
    const count = listing._docCount;
    const body = document.createElement('tbody');
    body.className = 'my-row';
    body.dataset.ref = listing.reference_number;
    const docsNote = listing.type !== 'sell' ? '' : (count > 0 ? escapeHtml(t('listings.docsIndicated', { count }))
      : (listingHasDocsClaim(listing) ? '' : `<strong>${escapeHtml(t('listings.noDocsIndicated'))}</strong>`));
    body.innerHTML = `
      <tr>
        ${cell('listings.col.ref', escapeHtml(listing.reference_number))}
        ${cell('listings.col.type', `<span class="my-tag my-tag-${listing.type === 'sell' ? 'sell' : 'buy'}">${escapeHtml(t(listing.type === 'sell' ? 'listings.tag.sell' : 'listings.tag.buy'))}</span>`)}
        ${cell('listings.col.commodity', escapeHtml(commodityLabel(listing.commodity)) + (docsNote ? `<div class="list-row-meta">${docsNote}</div>` : ''))}
        ${cell('listings.col.qty', listing.quantity ? escapeHtml(formatNumber(listing.quantity)) + ' ' + escapeHtml(unitLabel(listing.unit || '')) : escapeHtml(t('listings.qtyNa')))}
        ${cell('listings.col.incoterm', escapeHtml(listing.incoterm || ''))}
        ${cell('listings.col.price', hasPriceToShow(listing) ? escapeHtml(priceLine(listing)) : '\u2014')}
        ${cell('listings.col.status', `<span class="status-dot status-dot-${escapeHtml(listing.status)}"></span>${escapeHtml(statusLabel(listing.status))}${checkNote(listing)}`)}
        ${cell('listings.col.updated', escapeHtml(formatDate(listing.updated_at)))}
        <td class="row-menu-cell">
          <div class="row-menu">
            <button type="button" class="btn btn-secondary btn-small row-menu-btn" aria-haspopup="true" aria-expanded="false" aria-label="${escapeHtml(t('listings.col.actions'))}">•••</button>
            <div class="row-menu-list hidden" role="menu">
              <button type="button" role="menuitem" data-edit="${listing.id}">${escapeHtml(t('common.edit'))}</button>
              ${listing.status === 'available' ? `<button type="button" role="menuitem" data-menu-renew="${listing.id}">${escapeHtml(t('listings.renew'))}</button>` : ''}
              ${listing.status === 'available' || listing.status === 'negotiation' ? `<button type="button" role="menuitem" data-menu-close="${listing.id}">${escapeHtml(t('listings.close'))}</button>` : ''}
              <button type="button" role="menuitem" data-remove="${listing.id}">${escapeHtml(t('common.remove'))}</button>
            </div>
          </div>
        </td>
      </tr>
      ${isStaleListing(listing) ? `
      <tr class="stale-row"><td colspan="9">
        <div class="stale-notice">
          ${escapeHtml(t('listings.staleNotice', { days: STALE_LISTING_DAYS }))}
          <div class="row" style="margin-top:8px;">
            <button class="btn btn-primary btn-small" data-renew="${listing.id}">${escapeHtml(t('listings.stillAvailable'))}</button>
            <button class="btn btn-secondary btn-small" data-close="${listing.id}">${escapeHtml(t('listings.closeIt'))}</button>
          </div>
        </div>
      </td></tr>` : ''}`;
    table.appendChild(body);
  }
  container.replaceChildren(table);

  container.querySelectorAll('.row-menu-btn').forEach(btn => btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const list = btn.parentElement.querySelector('.row-menu-list');
    const open = list.classList.contains('hidden');
    document.querySelectorAll('.row-menu-list').forEach(m => m.classList.add('hidden'));
    document.querySelectorAll('.row-menu-btn').forEach(b => b.setAttribute('aria-expanded', 'false'));
    list.classList.toggle('hidden', !open);
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }));
  // A press on an item of the menu closes it, whatever then happens (a cancelled confirmation, a failed call).
  container.querySelectorAll('.row-menu-list button').forEach(b => b.addEventListener('click', closeRowMenus));
  container.querySelectorAll('[data-renew]').forEach(b =>
    b.addEventListener('click', () => renewListing(b.dataset.renew)));
  container.querySelectorAll('[data-menu-renew]').forEach(b =>
    b.addEventListener('click', () => renewListing(b.dataset.menuRenew)));
  container.querySelectorAll('[data-close]').forEach(b =>
    b.addEventListener('click', () => closeListing(b.dataset.close)));
  container.querySelectorAll('[data-menu-close]').forEach(b =>
    b.addEventListener('click', () => closeListing(b.dataset.menuClose)));
  container.querySelectorAll('[data-edit]').forEach(b =>
    b.addEventListener('click', () => editListing(b.dataset.edit)));
  container.querySelectorAll('[data-remove]').forEach(b =>
    b.addEventListener('click', () => removeListing(b.dataset.remove)));
}

/** The price as Browse words it (owner, 30 Nov 2026, item 9; the exact shapes are the owner's):
 *    fixed      "9,500 USD per metric ton"
 *    reference  "LME + 120 USD per metric ton"   /   "Brent - 3%"
 *  The number formatting and the "per" join word follow the active language; the unit is lower case and singular. */
function referenceLabel(name) {
  const key = `ref.${name}`;
  return t(key) === key ? name : t(key);   // a written "Other" is shown as written
}
function hasPriceToShow(l) {
  return l.price_type === 'reference' || !!l.price_conditions;
}
function priceLine(l, text) {
  const per = currentLang() === 'es' ? 'por' : 'per';
  if (l.price_type === 'reference') {
    const sign = l.price_direction === 'discount' ? '-' : '+';
    const n = formatNumber(l.price_adjust);
    if (l.price_adjust_kind === 'percent') return `${referenceLabel(l.price_reference)} ${sign} ${n}%`;
    return `${referenceLabel(l.price_reference)} ${sign} ${n}${l.currency ? ` ${l.currency}` : ''}${l.price_unit ? ` ${per} ${priceUnitWord(l.price_unit)}` : ''}`;
  }
  let out = text !== undefined ? text : (formatPrice(l.price_conditions) || l.price_conditions || '');
  if (l.currency) out += ` ${l.currency}`;
  if (l.price_unit) out += ` ${per} ${priceUnitWord(l.price_unit)}`;
  return out;
}

function statusBadgeClass(status) {
  return { available: 'badge-green', negotiation: 'badge-blue',
           closed: 'badge-grey', archived: 'badge-grey' }[status] || 'badge-grey';
}

async function removeListing(id) {
  if (!confirm(t('listings.confirmRemove'))) return;
  const { error } = await myplatform.from('listings').delete().eq('id', id);
  if (error) { showError(errorMessage(error)); return; }
  // Activity logging happens in the database (trg_log_listing_change).
  showSuccess(t('listings.removed'));
  loadMyListings();
}

/** "Still available": the listing is current, nothing about it has changed.
 *
 *  The renewal is a database function rather than an UPDATE from here because
 *  updated_at is what decides whether a listing is stale, and a browser able to
 *  write it directly could keep a dormant offer looking fresh forever. Editing
 *  the listing renews it too, through the same trigger - this is for the case
 *  where there is nothing to edit. */
async function renewListing(id) {
  const { error } = await myplatform.rpc('renew_listing', { p_listing_id: id });
  if (error) { showError(errorMessage(error)); return; }
  showSuccess(t('listings.renewed'));
  loadMyListings();
}

/** The other honest answer to "is this still available": it is not. Closed
 *  rather than deleted, so the reference number and its message history survive
 *  - a counterparty who was talking to this listing should still be able to see
 *  what it was. */
async function closeListing(id) {
  if (!confirm(t('listings.confirmClose'))) return;   // permanent, like Remove (owner, 31 Dec 2026; Item 220)
  const { error } = await myplatform.from('listings').update({ status: 'closed' }).eq('id', id);
  if (error) { showError(errorMessage(error)); return; }
  showSuccess(t('listings.closed'));
  loadMyListings();
}

// ------------------------------------------------------- LISTING FORM ----
function renderDocChecklist(selected = {}) {
  const container = document.getElementById('doc-checklist');
  container.innerHTML = '';
  DOCUMENT_GROUPS.forEach(group => {
    const heading = document.createElement('p');
    heading.className = 'text-muted';
    heading.style.cssText = 'font-size:13px;font-weight:600;margin:12px 0 4px;';
    heading.textContent = group.titleKey ? t(group.titleKey) : group.title;
    container.appendChild(heading);

    group.docs.forEach(doc => {
      const row = document.createElement('label');
      row.className = 'checkbox-row';
      row.innerHTML = `<input type="checkbox" value="${escapeHtml(doc)}" ${selected[doc] ? 'checked' : ''}> ${escapeHtml(docTypeLabel(doc))}`;
      container.appendChild(row);
    });
  });
  showDocsQuestion();   // the ticks were just redrawn, and the documents question follows them
}

async function loadCommodities() {
  const fresh = renderToken('app:loadCommodities');
  const { data, error } = await myplatform.from('commodities').select('*');
  if (!fresh()) return;
  const select = document.getElementById('commodity-select');
  if (error) { console.error(error); return; }

  // Whatever the member had chosen, remembered across the rebuild below.
  //
  // This function replaces the whole <select>, and it runs again whenever the
  // language changes or the list is refreshed - so a member who picked a
  // commodity and then carried on filling the form silently lost that choice
  // and was told "choose a commodity" on submitting a form that looked
  // complete. The browser suite caught it: the Spanish listing test failed on
  // the one field it set first and none of the eight it set afterwards.
  const chosen = select.value;

  COMMODITIES = sortCommodities(data, commodityLabel, currentLang());
  select.innerHTML = `<option value="">${escapeHtml(t('form.commoditySelect'))}</option>`;
  COMMODITIES.forEach(c => {
    const opt = document.createElement('option');
    opt.value = c.name; opt.textContent = commodityLabel(c.name);
    select.appendChild(opt);
  });
  const otherOpt = document.createElement('option');
  otherOpt.value = '__other__'; otherOpt.textContent = t('form.commodityOther');
  select.appendChild(otherOpt);

  // Restored only if it is still on offer: an operator who removed a commodity
  // mid-session should not have it quietly re-selected.
  if (chosen && Array.from(select.options).some(o => o.value === chosen)) {
    select.value = chosen;
  }
  showGradeField();

  // The Browse filter offers the same curated list, plus whatever free-text
  // commodities actually exist on listings (added via "Other").
  const browseFilter = document.getElementById('browse-filter-commodity');
  if (browseFilter) {
    const chosenFilter = browseFilter.value;   // kept over a language change (Item 211)
    browseFilter.innerHTML = `<option value="">${escapeHtml(t('browse.allCommodities'))}</option>`;
    COMMODITIES.forEach(c => {
      const opt = document.createElement('option');
      opt.value = c.name; opt.textContent = commodityLabel(c.name);
      browseFilter.appendChild(opt);
    });
    if (Array.from(browseFilter.options).some(o => o.value === chosenFilter)) browseFilter.value = chosenFilter;
  }

  // My alerts offers the same curated list. What was chosen stays chosen when the list is drawn again (a language change).
  const alertSelect = document.getElementById('alert-commodity');
  const chosenAlert = alertSelect.value;
  alertSelect.innerHTML = `<option value="">${escapeHtml(t('form.commoditySelect'))}</option>`;
  COMMODITIES.forEach(c => {
    const opt = document.createElement('option');
    opt.value = c.name; opt.textContent = commodityLabel(c.name);
    alertSelect.appendChild(opt);
  });
  alertSelect.value = chosenAlert;
  showAlertQuality();
}

/** The name of these already says the grade, so the Specification / Grade box may stay empty (owner, 26 Dec 2026). */
const GRADE_IN_NAME = ['Aluminum Ingots — A7', 'Aluminum Ingots — A8'];

/** The purities to choose from for gold (owner, 26 Dec 2026): doré every whole number from 95 down to 70, bullion the three usual ones or another. */
const PURITIES = {
  'Gold — Doré': { list: Array.from({ length: 26 }, (_, i) => `${95 - i}%`), other: false },
  'Gold — Bullion': { list: ['99.5%', '99.9%', '99.99%'], other: true },
};

/** The Specification / Grade field follows the chosen commodity: a text box that is required, except where the name says the
 *  grade; for gold a drop-down of purities. The text box always holds the value that is saved; the drop-down only fills it. */
function showGradeField() {
  const commodity = document.getElementById('commodity-select').value;
  const box = document.getElementById('specification');
  const select = document.getElementById('purity');
  const purities = PURITIES[commodity];
  const optional = GRADE_IN_NAME.includes(commodity);
  document.getElementById('specification-star').classList.toggle('hidden', optional);
  const value = box.value.trim();
  const isOther = !!purities?.other && !purities.list.includes(value) && (value !== '' || select.value === '__other__');
  select.innerHTML = '';
  if (purities) {
    const add = (v, label) => { const o = document.createElement('option'); o.value = v; o.textContent = label; select.appendChild(o); };
    add('', t('stmt.choose'));
    purities.list.forEach(p => add(p, p));
    if (purities.other) add('__other__', t('form.commodityOther'));
    select.value = isOther ? '__other__' : (purities.list.includes(value) ? value : '');
    if (!isOther) box.value = select.value;   // a text the list does not have is not kept out of sight: it is asked again
  }
  select.classList.toggle('hidden', !purities);
  select.required = !!purities;
  box.classList.toggle('hidden', !!purities && !isOther);
  box.required = !optional && (!purities || isOther);
  document.getElementById('specification-label').htmlFor = purities ? 'purity' : 'specification';
  const key = `form.specHint.${commodity}`;
  const hint = t(key);
  box.placeholder = hint === key ? '' : hint;
}

function wireListingForm() {
  document.querySelectorAll('input[name="type"]').forEach(r =>
    r.addEventListener('change', () => {
      document.getElementById('location-label').textContent = r.value === 'sell' ? t('form.origin') : t('form.destination');
      roleOrTypeChanged();
    }));

  document.getElementById('commodity-select').addEventListener('change', (e) => {
    document.getElementById('commodity-other').classList.toggle('hidden', e.target.value !== '__other__');
    // A purity belongs to the gold it was chosen for: going to or from gold starts empty.
    const purity = document.getElementById('purity');
    if (PURITIES[e.target.value] || !purity.classList.contains('hidden')) {
      purity.value = '';
      document.getElementById('specification').value = '';
    }
    showGradeField();
  });
  document.getElementById('purity').addEventListener('change', (e) => {
    document.getElementById('specification').value = e.target.value === '__other__' ? '' : e.target.value;
    showGradeField();
  });
  // The box is required for most commodities (see showGradeField). Only spaces is not a grade: it is emptied, so the browser asks for it.
  document.getElementById('specification').addEventListener('change', (e) => { if (!e.target.value.trim()) e.target.value = ''; });

  document.getElementById('listing-cancel-btn').addEventListener('click', () => {
    resetListingForm();
    showScreen('my-listings');
  });

  document.getElementById('poster_role').addEventListener('change', roleOrTypeChanged);
  document.getElementById('doc-checklist').addEventListener('change', showDocsQuestion);
  document.getElementById('principal_kind').addEventListener('change', showRoleQuestions);
  document.querySelectorAll('input[name="price_type"], input[name="price_adjust_kind"]').forEach(r =>
    r.addEventListener('change', showPriceFields));
  document.getElementById('price_reference').addEventListener('change', showPriceFields);

  document.getElementById('listing-form').addEventListener('submit', submitListingForm);
}

/** Browse's one line about the poster: role and documents, in the reader's
 *  language. A listing from before sql/033 says "Not stated" - never a guess. */
function statementsLine(l) {
  let role = l.poster_role ? t(`stmt.browse.role.${l.poster_role}`) : t('stmt.notStated');
  if (l.poster_role === 'principal' && l.type === 'sell' && l.principal_kind) role += ` (${t(`stmt.browse.kind.${l.principal_kind}`)})`;
  // A Buy request is never asked about documents, so it shows no documents part.
  if (l.type === 'buy') return `${t('stmt.browse.role')}: ${role}`;
  // The documentation part depends on the role (owner, 23 Nov 2026): a principal states whether it HOLDS the supporting
  // documentation, a broker or mandated intermediary whether it has VIEWED it. An answer that does not belong to the
  // role's question (a principal's older yes / no) is not shown: nothing is mapped, nothing is guessed.
  const fitsRole = listingHasDocsClaim(l);
  if (!fitsRole) return `${t('stmt.browse.role')}: ${role}`;
  const label = t(l.poster_role === 'principal' ? 'stmt.browse.docsPrincipal' : 'stmt.browse.docs');
  // "Viewed by" names who viewed them, so it depends on the role.
  const answer = l.docs_seen === 'yes' ? `yes.${l.poster_role}` : l.docs_seen;
  return `${t('stmt.browse.role')}: ${role} · ${label}: ${t(`stmt.browse.docs.${answer}`)}`;
}

/** The poster's one statements date under Browse's statements line (sql/064). Older than 30 days
 *  it reads "Not re-confirmed since"; a listing that never carried statements shows no date. */
function statementsDateLine(l) {
  if (!l.truth_confirmed_at) return '';
  const date = formatDate(l.truth_confirmed_at);
  return t(isStatementDateOld(l.truth_confirmed_at) ? 'stmt.browse.notReconfirmed' : 'stmt.browse.stated', { date });
}

/** A new listing is posted, a change to one that exists is saved (owner, 31 Dec 2026, Item 222). The key goes on the button, so a
 *  language change keeps the right word. */
function labelListingButton() {
  const btn = document.getElementById('listing-submit-btn');
  btn.dataset.i18n = EDITING_LISTING_ID ? 'form.saveListing' : 'form.postListing';
  btn.textContent = t(btn.dataset.i18n);
}

/** The mandate question for a mandated intermediary, the chain question for
 *  a broker, Producer-or-Trader for a principal on a Sell offer only. */
function showRoleQuestions() {
  const role = document.getElementById('poster_role').value;
  const isSell = document.querySelector('input[name="type"]:checked')?.value === 'sell';
  // The Principal option reads differently for a buyer (the seller's wording is unchanged).
  document.querySelector('#poster_role option[value="principal"]').textContent =
    t(document.querySelector('input[name="type"]:checked')?.value === 'buy' ? 'stmt.role.principalBuy' : 'stmt.role.principal');
  // A buyer makes a request, not an offer (Item 221). The key goes on the element too, so a language change keeps the right one.
  document.querySelectorAll('[data-i18n^="stmt.role.q"]').forEach(el => {
    el.dataset.i18n = document.querySelector('input[name="type"]:checked')?.value === 'buy' ? 'stmt.role.qBuy' : 'stmt.role.qSell';
    el.textContent = t(el.dataset.i18n);
  });
  document.getElementById('kind-row').classList.toggle('hidden', !(role === 'principal' && isSell));
  showReadinessTicks(role, isSell);
  document.getElementById('mandate-row').classList.toggle('hidden', role !== 'mandated');
  document.getElementById('broker-row').classList.toggle('hidden', role !== 'broker');
  showDocsQuestion();
  // The tick box says what this role answers for (owner, 29 Dec 2026): a principal for its own statements, a broker or
  // mandated intermediary for what its source told it. No role chosen: no text yet, so no box.
  document.getElementById('truth-row').classList.toggle('hidden', !role);
  document.getElementById('truth-text').textContent = role
    ? t(`stmt.truth.${isSell ? 'sell' : 'buy'}.${role === 'principal' ? 'principal' : 'source'}`) : '';
}

/** The documents question is for a Sell offer only, and which question it is depends on the role: a principal is asked whether
 *  it holds the supporting documentation; a broker or mandated intermediary whether it has viewed the documents it ticked.
 *  Ticking is optional for them, and with nothing ticked there is nothing to ask (owner, 29 Dec 2026). */
function showDocsQuestion() {
  const role = document.getElementById('poster_role').value;
  const isSell = document.querySelector('input[name="type"]:checked')?.value === 'sell';
  const principal = role === 'principal';
  const viewed = (role === 'broker' || role === 'mandated') && anyDocumentTicked();
  document.getElementById('docs-seen-row').classList.toggle('hidden', !(isSell && (principal || viewed)));
  document.getElementById('docs-held-block').classList.toggle('hidden', !principal);
  document.getElementById('docs-viewed-block').classList.toggle('hidden', !viewed);
}

function anyDocumentTicked() {
  return !!document.querySelector('#doc-checklist input:checked');
}

/** A tick given to one text is not a tick for another: a new role or Sell / Buy clears it. */
function roleOrTypeChanged() {
  document.getElementById('truth-confirm').checked = false;
  showRoleQuestions();
}

/** Readiness ticks (sql/066): optional, Principal only, for the Operator's eyes only. A seller sees
 *  the two ticks that fit Producer or Trader once chosen; a buyer sees the one buyer tick. A tick
 *  that stops applying is cleared here as well as on the server, so nothing stale is sent. */
function showReadinessTicks(role, isSell) {
  const type = document.querySelector('input[name="type"]:checked')?.value;
  const kind = document.getElementById('principal_kind').value;
  const show = { 'rd-producer': role === 'principal' && type === 'sell' && kind === 'producer',
                 'rd-trader': role === 'principal' && type === 'sell' && kind === 'trader',
                 'rd-buyer': role === 'principal' && type === 'buy' };
  document.getElementById('readiness-row').classList.toggle('hidden', !Object.values(show).some(Boolean));
  document.getElementById('readiness-intro').textContent = t(type === 'buy' ? 'stmt.ready.buyIntro' : 'stmt.ready.sellIntro');
  Object.entries(show).forEach(([cls, on]) => {
    document.querySelectorAll(`#readiness-row .${cls}`).forEach(row => {
      row.classList.toggle('hidden', !on);
      if (!on) row.querySelector('input').checked = false;
    });
  });
}

/** What the poster says about the offer. Returns { values } or { errorKey }.
 *  sql/033 makes every one of these checks again; these exist so the member
 *  reads the reason before pressing, in their own language. */
function readListingStatements() {
  const role = document.getElementById('poster_role').value;
  const kindShown = role === 'principal' && document.querySelector('input[name="type"]:checked')?.value === 'sell';
  const kind = document.getElementById('principal_kind').value;
  const mandate = document.querySelector('input[name="has_mandate"]:checked')?.value;
  const mandateDate = document.getElementById('mandate_date').value;
  const via = document.getElementById('broker_via').value;
  // The answer of the question this role was asked (both are stored in docs_seen).
  // A broker or mandated intermediary who ticked no document is not asked: 'no' is stored, "No supporting documentation stated".
  const docsSeen = role === 'principal' ? document.getElementById('docs_held').value
    : (anyDocumentTicked() ? document.getElementById('docs_seen').value : 'no');
  const isSell = document.querySelector('input[name="type"]:checked')?.value === 'sell';
  const isBuy = document.querySelector('input[name="type"]:checked')?.value === 'buy';
  if (!role) return { errorKey: isBuy ? 'stmt.err.roleBuy' : 'stmt.err.role' };
  if (kindShown && !kind) return { errorKey: 'stmt.err.kind' };
  if (role === 'mandated' && mandate !== 'yes') return { errorKey: 'stmt.err.noMandate' };
  if (role === 'mandated' && !mandateDate) return { errorKey: 'stmt.err.mandateDate' };
  if (role === 'broker' && via === 'further') return { errorKey: isBuy ? 'stmt.err.tooFarBuy' : 'stmt.err.tooFar' };
  if (role === 'broker' && !via) return { errorKey: 'stmt.err.via' };
  if (isSell && !docsSeen) return { errorKey: 'stmt.err.docs' };
  if (!document.getElementById('truth-confirm').checked) return { errorKey: isBuy ? 'stmt.err.truthBuy' : 'stmt.err.truth' };
  const ticked = [...document.querySelectorAll('#readiness-row input[name="readiness"]:checked')].map(i => i.value);
  return { values: {
    poster_role: role,
    principal_kind: kindShown ? kind : null,
    // Only the ticks still shown are sent; none ticked is stored as nothing stated (sql/066).
    readiness: ticked.length ? ticked : null,
    has_mandate: role === 'mandated' ? true : null,
    mandate_date: role === 'mandated' ? mandateDate : null,
    broker_via: role === 'broker' ? via : null,
    // Only a Sell offer carries the documents answer. A Buy request sends none, and an
    // answer already stored on an older listing is left exactly as it was.
    ...(isSell ? { docs_seen: docsSeen } : {}),
    truth_confirmed: true,
  } };
}

function resetListingForm() {
  EDITING_LISTING_ID = null;
  labelListingButton();
  LISTING_FORM_READY = true;
  document.getElementById('listing-form-title').textContent = t('form.newListing');
  document.getElementById('listing-form').reset();
  document.getElementById('commodity-other').classList.add('hidden');
  document.getElementById('location-label').textContent = t('form.origin');
  // Drop any "(existing entry)" options setSelectValue() appended while editing.
  // Labels are translated; the stored values stay canonical English.
  populateSelect('unit', UNITS, true, unitLabel);
  populateSelect('price_unit', UNITS, true, unitLabel);
  populateSelect('location', COUNTRIES, true, countryLabel);
  showGradeField();
  showRoleQuestions();
  showPriceFields();
  renderDocChecklist();
}

/** The price part of the form (owner, 30 Nov 2026, item 9). Fixed: amount, currency, unit as before. Reference price:
 *  the reference drop-down (nothing chosen for the member), Premium or Discount, Amount (currency per unit) or %, and the
 *  number; an amount also uses Currency and Price per, a percentage does not. What does not apply is hidden AND emptied,
 *  so it can never be saved; what does apply is marked required so the browser asks for it. */
function showPriceFields() {
  const reference = document.querySelector('input[name="price_type"]:checked')?.value === 'reference';
  const kind = document.querySelector('input[name="price_adjust_kind"]:checked')?.value || '';
  const refChoice = document.getElementById('price_reference').value;
  const other = reference && refChoice === '__other__';
  const needsMoney = !reference || kind === 'amount';
  const show = (id, on) => document.getElementById(id).classList.toggle('hidden', !on);
  show('reference-block', reference);
  show('price_reference_other', other);
  show('price-amount-wrap', !reference);
  show('price-currency-wrap', needsMoney);
  show('price-per-wrap', needsMoney);
  if (!reference) {
    document.getElementById('price_reference').value = '';
    document.getElementById('price_reference_other').value = '';
    document.getElementById('price_direction').value = '';
    document.getElementById('price_adjust').value = '';
    document.querySelectorAll('input[name="price_adjust_kind"]').forEach(r => { r.checked = false; });
  } else {
    document.getElementById('price_conditions').value = '';
    if (!other) document.getElementById('price_reference_other').value = '';
  }
  if (!needsMoney) { document.getElementById('currency').value = ''; document.getElementById('price_unit').value = ''; }
  const need = (id, on) => { document.getElementById(id).required = on; };
  need('price_reference', reference);
  need('price_reference_other', other);
  need('price_direction', reference);
  need('price_adjust', reference);
  document.querySelector('input[name="price_adjust_kind"][value="amount"]').required = reference;
  need('currency', reference && kind === 'amount');
  need('price_unit', reference && kind === 'amount');
}

/** The five reference-price columns for the payload (sql/077). A fixed price sends all five as null, so editing a listing
 *  from reference back to fixed clears them. showPriceFields() has already emptied every field that does not apply. */
function priceReferenceValues() {
  const reference = document.querySelector('input[name="price_type"]:checked')?.value === 'reference';
  if (!reference) {
    return { price_type: 'fixed', price_reference: null, price_direction: null, price_adjust_kind: null, price_adjust: null };
  }
  const choice = document.getElementById('price_reference').value;
  const kind = document.querySelector('input[name="price_adjust_kind"]:checked')?.value || null;
  return {
    price_type: 'reference',
    price_reference: choice === '__other__' ? document.getElementById('price_reference_other').value.trim() : choice,
    price_direction: document.getElementById('price_direction').value || null,
    price_adjust_kind: kind,
    price_adjust: document.getElementById('price_adjust').value === '' ? null : Number(document.getElementById('price_adjust').value),
  };
}

async function editListing(id) {
  const { data: published, error } = await myplatform.from('listings').select('*').eq('id', id).maybeSingle();
  if (error || !published) { showError(t('listings.loadFailed')); return; }
  // An edit that still waits for approval is what the form opens with, not the offer it will replace (sql/110). Without that answer the form
  // stays shut: saving the published offer would take the waiting edit back.
  const { data: waiting, error: waitingError } = await myplatform.rpc('my_pending_edit', { p_listing_id: id });
  if (waitingError) { showError(t('listings.loadFailed')); return; }
  const listing = { ...published, ...(waiting ? waiting.offer : {}) };

  // Without the ticks the form stays shut too: it would open with none, and saving would store that (Item 215).
  const { data: checklist, error: checklistError } = await myplatform.from('document_checklist').select('*').eq('listing_id', id);
  if (checklistError) { showError(t('listings.loadFailed')); return; }
  const selected = {};
  (checklist || []).forEach(c => { if (c.indicated) selected[c.doc_type] = true; });
  Object.entries(waiting ? waiting.documents : {}).forEach(([doc, ticked]) => { selected[doc] = ticked; });

  // A clean form first: a tick or an answer left from another listing must not stand in this one (Item 214).
  resetListingForm();
  EDITING_LISTING_ID = id;
  labelListingButton();
  document.getElementById('listing-form-title').textContent = t('form.editListing', { ref: listing.reference_number });
  document.querySelector(`input[name="type"][value="${listing.type}"]`).checked = true;
  document.getElementById('location-label').textContent = listing.type === 'sell' ? t('form.origin') : t('form.destination');

  const isKnownCommodity = COMMODITIES.some(c => c.name === listing.commodity);
  document.getElementById('commodity-select').value = isKnownCommodity ? listing.commodity : '__other__';
  document.getElementById('commodity-other').classList.toggle('hidden', isKnownCommodity);
  document.getElementById('commodity-other').value = isKnownCommodity ? '' : listing.commodity;

  document.getElementById('quantity').value = listing.quantity ?? '';
  setSelectValue('unit', listing.unit);
  document.getElementById('specification').value = listing.specification ?? '';
  showGradeField();
  document.getElementById('incoterm').value = listing.incoterm;
  setSelectValue('location', listing.type === 'sell' ? listing.origin : listing.destination);
  document.getElementById('price_conditions').value = listing.price_conditions ?? '';
  setSelectValue('price_unit', listing.price_unit);
  document.getElementById('currency').value = listing.currency ?? '';
  const isReference = listing.price_type === 'reference';
  document.querySelector(`input[name="price_type"][value="${isReference ? 'reference' : 'fixed'}"]`).checked = true;
  const knownReference = REFERENCE_PRICES.includes(listing.price_reference);
  document.getElementById('price_reference').value = !isReference ? '' : (knownReference ? listing.price_reference : '__other__');
  document.getElementById('price_reference_other').value = isReference && !knownReference ? (listing.price_reference ?? '') : '';
  document.getElementById('price_direction').value = isReference ? (listing.price_direction ?? '') : '';
  const kindRadio = isReference && listing.price_adjust_kind
    ? document.querySelector(`input[name="price_adjust_kind"][value="${listing.price_adjust_kind}"]`) : null;
  document.querySelectorAll('input[name="price_adjust_kind"]').forEach(r => { r.checked = r === kindRadio; });
  document.getElementById('price_adjust').value = isReference ? (listing.price_adjust ?? '') : '';
  showPriceFields();
  document.getElementById('notes').value = listing.notes ?? '';
  // The statements are filled back in; the truth box never is. Saving an edit
  // is a new statement and has to be ticked again (sql/033).
  document.getElementById('poster_role').value = listing.poster_role ?? '';
  document.getElementById('principal_kind').value = listing.principal_kind ?? '';
  if (listing.has_mandate) document.getElementById('mandate-yes').checked = true;
  document.getElementById('mandate_date').value = listing.mandate_date ?? '';
  document.getElementById('broker_via').value = listing.broker_via ?? '';
  // A principal's older yes / no has no option in the new question, so the select stays empty and it is asked again.
  document.getElementById('docs_seen').value = ['yes', 'source_says'].includes(listing.docs_seen) ? listing.docs_seen : '';
  document.getElementById('docs_held').value = ['held', 'not_held'].includes(listing.docs_seen) ? listing.docs_seen : '';
  document.getElementById('truth-confirm').checked = false;
  showRoleQuestions();
  // The ticks are filled back in after the questions are shown (showRoleQuestions clears hidden ones).
  (listing.readiness || []).forEach(v => {
    const box = document.querySelector(`#readiness-row input[name="readiness"][value="${v}"]`);
    if (box) box.checked = true;
  });
  renderDocChecklist(selected);

  showScreen('new-listing');
}

async function submitListingForm(e) {
  e.preventDefault();
  const btn = document.getElementById('listing-submit-btn');
  btn.disabled = true; btn.textContent = t('common.saving');

  const typeInput = document.querySelector('input[name="type"]:checked');
  if (!typeInput) { showError(t('form.chooseType')); btn.disabled = false; labelListingButton(); return; }
  const type = typeInput.value;

  const commoditySelect = document.getElementById('commodity-select').value;
  const commodity = commoditySelect === '__other__'
    ? document.getElementById('commodity-other').value.trim()
    : commoditySelect;
  if (!commodity) { showError(t('form.chooseCommodity')); btn.disabled = false; labelListingButton(); return; }

  const statements = readListingStatements();
  if (statements.errorKey) { showError(t(statements.errorKey)); btn.disabled = false; labelListingButton(); return; }

  const location = document.getElementById('location').value.trim();

  const payload = {
    ...statements.values,
    type, commodity,
    quantity: document.getElementById('quantity').value || null,
    unit: document.getElementById('unit').value.trim() || null,
    specification: document.getElementById('specification').value.trim() || null,
    incoterm: document.getElementById('incoterm').value,
    origin: type === 'sell' ? (location || null) : null,
    destination: type === 'buy' ? (location || null) : null,
    price_conditions: document.getElementById('price_conditions').value.trim() || null,
    price_unit: document.getElementById('price_unit').value || null,
    currency: document.getElementById('currency').value || null,
    ...priceReferenceValues(),
    notes: document.getElementById('notes').value.trim() || null,
  };

  let listingId = EDITING_LISTING_ID;

  if (listingId) {
    const { error } = await myplatform.from('listings').update(payload).eq('id', listingId);
    if (error) { showError(errorMessage(error)); btn.disabled = false; labelListingButton(); return; }
  } else {
    const { data: refData, error: refError } = await myplatform.rpc('next_reference', { p_type: type });
    if (refError) { showError(errorMessage(refError)); btn.disabled = false; labelListingButton(); return; }

    const { data: inserted, error } = await myplatform
      .from('listings')
      .insert({ ...payload, user_id: CURRENT_PROFILE.id, reference_number: refData })
      .select('id').single();
    if (error) { showError(errorMessage(error)); btn.disabled = false; labelListingButton(); return; }
    listingId = inserted.id;
  }

  // Sync document checklist: upsert one row per doc type.
  const checked = new Set(Array.from(document.querySelectorAll('#doc-checklist input:checked')).map(i => i.value));
  const rows = DOCUMENT_TYPES.map(doc => ({ listing_id: listingId, doc_type: doc, indicated: checked.has(doc) }));
  const { error: checklistError } = await myplatform
    .from('document_checklist')
    .upsert(rows, { onConflict: 'listing_id,doc_type' });

  // The listing is saved. Its text is translated and stored in the background: not awaited, not shown, and never able to fail the save.
  if (hasTranslatableText(payload)) requestTranslationOnSave(listingId);
  // The AI check runs in the background too: the listing is saved and held (or its edit is waiting) until it answers.
  requestCheckOnSave(listingId);

  // The listing is in, its document ticks are not (Item 216). The form stays as it was filled in, and from here on it edits this listing:
  // pressing Save Listing again changes it and never posts a second one.
  if (checklistError) {
    console.error('Checklist save failed:', checklistError);
    EDITING_LISTING_ID = listingId;
    showError(t('form.documentsNotSaved'));
    btn.disabled = false; labelListingButton();
    return;
  }

  showSuccess(t('listings.saved'));
  resetListingForm();
  showScreen('my-listings');
  btn.disabled = false; labelListingButton();
}

// -------------------------------------------------------------- BROWSE ----
function fillBrowseIncotermFilter() {
  const select = document.getElementById('browse-filter-incoterm');
  const chosen = select.value;
  select.innerHTML = `<option value="">${escapeHtml(t('browse.allIncoterms'))}</option>`;
  populateSelect('browse-filter-incoterm', INCOTERMS, false);
  select.value = chosen;
}

// The Trade Board is ONE list with both sides (owner, 4 Dec 2026: docs/AGREED-2026-12-04-home-trade.md), narrowed by the
// "All · Sell · Buy" filter: 'all' (where it starts), 'sell' or 'buy'. Each row keeps its SELL / BUY tag.
let TRADE_SIDE = 'all';

function wireBrowse() {
  fillBrowseIncotermFilter();
  document.getElementById('browse-refresh-btn').addEventListener('click', loadBrowseListings);
  document.getElementById('browse-sort').addEventListener('change', loadBrowseListings);
  document.getElementById('browse-filter-documents').addEventListener('change', loadBrowseListings);
  document.getElementById('browse-save-search-btn').addEventListener('click', addAlertFromBoard);
  document.getElementById('browse-filter-side').addEventListener('change', (e) => {
    TRADE_SIDE = e.target.value;
    loadBrowseListings();
  });
  const modal = document.getElementById('listing-modal');
  modal.addEventListener('click', (e) => { if (e.target === modal) closeListingDetail(); });
  document.addEventListener('keydown', (e) => {
    if (modal.classList.contains('hidden')) return;
    if (e.key === 'Escape') { closeListingDetail(); return; }
    // A window that covers the page keeps the keyboard inside it: Tab and Shift+Tab go round its own controls.
    if (e.key === 'Tab') {
      const focusable = [...modal.querySelectorAll('button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')]
        .filter((el) => el.offsetParent !== null);
      if (!focusable.length) return;
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (!modal.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
}

/** The order Browse shows (owner, 18 Nov 2026): newest first (the default), oldest
 *  first, or commodity A to Z. Commodity uses the same alphabetical rule as item
 *  17 (compareCommodityNames, "Other" last); equal commodities keep newest first.
 *  This only orders what the filters already chose: it never adds or removes a row. */
function browseSortComparator(mode) {
  const byNewest = (a, b) => new Date(b.created_at) - new Date(a.created_at);
  if (mode === 'oldest') return (a, b) => new Date(a.created_at) - new Date(b.created_at);
  if (mode === 'commodity') return (a, b) => compareCommodityNames(commodityLabel(a.commodity || ''), commodityLabel(b.commodity || ''), currentLang()) || byNewest(a, b);
  return byNewest;
}

// ------------------------------------------------- TRANSLATE A LISTING ----
// Owner's decision, 1 Dec 2026 (docs/AGREED-2026-11-30-listing-documents-lines.md item 36): a listing's free text is translated ONCE,
// when its poster saves it (a new listing or an edit), and stored. A reader whose page language is not the language the poster
// wrote in sees the stored translation automatically, with a "Show original" link for the poster's own words. There is no button
// and no message: when no stored translation is available (an older listing, the service down, the day's allowance used) the
// original is shown as typed. The work is done by the translate-listing Edge Function, which takes only a listing id (and, for a
// reader, a language), never text, and reads the text itself under the same gates as the public view.

/** A field is worth sending only if it holds words: a price such as "13850" is a number, not text. */
function isTranslatableText(s) { return typeof s === 'string' && /\p{L}/u.test(s); }
function hasTranslatableText(l) {
  return isTranslatableText(l.specification) || isTranslatableText(l.price_conditions) || isTranslatableText(l.notes);
}

/** Call the translate-listing Edge Function; null for ANY failure (no session, a refusal, the service down). */
async function callTranslateListing(body, { keepalive = false } = {}) {
  try {
    const { data: { session } } = await myplatform.auth.getSession();
    if (!session) return null;
    const res = await fetch(`${SUPABASE_URL}/functions/v1/translate-listing`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_PUBLISHABLE_KEY,
        Authorization: `Bearer ${session.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      keepalive,
    });
    if (!res.ok) return null;
    return await res.json();
  } catch (e) {
    return null;
  }
}

/** The stored translations of one listing in the reader's language (read-only: nothing is translated or counted), or null. */
const STORED_TRANSLATIONS = new Map();   // "listing|language" -> { at, translations }: a window opened twice in a few minutes asks once
async function requestStoredTranslation(listingId) {
  const key = `${listingId}|${currentLang()}`;
  const known = STORED_TRANSLATIONS.get(key);
  if (known && Date.now() - known.at < 5 * 60 * 1000) return known.translations;
  const body = await callTranslateListing({ listing_id: listingId, target_lang: currentLang(), mode: 'cached' });
  const translations = body && body.translations && Object.keys(body.translations).length ? body.translations : null;
  if (body) STORED_TRANSLATIONS.set(key, { at: Date.now(), translations });   // a failed call is not remembered
  return translations;
}

/** Ask the AI check to read the poster's own new text. Never awaited by the save, never throws. */
async function requestCheckOnSave(listingId, { reload = false } = {}) {
  try {
    const { data: { session } } = await myplatform.auth.getSession();
    if (!session) return;
    const res = await fetch(`${SUPABASE_URL}/functions/v1/check-listing`, {
      method: 'POST',
      headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ listing_id: listingId }),
      keepalive: true,
    });
    // An answer changes what the member sees (live, refused): show it. Nothing else is done with the body.
    if (res.ok && reload && document.getElementById('my-listings-list')) {
      const body = await res.json();
      if (body && body.state && body.state !== 'held') {
        const row = MY_LISTINGS.find(l => l.id === listingId);
        if (row) { row._check = body.state === 'refused' ? 'refused' : null; renderMyListings(); }
      }
    }
  } catch (e) { /* nothing: the listing stays held, and the member sees that */ }
}

/** Ask for the poster's own listing to be translated and stored. Never awaited by the save, never shown, never throws: whatever
 *  happens here, the listing is already saved. The language the text was written in is taken by the function from the text when it
 *  is clear, else from the poster's own page language (read from the poster's profile; the page waits for any pending save of
 *  that language first). */
async function requestTranslationOnSave(listingId) {
  try {
    await languageWrites;
    await callTranslateListing({ listing_id: listingId, mode: 'save' }, { keepalive: true });   // survives a tab closed right after the save
  } catch (e) { /* nothing: the listing is saved */ }
}

/** Put the stored translation into an open listing window, with "Show original". Shows nothing at all when there is none. */
async function applyStoredTranslation(card, l) {
  if (!hasTranslatableText(l)) return;
  const tr = await requestStoredTranslation(l.id);
  if (!tr || !card.isConnected || card.dataset.listingId !== l.id) return;
  const lines = {
    specification: { el: card.querySelector('[data-text-field="specification"]'), make: (v) => t('browse.specification', { value: v }) },
    price_conditions: { el: card.querySelector('[data-text-field="price_conditions"]'), make: (v) => t('browse.price', { value: priceLine(l, v) }) },
    notes: { el: card.querySelector('[data-text-field="notes"]'), make: (v) => t('browse.notes', { value: v }) },
  };
  const original = {
    specification: () => lines.specification.make(l.specification),
    price_conditions: () => t('browse.price', { value: priceLine(l) }),
    notes: () => lines.notes.make(l.notes),
  };
  let shown = 0;
  for (const field of Object.keys(lines)) {
    if (lines[field].el && tr[field]) { lines[field].el.textContent = lines[field].make(tr[field]); shown++; }
  }
  if (!shown) return;
  const toggle = card.querySelector('[data-original-toggle]');
  let showingOriginal = false;
  toggle.textContent = t('translate.showOriginal');
  toggle.hidden = false;
  toggle.addEventListener('click', () => {
    showingOriginal = !showingOriginal;
    for (const field of Object.keys(lines)) {
      if (!lines[field].el || !tr[field]) continue;
      lines[field].el.textContent = showingOriginal ? original[field]() : lines[field].make(tr[field]);
    }
    toggle.textContent = showingOriginal ? t('translate.button') : t('translate.showOriginal');
  });
}

async function loadBrowseListings() {
  const fresh = renderToken('app:loadBrowseListings');
  const container = document.getElementById('browse-list');
  container.innerHTML = `<p class="empty-state">${t('common.loading')}</p>`;

  const { data, error } = await myplatform.rpc('get_public_listings');
  if (!fresh()) return;
  if (error) { container.innerHTML = `<p class="empty-state">${escapeHtml(errorMessage(error))}</p>`; return; }

  // Same predicate the dashboard counts saved searches with, so a saved search reporting three matches shows those same
  // three when it is opened. The side filter narrows the one list; 'all' shows both sides.
  const criteria = browseFilterCriteria();
  const filtered = (data || []).filter(l => listingMatches(l, criteria));
  document.getElementById('browse-filter-side').value = TRADE_SIDE;
  let listings = TRADE_SIDE === 'all' ? filtered : filtered.filter(l => l.type === TRADE_SIDE);
  // Documents filter (owner, 12 Dec 2026): it only NARROWS. The sort below still decides the order, and nothing is ranked by documents.
  if (document.getElementById('browse-filter-documents').value === 'with') listings = listings.filter(boardDocumentsStated);
  listings.sort(browseSortComparator(document.getElementById('browse-sort').value));

  if (!listings.length) { container.innerHTML = `<p class="empty-state">${t('browse.noMatch')}</p>`; return; }

  const th = (key) => `<th scope="col">${escapeHtml(t(key))}</th>`;
  container.innerHTML = `
    <table class="trade-table">
      <thead><tr>${th('trade.col.ref')}${th('trade.col.type')}${th('trade.col.commodity')}${th('trade.col.qty')}${th('trade.col.incoterm')}${th('trade.col.price')}${th('trade.col.posted')}</tr></thead>
      <tbody></tbody>
    </table>`;
  const body = container.querySelector('tbody');
  const cell = (key, html) => `<td data-label="${escapeHtml(t(key))}">${html}</td>`;
  listings.forEach(l => {
    const tr = document.createElement('tr');
    tr.className = 'trade-row';
    tr.tabIndex = 0;
    tr.setAttribute('role', 'button');
    tr.dataset.listingId = l.id;
    tr.dataset.ref = l.reference_number;
    tr.innerHTML =
      cell('trade.col.ref', escapeHtml(l.reference_number)) +
      cell('trade.col.type', `<span class="trade-tag trade-tag-${l.type === 'sell' ? 'sell' : 'buy'}">${escapeHtml(t(l.type === 'sell' ? 'trade.tag.sell' : 'trade.tag.buy'))}</span>`) +
      cell('trade.col.commodity', `<span data-commodity-name>${escapeHtml(commodityLabel(l.commodity))}</span>` + boardDocumentsMark(l)) +
      cell('trade.col.qty', l.quantity ? escapeHtml(formatNumber(l.quantity)) + ' ' + escapeHtml(unitLabel(l.unit || '')) : escapeHtml(t('listings.qtyNa'))) +
      cell('trade.col.incoterm', escapeHtml(l.incoterm || '')) +
      cell('trade.col.price', hasPriceToShow(l) ? escapeHtml(priceLine(l)) : '\u2014') +
      cell('trade.col.posted', escapeHtml(formatDate(l.created_at)));
    const open = () => openListingDetail(l, tr);
    tr.addEventListener('click', open);
    tr.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
    body.appendChild(tr);
  });
}

/** The Trade Board mark (owner, 12 Dec 2026, option B: docs/AGREED-2026-12-12-documents-on-board.md): true for a Sell offer whose seller ticked
 *  at least one document AND has a statement date. A Buy request never, nothing ticked never. The same test decides the mark and the filter. */
function boardDocumentsStated(l) {
  return l.type === 'sell' && Array.isArray(l.documents) && l.documents.length > 0 && !!l.truth_confirmed_at;
}

/** The statement date as a short day and month, in the reader's language: "10 Dec". */
function shortDay(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(i18nLocale(), { day: 'numeric', month: 'short' });
}

/** One small grey line under the commodity name. No count, no ranking, and never a word that says anyone checked it. */
function boardDocumentsMark(l) {
  if (!boardDocumentsStated(l)) return '';
  return `<span class="trade-docs" data-board-documents>${escapeHtml(t('board.documentsStated', { date: shortDay(l.truth_confirmed_at) }))}</span>`;
}

/** The names of the documents the seller ticked, as one line in the reader's language (item 39, docs/AGREED-2026-12-11-documents-in-window.md).
 *  A Buy request never has one, and nothing ticked shows no line. The names come from the Browse feed (sql/092), the same list the new-listing e-mail names. */
function documentsLine(l) {
  if (l.type !== 'sell' || !Array.isArray(l.documents) || l.documents.length === 0) return '';
  return t('browse.documents', { value: l.documents.map(docTypeLabel).join(', ') });
}

/** The window a row opens (item 39): everything the listing says - origin or destination, quantity, incoterm, price,
 *  specification, notes, the listing member's role, the documentation line, status, posted - and the one button that
 *  contacts the other side. */
function openListingDetail(l, returnFocusTo) {
  const modal = document.getElementById('listing-modal');
  const card = document.getElementById('listing-detail');
  card.innerHTML = `
    <div class="list-row-top">
      <h2 class="mt-0" id="listing-detail-title">${escapeHtml(l.reference_number)} — ${escapeHtml(commodityLabel(l.commodity))}</h2>
      <button type="button" class="btn btn-secondary btn-small" data-close-listing aria-label="${escapeHtml(t('common.cancel'))}">×</button>
    </div>
    <div class="list-row">
      <div class="list-row-top">
        <span class="trade-tag trade-tag-${l.type === 'sell' ? 'sell' : 'buy'}">${escapeHtml(t(l.type === 'sell' ? 'trade.tag.sell' : 'trade.tag.buy'))}</span>
        <span class="badge ${statusBadgeClass(l.status)}">${escapeHtml(statusLabel(l.status))}</span>
      </div>
      <div class="list-row-meta">
        ${l.type === 'sell' ? t('form.sellOffer') : t('form.buyRequest')} ·
        ${l.quantity ? escapeHtml(formatNumber(l.quantity)) + ' ' + escapeHtml(unitLabel(l.unit || '')) : t('listings.qtyNa')} ·
        ${escapeHtml(l.incoterm)} ·
        ${l.type === 'sell' ? escapeHtml(t('browse.originLabel')) : escapeHtml(t('browse.destinationLabel'))}: ${escapeHtml(l.region ? countryLabel(l.region) : t('browse.na'))}
      </div>
      ${l.specification ? `<div class="list-row-meta" data-text-field="specification">${escapeHtml(t('browse.specification', { value: l.specification }))}</div>` : ''}
      ${hasPriceToShow(l) ? `<div class="list-row-meta" data-text-field="price_conditions">${escapeHtml(t('browse.price', { value: priceLine(l) }))}</div>` : ''}
      ${l.notes ? `<div class="list-row-meta" data-text-field="notes">${escapeHtml(t('browse.notes', { value: l.notes }))}</div>` : ''}
      <div class="row" style="margin-top:2px;" aria-live="polite"><button type="button" class="btn-link" data-original-toggle hidden></button></div>
      <div class="list-row-meta" data-statements>${escapeHtml(statementsLine(l))}${listingShowsNoClaimLine(l) ? ` · <strong>${escapeHtml(t('listings.noDocsIndicated'))}</strong>` : ''}</div>
      ${documentsLine(l) ? `<div class="list-row-meta" data-documents-line>${escapeHtml(documentsLine(l))}</div>` : ''}
      ${statementsDateLine(l) ? `<div class="list-row-meta" data-statements-date>${escapeHtml(statementsDateLine(l))}</div>` : ''}
      <div class="list-row-meta">
        ${escapeHtml(t('listings.posted', { date: formatDate(l.created_at) }))}
      </div>
      <div class="row" style="margin-top:4px;justify-content:space-between;">
        <button class="btn btn-primary btn-small hidden" data-contact="${l.id}" data-ref="${escapeHtml(l.reference_number)}">${escapeHtml(t(l.type === 'sell' ? 'browse.contactSeller' : 'browse.contactBuyer'))}</button>
      </div>
    </div>`;
  card.dataset.listingId = l.id;
  applyStoredTranslation(card, l);
  card.querySelector('[data-contact]').addEventListener('click', (e) => {
    const b = e.currentTarget;
    closeListingDetail();
    openContactModal(b.dataset.contact, b.dataset.ref);
  });
  card.querySelector('[data-close-listing]').addEventListener('click', closeListingDetail);
  modal.classList.remove('hidden');
  modal._returnFocusTo = returnFocusTo || null;
  card.querySelector('[data-close-listing]').focus();
  // Item 135: the Contact button is for someone else's listing. It starts hidden and is shown once the member's own rows have been
  // asked; if that question cannot be answered the button is shown, as it always was.
  isOwnListing(l.id).then((own) => {
    if (own || card.dataset.listingId !== l.id || modal.classList.contains('hidden')) return;
    const contact = card.querySelector('[data-contact]');
    contact.classList.remove('hidden');
    contact.focus();
  });
}

/** Item 135. True when the signed-in member posted this listing. Row-level security lets a member read only their own rows of
 *  `listings`, and the filter on user_id says the same thing a second time. A failed read answers false. */
async function isOwnListing(listingId) {
  const { data, error } = await myplatform
    .from('listings').select('id').eq('id', listingId).eq('user_id', CURRENT_PROFILE.id).limit(1);
  return !error && Array.isArray(data) && data.length > 0;
}

function closeListingDetail() {
  const modal = document.getElementById('listing-modal');
  modal.classList.add('hidden');
  if (modal._returnFocusTo && document.contains(modal._returnFocusTo)) modal._returnFocusTo.focus();
  modal._returnFocusTo = null;
}

// ------------------------------------------------ ACTIVITY OVERVIEW ----
//
// The participant's own record of what they have done here, ON THE SCREEN (owner, 23 Nov 2026: "the member should be
// able to see his history on the screen but not a downloadable spreadsheet"). It replaces the old CSV download; there is
// no file, no button to save one and no code that makes one.
//
// The rows come from my_activity_export() (sql/013), which filters on the caller's own profile and takes no argument,
// so there is no id for this page to get wrong, and which never names a counterparty (checklist Items 35 and 36). What
// the browser does here is ordering and formatting and nothing else: newest first, the latest 50, "Show more" for older.
const ACTIVITY_PAGE = 50;
let MY_ACTIVITY = [];
let MY_ACTIVITY_SHOWN = 0;

/** What a row says besides its title. A message sent, and one whose sender is on hold, read here exactly as in the Mailbox (sql/108). */
function activityWords(r) {
  if (r.category === 'message_sent') return { detail: r.detail, status: t(r.status === 'replied' ? 'enquiries.replied' : 'enquiries.sent') };
  if (r.status === 'unavailable') return { detail: t('mailbox.heldPlaceholder'), status: '' };
  return { detail: r.detail, status: r.status ? statusLabel(r.status) : '' };
}

function activityLine(r) {
  const words = activityWords(r);
  const line = [words.detail, words.status].filter(Boolean).map(escapeHtml).join(' · ');
  return line ? `<div class="list-row-meta">${line}</div>` : '';
}

function renderMyActivity() {
  const list = document.getElementById('activity-list');
  const more = document.getElementById('activity-more-btn');
  const rows = MY_ACTIVITY.slice(0, MY_ACTIVITY_SHOWN);
  list.innerHTML = rows.map(r => `
    <div class="list-row" data-activity-row>
      <div class="list-row-top">
        <span class="list-row-title">${escapeHtml(t(`export.cat.${r.category}`))}${r.reference ? ` · ${escapeHtml(r.reference)}` : ''}</span>
        <span class="list-row-meta">${escapeHtml(formatDateTime(r.occurred_at))}</span>
      </div>
      ${activityLine(r)}
    </div>`).join('');
  more.classList.toggle('hidden', MY_ACTIVITY_SHOWN >= MY_ACTIVITY.length);
}

async function loadMyActivity() {
  const fresh = renderToken('app:loadMyActivity');
  const { data, error } = await myplatform.rpc('my_activity_export');
  if (!fresh()) return;
  if (error) { showError(errorMessage(error)); return; }
  MY_ACTIVITY = (data || []).slice().sort((a, b) => new Date(b.occurred_at) - new Date(a.occurred_at));
  MY_ACTIVITY_SHOWN = Math.min(ACTIVITY_PAGE, MY_ACTIVITY.length);
  renderMyActivity();
}

function showMoreActivity() {
  MY_ACTIVITY_SHOWN = Math.min(MY_ACTIVITY_SHOWN + ACTIVITY_PAGE, MY_ACTIVITY.length);
  renderMyActivity();
}

// ------------------------------------------------------- MY ALERTS ----
//
// An alert is a row of saved_searches (sql/012, 081, 099): what a member wants to hear about. Any part may be empty, and a part that
// is named must be EXACTLY what the new listing says (the owner, 26 Dec 2026: nothing "near" is ever sent). The database does the
// matching; this page adds, lists and removes alerts and flips their email switch.
//
// The criteria are stored; the label is not. A label written at save time would be stuck in whichever language was in use then, so it
// is composed at render time and follows the interface.

/** The filters of the Trade Board as an alert would store them: empty means "any",
 *  and empty is always null, never '', so the uniqueness index can compare
 *  them. */
function browseFilterCriteria() {
  const value = (id) => document.getElementById(id).value.trim();
  // What the filters on the Trade Board say. No side: the board applies these to BOTH sides first, so each side's count on the switch
  // is what that side would show. No region (the Trade Board has no origin or destination filter, item 34).
  return {
    commodity: value('browse-filter-commodity') || null,
    listing_type: null,
    region: null,
    incoterm: value('browse-filter-incoterm') || null,
    listing_status: value('browse-filter-status') || null,
  };
}

/** Whether a listing passes the Trade Board's filters. */
function listingMatches(listing, c) {
  if (c.listing_type && listing.type !== c.listing_type) return false;
  if (c.commodity && !listing.commodity.toLowerCase().includes(c.commodity.toLowerCase())) return false;
  // Exact: the filter is a country picked from the list since 2026-10-25, and
  // "Niger" must not match "Nigeria". Case-insensitive, because early listings
  // stored "belgium" in lower case.
  if (c.region && (listing.region || '').toLowerCase() !== c.region.toLowerCase()) return false;
  if (c.listing_status && listing.status !== c.listing_status) return false;
  if (c.incoterm && listing.incoterm !== c.incoterm) return false;
  return true;
}

/** What an alert is called in its notice, in the language on screen now. */
function searchLabel(row) {
  const parts = [];
  if (row.commodity) parts.push(commodityLabel(row.commodity));
  if (row.quality) parts.push(row.quality);
  if (row.listing_type) parts.push(row.listing_type === 'sell' ? t('form.sellOffer') : t('form.buyRequest'));
  if (row.region) parts.push(countryLabel(row.region));
  if (row.incoterm) parts.push(row.incoterm);
  if (row.listing_status) parts.push(statusLabel(row.listing_status));
  return parts.length ? parts.join(' · ') : t('alerts.everything');
}

/** The first line of an alert's row: "{commodity} · {quality} · New Sell Offers · CIF". */
function alertLabel(row) {
  const side = row.listing_type ? t(row.listing_type === 'sell' ? 'alerts.sell' : 'alerts.buy') : '';
  return [row.commodity ? commodityLabel(row.commodity) : t('alerts.everything'), row.quality, side,
    row.region ? countryLabel(row.region) : '', row.incoterm].filter(Boolean).join(' \u00b7 ');
}

/** The Quality field follows the commodity: exact figures for gold (the ones a listing can carry), a text for everything else. */
function showAlertQuality() {
  const purities = PURITIES[document.getElementById('alert-commodity').value];
  const select = document.getElementById('alert-quality');
  const box = document.getElementById('alert-quality-text');
  const chosen = select.value;
  select.innerHTML = '';
  [['', t('alerts.anyQuality')], ...(purities ? purities.list.map(p => [p, p]) : [])].forEach(([value, label]) => {
    const o = document.createElement('option'); o.value = value; o.textContent = label; select.appendChild(o);
  });
  select.value = purities && purities.list.includes(chosen) ? chosen : '';
  select.classList.toggle('hidden', !purities);
  box.classList.toggle('hidden', !!purities);
  document.getElementById('alert-quality-label').htmlFor = purities ? 'alert-quality' : 'alert-quality-text';
}

function wireAlerts() {
  document.getElementById('alert-commodity').addEventListener('change', () => {
    // A quality belongs to the commodity it was given for.
    document.getElementById('alert-quality').value = '';
    document.getElementById('alert-quality-text').value = '';
    showAlertQuality();
  });
  document.getElementById('alert-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const commodity = document.getElementById('alert-commodity').value;
    const quality = document.getElementById(PURITIES[commodity] ? 'alert-quality' : 'alert-quality-text').value.trim();
    const added = await addAlert('alert-add-btn', { commodity, quality: quality || null, listing_type: document.getElementById('alert-side').value });
    if (added) { document.getElementById('alert-form').reset(); showAlertQuality(); }
  });
}

async function loadAlerts() {
  const fresh = renderToken('app:loadAlerts');
  const container = document.getElementById('alerts-list');
  const { data, error } = await myplatform
    .from('saved_searches').select('*').order('created_at', { ascending: false });
  if (!fresh()) return;
  if (error) { container.innerHTML = `<p class="empty-state">${escapeHtml(errorMessage(error))}</p>`; return; }

  container.innerHTML = '';
  data.forEach(row => {
    const el = document.createElement('div');
    el.className = 'list-row';
    el.innerHTML = `
      <div class="list-row-top">
        <span class="list-row-title">${escapeHtml(alertLabel(row))}</span>
        <button type="button" class="btn btn-danger btn-small" data-remove-alert="${row.id}">${escapeHtml(t('alerts.remove'))}</button>
      </div>
      <label class="checkbox-row"><input type="checkbox" data-alert-email="${row.id}" ${row.email ? 'checked' : ''}> <span>${escapeHtml(t('alerts.email'))}</span></label>
    `;
    container.appendChild(el);
  });
  container.querySelectorAll('[data-remove-alert]').forEach(b =>
    b.addEventListener('click', () => removeAlert(b.dataset.removeAlert)));
  container.querySelectorAll('[data-alert-email]').forEach(box =>
    box.addEventListener('change', async () => {
      box.disabled = true;
      const { error: failed } = await myplatform.rpc('set_alert_email', { p_alert: box.dataset.alertEmail, p_on: box.checked });
      box.disabled = false;
      if (failed) { box.checked = !box.checked; showError(errorMessage(failed)); }   // the tick always shows what is stored
    }));
}

/** Stores one alert, with its email on (the owner, 26 Dec 2026). True when it was added. */
async function addAlert(buttonId, criteria) {
  if (!criteria.commodity) { showError(t('form.chooseCommodity')); return false; }
  return withButtonBusy(buttonId, t('common.saving'), async () => {
    const { error } = await myplatform.from('saved_searches').insert({ ...criteria, email: true, user_id: CURRENT_PROFILE.id });
    if (error) {
      // 23505 is the uniqueness index: the same alert exists already, which is not a failure worth a red toast full of Postgres.
      showError(error.code === '23505' ? t('alerts.duplicate') : errorMessage(error));
      return false;
    }
    showSuccess(t('alerts.added'));
    loadAlerts();
    return true;
  });
}

/** The Trade Board's button: an alert for the commodity, side and incoterm on screen. The status filter is left out, because a new
 *  listing always starts as Available. */
async function addAlertFromBoard() {
  const c = browseFilterCriteria();
  return addAlert('browse-save-search-btn', { commodity: c.commodity, incoterm: c.incoterm, listing_type: TRADE_SIDE === 'buy' || TRADE_SIDE === 'sell' ? TRADE_SIDE : null });
}

async function removeAlert(id) {
  const { error } = await myplatform.from('saved_searches').delete().eq('id', id);
  if (error) { showError(errorMessage(error)); return; }
  showSuccess(t('alerts.removed'));
  loadAlerts();
}

// ------------------------------------------------------------- MAILBOX ----
// The list is on the left and the opened message on the right (docs/AGREED-2026-11-30-listing-documents-lines.md items 30, 31).
// A message counts as read when the member opens it, and only then: one record per message in message_reads (sql/078).
// Messages opened whose record is still on its way to the database: a reload in that moment must not show them as unread again.
// ---------------------------------------------------------- MY ENQUIRIES ----
// The listings this member pressed Contact on, from my_enquiries() (sql/087), which returns only reference, commodity and ONE of two states.
// Never the counterparty, a refusal or any Operator decision.
async function loadEnquiries() {
  const fresh = renderToken('app:loadEnquiries');
  const container = document.getElementById('enquiries-list');
  container.innerHTML = `<p class="empty-state">${t('common.loading')}</p>`;
  const { data, error } = await myplatform.rpc('my_enquiries');
  if (!fresh()) return;
  if (error) { container.innerHTML = `<p class="empty-state">${escapeHtml(errorMessage(error))}</p>`; return; }
  if (!data || !data.length) { container.innerHTML = `<p class="empty-state">${t('enquiries.none')}</p>`; return; }
  container.innerHTML = data.map(e => `
    <div class="list-row enquiry-row" data-listing-id="${escapeHtml(e.listing_id)}">
      <div class="list-row-top">
        <span class="list-row-title">${escapeHtml(e.reference_number)} · ${escapeHtml(commodityLabel(e.commodity || ''))}</span>
        <span class="badge badge-grey">${escapeHtml(t(e.state === 'replied' ? 'enquiries.replied' : 'enquiries.sent'))}</span>
      </div>
    </div>`).join('');
}

const MAILBOX_PENDING_READS = new Set();
const MAILBOX_READ_WRITES = new Set();   // writes of "read" records still in flight; Home waits for them before it counts
let MAILBOX = { messages: [], refByListing: new Map(), translationByMessage: new Map(), read: new Set(), selectedId: null, loaded: false };

/** `keep`: draw again but leave the message the member is reading open (a language change, a reply just sent). Entering the
 *  Mailbox from the menu starts from the list, with the search box empty. */
async function loadMailbox({ keep = false } = {}) {
  const fresh = renderToken('app:loadMailbox');
  const container = document.getElementById('mailbox-list');
  const keepId = keep ? MAILBOX.selectedId : null;
  if (!keep) { MAILBOX.selectedId = null; document.getElementById('mailbox-reader').innerHTML = ''; }
  MAILBOX.loaded = false;   // the search box does nothing until the list below has been read
  if (!keep) document.getElementById('mailbox-search').value = '';
  container.innerHTML = `<p class="empty-state">${t('common.loading')}</p>`;
  if (!keepId) document.getElementById('screen-mailbox').classList.remove('reading');

  // Messages sent TO the member come from the table. Their own sent messages come only through my_sent_messages(), which
  // carries the neutral state "sent" or "replied" and never the Operator's own status (sql/088; owner, 8 Dec 2026).
  // Who wrote a received message is not asked for, and the database refuses it (sql/120): only a message of the member's own has a sender_id here.
  const [received, sent, held] = await Promise.all([
    myplatform.from('messages').select('id,listing_id,subject,body,status,created_at').neq('status', 'denied').order('created_at', { ascending: false }),
    myplatform.rpc('my_sent_messages'),
    myplatform.rpc('my_held_message_stubs'),
  ]);
  if (!fresh()) return;
  const error = received.error || sent.error;
  const sentIds = new Set((sent.data || []).map(m => m.id));
  if (held.error) console.error('Could not read the held messages.');
  // Messages forwarded here whose sender is on hold: a placeholder only. If they cannot be read, the list loads without them.
  const heldStubs = error ? [] : (held.data || []).map(s => ({ id: s.id, listing_id: s.listing_id, created_at: s.created_at, status: 'forwarded', subject: null, body: t('mailbox.heldPlaceholder'), sender_id: null, held: true }));
  const messages = error ? [] : [
    ...(received.data || []).filter(m => !sentIds.has(m.id)),
    ...(sent.data || []).map(m => ({ ...m, sender_id: CURRENT_PROFILE.id })),
    ...heldStubs,
  ].sort((x, y) => (x.created_at < y.created_at ? 1 : -1));
  if (error) { container.innerHTML = `<p class="empty-state">${escapeHtml(errorMessage(error))}</p>`; return; }

  if (!messages.length) {
    MAILBOX = { messages: [], refByListing: new Map(), translationByMessage: new Map(), read: new Set(), selectedId: null, loaded: true };
    container.innerHTML = `<p class="empty-state">${t('mailbox.none')}</p>`;
    document.getElementById('mailbox-reader').innerHTML = '';
    renderMailboxCount();
    refreshMailboxCount();
    return;
  }

  // Reference numbers in one batched query rather than one per message.
  const { refs: refByListing, error: refError } = await referenceNumbersFor(messages.map(m => m.listing_id));
  if (!fresh()) return;
  if (refError) { container.innerHTML = `<p class="empty-state">${escapeHtml(errorMessage(refError))}</p>`; return; }

  // A forwarded message may carry the Operator's translation, kept with the forward (sql/073). It is shown as a second
  // block under the original, with no label and no marker (owner, 19 Nov 2026), and only on messages sent TO this
  // member: the forward log rows are readable by the recipient alone. If they cannot be read, the original shows alone.
  const translationByMessage = new Map();
  const receivedIds = messages.filter(m => !m.held && m.sender_id !== CURRENT_PROFILE.id).map(m => m.id);
  for (const part of chunked(receivedIds)) {
    const { data: forwards, error: forwardError } = await myplatform
      .from('message_forward_log').select('message_id,translation,translation_lang').in('message_id', part);
    if (!fresh()) return;
    if (forwardError) { console.error('Could not read the translations of forwarded messages.'); break; }
    (forwards || []).forEach(f => { if (f.translation) translationByMessage.set(f.message_id, f); });
  }

  // Which of them this member has already opened (own rows only; sql/078).
  const read = new Set();
  const { data: reads, error: readError } = await myplatform.from('message_reads').select('message_id').eq('user_id', CURRENT_PROFILE.id);
  if (!fresh()) return;
  if (readError) console.error('Could not read which messages were opened.');
  (reads || []).forEach(r => read.add(r.message_id));
  MAILBOX_PENDING_READS.forEach(id => read.add(id));

  MAILBOX = { messages, refByListing, translationByMessage, read, selectedId: null, loaded: true };
  renderMailboxList();
  document.getElementById('mailbox-reader').innerHTML = '';
  document.getElementById('screen-mailbox').classList.remove('reading');
  if (keepId && messages.some(m => m.id === keepId)) openMailboxMessage(keepId, { moveFocus: false });
  renderMailboxCount();
  refreshMailboxCount();
}

const isUnreadMessage = (m) => !m.held && m.sender_id !== CURRENT_PROFILE.id && !MAILBOX.read.has(m.id);

/** The red number beside the Mailbox title: what the member has not opened yet. */
function renderMailboxCount() {
  setCountBadge('mailbox-unread', MAILBOX.messages.filter(isUnreadMessage).length);
}

/** The badge on a message. A message the member SENT shows only "Sent to the Operator" or "The Operator replied" (sql/088); a
 *  message sent to them keeps its own label. */
function mailboxBadge(m) {
  if (m.sender_id === CURRENT_PROFILE.id) return t(m.state === 'replied' ? 'enquiries.replied' : 'enquiries.sent');
  return statusLabel(m.status);
}

function mailboxRefLabel(m) { return MAILBOX.refByListing.get(m.listing_id) || ''; }

function mailboxSearchText(m) {
  if (m.held) return mailboxRefLabel(m).toLowerCase();   // placeholder text is not the member's: only the reference is searched
  const translation = MAILBOX.translationByMessage.get(m.id);
  return [mailboxRefLabel(m), m.subject || '', m.body, translation ? translation.translation : '']
    .join(' ').toLowerCase();
}

/** Draw the list, narrowed by what is typed in the search box. Opening a message never redraws it, so a click cannot be lost. */
function renderMailboxList() {
  if (!MAILBOX.loaded) return;
  const container = document.getElementById('mailbox-list');
  const needle = document.getElementById('mailbox-search').value.trim().toLowerCase();
  const shown = MAILBOX.messages.filter(m => !needle || mailboxSearchText(m).includes(needle));
  if (!shown.length) { container.innerHTML = `<p class="empty-state">${t('mailbox.noMatch')}</p>`; return; }
  container.innerHTML = '';
  for (const m of shown) {
    const mine = m.sender_id === CURRENT_PROFILE.id;
    const refLabel = mailboxRefLabel(m);
    const unread = isUnreadMessage(m);
    const row = document.createElement('div');
    row.className = 'list-row mail-row' + (unread ? ' unread' : '') + (m.id === MAILBOX.selectedId ? ' selected' : '');
    row.setAttribute('role', 'button');
    if (m.id === MAILBOX.selectedId) row.setAttribute('aria-current', 'true');
    row.tabIndex = 0;
    row.dataset.messageId = m.id;
    row.innerHTML = `
      <span class="mail-dot" aria-hidden="true"></span>
      <div class="mail-main">
        <div class="list-row-top">
          <span class="list-row-title mail-subject">${escapeHtml(mine ? t('mailbox.fromYou') : t('mailbox.toYou'))} ${refLabel ? '· ' + escapeHtml(refLabel) : ''}</span>
          <span class="badge badge-grey">${escapeHtml(mailboxBadge(m))}</span>
        </div>
        ${m.subject ? `<div class="list-row-meta"><em>${escapeHtml(m.subject)}</em></div>` : ''}
        <div class="mail-preview">${escapeHtml(m.body)}</div>
      </div>
      <span class="mail-time">${formatDateTime(m.created_at)}</span>
      <span class="mail-chevron" aria-hidden="true">›</span>`;
    const open = () => openMailboxMessage(m.id);
    row.addEventListener('click', open);
    row.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
    container.appendChild(row);
  }
}

/** Show one message on the right (full screen on a phone) and record that this member has opened it. */
function openMailboxMessage(id, { moveFocus = true } = {}) {
  const m = MAILBOX.messages.find(x => x.id === id);
  if (!m) return;
  MAILBOX.selectedId = id;
  const mine = m.sender_id === CURRENT_PROFILE.id;
  const refLabel = mailboxRefLabel(m);
  const translation = m.held ? null : MAILBOX.translationByMessage.get(m.id);
  const reader = document.getElementById('mailbox-reader');
  reader.innerHTML = `
    <button type="button" class="btn btn-secondary btn-small mailbox-back" data-mailbox-back>${escapeHtml(t('mailbox.back'))}</button>
    <div class="list-row-top">
      <span class="list-row-title">${escapeHtml(mine ? t('mailbox.fromYou') : t('mailbox.toYou'))} ${refLabel ? '· ' + escapeHtml(refLabel) : ''}</span>
      <span class="badge badge-grey">${escapeHtml(mailboxBadge(m))}</span>
    </div>
    ${m.subject ? `<div class="list-row-meta"><em>${escapeHtml(m.subject)}</em></div>` : ''}
    <div class="mailbox-body">${escapeHtml(m.body)}</div>
    ${translation ? `<div data-forward-translation lang="${escapeHtml(translation.translation_lang)}" style="margin-top:6px;">${escapeHtml(translation.translation)}</div>` : ''}
    <div class="list-row-meta">${formatDateTime(m.created_at)}</div>
    ${!mine && !m.held ? `<div class="row" style="margin-top:8px;"><button class="btn btn-secondary btn-small" data-reply="${m.listing_id || ''}">${escapeHtml(t('common.reply'))}</button></div>` : ''}`;
  reader.querySelector('[data-mailbox-back]').addEventListener('click', () => {
    document.getElementById('screen-mailbox').classList.remove('reading');
    const row = document.querySelector(`#mailbox-list .mail-row[data-message-id="${id}"]`);
    if (row) row.focus();   // the keyboard returns to the message it left
  });
  if (!mine && !m.held) {
    // Passing the message being answered is what lets the operator route
    // the reply back to whoever wrote it. Without it the forward target
    // falls back to the listing owner, which on a reply is the sender.
    reader.querySelector('[data-reply]').addEventListener('click', () =>
      openContactModal(m.listing_id, refLabel || t('mailbox.listingFallback'), m.id));
  }
  document.getElementById('screen-mailbox').classList.add('reading');
  if (moveFocus) {
    if (window.matchMedia('(max-width: 700px)').matches) window.scrollTo(0, 0);   // on a phone the message replaces the list: start at its top
    reader.tabIndex = -1;
    reader.focus({ preventScroll: true });
  }
  document.querySelectorAll('#mailbox-list .mail-row').forEach(r => {
    r.classList.toggle('selected', r.dataset.messageId === id);
    if (r.dataset.messageId === id) r.setAttribute('aria-current', 'true'); else r.removeAttribute('aria-current');
  });
  if (!mine && !m.held && !MAILBOX.read.has(id)) markMessageRead(id);
}

/** Record one message as read (sql/078). Only the member's own row can be written, and a row already there is left as it is. */
async function markMessageRead(id) {
  MAILBOX.read.add(id);
  MAILBOX_PENDING_READS.add(id);
  let done; const finished = new Promise((r) => { done = r; });
  MAILBOX_READ_WRITES.add(finished);   // Home waits for this before it counts (loadHome)
  renderMailboxList();   // drawn from MAILBOX.read, so a redraw by the search box in the meantime cannot disagree with it
  renderMailboxCount();
  let error = null;
  try {
    ({ error } = await myplatform.from('message_reads')
      .upsert([{ user_id: CURRENT_PROFILE.id, message_id: id }], { onConflict: 'user_id,message_id', ignoreDuplicates: true }));
  } catch (e) {
    error = e;   // a network failure throws: it is a failed write like any other
  } finally {
    // Always, or Home would wait for this write for ever (loadHome).
    MAILBOX_PENDING_READS.delete(id);
    MAILBOX_READ_WRITES.delete(finished);
    done();
  }
  if (error) {
    // Not recorded: it is unread again, so the number never claims more than the database knows.
    console.error('Could not record the message as read.');
    MAILBOX.read.delete(id);
    renderMailboxList();
    renderMailboxCount();
  }
  refreshMailboxCount();
}

// ---------------------------------------------------------- CONTACT ----
function wireContactModal() {
  const modal = document.getElementById('contact-modal');
  document.getElementById('contact-cancel-btn').addEventListener('click', () => { closeContactModal(); CONTACT_TARGET = null; });
  // Escape closes this window like the others, but it is easily pressed by mistake: what was typed is still there when the same window is
  // opened again (Item 212). Cancel and a sent message leave nothing behind.
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !modal.classList.contains('hidden')) closeContactModal(); });
  document.getElementById('contact-send-btn').addEventListener('click', sendContactMessage);
}

/** `inReplyTo` is the message being answered, or null for an opening enquiry
 *  from the browse screen. */
function openContactModal(listingId, refLabel, inReplyTo = null) {
  const same = CONTACT_TARGET && CONTACT_TARGET.listingId === listingId && CONTACT_TARGET.inReplyTo === inReplyTo;
  CONTACT_TARGET = { listingId, referenceNumber: refLabel, inReplyTo };
  document.getElementById('contact-title').textContent = t('contact.title', { ref: refLabel });
  if (!same) document.getElementById('contact-body').value = '';
  document.getElementById('contact-modal').classList.remove('hidden');
}
function closeContactModal() { document.getElementById('contact-modal').classList.add('hidden'); }

async function sendContactMessage() {
  return withButtonBusy('contact-send-btn', t('common.sending'), sendContactMessageNow);
}

async function sendContactMessageNow() {
  const body = document.getElementById('contact-body').value.trim();
  if (!body) { showError(t('contact.empty')); return; }
  const { error } = await myplatform.from('messages').insert({
    sender_id: CURRENT_PROFILE.id,
    listing_id: CONTACT_TARGET.listingId || null,
    in_reply_to: CONTACT_TARGET.inReplyTo || null,
    body, status: 'pending_review'
  });
  if (error) { showError(errorMessage(error)); return; }
  showSuccess(t('contact.sent'));
  closeContactModal();
  CONTACT_TARGET = null;
  if (document.getElementById('screen-mailbox').classList.contains('active')) loadMailbox({ keep: true });
}

// --------------------------------------------------------- NOTIFICATIONS ----
// The four kinds a member is shown (owner, 1 Dec: item 26): a new listing that matches, a listing reminder, a listing whose
// status changed, and an approved registration. Mail is never one of them.
const MEMBER_NOTIFICATION_TYPES = ['saved_search_match', 'listing_reminder', 'listing_status_changed', 'registration_approved'];

async function loadNotifications() {
  const fresh = renderToken('app:loadNotifications');
  const container = document.getElementById('notifications-list');
  container.innerHTML = `<p class="empty-state">${t('common.loading')}</p>`;

  const { data, error } = await myplatform
    .from('notifications').select('*')
    .eq('user_id', CURRENT_PROFILE.id)
    .in('type', MEMBER_NOTIFICATION_TYPES)
    .order('created_at', { ascending: false });
  if (!fresh()) return;
  if (error) { container.innerHTML = `<p class="empty-state">${escapeHtml(errorMessage(error))}</p>`; return; }

  if (!data.length) { container.innerHTML = `<p class="empty-state">${t('notifications.none')}</p>`; return; }

  container.innerHTML = '';
  data.forEach(n => {
    const row = document.createElement('div');
    row.className = 'list-row';
    // A saved-search match (sql/079) is drawn from its facts, in the language on screen: line 1 names the alert the way
    // My alerts does, line 2 is "reference · commodity · quantity unit · incoterm" (owner decision 47). Every other kind
    // shows the sentence the database wrote.
    const match = n.type === 'saved_search_match' && n.payload && n.payload.search && n.payload.listing ? n.payload : null;
    const title = match ? t('notifications.matchAlert', { name: searchLabel(match.search) }) : n.message;
    const detail = match ? matchDetailLine(match.listing) : '';
    row.innerHTML = `
      <div class="list-row-top">
        <span class="list-row-title">${n.is_read ? '' : '● '}${escapeHtml(title)}</span>
      </div>
      ${detail ? `<div>${escapeHtml(detail)}</div>` : ''}
      <div class="list-row-meta">${formatDateTime(n.created_at)}</div>
    `;
    container.appendChild(row);
    const target = notificationHasListing(n);
    if (!n.is_read || target) {
      if (target) { row.tabIndex = 0; row.setAttribute('role', 'button'); }
      const tap = async () => {
        // Item 134: a tap marks an unread notice read (as before) and, when the notice is about a listing that can still be
        // seen, opens that listing. A notice with no listing, or one whose listing is closed or gone, only gets the read mark:
        // no error, no change of page.
        if (!n.is_read) {
          await myplatform.from('notifications').update({ is_read: true }).eq('id', n.id);
          await loadNotifications();
          refreshNotificationDot();
        }
        if (target) await openNotificationListing(n);
      };
      row.addEventListener('click', tap);
      row.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tap(); } });
    }
  });

  refreshNotificationDot();
}

/** Item 134. The three kinds of notice that are about one listing carry its id in related_id (sql/002, 079, 081, 085). The
 *  fourth, an approved registration, carries the member's own profile id, which is not a listing. */
const NOTIFICATION_LISTING_TYPES = ['saved_search_match', 'listing_reminder', 'listing_status_changed'];
function notificationHasListing(n) { return !!n.related_id && NOTIFICATION_LISTING_TYPES.includes(n.type); }

/** Opens the listing a notice is about, in the same window the Trade Board uses. Does nothing, and says nothing, when the listing
 *  cannot be found, was closed or archived, or the lookup fails: the member keeps the page they are on. */
async function openNotificationListing(n) {
  const { data, error } = await myplatform.rpc('get_public_listings');
  if (error) return;
  const l = (data || []).find(x => x.id === n.related_id);
  if (!l || l.status === 'closed' || l.status === 'archived') return;
  openListingDetail(l, null);
}

/** "{ref} · {commodity} · {quantity} {unit} · {incoterm}": the second line of a saved-search match notice. A part the listing
 *  does not have is left out, never replaced by a word. */
function matchDetailLine(l) {
  const quantity = l.quantity ? `${formatNumber(l.quantity)} ${unitLabel(l.unit || '')}`.trim() : '';
  return [l.reference_number, commodityLabel(l.commodity), quantity, l.incoterm].filter(Boolean).join(' \u00b7 ');
}

/** The bell's red number: the member's unread notifications of the four kinds the Notifications page shows (owner, 1 Dec:
 *  item 26). Nothing is shown when there are none. */
async function refreshNotificationDot() {
  if (!CURRENT_PROFILE) return;
  const fresh = renderToken('app:refreshNotificationDot');
  const { count } = await myplatform
    .from('notifications').select('id', { count: 'exact', head: true })
    .eq('user_id', CURRENT_PROFILE.id).eq('is_read', false)
    .in('type', MEMBER_NOTIFICATION_TYPES);
  if (!fresh()) return;
  setCountBadge('notif-count', count);
  // The bell's spoken name carries the number too (a screen reader does not read the red circle on its own).
  const bell = document.getElementById('bell');
  if (bell) bell.setAttribute('aria-label', count ? `${t('nav.notifications')} ${count}` : t('nav.notifications'));
}

/** The number beside "Mailbox" in the menu: messages forwarded to the member that they have not opened yet (sql/078). */
async function refreshMailboxCount() {
  if (!CURRENT_PROFILE) return;
  const fresh = renderToken('app:refreshMailboxCount');
  const { data, error } = await myplatform.rpc('my_unread_message_count');
  if (!fresh()) return;
  setCountBadge('mail-count', error ? 0 : data);
  setCountBadge('home-mail-count', error ? 0 : data);
}

// ----------------------------------------------------------------- HOME ----
// The page a member lands on (docs/AGREED-2026-11-30-listing-documents-lines.md items 43, 45). "Your Activity" holds three numbers:
// the member's listings that are still live (available or in negotiation - the statuses the listing reminders
// treat as live), the messages forwarded to them that they have not opened (sql/078), and the time of their previous sign-in
// (sql/080; the newest sign-in is the one in progress, so it is not the "last" one).
async function loadHome() {
  if (!CURRENT_PROFILE) return;   // a language change can arrive before sign-in has finished
  const fresh = renderToken('app:loadHome');
  // A message opened a moment ago is recorded as read by a write still in flight; count only after it has landed, or Home shows it as unread
  // (docs/AGREED-2026-12-06-home-unread-refresh.md).
  await Promise.all([...MAILBOX_READ_WRITES]);
  const [listings, unread, previous] = await Promise.all([
    myplatform.from('listings').select('id', { count: 'exact', head: true })
      .eq('user_id', CURRENT_PROFILE.id).in('status', ['available', 'negotiation']),
    myplatform.rpc('my_unread_message_count'),
    myplatform.rpc('my_previous_login'),
  ]);
  if (!fresh()) return;
  const set = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
  // One fallback for every failure (an em dash, no words), so a failed read is never mistaken for a real zero.
  set('home-active-listings', listings.error || listings.count == null ? '\u2014' : String(listings.count));
  set('home-unread-messages', unread.error || unread.data == null ? '\u2014' : String(unread.data));
  // No earlier sign-in is not a failure: the member is told so in words (owner decision 49). Only a failed read is the em dash.
  set('home-last-login', previous.error ? '\u2014' : !previous.data ? t('home.firstLogin') : formatDateTime(previous.data));
}

/** Show a count in a red badge, or hide the badge when the count is zero. */
function setCountBadge(id, count) {
  const el = document.getElementById(id);
  if (!el) return;
  const n = Number(count) || 0;
  el.textContent = n ? String(n) : '';
  el.classList.toggle('hidden', !n);
}

// -------------------------------------------------------------- PROFILE ----
//
// Three forms rather than one, because they are three different things. The
// details are the participant's own row and save in a single UPDATE. The email
// and the password belong to Supabase Auth, and each needs the current password
// before it will move - so neither can ride along on a Save of the details, and
// somebody who walks away from an unlocked screen cannot have their sign-in
// taken over by whoever sits down next.

function wireProfile() {
  populateSelect('p_country', COUNTRIES, false, countryLabel);
  fillProfileForm();

  document.getElementById('profile-form').addEventListener('submit', saveProfileDetails);
  document.getElementById('recommend-open-btn').addEventListener('click', () => showScreen('recommend'));
  document.getElementById('recommend-form').addEventListener('submit', submitRecommendation);
  document.getElementById('email-form').addEventListener('submit', changeEmail);
  document.getElementById('password-form').addEventListener('submit', changePassword);
  document.getElementById('activity-more-btn').addEventListener('click', showMoreActivity);
  wireCloseAccount();

  // The Profile select and the header toggle are two views of one setting, so
  // choosing here goes through the same path the toggle uses: setLang fires
  // onLanguageChange, which re-renders the UI and writes the choice to the
  // profile. Nothing is saved twice and nothing waits for Save Profile.
  document.getElementById('p_language').addEventListener('change', (e) => {
    if (e.target.value !== currentLang()) setLang(e.target.value);
  });
}

/** Everything the page shows about the account, from CURRENT_PROFILE. */
function fillProfileForm() {
  document.getElementById('p_first_name').value = CURRENT_PROFILE.first_name;
  document.getElementById('p_last_name').value = CURRENT_PROFILE.last_name;
  document.getElementById('p_company').value = CURRENT_PROFILE.company || '';
  document.getElementById('p_job_title').value = CURRENT_PROFILE.job_title || '';
  document.getElementById('p_email').value = CURRENT_PROFILE.email;
  document.getElementById('p_country').value = CURRENT_PROFILE.country || '';
  document.getElementById('p_phone').value = CURRENT_PROFILE.phone;
  document.getElementById('p_language').value = currentLang();

  document.getElementById('p_role_value').textContent = roleLabel(CURRENT_PROFILE.role);
  document.getElementById('p_status_value').textContent = statusLabel(CURRENT_PROFILE.status);
}

// ------------------------------------------------------ CLOSE MY ACCOUNT ----
// The member decides and it happens at once; nobody approves it (owner, 30 Dec 2026; sql/124; Item 206). The window is there so that nobody
// closes an account by accident.
function wireCloseAccount() {
  const modal = document.getElementById('close-account-modal');
  const button = document.getElementById('close-account-btn');
  const close = () => { modal.classList.add('hidden'); button.focus(); };
  button.addEventListener('click', () => {
    document.getElementById('close-account-reason').value = '';
    modal.classList.remove('hidden');
    document.getElementById('close-account-cancel').focus();
  });
  document.getElementById('close-account-cancel').addEventListener('click', close);
  modal.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  document.getElementById('close-account-send').addEventListener('click', () => withButtonBusy('close-account-send', t('common.sending'), async () => {
    const { error } = await myplatform.rpc('close_my_account', { p_reason: document.getElementById('close-account-reason').value });
    if (error) { showError(errorMessage(error)); return; }
    // The account is gone, so there is no session left to end on the server: only this browser's copy.
    await myplatform.auth.signOut({ scope: 'local' });
    window.location.href = 'index.html?closed=1';
  }));
}

// ------------------------------------------------------- RECOMMENDATIONS ----
// A member recommends a candidate. The row goes to the Operators only: the
// database lets no member read it back (sql/054). The limit of five open
// recommendations is enforced there too; this page only says it.
async function submitRecommendation(e) {
  e.preventDefault();
  return withButtonBusy('recommend-btn', t('common.sending'), async () => {
    const agreed = document.querySelector('input[name="r_agreed"]:checked');
    if (!agreed) return;

    const { error } = await myplatform.rpc('submit_candidate_recommendation', {
      p_candidate_name: document.getElementById('r_name').value.trim(),
      p_candidate_company: document.getElementById('r_company').value.trim(),
      p_candidate_email: document.getElementById('r_email').value.trim(),
      p_how_known: document.getElementById('r_how').value.trim(),
      p_commodities: document.getElementById('r_commodities').value.trim(),
      p_agreed_contact: agreed.value === 'yes',
      p_own_experience: document.getElementById('r_experience').value.trim(),
    });
    // 53400 is the database's own five-open limit (sql/054): the page says it
    // in the member's language rather than the database's English.
    if (error) { showError(error.code === '53400' ? t('recommend.limitHint') : errorMessage(error)); return; }

    e.target.reset();
    showSuccess(t('contact.sent'));
  });
}

async function saveProfileDetails(e) {
  e.preventDefault();
  const updates = {
    first_name: document.getElementById('p_first_name').value.trim(),
    last_name: document.getElementById('p_last_name').value.trim(),
    company: document.getElementById('p_company').value.trim() || null,
    job_title: document.getElementById('p_job_title').value.trim() || null,
    country: document.getElementById('p_country').value,
    phone: document.getElementById('p_phone').value.trim(),
  };

  const { error } = await myplatform.from('profiles').update(updates).eq('id', CURRENT_PROFILE.id);
  if (error) { showError(errorMessage(error)); return; }

  // Role, status and email are absent from `updates` on purpose: the database
  // refuses them from this side (protect_profile_columns), and sending them
  // anyway would make a rejected write look like a successful one.
  Object.assign(CURRENT_PROFILE, updates);
  document.getElementById('user-name').textContent = personName(CURRENT_PROFILE);
  showSuccess(t('profile.saved'));
}

/** Prove the person at the keyboard knows the current password.
 *
 *  signInWithPassword is the only way to check it: Supabase has no "verify
 *  password" call, and a wrong password here fails without disturbing the
 *  session that is already open. A correct one issues a fresh session for the
 *  same user, which is what the updateUser() that follows then uses. */
async function reauthenticate(password) {
  const { error } = await myplatform.auth.signInWithPassword({
    email: CURRENT_PROFILE.email,
    password,
  });
  return !error;
}

async function changeEmail(e) {
  e.preventDefault();
  const newEmail = document.getElementById('p_new_email').value.trim();
  const password = document.getElementById('p_email_password').value;

  if (newEmail.toLowerCase() === CURRENT_PROFILE.email.toLowerCase()) {
    showError(t('profile.emailUnchanged')); return;
  }
  if (!await reauthenticate(password)) { showError(t('profile.wrongPassword')); return; }

  const { error } = await myplatform.auth.updateUser({ email: newEmail });
  if (error) { showError(errorMessage(error)); return; }

  // Nothing has moved yet. This project requires an email change to be
  // confirmed from the new address: Auth holds it as pending and applies it
  // when the link is followed. So the page keeps showing the address that
  // still signs in, and says what has to happen next - telling someone their
  // email is changed when it is not is how people lock themselves out.
  //
  // public.profiles.email is deliberately never written from here either. It
  // mirrors auth.users through a trigger (sql/011), so whenever the change does
  // land, the address a participant signs in with and the address they are
  // mailed at move together.
  // Clearing the two entered fields rather than form.reset(): the current
  // address is displayed by a disabled input inside this same form, and reset()
  // returns it to its (empty) HTML default, leaving the participant looking at
  // a blank where their sign-in address should be.
  document.getElementById('p_new_email').value = '';
  document.getElementById('p_email_password').value = '';
  showSuccess(t('profile.emailPending'));
}

async function changePassword(e) {
  e.preventDefault();
  const current = document.getElementById('current_password').value;
  const next = document.getElementById('new_password').value;

  if (next === current) { showError(t('profile.passwordSame')); return; }
  if (!await reauthenticate(current)) { showError(t('profile.wrongPassword')); return; }

  const { error } = await myplatform.auth.updateUser({ password: next });
  if (error) { showError(errorMessage(error)); return; }
  document.getElementById('password-form').reset();
  showSuccess(t('profile.passwordUpdated'));
}

