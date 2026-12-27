# The films host

The demo's start page shows one film: English on the English page, Spanish on the Spanish page (owner, 27 Dec 2026).

- **Where:** Cloudflare Pages project `myplatform-films`, https://myplatform-films.pages.dev/film-en.mp4 and /film-es.mp4
  (the approved films, untouched, 1920x1080) and /film-en-phone.mp4 and /film-es-phone.mp4 (same picture size, lighter files for phones).
- **The films are never committed.** They contain a licensed music track, and this repository is public.
- **Why its own project:** the ordinary Pages file server sends a whole film whatever part is asked for. Safari needs parts to play a
  film. `_worker.js` sends parts, from 8 MiB pieces made by `pieces.js`.

Publish (by hand, only when a film changes):

    node films-host/pieces.js <folder with the four films> <new output folder>
    npx wrangler pages deploy <output folder> --project-name=myplatform-films --branch=main

Teardown: `npx wrangler pages project delete myplatform-films --yes`. The demo page then shows a still picture that does not play; take the film out of
`js/demo/demo-ui.js` as well.
