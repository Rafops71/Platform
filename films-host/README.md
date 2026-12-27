# The films host

The demo's start page shows one film: English on the English page, Spanish on the Spanish page (owner, 27 Dec 2026).

- **Where:** Cloudflare Pages project `myplatform-films`: https://myplatform-films.pages.dev/en/film.m3u8 and /es/film.m3u8
  (phones: `phone.m3u8`, the same without the heaviest quality).
- **How:** the film is cut into pieces of a few seconds (HLS, H.264), each in four qualities: the approved film untouched
  (1920x1080), a lighter 1920x1080, 1280x720 and 854x480. The player takes the best one the viewer's internet can carry.
  Apple's browsers play this themselves; the others use hls.js (`js/demo/hls.min.js`, Apache 2.0), fetched on the first press.
- **The films are never committed.** They contain a licensed music track, and this repository is public.
- **Where the pieces are:** in Cloudflare KV (storage of the same name as the project). `_worker.js` hands them out and keeps a copy at
  each Cloudflare location. Free plan (Cloudflare's documentation, 27 Dec 2026): 1 GB stored (the films take about 435 MB), 1,000 writes
  a day (one publication takes about 310), 100,000 reads and 100,000 requests a day, shared with the account's other Workers. One full
  viewing is roughly 60 requests.

Publish (by hand, only when a film changes; CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN set):

    films-host/pack.sh <folder with film-en.mp4 and film-es.mp4> <new output folder>
    node films-host/publish.js up <output folder>

Teardown (tried on a throwaway project on 27 Dec 2026): `node films-host/publish.js down myplatform-films`. The demo page then shows a
still picture that does not play; take the film out of `js/demo/demo-ui.js` as well.
