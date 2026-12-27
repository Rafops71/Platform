// DEMO BUILD ONLY - added to every page by scripts/build-demo.js.
//
// Three things, all for the demo only:
//   1. The fixed ribbon at the foot of every page, saying the data is example
//      data and is not saved.
//   2. On the start page, ONE button that enters the demo as the one seeded
//      member (the Operator demo: one button as the Operator), with no
//      password and no login form on the page (owner, 23 and 29 Nov 2026).
//   3. Member demo only: the film, under the enter button, English on the
//      English page and Spanish on the Spanish page (owner, 27 Dec 2026).

(function () {
  'use strict';

  // The live site has no favicon, so the browser asks for /favicon.ico and
  // gets a 404 in the console. An empty inline icon stops that request here,
  // in the demo only.
  if (!document.querySelector('link[rel="icon"]')) {
    const icon = document.createElement('link');
    icon.rel = 'icon';
    icon.href = 'data:,';
    document.head.appendChild(icon);
  }

  const ribbon = document.createElement('div');
  ribbon.id = 'demo-ribbon';
  ribbon.setAttribute('role', 'status');
  ribbon.textContent = 'DEMO — example data, nothing is saved';
  ribbon.style.cssText = [
    'position:fixed', 'left:0', 'right:0', 'bottom:0', 'z-index:2147483000',
    'background:#7c2d12', 'color:#fff', 'text-align:center',
    'font:600 13px/1.3 system-ui,-apple-system,Segoe UI,Roboto,sans-serif',
    'letter-spacing:0.02em', 'padding:6px 12px', 'box-shadow:0 -2px 8px rgba(0,0,0,0.2)',
  ].join(';');
  document.body.appendChild(ribbon);
  document.body.style.paddingBottom = (ribbon.offsetHeight + 8) + 'px';

  // The start page is the one with the logo row; scripts/build-demo.js has taken the real login form out of it (no email
  // box, no password box, no forgotten-password link: owner, 29 Nov 2026), so the enter button(s) go under the logo row.
  const logoRow = document.querySelector('.auth-shell .logo-row');
  if (!logoRow) return;

  // The Operator demo (window.DEMO_KIND set by scripts/build-demo.js) has its
  // own single button; the member demo has one button too (the film is in its own card below).
  const OPERATOR_DEMO = window.DEMO_KIND === 'operator';
  // English only: the Operator demo has no language switch (owner's rule for the
  // Operator side). The member demo keeps its switch.
  if (OPERATOR_DEMO) {
    document.querySelectorAll('#lang-toggle').forEach((el) => el.remove());
  }

  const panel = document.createElement('div');
  panel.id = 'demo-enter';
  panel.className = 'card';
  panel.style.cssText = 'display:flex;flex-direction:column;gap:10px;';

  const buttons = OPERATOR_DEMO
    ? [['operator', 'Enter as Operator', 'btn-primary']]
    : [['member', 'Enter the demo', 'btn-primary']];
  buttons.forEach(([key, label, cls]) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn ' + cls + ' btn-block';
    btn.textContent = label;
    btn.addEventListener('click', () => window.demoEnterAs(key));
    panel.appendChild(btn);
  });

  // Owner, 4 Dec 2026 (option B): the two demos stay separate sites; this one line says so, in these exact words.
  const note = document.createElement('p');
  note.id = 'demo-note';
  note.className = 'muted';
  note.style.cssText = 'margin:0;text-align:center;font-size:13px;';
  note.textContent = 'messages stay in this demo only';
  panel.appendChild(note);

  logoRow.parentNode.insertBefore(panel, logoRow.nextSibling);

  if (OPERATOR_DEMO) return;

  // The film (owner, 27 Dec 2026). Plays on press only. It comes from the films host (films-host/README.md) in small
  // pieces, each in several qualities, so it starts fast and does not stop on weak internet (owner: "yes, build the small
  // pieces"). The best one is the approved film, untouched, 1920x1080; phones, which may be on mobile data, get a list
  // that begins one step lighter, still 1920x1080. Nothing but the still picture is fetched before the press.
  const FILMS = 'https://myplatform-films.pages.dev/';
  const card = document.createElement('div');
  card.id = 'demo-film';
  card.className = 'card';
  // As large as the screen comfortably allows: the whole film stays in view on a big screen, up to 1200px; a tablet or a
  // phone uses its full width. Wider than the 420px column, and still centred under it.
  card.style.cssText = 'box-sizing:border-box;padding:12px;width:min(1200px,calc(100vw - 32px),max(640px,calc((100vh - 310px) * 16 / 9)));position:relative;left:50%;transform:translateX(-50%);';
  const video = document.createElement('video');
  video.playsInline = true;
  video.preload = 'none';
  video.style.cssText = 'display:block;width:100%;aspect-ratio:16/9;border-radius:8px;background:#dfeaf6;';
  const frame = document.createElement('div');
  frame.style.cssText = 'position:relative;';
  const play = document.createElement('button');
  play.type = 'button';
  play.id = 'demo-film-play';
  play.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;padding:0;border:0;border-radius:8px;background:transparent;cursor:pointer;display:flex;align-items:center;justify-content:center;';
  play.innerHTML = '<svg width="84" height="84" viewBox="0 0 84 84" aria-hidden="true"><circle cx="42" cy="42" r="40" fill="#0b2545" fill-opacity=".82" stroke="#fff" stroke-width="3"/><path d="M34 26l26 16-26 16z" fill="#fff"/></svg>';
  frame.append(video, play);
  card.appendChild(frame);
  panel.parentNode.insertBefore(card, panel.nextSibling);

  const phone = Math.min(window.screen.width, window.screen.height) < 600;
  // Apple's browsers play the pieces themselves; the others need hls.js, fetched on the first press.
  const apple = /Apple/.test(navigator.vendor) && video.canPlayType('application/vnd.apple.mpegurl') !== '';
  let lang = null;
  let hls = null;
  let library = null;
  let press = 0;   // a language switch or a newer press makes an older one void

  function loadLibrary() {
    library = library || new Promise((resolve, reject) => {
      const tag = document.createElement('script');
      tag.src = 'js/demo/hls.min.js';
      tag.onload = () => resolve(window.Hls);
      tag.onerror = () => { library = null; tag.remove(); reject(new Error('the film player did not load')); };
      document.head.appendChild(tag);
    });
    return library;
  }

  // Back to the still picture and its play button.
  function rest() {
    press += 1;
    if (hls) { hls.destroy(); hls = null; }
    video.pause();
    video.removeAttribute('src');
    video.load();
    video.controls = false;
    play.hidden = false;
    play.style.display = 'flex';
  }

  async function start(from) {
    const mine = ++press;
    const list = `${FILMS}${lang}/${phone ? 'phone' : 'film'}.m3u8`;
    play.hidden = true;
    play.style.display = 'none';
    video.controls = true;
    try {
      if (apple) {
        video.src = list;
      } else {
        const Hls = await loadLibrary();
        if (mine !== press) return;
        if (!Hls.isSupported()) throw new Error('this browser cannot play the film');
        // Begin with a guess at the speed (what the browser reports, else 5 Mbit/s) instead of with the smallest
        // picture; a first piece that comes in too slowly is dropped for a lighter one.
        const reported = navigator.connection && navigator.connection.downlink;
        hls = new Hls({ startPosition: from || -1, testBandwidth: false, abrEwmaDefaultEstimate: (reported || 5) * 1e6, abrEwmaDefaultEstimateMax: 1e7,
          // Judge a quality by what its pieces really weigh, not by its single busiest one: over a minute is held ready ahead.
          abrMaxWithRealBitrate: true, abrBandWidthUpFactor: 0.85 });
        let repairs = 0;
        hls.on(Hls.Events.ERROR, (event, data) => {
          if (!data.fatal || mine !== press) return;
          if (data.type === Hls.ErrorTypes.MEDIA_ERROR && repairs++ < 2) { hls.recoverMediaError(); return; }
          stopAt = video.currentTime;
          rest();
        });
        hls.loadSource(list);
        hls.attachMedia(video);
      }
      await video.play();
    } catch (err) {
      // A pause or a language switch during loading also lands here; only a real failure goes back to the still picture.
      if (mine === press && err.name !== 'AbortError' && err.name !== 'NotAllowedError') rest();
    }
  }

  let stopAt = 0;   // where the connection was lost: the next press goes on from there
  play.addEventListener('click', () => { const from = stopAt; stopAt = 0; start(from); });
  video.addEventListener('error', () => { if (apple && video.getAttribute('src')) rest(); });

  function chooseFilm() {
    const now = document.documentElement.lang === 'es' ? 'es' : 'en';
    if (now === lang) return;
    lang = now;
    stopAt = 0;
    rest();
    video.poster = `js/demo/film-${lang}-poster.jpg`;   // from this site: nothing is asked of another host before the press
    video.setAttribute('aria-label', lang === 'es' ? 'Película de MyPlatform' : 'MyPlatform film');
    play.setAttribute('aria-label', lang === 'es' ? 'Reproducir la película' : 'Play the film');
  }
  chooseFilm();
  new MutationObserver(chooseFilm).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
})();
