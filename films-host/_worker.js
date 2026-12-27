// The films host (Cloudflare Pages project `myplatform-films`): serves the platform's films in PARTS.
//
// WHY: Cloudflare Pages and Workers static assets answer a request for a part of a file with the whole file (200, no
// Content-Range; developers.cloudflare.com/workers/static-assets/billing-and-limitations, read 27 Dec 2026). Safari, so every
// iPhone, needs parts to play a video. Pages also refuses files over 25 MiB. So each film is uploaded as numbered pieces of
// 8 MiB (films-host/pieces.js) and this file joins the pieces it is asked for and answers 206 as a video server does.
//
// The films themselves are NOT in this repository: they hold a licensed music track. See films-host/README.md.

const PIECE = 8 * 1024 * 1024;
const NAME = /^\/(film-(?:en|es)(?:-phone)?)\.mp4$/;

/** 'bytes=a-b' | 'bytes=a-' | 'bytes=-n' -> [first, last], null = no (usable) range, false = outside the file. */
export function readRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec((header || '').trim());
  if (!m || (m[1] === '' && m[2] === '')) return null;
  let first; let last;
  if (m[1] === '') {
    if (Number(m[2]) === 0) return false;
    first = Math.max(0, size - Number(m[2])); last = size - 1;
  } else {
    first = Number(m[1]); last = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
    if (m[2] !== '' && Number(m[2]) < first) return null;
  }
  return first >= size ? false : [first, last];
}

async function sendPieces(env, origin, name, first, last, out) {
  try {
    for (let i = Math.floor(first / PIECE); i <= Math.floor(last / PIECE); i += 1) {
      const start = i * PIECE;
      const piece = await env.ASSETS.fetch(new Request(`${origin}/pieces/${name}/${String(i).padStart(3, '0')}.bin`));
      if (!piece.ok) throw new Error(`piece ${i} of ${name}: ${piece.status}`);
      const from = Math.max(0, first - start); const to = Math.min(PIECE - 1, last - start);
      const whole = i < Math.floor(last / PIECE) && from === 0;
      if (whole) await piece.body.pipeTo(out, { preventClose: true });
      else {
        const w = out.getWriter();
        await w.write(new Uint8Array(await piece.arrayBuffer()).subarray(from, to + 1));
        w.releaseLock();
      }
    }
    await out.close();
  } catch (e) { try { await out.abort(e); } catch (x) { /* the visitor closed the film */ } }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const m = NAME.exec(url.pathname);
    if (!m) return url.pathname.startsWith('/pieces/') ? new Response('Not found', { status: 404 }) : env.ASSETS.fetch(request);
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405, headers: { allow: 'GET, HEAD' } });
    const sizes = await (await env.ASSETS.fetch(new Request(`${url.origin}/pieces/sizes.json`))).json();
    const film = sizes[m[1]];
    if (!film) return new Response('Not found', { status: 404 });
    const headers = new Headers({
      'content-type': 'video/mp4', 'accept-ranges': 'bytes', etag: `"${film.sha}"`,
      'cache-control': 'public, max-age=3600', 'x-content-type-options': 'nosniff',
    });
    const ifRange = request.headers.get('if-range');
    const range = ifRange && ifRange !== headers.get('etag') ? null : readRange(request.headers.get('range'), film.size);
    if (range === false) { headers.set('content-range', `bytes */${film.size}`); return new Response(null, { status: 416, headers }); }
    const [first, last] = range || [0, film.size - 1];
    if (range) headers.set('content-range', `bytes ${first}-${last}/${film.size}`);
    const status = range ? 206 : 200;
    const length = last - first + 1;
    if (request.method === 'HEAD') { headers.set('content-length', String(length)); return new Response(null, { status, headers }); }
    const { readable, writable } = new FixedLengthStream(length);
    ctx.waitUntil(sendPieces(env, url.origin, m[1], first, last, writable));
    return new Response(readable, { status, headers });
  },
};
