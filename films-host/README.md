# The films host

The demo's start page shows one film: English on the English page, Spanish on the Spanish page (owner, 27 Dec 2026).

- **Where:** Cloudflare Pages project `myplatform-films`: https://myplatform-films.pages.dev/en/film.m3u8 and /es/film.m3u8
  (phones: `phone.m3u8`, the same without the heaviest quality).
- **How:** the film is cut into pieces of a few seconds (HLS, H.264), each in four qualities: the approved film untouched
  (1920x1080), a lighter 1920x1080, 1280x720 and 854x480. The player takes the best one the viewer's internet can carry.
  Apple's browsers play this themselves; the others use hls.js (`js/demo/hls.min.js`, Apache 2.0), fetched on the first press.
- **The films are never committed.** They contain a licensed music track, and this repository is public.
- **Why its own project:** the films must stay out of the repository, and the demo is built from the repository. Every piece is a small
  whole file, so the ordinary Pages file server is enough.

Publish (by hand, only when a film changes):

    films-host/pack.sh <folder with film-en.mp4 and film-es.mp4> <new output folder>
    npx wrangler pages deploy <output folder> --project-name=myplatform-films --branch=main

Teardown: `npx wrangler pages project delete myplatform-films --yes`. The demo page then shows a still picture that does not play;
take the film out of `js/demo/demo-ui.js` as well.
