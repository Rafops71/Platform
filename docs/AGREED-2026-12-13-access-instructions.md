# Access instructions for every project (owner, 13 Dec 2026)

Decision: Claude sessions are told, in each project's CLAUDE.md, that they already have access to
GitHub, Supabase and Cloudflare, so they test it first and stop asking him for permissions.

His words, 13 Dec 2026:

- "the purpose for Claude is to be the leader and the project manager, I am a complete noob.
  Claude is project manager and leader so it is not me that needs to give the permissions. It is
  Claude that needs to give the permissions."
- "just the permissions instructions and information that they have all of them access to the
  three that we are agreed on"
- "Batch go"

Scope: the access text in CLAUDE.md only. Nothing else (no settings, schedules or context limits).
The same text was merged to JLINK (PR 2, PR 3) and Jerichotrack (PR 5, PR 6) on 13 Dec 2026.

Checked on 13 Dec 2026 with a tool: Supabase token lists the projects; the Cloudflare connector
lists Workers, KV and D1; the saved Cloudflare token is valid but cannot use Workers AI; R2 is not
switched on in the Cloudflare account.
