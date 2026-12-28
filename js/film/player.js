// The MyPlatform film and its player, for every page that shows it (owner, 27 and 28 Dec 2026): the front page (www/film/ is an exact copy of
// this folder, checked by scripts/check-front-page.js), the registration page and the member demo. window.mountFilm(host) puts it in `host`.
//
// It plays on press only, in the page's language. It comes from the films host (films-host/README.md) in small pieces, each in several
// qualities, so it starts fast and does not stop on weak internet (owner: "yes, build the small pieces"). The best one is the approved film,
// untouched, 1920x1080; phones, which may be on mobile data, get a list that begins one step lighter, still 1920x1080. Nothing but the still
// picture is fetched before the press.
(function () {
  'use strict';

  const FILMS = 'https://myplatform-films.pages.dev/';
  // The folder this file was loaded from: the still pictures and hls.js are beside it.
  const base = document.currentScript.src.replace(/[^/]*$/, '');

  window.mountFilm = function (host) {
  const video = document.createElement('video');
  video.playsInline = true;
  video.preload = 'none';
  video.style.cssText = 'display:block;width:100%;aspect-ratio:16/9;border-radius:8px;background:#dfeaf6;';
  const frame = document.createElement('div');
  frame.style.cssText = 'position:relative;';
  const play = document.createElement('button');
  play.type = 'button';
  play.id = 'film-play';
  play.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;padding:0;border:0;border-radius:8px;background:transparent;cursor:pointer;display:flex;align-items:center;justify-content:center;';
  play.innerHTML = '<svg width="84" height="84" viewBox="0 0 84 84" aria-hidden="true"><circle cx="42" cy="42" r="40" fill="#0b2545" fill-opacity=".82" stroke="#fff" stroke-width="3"/><path d="M34 26l26 16-26 16z" fill="#fff"/></svg>';
  frame.append(video, play);
  host.appendChild(frame);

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
      tag.src = `${base}hls.min.js`;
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
    video.poster = `${base}film-${lang}-poster.jpg`;   // from this site: nothing is asked of another host before the press
    video.setAttribute('aria-label', lang === 'es' ? 'Película de MyPlatform' : 'MyPlatform film');
    play.setAttribute('aria-label', lang === 'es' ? 'Reproducir la película' : 'Play the film');
  }
  chooseFilm();
  new MutationObserver(chooseFilm).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  };
})();
