# Agreed 2 Dec 2026: the checklist gate reads three-digit items

Recorded from Supervisor 2's decision of 2 Dec 2026, taken under the owner's standing rule that a function on the checklist without a test breaks the build (a tooling decision about the project's own gate; nothing a member sees):

1. `scripts/checklist-report.js` (the tick/cross table behind `npm run checklist` and the CI gate) matched only two-digit item numbers, in the checklist rows, in the browser test titles and in the database assertion names. Every item from 100 up was invisible to it: its passing tests printed nothing, its failing tests showed only as strays, and an item with NO test failed nothing. The run of PR #180 (job 143384380931) ticked 99 rows and none above.
2. Fix, in its own small pull request (so that a red from the 30 rows being ticked for the first time is the gate change's alone): the three matches read two or three digits, and `scripts/check-checklist-report.js --self-test` (in `npm run prepush` and in ci.yml) proves a three-digit row is ticked when proven, crossed when it has no test, crossed when its test fails, and that two-digit rows read as before.
3. If any of items 100-129 is crossed by the first run, that is a real finding: reported with its cause (test or application) before anything is touched; no test is weakened.
4. The hygiene pull request (#180) follows, with its proof spec as checklist Item 130, after this one is merged.
