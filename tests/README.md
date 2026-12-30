# Landfall verification

Use the locked dependencies with Node 24 and an installed desktop Google Chrome. Keep the approved `design-reference/` folder next to `package.json`. The production build uses its own local assets and runs independently of this folder.

- `npm test` checks 98 approved files against the original SHA-256 inventory, exercises amounts, payment links, receipt identity, history, incoming detection, gas API guards and transfer sequencing. The decimal-comma characterization describes a legacy helper. The active Send and Receive paths reject decimal commas.
- `npm run test:browser` builds the app and runs Chrome in isolated contexts. Playwright routes local page requests to the build and reference files. The account test uses a virtual PRF authenticator and test-only RPC read responses. No funded wallet, live network, development server or credentials are needed.

The visual gate compares the signed-out build with the gallery-free HTML in the same Chrome process at 1440 × 900 and 390 × 844 in both themes. The poster comparison uses reduced motion, DPR 1, loaded fonts and decoded images. A separate playback test checks both clips and the fallback. The V3 landing is identical across themes.

The build must match the rendered HTML pixel for pixel. The tests also compare both renders with the approved PNGs and report the number of pixels where the largest RGB channel difference exceeds 32. This measures platform rendering differences. It is not a tolerance for app changes. The original PNG hashes are fixed in `tests/reference.sha256`.

Review the signed-out captures in ignored `test-results/`. Files ending in `-diff.png` compare against the supplied PNG. Files ending in `-html-diff.png` compare against the rendered reference. Black denotes unchanged pixels. These images and test data are excluded from the shipped app.

## Full V3 review

Phase 7.1 adds a deterministic ledger under `tests/ledger.mjs`. It supplies synthetic balances, decoded filters and raw receipt logs to the real history and Receive readers. The browser history suite checks independent contexts and session changes. The payment fixture also emulates permission reads and fee estimates. Only the account and receiver integration tests use Chrome’s virtual authenticator. No test authorizes live payment.

Screen 11's in-memory comparison includes the explicit amount request label, plus icon and expanded hit target. Each variation gets a fresh page. The approved files, raw difference reports and zero-difference layout assertion are unchanged. The extended responsive suite includes CTK blockers, expired and restored reviews, prompt errors and partial history.

For bounded concurrency, run `npm run build` followed by `node --test --test-concurrency=2 tests/browser/*.test.mjs`. This selects the same files as the package script. Run the unit suite separately.

Dashboard and landing captures go directly under `test-results/`. The other suites use `phase-4/` through `phase-7/` with per-view CSVs and a `screens/` directory. The final suite adds quote loading, failed payment, checking status and invalid amount. For 02, 11 and 16 the suites report raw differences, then align the faucet wording, QR plus sharing label, or revert wording in the in-memory reference for a separate exact comparison. The on-disk HTML and PNGs remain unchanged.

`coverage.test.mjs` records geometry and solid text contrast samples in `phase-7/coverage.json`. Its 720 by 450 layout tests the available CSS area of a 1440 by 900 display at double zoom. Use physical devices and browser zoom for final review. Extra captures go in `phase-7/extra/`. The integration build aliases wallet operations only in memory. Keep browser requests isolated and real transaction paths out of test runs.
