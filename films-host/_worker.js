// The films host (films-host/README.md): hands out the pieces of the demo's film from Cloudflare KV. Reading only.
const TYPES = { m3u8: 'application/vnd.apple.mpegurl', m4s: 'video/iso.segment', mp4: 'video/mp4' };

export default {
  async fetch(request, env, ctx) {
    const { origin, pathname } = new URL(request.url);
    const type = TYPES[pathname.split('.').pop()];
    if (request.method === 'OPTIONS') return new Response(null, { headers: { 'Access-Control-Allow-Origin': '*' } });
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Not allowed', { status: 405 });
    if (!type || !/^\/(en|es)\/[\w/]+\.\w+$/.test(pathname)) return new Response('Not found', { status: 404 });

    // One copy per Cloudflare location, so most requests never reach KV (free plan: 100,000 reads a day).
    const key = new Request(origin + pathname);
    let answer = await caches.default.match(key);
    if (!answer) {
      const { value, metadata } = await env.FILMS.getWithMetadata(pathname.slice(1), { type: 'stream', cacheTtl: 86400 });
      if (!value) return new Response('Not found', { status: 404 });
      const headers = {
        'Content-Type': type,
        'Access-Control-Allow-Origin': '*',
        'X-Robots-Tag': 'noindex',
        // A piece may be kept a day; the lists an hour, so that a new film shows soon.
        'Cache-Control': `public, max-age=${type === TYPES.m3u8 ? 3600 : 86400}`,
      };
      const size = metadata && metadata.size;
      if (size) headers['Content-Length'] = String(size);
      const body = size ? value.pipeThrough(new FixedLengthStream(size)) : value;
      answer = new Response(body, { headers });
      ctx.waitUntil(caches.default.put(key, answer.clone()));
    }
    return request.method === 'HEAD' ? new Response(null, answer) : answer;
  },
};
