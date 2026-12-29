# Two protections for the pages (owner, 29 Dec 2026: "Build protections")

From the coders' list (24). Members notice nothing: no words, buttons or colours change.

1. **Nothing foreign runs on our pages.** The database library came from an outside supplier (jsdelivr) at every visit. It is now a file of our own,
   `js/vendor/supabase.js`: supabase-js 2.112.4, byte for byte the published one. Browsers are told to run only our own scripts and to talk only to our
   database and the film host (`_headers`).
2. **No other site can show our pages inside its own** (`_headers`, `www/_headers`).

Guard: `scripts/check-page-protections.js`. Proof: Item 198; and the whole browser suite runs under the same rules, because `scripts/serve.js` sends them too.

To update the library: put the new `dist/umd/supabase.js` in place, and its version and sha256 in the guard.
