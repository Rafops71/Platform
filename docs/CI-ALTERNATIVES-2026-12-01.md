# Faster/free CI: research for the owner (1 Dec 2026)
Facts checked today (sources at end). Nothing decided.

## Root cause of slowness (from our own files)
- playwright.config: workers: 1, fullyParallel: false -> the whole browser suite runs one test at a time (~35 min).
- Repo is PUBLIC: GitHub Actions standard runners are FREE and UNLIMITED; Free plan allows 20 concurrent jobs. We use ~1 at a time for the browser suite.
- Moving the same serial suite to another service gives the same ~35 min (or ~2x faster at best on faster machines).

## Options
1. Parallelise on GitHub itself (free, biggest win): make every test create/clean its own data per worker, then shard the browser suite over e.g. 4-8 parallel jobs. Earlier AI advice (docs/CI-SPEED-AI-ADVICE-2026-11-22.md) agrees.
2. Blacksmith runners: 3,000 free min/month, no card, claims 2x faster; one-line runs-on change. BUT only for GitHub ORGANISATIONS, not personal accounts -> needs moving the repo into a free GitHub organisation (also unlocks merge queue).
3. Other free CI services (whole migration of 1,000+ lines of workflow): Semaphore ~2,000 min/20 concurrent; CircleCI ~3,000-6,000 min (sources conflict); Cirrus CI free for open source; GitLab 400 min; Buildkite ~1,000; Bitbucket 50; Woodpecker self-hosted unlimited (needs own server).
4. When the repo goes PRIVATE after soft launch: GitHub gives only 2,000 min/month -> then options 2/3 matter more.

## Recommendation
1 first (free, no migration, 3-6x faster expected - not measured). Then 2 if still slow. 3 not worth the migration.
