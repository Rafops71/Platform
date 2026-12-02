'use strict';
// The worker SLOT that goes into every test account's address (tests/e2e/helpers/fixtures.js RUN_TAG).
//
// One machine: Playwright's TEST_PARALLEL_INDEX (0, 1, ...) gives w0, w1, ... as it always has.
// Several machines (CI shards, docs/AGREED-2026-11-30-listing-documents-lines.md decision 48): every machine of one run shares the run's
// tag, and TEST_PARALLEL_INDEX restarts at 0 on each, so two machines would both be "w0" and one's teardown would delete the other's
// accounts. E2E_SLOT_OFFSET (set by scripts/checklist-report.js from E2E_SHARD and E2E_WORKERS: (shard - 1) * workers) is added, so the
// slots of a run are unique across all its machines: shard 1 of 4 with 2 workers is w0, w1; shard 2 is w2, w3; and so on.
// With no offset (one machine, the only case before sharding) the result is exactly what it was.
function slotOf(env) {
  const index = env.TEST_PARALLEL_INDEX;
  if (index === undefined || index === '') return '';
  const offset = Math.max(0, Math.floor(Number(env.E2E_SLOT_OFFSET || 0)) || 0);
  return `w${offset + Number(index)}`;
}

module.exports = { slotOf };
