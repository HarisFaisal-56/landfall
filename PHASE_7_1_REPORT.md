# Landfall V3 · Phase 7.1 stabilization

Reviewed on 30 December 2026 on `redesign/landfall-v3` at `fbe0e6b`. The initial working tree was clean. Work is local and uncommitted. This assessment concerns the Monad Testnet frontend. The only live calls were public reads. All financial submissions in tests used an isolated stub.

## The eight findings

| # | Manual observation | Evidence, change and status |
|---|---|---|
| 1 | Same-day Windows credentials had identical names | The date supplied both WebAuthn labels. New names use Landfall · Account and eight random hexadecimal digits independent of the user handle. Virtual PRF creation verifies distinct names and addresses. Existing credentials keep their names. Platform rendering still needs a device check. |
| 2 | Incoming 10 and 5 AUSD absent while Receive was closed | The prior reader covered only the last 100 blocks. Activation now searches finalized history independently of Receive. Both events were verified live. Fixed within partial coverage. |
| 3 | Amount entry looked informational | A visible plus, emerald text, 44px button and expanded state expose Request a specific amount. Clearing the input removes the amount. Edited QR pixels decode correctly. |
| 4 | Edge lacked Chrome's outgoing rows | Per-browser receipts previously supplemented the same very short scan. Both directions now come from a shared account-scoped reader. Empty isolated profiles recover the sequence. Browser caches can still differ outside coverage. |
| 5 | Cancelling Windows Hello produced origin advice | The previous generic Mera error hid the native cause. An explicit abort, timeout, missing credential, insecure context, unsupported browser and ambiguous denial have distinct paths. Payment cancellation copy applies only before submission. Device-specific exception mapping remains to check. |
| 6 | A zero-CTK account could review and saw one blocker at a time | Validation returned on the first failure. The form now combines exact funding, fee and permission failures and gates review. Unknown balances are unavailable. It retains recipient, amount and chosen method. Tested with controlled reads. |
| 7 | Agora refused an account with MON | Both supplied addresses lacked the role at inspection. A failed role RPC also previously became false. The code now distinguishes those outcomes. A real CTK swap is externally blocked for the tested accounts. |
| 8 | Edge returned to Overview after expiry during an unsigned review | Prior capture depended on a mounted, visible, idle review. Hidden amounts and automatic CTK requoting reproduce loss. The old test jumped directly to expiry on a visible review. Edge's exact lifecycle was not observed. Same-tab intent now survives those cases with revalidation. Physical retest pending. |

## History evidence and limits

The reported starting balances were 10,000 and 0 AUSD. The reported ending balances were 9,983 and 17. Subsequent balances were different by the time of inspection. Neither snapshot was used to establish a payment. No account addresses or hashes are included in this report.

| 29 Dec 2026 UTC | Finalized block | Log index | Amount in AUSD | Verified direction |
|---|---:|---:|---:|---|
| 18:21:34 | 92427317 | 1 | 10 | A sent, B received |
| 18:42:56 | 92431394 | 22 | 5 | A sent, B received |
| 18:51:21 | 92432988 | 25 | 2 | A sent, B received |

Each event matched the configured AUSD contract, parties, integer amount, transaction hash, index, successful receipt, block number, block hash and timestamp on chain 10143. The original two events were 5,671 and 1,594 blocks behind the third. A local sender receipt and an open Receive watcher explain the third payment's visibility. The chain cannot identify a link or browser used to initiate a transfer. The exact earlier browser caches and any transient provider errors remain unknown.

The original history query cost one head and two log reads plus block timestamps, when invoked. Opening a wallet did not independently backfill. The Testnet endpoint accepted 100 and 101 blocks in a probe and rejected 500, 1,000 and 10,000. A sampled state read five million blocks back succeeded. Twenty million back was unavailable. These observations are specific to that endpoint and time. [Monad's historical data guide](https://docs.monad.xyz/developer-essentials/historical-data) explains retention limits.

The new reader checks the network and finalized head, then queries each direction separately in windows of at most 100 blocks. It publishes verified records progressively. A completed checkpoint bounds subsequent catch-up. While mounted, an unchanged head requires only the two identity and head reads on refresh. A moving head rechecks up to 12 overlapping blocks. Historical balance probes subdivide intervals across the preceding 1,048,576 blocks. They guide where to read logs. Only successful matching receipts and canonical blocks supply payments. A pass allows six log windows and 48 subdivisions. Receipt and block lookups are reused within a window. Continue search resumes the stack. Search older blocks scans up to six sequential windows per action, subject to the current head read and result cap.

Cold read-only runs of the new reader recovered all three events once per direction. A used 67 logical client calls in the first pass and 101 cumulatively after continuing. B used 59 in one pass. Counts exclude transport retries. The sparse synthetic test limits initial probes to 20 and log reads to four for one transfer 299,050 blocks behind the head. It verifies no repeat receipt on a one-block advance far from that event.

The cache keeps the newest 30 rows per chain, token and wallet. Event identity adds normalized hash and log index. One local direct summary consumes at most one matching event. Distinct logs within a transaction survive. Faucet and pair transfers have separate treatment. A CTK sender's local receipt records AUSD delivery, which cannot be recovered as a direct AUSD debit from that sender. A verified outgoing hash can reconcile an uncertain reminder. Unknown submissions require manual review. Legacy balance observations remain unverified. Browser storage is a convenience cache, never authorization. With storage blocked, verified rows live in memory. Failed reads retain available results, show a retry action and never imply a clean empty ledger.

Coverage remains partial even after a successful scan. Equal sampled balances can conceal offsetting transfers. Provider pruning, rate limits, delayed indexing, dense windows, checkpoint gaps and the 30-row cap limit results. Rechecking a complete window replaces stale indexed rows. There is no deep reorg repair outside scanned windows. An approved indexer with historical event pagination, canonical block reconciliation, durable checkpoints and settlement attribution would be needed for exhaustive production history. No such dependency was added.

## Agora and payment safeguards

The repository uses viem 2.57.5 with its existing pair ABI and Mera 0.2.0 for local passkey-derived signing. No Agora SDK or smart-account intermediary is involved. The address used for the role check is the caller of the swap. [Agora's deployments](https://docs.agora.finance/developer/contract-deployments) match the configured Testnet AUSD and faucet. The [swap guide](https://docs.agora.finance/instant-settlement/guides/executing-swap), [fixed input guide](https://docs.agora.finance/instant-settlement/guides/executing-swap/swapping-fixed-input) and [official examples](https://github.com/agora-finance/stable-swap-examples) describe the role, separate ERC-20 approval and swap. Some older guide links redirect. No continuing guarantee of support for this specific pair was established.

Public contract reads found CTK as token0 with 18 decimals, configured AUSD as token1 with six, and an unpaused pair. Both test accounts returned false for APPROVED_SWAPPER and held zero CTK. The receiver also had zero CTK allowance. A quote of 10^18 CTK units returned 10^6 AUSD units. The displayed 1 to 1 was consistent with that sampled contract price. The app refines the actual amount with up to six exact-input calls and displays a rate rounded to six places. The quote has a 20-second request timeout and a 60-second UI lifetime. The historical price at the user's click is unknown.

Positive MON alone cannot grant settlement access. The existing optional drip only attempts to top up zero MON. Eligible payers get an estimate of the next possible call using gas times gas price. If approval is necessary, an actual swap estimate must wait until sufficient allowance exists. The app checks again after approval. Fees and liquidity can change. An approval may remain even after a failed swap. The owner must independently confirm provider support and eligibility, obtain the role through an approved process, have CTK and test MON, and separately authorize a dedicated Testnet test. Then verify the approval if needed and the original successful swap with matching AUSD delivery. No role, permission, approval, signature or live payment was requested.

## Authentication and draft lifecycle

Mera still creates a random user handle and derives the same account from the original credential. No existing passkey was renamed or deleted. Check the address in Security when platform names collide. [WebAuthn error semantics](https://developer.mozilla.org/en-US/docs/Web/API/CredentialsContainer/get) allow an ambiguous denial. The UI avoids inferring cancellation or loss of a passkey from such a result. A synchronous in-flight guard protects retries.

A review stores only the account, chain, token, recipient, original amount string, method, hidden flag and a 30-minute absolute expiry in tab memory. This lifetime is an implementation choice for unsigned intent. It does not extend the 15-minute session or $100 default allowance. Ordinary expiry still ends the signing session. Unlock requires the original account. A fresh network check, token metadata, balance, address and precision checks precede re-entry. The user reviews again with the new session allowance, fresh quote and permission state. A changed or unavailable CTK route cannot silently become AUSD.

Cancellation, deliberate edits, manual lock, account changes, sign-out, network mismatch, draft expiry and submission clear the resumable intent. An unconfirmed write has a separate reminder. Closing, reloading, or browser eviction of the page loses in-memory details. The app cannot reconstruct an interrupted payment after a complete document loss. No signed transaction, session credential or quote is stored in the draft.

## Verification and performance

Both consecutive full runs passed 185 of 185 tests. The first unit and browser suites took 6.71 and 281.06 seconds. The second took 5.56 and 243.74 seconds. Both had zero failures, cancellations and skips. Both production builds passed. Browser tests include the integration journeys. Counts use Node's reported tests, including parent tests.

Run `npm test`, `npm run build`, then `node --test --test-concurrency=2 tests/browser/*.test.mjs`. This selects the same browser files as the package script. No lint or format script is configured. All 98 approved file hashes, including the 92 supplied screen PNGs, passed. Isolated Chrome used Playwright Core 1.63 and virtual WebAuthn PRF where appropriate. The integration harness replaces the wallet and RPC boundary. Its direct payment, CTK, retry, role and fee checks provide simulated evidence only.

| Measurement | Independent baseline | Final working tree |
|---|---:|---:|
| Unit tests | 28/28 | 34/34 |
| Browser and integration tests | 139/141 on first pass | 151/151 |
| Total passed | 167/169 | 185/185 |
| New tests | — | 6 unit and 10 browser |
| Failures and skips | 2 and 0 | 0 and 0 |
| Journey test cases, included in browser count | 13 | 20 |
| Responsive cases | 1,620 | 1,872 |
| Text contrast samples | 3,266 previously reported | 3,808 |
| Approved variations | 91/92 initially, affected suite passed on rerun | 92/92 |
| Production build | Passed | Passed |
| Main JS, gzip in parentheses | 672.35 (221.32) kB | 681.93 (224.86) kB |
| CSS, gzip in parentheses | 42.45 (9.12) kB | 42.55 (9.15) kB |
| Main JS plus CSS gzip | 230.44 kB | 234.01 kB |

Phase 7 grouped coverage into 11 product journeys. The baseline test file itself contained 13 cases. The previous report listed 169 passing tests. The fresh baseline’s desktop dark 12 comparison failed by two logo pixels with one channel level of difference. Node counted the child and its parent. All ten Receive checks passed unchanged in isolation. During development a rebuild resolved stale fixture CSS, a raw receipt fixture was corrected, and the intermittent logo issue recurred. A software raster experiment changed other pixels and was discarded. Each Receive variation now gets fresh pages. The zero-changed-pixel assertion is unchanged. No claim is made that Windows rendering can never vary.

The randomized label test observes only the two requested WebAuthn name fields, and confirms independent account creation, recovery and switching. The isolated two-profile fixture starts at 10,000 and 0, adds 10 and 5 with B inactive, then adds 2 while B watches. The tests check 9,985 and 15, then 9,983 and 17, unique receipts, direction, reload, logout, isolated cache removal, retry, denied storage, delayed responses and switching. A separate real UI journey tests payment-link creation, paste, review and a simulated send. Neither flow sends on a real network.

Other new cases include exact 18-decimal CTK cost, failed role read, stale eligibility, nonzero insufficient MON, rechecking before authorization, expiry after a quote timeout, hidden amounts, background return, changed balance, changed rate, denied role, original account, wrong network, manual lock, cancellation, repeated prompt activation and the 99 over 98 example. Existing tests still exercise failed, uncertain, duplicate and delayed submissions, decoded QR edits, native passkey emulation and video playback.

### Local measurements

Each timed desktop fixture makes ten Receive, Overview and Activity cycles and four account switches. Timings run from click to the target DOM on an animation frame. They exclude actual network latency and human authentication. Four additional paired profiles used an in-memory build of the original commit and the working tree. Medians use those four runs. All values are milliseconds.

| Action | Single before / after | Repeated before / after |
|---|---:|---:|
| First dashboard | 74 / 87 | 75 / 73.5 |
| First QR | 96 / 85 | 18.5 / 18.5 |
| First Activity | 12 / 135 | 16.5 / 15.5 |
| Repeated Overview, Activity, QR and switching | medians 17 / 17 | medians 17 / 17 |

The isolated first Activity delay and earlier 213 ms QR measurement did not recur consistently. No QR optimization was justified. Across each fixed-head, empty-history fixture, measured reader methods rose from 50 to 66. Log calls dropped from 20 to 10. The revised count includes 25 chain checks, 15 block reads, 10 log reads, six balance probes and 10 Receive head checks. There were no receipts in this empty fixture. The separate balance service ran 25 times in both. Live cold reads above include actual receipt validation. These counts are logical invocations, not HTTP traffic or production service limits.

### Visual evidence

The second run had 272,656 raw HTML pixel differences across the 92 views and zero after the three scoped content calibrations. An independent pixel count of all app captures against supplied PNGs found 4,671,985 changed pixels overall, including 1,188,418 above a channel delta of 32. That delta is a reporting metric. It does not relax the HTML gate.

| Receive AUSD | Raw HTML changed | Supplied PNG changed | Aligned HTML changed |
|---|---:|---:|---:|
| Desktop light | 42,253 | 83,514 | 0 |
| Desktop dark | 42,273 | 55,802 | 0 |
| Mobile light | 23,822 | 52,265 | 0 |
| Mobile dark | 23,842 | 34,201 | 0 |

The 23 approved screens were checked at 1440 × 900 and 390 × 844 in light and dark themes. Eighty views match the raw rendered reference exactly. The other twelve use existing content calibration for 02, 11 and 16. Screen 11 uses the real generated QR payload plus the requested label, existing plus icon, accent weight and larger hit target in the in-memory comparison. Raw PNG and HTML differences are retained. All 92 aligned comparisons require zero pixel changes. Supplied PNGs have platform differences and are measured separately.

The extended suite exercised 52 states at 18 sizes in both themes, including all 15 requested widths from 320 to 1920, landscape and a double-zoom equivalent. Geometry, labels, touch targets and sampled solid text contrast passed. The lowest sampled ratio was 5.37 to 1. Keyboard and short viewport checks do not substitute for physical keyboards, screen readers, browser zoom, platform dialogs or camera scans.

The ignored `test-results/phase-7-1/` folder contains `before/` and `after/` with nine paired states per device and theme, timing JSON, `before-after.csv` and `visual-comparisons.csv`. The 72 captures cover Dashboard, Activity, history failure, Receive collapsed and expanded, CTK blockers, authentication error, expired review and restored fields. The old payment mock ignored MON and role overrides. Its CTK screenshot illustrates the previous control, not the actual manual account. The authentication pair uses a wrapped ambiguous denial. These are synthetic captures. Additional stress screens are in `test-results/phase-7/extra/`. PNG comparisons and raw diff images remain in the standard suite output folders. No screenshot is staged.

## Changed files and code review

| Files | Responsibility |
|---|---|
| `src/history.js` (new), `src/activity.js`, `src/useActivity.js` | Bounded chain reads, canonical event verification, merge, cache and account lifecycle. |
| `src/v3/Dashboard.jsx`, `src/v3/wallet.css` | Shared coverage, refresh, partial history, reminders and service labels. |
| `src/App.jsx`, `src/paymentDraft.js` (new), `src/v3/AccessGate.jsx` | Account activation, expiry, restricted unlock, validation and draft disposal. |
| `src/passkey.js`, `src/v3/Welcome.jsx`, `src/format.js` | Unique display names and safe context-specific failure text. |
| `src/chain.js`, `src/payment.js`, `src/v3/PaymentFlow.jsx`, `src/v3/PaymentView.jsx` | Pair metadata and read failures, preflight estimates, exact checks, approval disclosure, quote and review state. |
| `src/v3/ReceiveView.jsx`, `src/v3/receive.css` | Discoverable optional request action, unchanged QR encoder. |
| `tests/stabilization.test.mjs`, `tests/ledger.mjs`, `tests/browser/history.test.mjs` (new) | Identity, limits, sparse and offsetting transfers, forks, raw receipts, fee and permission reads, cross-context reconciliation. |
| `tests/activity.test.mjs`, `tests/core.test.mjs`, `tests/payment.test.mjs` | Existing fixtures adapted to chain identity, receipt proofs, role failure semantics and independent permissions. |
| `tests/browser/access.test.mjs`, `account.test.mjs`, `journeys.test.mjs`, `payment-mocks.mjs`, `payment.test.mjs` | Native labels and synthetic prompt, funding, fee and restoration journeys. |
| `tests/browser/coverage.test.mjs`, `receive-visual.test.mjs`, `receive.test.mjs`, `wallet.test.mjs` | Seven additional layout states, scoped comparison, QR changes and realistic read responses. |
| `PROJECT_CONTEXT.md`, `MANUAL_TESTING.md`, `tests/README.md`, `PHASE_7_1_REPORT.md` (new report) | Updated architecture, targeted retest, harness and evidence. |

The history reader is separate from React. Intent validation is separate from authorization. Fee estimation and submission use the same swap arguments. Shared funding checks distinguish unknown data and denials. Layout code consumes those results. Remaining debt includes two readers with distinct notification semantics, a sizeable payment controller, limited cache history and a legacy decimal-cleaning helper outside the active flow.

## Acceptance register

| Check | Status | Basis and limits |
|---|---|---|
| Eight findings investigated | PASS | Issue table, contract reads and reproduced cases. |
| Established root causes documented | PASS | Exact Edge lifecycle and original RPC responses remain unknown. |
| Distinguishable requested names | PASS | Two native creation requests observed in one virtual profile. |
| Existing passkeys and wallet compatibility | PASS | Derivation and user handles unchanged. PRF reopen, discovery and switching exercised in Chrome. |
| Incoming history in supported coverage | PASS | Three historical events on Testnet and controlled replay. |
| Outgoing history in supported coverage | PASS | Same event indexes on the opposite side. |
| Fresh contexts discover transactions | PASS | Separate empty profiles and isolated cache loss. |
| Live incoming detection | PASS | Real reader with synthetic chain progression and delayed receipts. |
| Dashboard and Activity consistency | PASS | Same store and checked row contents. |
| No duplicate records in tested flows | PASS | Repeated refresh, hash reconciliation and multiple event indexes. |
| No stale switched-account updates | PASS | Delayed log and balance requests exercised. |
| Failed lookup distinct from empty | PASS | Retry and retained rows without persistent storage. |
| Discoverable amount entry | PASS | Keyboard action, expanded state, mobile target and screenshots. |
| QR decoding | PASS | Independent decoder across themes, changes, clearing and switching. |
| Payment link amount and recipient | PASS | Paste, direct opening, invalid inputs and explicit send checks. |
| Clear passkey text | PASS | Abort, timeout mapping, missing, ambiguous and unsupported paths. |
| Insufficient CTK | PASS | Zero, missing, insufficient and exact integer boundary tests. |
| Fee feedback | PASS | Zero MON, low positive balance, refreshed estimate. |
| Quote source and validity | PASS | Public pair read and simulated age, failure, rate change and stale response tests. |
| Agora diagnosis | PASS | Public role, pair, allowance and token observations. |
| No unsupported authorization | PASS | Ineligible and uncertain permissions fail closed in tested flows. |
| Safe expired review restoration | PASS | Same-tab original account, both methods, background and cancellation cases. |
| Fresh validation after unlocking | PASS | Changed balance, quote, permission and network cases. |
| Authentication alone cannot submit | PASS | Empty write lists through restricted unlock and review. |
| Spending limit | PASS | Exact meter boundaries and passkey challenge at 99 over 98. |
| Uncertain payment protections | PASS | Missing event, no hash, lock and reload checks. |
| Prior regression suite | PASS | Existing test files and strict visual comparisons passed. |
| New regression coverage | PASS | Six unit and ten browser cases plus extended assertions. |
| Production build | PASS | Vite 8.3.4 generated the same asset sizes on both final builds. |
| Visual comparisons | PASS | All 92 calibrated cases, raw differences retained. |
| Responsive and accessibility gates | PASS | 1,872 cases and 3,808 text samples in Chrome. |
| Unexplained application console errors | PASS | No unexpected page errors or monitored console failures in isolated runs. |
| Dependency scope | PASS | Package manifest and lockfile unchanged. |
| No production fixtures | PASS | Test-only ledger and aliases, production bundle checked. |
| No secret exposure found | PASS | Public read methods only. Reviewed diff and synthetic artifacts. |
| Documentation | PASS | Context, test notes, report and focused checklist. |
| Git review | PASS | Branch, diff, staged state and new files inspected. |
| No commit, push, merge or deployment | PASS | Same HEAD, no staged changes or deployment operations. |
| Real CTK settlement | BLOCKED | Test accounts have neither the role nor CTK. No live transaction was authorized. |
| Complete account history | BLOCKED | Bounded client retrieval and provider state retention. |
| Original Windows Hello and Edge behavior | NOT VERIFIED | Requires the user's device, original credential and browser lifecycle. |
| Physical mobile accessibility and scan | NOT VERIFIED | Emulated layouts and decoded rendered pixels only. |
| Newly submitted live payment | NOT VERIFIED | Explicitly out of scope. Existing historical receipts were read. |

## Review decision

Git review found 30 modified files and six new files, all unstaged. Both diff whitespace checks passed. New files were also checked directly. The evidence archive is `test-results/Landfall-V3-Phase-7.1.zip`. No package, contract, network, environment, reference or media files changed.

**READY AFTER SPECIFIED MANUAL CHECKS** for a frontend Testnet branch. Repeat the six focused checks in [MANUAL_TESTING.md](MANUAL_TESTING.md). Prioritize existing passkey identity, same-day labels, cross-profile history, a physical dismissal, amount sharing, combined CTK feedback and background expiry on Edge. An incorrect identity, missing in-range event, accidental write or unexplained loss of an ordinary same-tab draft should block merging.

Production financial readiness remains separate. Complete indexing, real settlement authorization, hardware verification and production security review remain outside this branch. No reproducible blocking frontend defect remained in the tested scenarios. Resolve any failed device checks before starting Phase 8. The safest later order is pure unit and draft models, RPC and receipt boundaries, authentication and session state, hooks, then view props and components. Repeat payment and identity tests at each boundary. No migration was started.

Suggested commit message · `fix(wallet): reconcile AUSD history and harden CTK and passkey review flows`
