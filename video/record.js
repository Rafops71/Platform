#!/usr/bin/env node
'use strict';

// Film the platform, in step with the narration.
//
// HOW THE SYNCHRONISATION WORKS, AND WHY IT IS DONE THIS WAY
//
// video/make-narration.js speaks every line first and writes how long each one
// took into audio/timings.json. This walks the SAME script, and holds each shot
// for exactly that long. Nothing is estimated, so nothing drifts: the film is
// cut to the voice rather than the voice squeezed into the film.
//
// WHAT IT RECORDS AGAINST
//
// Throwaway fixtures on the live project, created and torn down exactly as the
// test suites do - never a real member's data. A film of somebody's actual
// trading would be a privacy breach dressed up as marketing, which on this
// platform of all platforms would be the wrong first impression.
//
//   node video/record.js --film member --lang en
//
// Needs the same .env the browser suites need, and the narration generated
// first so the timings exist.

const fs = require('fs');
const path = require('path');
const { chromium } = require('@playwright/test');
const { overlayScript } = require('./overlay');
const { createAccount, cleanup, assertConfigured } = require('../tests/e2e/helpers/fixtures');
const { query } = require('../scripts/db');

const SCRIPT = JSON.parse(fs.readFileSync(path.join(__dirname, 'script.json'), 'utf8'));
const OUT = path.join(__dirname, 'out');
const STILLS = process.argv.includes('--stills');
const STILLS_DIR = path.join(__dirname, 'stills');
const BASE = process.env.E2E_BASE_URL || 'http://localhost:8000';

// A pause either side of each line, so the film breathes instead of reading a
// list. The same number make-narration.js budgets with.
const PAUSE = Math.round(SCRIPT.pacing.pauseSeconds * 1000);
// Long enough for the .85s zoom transition in video/overlay.js to finish, so
// no shot is held while the page is still moving.
const ZOOM_SETTLE = 1000;  // from script.json, so assemble.js holds the same gap

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? fallback : process.argv[i + 1];
};

const wait = ms => new Promise(r => setTimeout(r, ms));

/** Move the drawn pointer onto a control, let it land, then press it.
 *
 *  The pause is not decoration: without it the pointer is still travelling
 *  when the page changes, and the film looks like it is being operated by
 *  something invisible rather than by somebody. */
async function pressWithPointer(page, selector) {
  await page.evaluate(s => window.__myplatform.moveTo(s), selector);
  await wait(650);
  await page.evaluate(() => window.__myplatform.press());
  await wait(200);
  // .first(): a selector that matches several controls - every Browse row has
  // a Contact button - must press one rather than refuse. Playwright's own
  // ">> nth=0" syntax cannot be used here, because the same selector is
  // handed to document.querySelector in the overlay, which only understands
  // plain CSS. That mismatch is what failed the second filming attempt.
  await page.locator(selector).first().click();
}

/** Type at human speed. A form that fills instantly reads as a recording
 *  played at the wrong rate. */
async function typeSlowly(page, selector, text) {
  await page.evaluate(s => window.__myplatform.moveTo(s), selector);
  await wait(400);
  await page.click(selector);
  await page.type(selector, text, { delay: 55 });
}

/** True when the page is the one a sign-in lands on. The live site serves app.html as /app (the host drops the
 *  .html), the local server as /app.html: both are the same page. */
function landedOn(landing) {
  const want = '/' + landing.replace(/\.html$/, '');
  return (url) => url.pathname.replace(/\.html$/, '').replace(/\/+$/, '') === want;
}

/** Hide every Trade Board row that is not one of this film's own listings, and keep hiding as the list is redrawn.
 *  The live board holds real members' listings; none may appear (owner, 7 Dec 2026). A mutation observer runs before the
 *  browser paints, so a hidden row is never on a frame. */
async function installCover(page, ownIds) {
  await page.evaluate((ids) => {
    const own = new Set(ids);
    const list = document.getElementById('browse-list');
    const cover = () => list.querySelectorAll('tr.trade-row').forEach((tr) => {
      if (!own.has(tr.dataset.listingId)) tr.style.display = 'none';
    });
    new MutationObserver(cover).observe(list, { childList: true, subtree: true });
    cover();
  }, ownIds);
}

/** After a scene: nothing visible on the Trade Board may be anybody's but the film's. */
async function assertOnlyOurs(page, ownIds) {
  const strangers = await page.evaluate((ids) => {
    const own = new Set(ids);
    return [...document.querySelectorAll('#browse-list tr.trade-row')]
      .filter((tr) => tr.style.display !== 'none' && !own.has(tr.dataset.listingId)).length;
  }, ownIds);
  if (strangers) throw new Error(`${strangers} Trade Board row(s) that are not the film's own were visible - the film is discarded`);
}

async function openScreen(page, name) {
  await pressWithPointer(page, `button[data-screen="${name}"]`);
  await page.waitForSelector(`#screen-${name}`, { state: 'visible', timeout: 15000 });
}

/** Everything a scene's `do` can be.
 *
 *  The verbs are generic and take their target and their value FROM THE
 *  SCRIPT, so a film is written in script.json rather than in here. The
 *  previous version had a `fillListing` verb with the commodity, the quantity
 *  and the country baked into it, which meant the film's content lived in two
 *  files and the narration could describe values the recorder never used.
 *
 *  Unknown actions throw rather than filming a still screen.
 *
 *    hold                  do nothing; let the voice talk over the shot
 *    screen:<name>         press a nav button and wait for that screen
 *    press:<selector>      point at it, press it, click it
 *    type:<selector>|<text>  type at human speed
 *    select:<selector>|<value>   choose from a <select>
 *    check:<selector>      tick a radio or checkbox
 *    language              switch to the other language
 *    signIn                fill the sign-in form and wait for the app
 */
/** Wait until the screen being shown has finished loading: no visible "Loading…" line. A frame of "Loading…" is not a
 *  picture of the feature (stills of 7 Dec 2026 had four). Fails loudly after 25s rather than filming it. */
async function waitLoaded(page, where) {
  try {
    await page.waitForFunction(() => {
      const lines = [...document.querySelectorAll('.screen.active p, .screen.active .empty-state, #modal-root p, dialog[open] p')];
      return !lines.some((e) => e.offsetParent !== null && /^(Loading…|Cargando…)$/.test(e.textContent.trim()));
    }, null, { timeout: 25000 });
  } catch (e) {
    throw new Error(`${where}: the screen still says "Loading…" after 25s, so there is nothing to film yet`);
  }
  await page.waitForTimeout(250);   // one more beat for the rows to paint
}

/** THE RING CHECK. Fails the run if the ring is not on its target (see ringCheck in video/overlay.js).
 *  `mayBeGone`: after an action the target may legitimately have gone (a window closed); the ring is then hidden too. */
async function checkRing(page, sceneId, when, mayBeGone) {
  const sel = await page.evaluate(() => window.__myplatform.ringSelector()).catch(() => null);
  if (!sel) return;
  const res = await page.evaluate((s) => window.__myplatform.ringCheck(s), sel);
  if (res.ok) return;
  if (mayBeGone && res.why === 'the target is not on the page') return;
  if (mayBeGone && res.why === 'no ring is drawn') return;
  throw new Error(`RING NOT ON ITS TARGET in scene ${sceneId}, ${when}: ${res.why}. selector ${sel}; ` +
    `ring ${JSON.stringify(res.ring)}, target ${JSON.stringify(res.target)}`);
}

async function perform(page, action, world) {
  if (!action || action === 'hold') return;
  // Two things on one screen at once (a role AND the producer/trader answer
  // that appears with it) are written "check:#a && check:#b".
  if (action.includes(' && ')) {
    for (const one of action.split(' && ')) await perform(page, one, world);
    return;
  }

  const [verb, rest] = [action.slice(0, action.indexOf(':')) || action,
                        action.slice(action.indexOf(':') + 1)];
  const [target, value] = String(rest).split('|');

  switch (verb) {
    case 'screen':
      await pressWithPointer(page, `button[data-screen="${rest}"]`);
      await page.waitForSelector(`#screen-${rest}`, { state: 'visible', timeout: 15000 });
      return;

    case 'press':
      await pressWithPointer(page, target);
      return;

    case 'type':
      await typeSlowly(page, target, value);
      return;

    case 'select':
      // The pointer is moved first so the viewer sees WHERE the choice is
      // being made; selectOption itself draws nothing.
      await page.evaluate(sel => window.__myplatform.moveTo(sel), target);
      await wait(400);
      await page.selectOption(target, value);
      await page.evaluate(() => window.__myplatform.press());
      return;

    case 'check':
      await page.evaluate(sel => window.__myplatform.moveTo(sel), target);
      await wait(400);
      await page.locator(target).first().check();   // .first(): a checklist of many boxes ticks the first
      await page.evaluate(() => window.__myplatform.press());
      return;

    case 'signInAs': {
      // The overview film visits the member's app AND the Operator's console,
      // so it signs in twice. `rest` names an account that world gave back -
      // signInAs:member, signInAs:operator - and each one lands on its own
      // page. Signing out first matters: a live session sends index.html
      // straight back to the app it belongs to, and the film would then type
      // an Operator's details into a page that was already somebody else's.
      const who = world[rest];
      if (!who) throw new Error(`the script signs in as "${rest}", which video/world did not return`);
      if (await page.locator('#logout-link').count()) {
        await pressWithPointer(page, '#logout-link');
        await page.waitForURL('**/index.html', { timeout: 20000 }).catch(() => {});
      }
      await page.goto(`${BASE}/index.html`);
      await typeSlowly(page, '#email', who.email);
      await typeSlowly(page, '#password', who.password);
      await pressWithPointer(page, '#login-btn');
      await page.waitForURL(landedOn(who.landing), { timeout: 30000 });
      await page.waitForSelector('#user-name', { timeout: 20000 });
      if (world.coverIds) await installCover(page, world.coverIds);
      return;
    }

    case 'wait':
      await page.waitForSelector(target, { state: 'visible', timeout: 20000 });
      return;

    case 'zoomto':
      // A scene that works through several fields moves the zoom from one to the next (zoomto:<selector>|<scale>).
      // Brought into view first, as the scene-level zoom does; a control already on screen is not moved.
      await page.locator(target).first().scrollIntoViewIfNeeded().catch(() => {});
      await page.evaluate(([sel, scale]) => window.__myplatform.zoomTo(sel, scale),
        [target, value ? Number(value) : null]).catch(() => {});
      // The ring goes where the zoom goes; it follows the field from then on.
      await page.evaluate((sel) => window.__myplatform.ringAround(sel), target).catch(() => {});
      await wait(ZOOM_SETTLE);
      return;
  }

  switch (action) {
    case 'signIn':
      // Whichever account THIS film is about, landing on whichever page that
      // account belongs to. The member film ends on app.html, the Operator
      // film on operator.html - hardcoding either one is how a second film
      // waits thirty seconds for a URL that is never coming.
      await page.goto(`${BASE}/index.html`);
      await typeSlowly(page, '#email', world.signInAs.email);
      await typeSlowly(page, '#password', world.signInAs.password);
      await pressWithPointer(page, '#login-btn');
      await page.waitForURL(landedOn(world.landing), { timeout: 30000 });
      await page.waitForSelector('#user-name', { timeout: 20000 });
      if (world.coverIds) await installCover(page, world.coverIds);
      return;

    case 'language':
      // The class is lang-btn-active, not .active - read off js/i18n.js.
      await pressWithPointer(page, '.lang-toggle .lang-btn:not(.lang-btn-active)');
      return;

    default:
      throw new Error(`video/script.json asks for an action nobody wrote: "${action}"`);
  }
}

/** Fixtures, per film. Returns the values the script and signIn need. */
async function buildWorld(film) {
  const world = {};

  if (film === 'member') {
    world.signInAs = await createAccount({
      label: 'film', role: 'participant', status: 'approved',
      meta: { first_name: 'Ingrid', last_name: 'Solberg', company: 'Solberg Metals' },
    });
    world.landing = 'app.html';

    const other = await createAccount({
      label: 'film-other', role: 'participant', status: 'approved',
      meta: { first_name: 'Marco', last_name: 'Ferrari', company: 'Ferrari Commodities' },
    });

    // THE BUYER'S DEMAND. Another member's BUY REQUEST, not a sell offer: the
    // film's story is a buyer who wants copper and a seller who answers, so
    // the market has to contain the demand before the film can answer it. A
    // buy request stores its region in `destination` rather than `origin` -
    // get_public_listings() picks whichever matches the type, which is why the
    // row then reads "Destination" instead of "Origin".
    //
    // The id comes back so the film can press THIS row's Contact button by id.
    // Browse sorts newest first (js/app.js:519) and shows the member's own
    // listings too, so the offer the film posts lands above this one -
    // targeting by position would make the film enquire about its own offer.
    const demand = await query(
      `insert into public.listings
         (user_id, type, commodity, quantity, unit, incoterm, destination,
          specification, status, reference_number)
       values ($1, 'buy', 'Copper Cathodes — Grade A', 600, 'Metric tons', 'CIF', 'Netherlands',
               'LME Grade A or equivalent, Rotterdam', 'available', $2)
       returning id`,
      [other.profileId, `BUY-FILM-${Date.now().toString().slice(-6)}`]
    );
    world.demandId = demand.rows[0].id;
    if (!world.demandId) throw new Error('the buyer\'s demand was not created, so the film has nothing to answer');
    console.log(`The buyer's demand: ${world.demandId}`);
    return world;
  }

  if (film === 'member-walkthrough') {
    // THE MEMBER WALKTHROUGH (owner, 7 Dec 2026; docs/AGREED-2026-12-07-member-film.md). Filmed on the LIVE site, so every
    // row here is made up and created through the same fixtures the browser suites use, and every id is written down in
    // world.track so video/prove-teardown.js can prove that none of it is left afterwards.
    const track = { profiles: [], listings: [], messages: [] };
    world.track = track;

    const member = await createAccount({
      label: 'walk', role: 'participant', status: 'approved',
      meta: { first_name: 'Ingrid', last_name: 'Solberg', company: 'Solberg Metals' },
    });
    const other = await createAccount({
      label: 'walk-other', role: 'participant', status: 'approved',
      meta: { first_name: 'Marco', last_name: 'Ferrari', company: 'Ferrari Commodities' },
    });
    const operator = await createAccount({
      label: 'walk-op', role: 'operator', status: 'approved',
      meta: { first_name: 'Operator', last_name: 'Desk', company: 'MyPlatform' },
    });
    track.profiles.push(member.profileId, other.profileId, operator.profileId);
    world.signInAs = member;
    world.landing = 'app.html';

    const tag = Date.now().toString().slice(-6);
    const add = async (owner, type, region, ref, spec) => {
      const column = type === 'sell' ? 'origin' : 'destination';
      const r = await query(
        `insert into public.listings
           (user_id, type, commodity, quantity, unit, incoterm, ${column}, specification, status, reference_number)
         values ($1, $2, 'Copper Cathodes — Grade A', $3, 'Metric tons', 'CIF', $4, $5, 'available', $6)
         returning id`,
        [owner, type, type === 'sell' ? 500 : 600, region, spec, ref]);
      track.listings.push(r.rows[0].id);
      return r.rows[0].id;
    };
    // The member's own listing, so Home has an active listing to count and My Listings has a row besides the one the
    // film posts. Another member's sell offer and buy request, which the Trade Board shows and the film answers.
    const own = await add(member.profileId, 'sell', 'Peru', `SELL-FILM-${tag}1`, 'LME Grade A, 99.99% Cu');
    const sell = await add(other.profileId, 'sell', 'Chile', `SELL-FILM-${tag}2`, 'LME Grade A, 99.99% Cu');
    const buy = await add(other.profileId, 'buy', 'Netherlands', `BUY-FILM-${tag}3`, 'LME Grade A or equivalent, Rotterdam');

    // A message another member sent, passed on by the Operator: the Mailbox row marked "Forwarded to you".
    const fwd = await query(
      `insert into public.messages (sender_id, listing_id, subject, body, status)
       values ($1, $2, $3, $4, 'forwarded') returning id`,
      [other.profileId, own, 'Enquiry about copper cathodes',
       'We are interested in your copper cathodes. Is the parcel still available?']);
    track.messages.push(fwd.rows[0].id);
    await query(
      `insert into public.message_forward_log (message_id, operator_id, to_user_id) values ($1, $2, $3)`,
      [fwd.rows[0].id, operator.profileId, member.profileId]);

    world.vars = { sellId: sell, buyId: buy, ownId: own, fwdId: fwd.rows[0].id };
    // Every Trade Board row that may be on screen. Anything else is hidden, and the film is discarded if one shows.
    world.coverIds = [own, sell, buy];
    console.log(`Walkthrough world: member ${member.profileId}, ${track.listings.length} listings, 1 forwarded message`);
    return world;
  }

  if (film === 'operator') {
    world.signInAs = await createAccount({
      label: 'film-op', role: 'operator', status: 'approved',
      meta: { first_name: 'Operator', last_name: 'Desk', company: 'MyPlatform' },
    });
    world.landing = 'operator.html';

    // A member who has registered and is WAITING. This is what the Approvals
    // screen is for, and without one that screen films as an empty state.
    await createAccount({
      label: 'film-pending', role: 'participant', status: 'pending',
      meta: { first_name: 'Anneke', last_name: 'de Vries', company: 'De Vries Metalen' },
    });

    // An approved member, their listing, and an enquiry about it awaiting
    // review - the three things that make the Operator's mailbox the point of
    // the whole platform rather than a screen with a table on it.
    const seller = await createAccount({
      label: 'film-seller', role: 'participant', status: 'approved',
      meta: { first_name: 'Marco', last_name: 'Ferrari', company: 'Ferrari Commodities' },
    });
    const buyer = await createAccount({
      label: 'film-buyer', role: 'participant', status: 'approved',
      meta: { first_name: 'Ingrid', last_name: 'Solberg', company: 'Solberg Metals' },
    });

    const listing = await query(
      `insert into public.listings
         (user_id, type, commodity, quantity, unit, incoterm, origin,
          specification, status, reference_number)
       values ($1, 'sell', 'Copper Cathodes — Grade A', 500, 'Metric tons', 'CIF', 'Chile',
               'LME Grade A, 99.99% Cu', 'available', $2)
       returning id`,
      [seller.profileId, `SELL-FILM-${Date.now().toString().slice(-6)}`]
    );

    // THE BUYER'S SIDE OF THE MATCH.
    //
    // The Matches scene says the platform "puts a buyer's request next to a
    // seller's offer and suggests the pair". The first cut of this film had
    // only the sell listing above, so that screen filmed as an empty table
    // while the voice described a pairing that did not exist - rule 4 of the
    // five, broken one film after the rule was written down.
    //
    // Matches are not computed when the screen opens: they are rows, written
    // by the trigger in sql/rls_policies.sql:405 when a listing is inserted.
    // It pairs listings of the OPPOSITE type whose commodity matches case
    // insensitively, which is why this says 'copper cathodes' in the same
    // spelling as the sell listing above, and why it is inserted AFTER it -
    // the trigger looks at what already exists.
    //
    // 600 against 500 is inside the half-to-double band the matcher scores
    // on, and both are CIF, so this pair scores 'medium' rather than 'low'.
    await query(
      `insert into public.listings
         (user_id, type, commodity, quantity, unit, incoterm, destination,
          specification, status, reference_number)
       values ($1, 'buy', 'Copper Cathodes — Grade A', 600, 'Metric tons', 'CIF', 'Netherlands',
               'LME Grade A or equivalent, Rotterdam', 'available', $2)`,
      [buyer.profileId, `BUY-FILM-${Date.now().toString().slice(-6)}`]
    );

    // status is left to its own default rather than named here: the column has
    // one, and writing 'pending_review' by hand would be this file asserting
    // something about the schema it has not checked.
    const message = await query(
      `insert into public.messages (sender_id, listing_id, subject, body)
       values ($1, $2, $3, $4) returning id, status`,
      [buyer.profileId, listing.rows[0].id, 'Enquiry about 500 mt copper cathodes',
       'We can take the full parcel, CIF Rotterdam. Please put us in touch with the seller.']
    );
    world.messageId = message.rows[0].id;
    console.log(`A message awaiting review: ${world.messageId} (status ${message.rows[0].status})`);

    // An invitation already sent, so the Invitations screen has a row.
    await query(
      `insert into public.invitations (token, email, created_by)
       values ($1, $2, $3)`,
      [`film-${Date.now().toString(36)}`, 'invited-colleague@example.invalid',
       world.signInAs.profileId]
    );

    return world;
  }

  throw new Error(`no fixtures written for a film called "${film}"`);
}

async function main() {
  assertConfigured();
  const film = arg('film', 'member');
  const lang = arg('lang', 'en');
  const scenes = SCRIPT.films[film].scenes;

  const timingsPath = path.join(__dirname, 'audio', 'timings.json');
  if (!fs.existsSync(timingsPath)) {
    throw new Error('No audio/timings.json. Run video/make-narration.js first - the film is cut to the voice, so the voice has to exist.');
  }
  const timings = JSON.parse(fs.readFileSync(timingsPath, 'utf8'));

  // Every selector here is read by BOTH Playwright and document.querySelector,
  // so Playwright-only syntax is a bug waiting for the scene that uses it.
  for (const scene of scenes) {
    if (scene.highlight && scene.highlight.includes('>>')) {
      throw new Error(`scene "${scene.id}" highlights with Playwright-only syntax: ${scene.highlight}`);
    }
  }

  // EVERY VERB MUST BE ONE THE RECORDER KNOWS.
  //
  // perform() already throws on an unknown action - but only when the scene
  // is REACHED, which on the overview film meant seven minutes in, after the
  // fixtures were built and three scenes were in the can. The verb was
  // "signInAs:member" and it had been written into the switch that matches a
  // whole action string rather than the one that matches a verb before its
  // colon, so it never matched anything.
  //
  // A list that costs nothing to check beats a runtime error that costs a
  // run. Read off perform() itself, so adding a verb there and forgetting it
  // here fails loudly rather than silently.
  const KNOWN_VERBS = ['hold', 'screen', 'press', 'type', 'select', 'check',
                       'wait', 'goto', 'signInAs', 'signIn', 'language', 'zoomto'];
  const unknown = scenes
    .flatMap(scene => (scene.do || 'hold').split(' && ').map(one => one.split(':')[0]))
    .filter(verb => !KNOWN_VERBS.includes(verb));
  if (unknown.length) {
    throw new Error(
      `video/script.json uses ${[...new Set(unknown)].map(v => `"${v}"`).join(', ')}, ` +
      `which perform() does not handle.\nKnown verbs: ${KNOWN_VERBS.join(', ')}`);
  }

  // A ZOOM MUST BE READABLE, AND MUST LET GO.
  //
  // The owner watched a cut and said the picture was zoomed in while the
  // voice talked about something he could no longer see. Two faults:
  //
  //   Too tight. 2.8x on a nav button fills a 1280-wide frame with one word
  //   and nothing around it - and a button is identified by its NEIGHBOURS.
  //   A magnified fragment says less about which button it is than a wide
  //   shot with a ring round it.
  //
  //   Never released. Eight scenes zoomed in and stayed there, so the whole
  //   line played over a magnified fragment. One held a button at 2.6x for
  //   ten seconds while explaining what that button MEANS.
  //
  // Neither was visible to any check: the length matched, the picture and
  // sound were there, nothing overran. Only a person watching it could tell.
  // So the rules are written down here, where they cost nothing to enforce.
  const MAX_SCALE = 2.0;
  const zoomProblems = [];
  for (const scene of scenes) {
    if (!scene.zoom) continue;
    if ((scene.zoomScale || 1.9) > MAX_SCALE) {
      zoomProblems.push(`${scene.id}: ${scene.zoomScale}x is closer than ${MAX_SCALE}x - ` +
        `the viewer loses what is around it`);
    }
    if (!scene.zoomOutAfter) {
      zoomProblems.push(`${scene.id}: zooms in and never comes back out - ` +
        `its line plays over a magnified fragment`);
    }
  }
  if (zoomProblems.length) {
    throw new Error('zooms that would confuse a viewer:\n  ' + zoomProblems.join('\n  '));
  }

  // NOBODY WATCHES A STILL SCREEN BEING TALKED AT.
  //
  // An earlier cut opened with five consecutive hold-scenes on the sign-in
  // page: 58 seconds in which the voice explained the platform and the
  // picture did not move once. The owner watched it and said so, and he was
  // right - and nothing in this pipeline noticed, because every individual
  // check passed. Length matched, picture and sound were present, no scene
  // overran. A film can satisfy every gate and still be unwatchable.
  //
  // So: a scene that neither zooms nor does anything is a still shot, and a
  // run of them is dead air. Twenty seconds is the limit, and this refuses to
  // film rather than discovering it afterwards.
  const STILL_LIMIT = 20;
  let run = [];
  let worst = { seconds: 0, ids: [] };
  for (const scene of [...scenes, null]) {
    const still = scene && scene.do === 'hold' && !scene.zoom;
    if (still) {
      run.push(scene);
    } else {
      const seconds = run.reduce((t, sc) => t + (timings[`${film}-${lang}-${sc.id}`] || 0), 0);
      if (seconds > worst.seconds) worst = { seconds, ids: run.map(sc => sc.id) };
      run = [];
    }
  }
  if (worst.seconds > STILL_LIMIT) {
    throw new Error(
      `${worst.seconds.toFixed(0)} seconds of still screen in a row: ` +
      `${worst.ids.join(', ')}.\nGive one of those scenes something to do or ` +
      `something to zoom into, or say it over a scene that already moves. ` +
      `Nobody watches a still picture being talked at for ${STILL_LIMIT}s.`);
  }
  console.log(`Longest still stretch: ${worst.seconds.toFixed(1)}s ` +
              `(${worst.ids.join(', ') || 'none'}), limit ${STILL_LIMIT}s.`);

  console.log(`Filming "${film}" in ${lang}: ${scenes.length} scenes.`);
  await cleanup();

  // WHAT EACH FILM NEEDS TO EXIST BEFORE IT CAN BE FILMED.
  //
  // Two films, two different worlds. The member film needs somebody else's
  // demand to answer. The Operator film needs work WAITING: a registration to
  // approve, a message to review, an invitation already sent. An Operator
  // console with nothing in it films as an empty table, and the voice would be
  // describing work that is not on the screen.
  const world = await buildWorld(film);

  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    recordVideo: { dir: OUT, size: { width: 1280, height: 800 } },
    locale: lang === 'es' ? 'es-ES' : 'en-GB',
  });

  // The overlay has to exist before any of the page's own scripts run, and
  // again after every navigation - addInitScript does both.
  await context.addInitScript(overlayScript);
  const page = await context.newPage();
  // The picture's clock: Playwright's video starts when the page is made, so seconds since this moment are seconds into
  // the film (to within a frame or two). Every mark below (when a line starts) is in these seconds.
  const t0 = Date.now();
  const marks = [];

  // Prove the overlay is actually there before filming fourteen scenes that
  // depend on it. The first run failed on scene one with "Cannot read
  // properties of undefined", which says nothing about the cause - the init
  // script had thrown because the document did not exist yet. A check here
  // turns that into one sentence naming the problem.
  await page.goto(`${BASE}/index.html`);
  const overlayReady = await page.evaluate(() =>
    Boolean(window.__myplatform && typeof window.__myplatform.caption === 'function'));
  if (!overlayReady) {
    throw new Error('the overlay never loaded, so there would be no pointer, ring or captions');
  }

  if (lang === 'es') {
    await page.evaluate(() => { try { localStorage.setItem('myplatform.language', 'es'); } catch (e) {} });
  }

  // Scenes that overran their line, collected rather than thrown one at a
  // time: one run should name every line that needs lengthening.
  const overruns = [];
  // A film may ask (absorbOverruns) for the schedule to be kept as a whole: time a scene's actions run over its line is
  // taken back from the next scene that has time to spare, so the picture comes back into step with the voice instead
  // of staying late. Only the deficit left at the end counts against the film.
  const absorb = Boolean(SCRIPT.films[film].absorbOverruns);
  // syncVoice (owner, 7 Dec 2026: "the voice doesn't match the animation"): each line is spoken exactly when its ring is
  // on its target, and the next scene does not begin until this scene's action AND its line are both finished. The
  // recorder writes when each line starts (video/out/<film>-<lang>.marks.json); video/assemble.js puts the voice there
  // and video/check-sync.js measures the finished film against those marks.
  const sync = Boolean(SCRIPT.films[film].syncVoice) && !STILLS;
  const filmStart = Date.now();
  let planned = 0;
  let deficit = 0;

  // {demandId} in a selector becomes the buyer's listing id, which only
  // exists once the fixture has been created. Without this the script would
  // have to address that row by position, and position is not stable.
  const fill = (value) =>
    typeof value === 'string'
      ? value.replace(/\{demandId\}/g, world.demandId)
             .replace(/\{(\w+)\}/g, (all, key) => (world.vars && world.vars[key] ? world.vars[key] : all))
      : value;

  for (const scene of scenes) {
    const seconds = timings[`${film}-${lang}-${scene.id}`];
    if (!seconds) throw new Error(`no narration timing for ${film}-${lang}-${scene.id}`);

    const budget = Math.round(seconds * 1000) + PAUSE;
    const began = Date.now();

    if (!sync) await page.evaluate(t => window.__myplatform.caption(t), scene.say[lang]);
    if (world.coverIds) await waitLoaded(page, `scene ${scene.id}, before the action`);

    // ZOOM IN, if this scene has a subject. The viewer gets to see which
    // control is about to be pressed before anything happens to it.
    if (scene.zoom) {
      // A control below the fold is brought into view FIRST. The zoom pans to
      // it with a transform, which hides the problem while zoomed in - and on
      // the zoom out the page is back at the top, with the control nowhere on
      // the screen the voice is describing (the form's role, documents and
      // truth-box scenes, 2026-10-30). Scrolled into view, it stays in the wide
      // shot as well. A control already on screen is not moved.
      await page.locator(fill(scene.zoom)).first().scrollIntoViewIfNeeded().catch(() => {});
      await page.evaluate(
        ([sel, scale]) => window.__myplatform.zoomTo(sel, scale),
        [fill(scene.zoom), scene.zoomScale || null]).catch(() => {});
      await wait(ZOOM_SETTLE);
    } else {
      await page.evaluate(() => window.__myplatform.zoomOut()).catch(() => {});
      await wait(ZOOM_SETTLE);
    }

    if (scene.highlight) {
      const drawn = await page.evaluate(s => window.__myplatform.ringAround(s), fill(scene.highlight)).catch(() => false);
      if (!drawn && world.coverIds) throw new Error(`scene ${scene.id}: the ring's target ${fill(scene.highlight)} is not on the page`);
      if (world.coverIds || sync) await checkRing(page, scene.id, 'before the action', false);
    } else {
      await page.evaluate(() => window.__myplatform.ringAround(null)).catch(() => {});
    }
    // THE LINE STARTS HERE: the zoom has settled and the ring is on its target (just proved by the check above).
    let lineOn = null;
    if (sync) {
      await page.evaluate(t => window.__myplatform.caption(t), scene.say[lang]);
      lineOn = (Date.now() - t0) / 1000;
    }

    await perform(page, fill(scene.do), world);
    if (world.coverIds) await waitLoaded(page, `scene ${scene.id}, after the action`);

    // --stills: a scene that zooms is TWO pictures - the close one, as the
    // viewer sees it while the control is acted on, and (below) the wide one
    // at the end. A still of the end alone cannot show what the zoom showed.
    if (STILLS && scene.zoom) {
      fs.mkdirSync(STILLS_DIR, { recursive: true });
      await page.screenshot({ path: path.join(STILLS_DIR, `${film}-${lang}-${scene.id}-close.png`) });
    }

    // ZOOM OUT AFTER THE PRESS, so the shot shows what the press DID. This
    // is the whole point of zooming: close for the control, wide for the
    // consequence.
    if (scene.zoom && scene.zoomOutAfter) {
      await wait(500);
      await page.evaluate(() => window.__myplatform.zoomOut()).catch(() => {});
      await wait(ZOOM_SETTLE);
      if (scene.highlightAfter) {
        await page.evaluate(s => window.__myplatform.ringAround(s), fill(scene.highlightAfter)).catch(() => {});
      }
      if (world.coverIds) await waitLoaded(page, `scene ${scene.id}, after the zoom out`);
    }
    // The ring as the viewer sees it at the end of the scene must sit on its target (the wide shot, with the zoom out).
    if (world.coverIds || sync) await checkRing(page, scene.id, 'at the end of the scene', true);
    const actionEnd = (Date.now() - t0) / 1000;

    // HOLD for whatever is LEFT of the line, not for the whole line.
    //
    // This is a fix, not a refinement. The previous version performed the
    // actions and THEN held for the full narration, so every scene's picture
    // ran long by however many seconds its typing and clicking took - and the
    // error accumulated, scene after scene, until the voice was describing
    // something several scenes ahead of the picture. assemble.js then cut the
    // tail off with -shortest, which hid the drift behind a film of the right
    // total length. It is the likeliest reason the first film did not seem to
    // match what was being said.
    const used = Date.now() - began;
    planned += budget;
    // In sync mode the scene lasts until BOTH the action and the line are finished (the later one), then the pause.
    // Nothing is shortened and the voice is never allowed to run on into the next scene's picture.
    const syncHold = sync ? Math.max(0, Math.round((lineOn + seconds + 0.25 - (Date.now() - t0) / 1000) * 1000)) : 0;
    const hold = sync ? syncHold + PAUSE : absorb ? planned - (Date.now() - filmStart) : budget - used;
    if (sync) {
      console.log(`  ${scene.id.padEnd(16)} line starts ${lineOn.toFixed(2)}s, action done ${actionEnd.toFixed(2)}s, ` +
        `line ${seconds.toFixed(1)}s: ${actionEnd > lineOn + seconds ? `action outlasts the line by ${(actionEnd - lineOn - seconds).toFixed(1)}s (picture continues in silence)` : `holding ${(syncHold / 1000).toFixed(1)}s for the voice`}`);
      marks.push({ id: scene.id, lineOn, seconds, actionEnd, ring: Boolean(scene.highlight), ringChecked: Boolean(scene.highlight), ringSelector: scene.highlight ? fill(scene.highlight) : null });
    } else if (absorb && !STILLS) {
      deficit = Math.max(0, -hold) / 1000;
      console.log(`  ${scene.id.padEnd(16)} ${(used / 1000).toFixed(1)}s acting, ` +
        (hold < 0 ? `${(-hold / 1000).toFixed(1)}s BEHIND the voice` : `${(hold / 1000).toFixed(1)}s holding`));
    } else if (hold < 0 && !STILLS) {
      overruns.push({ id: scene.id, seconds, over: (-hold / 1000) });
      console.log(`  ${scene.id.padEnd(16)} OVERRAN by ${(-hold / 1000).toFixed(1)}s ` +
                  `(line ${seconds.toFixed(1)}s, actions took ${(used / 1000).toFixed(1)}s)`);
    } else {
      console.log(`  ${scene.id.padEnd(16)} ${(used / 1000).toFixed(1)}s acting, ` +
                  `${(hold / 1000).toFixed(1)}s holding`);
    }
    // A STILL, not a film: --stills takes one picture at the end of each
    // scene (after its action and its ring) and moves on at once, so the owner
    // can see every scene before anything is recorded for real.
    if (STILLS) {
      fs.mkdirSync(STILLS_DIR, { recursive: true });
      await page.screenshot({ path: path.join(STILLS_DIR, `${film}-${lang}-${scene.id}${scene.zoom ? '-wide' : ''}.png`) });
      console.log(`  ${scene.id.padEnd(16)} still taken`);
      continue;
    }
    if (world.coverIds) await assertOnlyOurs(page, world.coverIds);
    await wait(Math.max(hold, 0));
    if (sync) marks[marks.length - 1].sceneEnd = (Date.now() - t0) / 1000;
  }
  if (sync) {
    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(path.join(OUT, `${film}-${lang}.marks.json`),
      JSON.stringify({ film, lang, endSeconds: (Date.now() - t0) / 1000 + 0.6, marks }, null, 2));
  }
  if (absorb && deficit > 3) {
    throw new Error(`the picture ended ${deficit.toFixed(1)}s behind the voice. Lengthen the lines named BEHIND above in ` +
      `video/script.json - do not shorten the actions, which are what the film is of.`);
  }

  await page.evaluate(() => window.__myplatform.caption(''));
  await wait(600);

  const video = page.video();
  await context.close();
  const raw = await video.path();
  const final = path.join(OUT, `${film}-${lang}.webm`);
  fs.renameSync(raw, final);
  await browser.close();

  await cleanup();
  console.log(`\nFilmed: ${final}`);

  // A film whose picture runs longer than its voice is a film where the two
  // disagree, and assemble.js would hide it by cutting the end off. Small
  // overruns wash out; a few seconds in total do not.
  if (overruns.length) {
    const total = overruns.reduce((sum, o) => sum + o.over, 0);
    console.log(`\n${overruns.length} scene(s) overran their line by ${total.toFixed(1)}s in total:`);
    for (const o of overruns) {
      console.log(`  ${o.id}: needs about ${(o.seconds + o.over).toFixed(1)}s of speech, has ${o.seconds.toFixed(1)}s`);
    }
    if (total > 3) {
      throw new Error(
        `the picture runs ${total.toFixed(1)}s longer than the voice. Lengthen the lines ` +
        `named above in video/script.json - do not shorten the actions, which are what ` +
        `the film is of.`);
    }
    console.log('Under three seconds in total, which the pauses absorb.');
  }
}

if (require.main === module) {
  main().catch(async (err) => {
    console.error('\nThe recording failed:', err.message);
    try { await cleanup(); } catch { /* teardown is best effort on a failure */ }
    process.exit(1);
  });
}

module.exports = { buildWorld };
