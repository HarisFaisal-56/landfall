# Phase 7 · Landfall V3 Unified

## Decision

**READY AFTER SPECIFIED MANUAL CHECKS** for UI branch integration. No unresolved P0 or P1 finding in the isolated checks. Hold merge for the physical authentication, device, accessibility and owner-authorized Testnet checks in [MANUAL_TESTING.md](MANUAL_TESTING.md). There is no production funds, backend or mainnet approval.

## Checkpoint and scope

The initial checkout was clean on `redesign/landfall-v3`, tracking its matching remote at `99c419f`. The head contained Phase 6 over `3727d0c` for Phases 1–5. The committed redesign compared with local main spanned 164 files, 6,943 insertions and 1,175 deletions. No repository-specific AGENTS.md was found. The audit covered the Vite entry, V3 components and assets, auth and signing lifecycle, Activity and incoming reconciliation, payment and quote code, design HTML, tests, previous archives and verification records.

Node 24.19.0, npm 11.17.0 and the installed Chrome ran the original 25 unit and 110 browser tests successfully. The initial Vite 8.3.4 build succeeded without a build warning. No separate lint or formatting task is configured. Reference integrity covers 98 files, including all 92 PNGs. The baseline legacy decimal-comma characterization remains valid for its old helper. Both active money fields use strict validation.

## Significant findings

| Priority | Flow and root cause | Change | Evidence |
| --- | --- | --- | --- |
| P0 | A lost response before the hash was available could return a submitted payment to an ordinary retry state. Reload discarded knowledge of the attempt. | Mark the submission boundary in this tab. Keep uncertain results pending, use read-only status checks and require acknowledgement of an earlier unresolved attempt before another review. | Lost response, missing event, double click, reload and lock journey tests. The reminder cannot reconcile across devices. |
| P1 | A successful direct receipt previously used the requested amount without checking a matching Transfer. A missing receipt hash or an unknown status could be misclassified. | Verify receipt identity and known status. Require sender, token, recipient and exact units for direct AUSD. Require requested minimum AUSD from swap logs. Check approval and faucet receipt identity. | Missing hash, replacement, ambiguous status, unrelated logs, revert and delayed success tests. |
| P1 | A CTK estimate could remain labeled live until submission. A balance refresh failure on Send was hidden. | Expire the displayed quote after 60 seconds, bound quote waiting to 20 seconds, refresh for review, block stale balance review and keep the existing on-chain quote and session checks. | Changed rate, slow quote, timing, expiry, CTK over-limit and failed refresh cases. |
| P1 | A document restored from history could retain signing state or a pending login. | End the local session on pagehide, invalidate a pending ceremony and discard late responses. | Deferred sign-in and payment authentication, manual pagehide event, reload, Back and Forward. Real browser cache restoration remains device-dependent. |
| P1 | Links could carry incompatible asset or network selectors. | Reject conflicting request metadata and URL credentials. Explain unsupported links and clear them from the displayed URL. | Signed-out link, invalid and duplicate parameters, original URL round trip and no automatic write. |
| P2 | Raw provider messages or stale floating errors could leak technical details. | Use consumer-safe fallbacks, place wallet errors in the V3 status area and distinguish confirmed reverts from slow confirmation. | Unknown error and failure tests, 16 and 17 comparisons. |
| P2 | AUSD labels split at narrow widths with long balances. Long records broke inside digits. Some inline targets and focus transitions were hard to use. | Keep labels together, scale large balances, prefer decimal line breaks, extend hit areas, respect safe areas and focus the dashboard main region on navigation. | 320px and tablet before/after inspections, stress tests, keyboard, zoom-equivalent and layout matrix. |
| P2 | Unused earlier styles and fonts shipped. Hidden tabs polled balances. CTK record creation re-read an already verified receipt. | Stop importing the old theme and Hanken resources, pause hidden balance polling, clean timers and reuse verified send amounts. | Production asset audit, suspended clock test, confirmed CTK history. |
| P3 | Storage denial lost the selected theme on navigation. Split text nodes changed the mobile loading label by 59 light and 63 dark pixels. | Retain an in-memory theme fallback and render the quote sentence as a single text run. | Storage denial journey, zero-pixel rendered comparisons for 15. |

No deployment, contract, token, network, derivation, financial formula, signing method, session lifetime, allowance limit, passkey provider, dependency or approved asset change. Optional approval and fee effects remain separate from whether AUSD was delivered.

## Screen and component inventory

**Verified locally** means the state was exercised with either the production build and isolated browser services or the controlled component and wallet fixtures. Screens 00–22 have independent reference layouts. Additional states use the same components and are checked for consistency. External and unsupported portions are identified separately.

| Screens or components | States checked locally | Boundary |
| --- | --- | --- |
| 00 Welcome, Brand, BoatMedia, Clip and Poster | Desktop and phone, default and returning actions, payment request, very long amount, malformed request, missing browser support, muted inline playback, one source, loops, pause, visibility, resizing, reduced motion and fallback | Physical device media policy outstanding |
| AccessGate, AccessPanel, AccessShell and AccountAddress | Creating, authenticating, cancellation, timed-out or missing credential guidance, failure, retry, interrupted initialization, alternate passkey, copy failure and return | Virtual PRF and fixtures. Native prompts belong to the OS |
| 01–02, 14, 20 and 22 | Created, opening, first payment, zero balance, optional test funding, skipped funding, disabled funding, confirmed receipt amount and connection retry | Real gas sponsor, funds and shared cooldown external |
| 03 Dashboard, Funds, Funding, Session and Navigation | Positive, large, zero, pending, concealed, unavailable and stale balance, copy, session meter, theming, Activity, Send and Receive | CTK balance appears in CTK mode |
| 04 Records, Transfer and ActivityBar | Recent, full, All, Received, Sent, empty, no matches, loading, storage or RPC failure, retry, 30 entries, timestamp, unverified legacy rows and receipt links | Details use the explorer. A persistent journal of failed or pending transactions is unsupported |
| 05–08, 15, 19, 21 Entry and Review | Address, self-transfer, pasted link, invalid and exact amounts, insufficient funds, CTK availability and eligibility, pending quote, timeout, changed or expired rate, review, edit, full authentication, cancellation, exhausted limit, expired review and fresh confirmation | CTK requires Testnet approval and liquidity |
| 09–10, 16–17 Ticket | Sending, no hash, check status, uncertain write, known revert, retry through review, successful receipt, explorer and balance or Activity refresh | No durable global transaction watcher |
| 11–12 PayCode, ShareDetails and ReceiveFlow | Optional amount, QR redraw and removal, sharing options, copy success and failure, delayed or invalid receipts, retry, verified incoming payment, expanded sender and overview | OS share sheet and external camera outstanding |
| 13, 18 and Security | Lock, unlock, cancelled sign-in, account information, expiry, partial and exhausted session, end session, original-passkey recovery, wrong account, switching, create another account entry, sign-out confirmation, cancellation, closure and closure-error handling | No lost-passkey recovery or on-chain revocation |
| V3Surface, buttons, icons, labels, addresses, alerts and toasts | Both themes, responsive styles, keyboard focus, accessible names, status copy, reduced motion and expanded details | Sign-out and security use full-page panels. No custom authentication modal or bottom navigation is required |

No known broken or unreachable required reference screen remains. Conditions such as a genuine revert or an unavailable credential must be triggered with the appropriate test setup. Authentication success transitions directly to the initialized account.

## Journey results

| Journey | Evidence and result |
| --- | --- |
| A · New user | Passed creation, funding skip, dashboard, Receive, copy, security and sign-out. Virtual PRF creation also ran against the production build. |
| B · Returning user | Passed existing credential, balance, history, explorer destination and return. External explorer availability was not tested. |
| C · Send AUSD | Passed validation, normal and over-limit confirmation, pending, receipt, exact allowance debit and Activity. |
| D · Pay with CTK | Passed balance and eligibility, exact quote, approval guard, reauthentication, swap, delivery logs and receipt. |
| E · Receive | Passed dynamic QR, amount, copy, delayed incoming verification, balance and Activity. |
| F · Payment link | Passed both signed-out opening and pasting. No submission occurred before explicit confirmation. |
| G · Session expiry | Passed direct and CTK unsigned review expiry, original account check, quote refresh, fresh review and explicit payment. |
| H · Switch | Passed A to B to A, separate balances and QR, stale response rejection, Activity isolation and fresh allowance. |
| I · Recovery | Passed guidance and original-passkey identity checks. Loss of the original credential cannot be remedied by Landfall. |
| J · Failure | Passed connection, clipboard, passkey, quote, eligibility, payment rejection, unavailable receipt and safe retry cases. |
| K · Navigation | Passed repeated entry, reload, Back, Forward, pagehide and prevention of automatic replay. The app does not maintain a browser history entry per in-app screen. |

These are local journeys. All blockchain outcomes above used controlled fixtures or intercepted responses. No live transaction was signed, submitted or funded.

## Visual verification

Production CSS and isolated fixture values were used at 1440 × 900 and 390 × 844, DPR 1, in light and dark. The landing uses real poster assets for static comparisons and separate playback tests. An automated exact comparison checks the same Chrome process against rendered approved HTML. The separate PNG metric counts pixels with any changed RGB channel and those with a maximum channel difference above 32. The latter quantifies platform variability and does not permit differences from the calibrated HTML.

- 92 approved variations compared. 80 raw HTML matches had zero changed pixels. All 92 had zero changed pixels after same-content calibration. None of the external PNGs were byte-for-byte visual matches. Raw PNG differences totalled 4,672,220 pixels across the 92 views, with 1,188,366 above 32. The minimum and maximum raw counts were 7,053 and 883,947 per image. Approved HTML rendered here also differs from the supplied PNGs, especially in poster decoding or scaling, type rasterization and text wrapping. The landing alone accounts for 2,221,462 changed pixels, despite exactly matching the local HTML.
- These are the 12 raw HTML differences. Only the in-memory reference content was aligned for the second comparison. No masks, altered thresholds or on-disk reference updates were used.

| Reference and cause | Desktop light | Desktop dark | Mobile light | Mobile dark |
| --- | ---: | ---: | ---: | ---: |
| 02 · The shared faucet lacks a guaranteed demonstration payout | 3,368 | 3,416 | 5,052 | 5,177 |
| 11 · Real generated QR and functional sharing options | 42,308 | 42,342 | 23,876 | 23,905 |
| 16 · A confirmed revert is distinguished from a generic network rejection | 64,884 | 52,634 | 2,941 | 2,994 |

- The prior Phase 3–6 ZIP archives provided 116 images. All 116 matched the new captures with zero changed RGB pixels. The additional unreferenced views received layout and visual consistency checks. The assembled archive contains 216 full-resolution PNGs, comprising 92 numbered views, 44 additional account states and 80 supplementary checks. The contact sheets were inspected along with individual high-risk layouts.
- Open `test-results/phase-7/review/index.html` or extract `test-results/Landfall-V3-Phase-7.zip`. Numbered captures use `screens/{desktop|mobile}-{light|dark}-{00…22}.png`. Other states have named suffixes. Supplementary views are in `extra/`. See `visual.csv`, `previous.csv`, `coverage.json` and the verification logs for measured results. The raw phase captures and diffs remain under ignored `test-results/`.

## Responsive and accessibility review

The new matrix covers 45 cases × 18 viewports × 2 themes = 1,620 checks, alongside the existing suites. Portrait and desktop widths are 320, 360, 375, 390, 393, 412, 430, 768, 820, 1024, 1280, 1366, 1440, 1536 and 1920. Extra layouts include 667 × 375 and 844 × 390 landscape plus 720 × 450 to emulate the CSS area of a 1440 × 900 display at 200% zoom. A separate 390 × 370 resize exercises a focused decimal field and confirmation button. Physical keyboard overlays and actual browser zoom remain manual.

All matrix probes passed for page width, selected component bounds, heading count, controls, labels, text clipping and currency wrapping. The mobile account-copy hit area intentionally extends into the gutter. The probe checks its physical bounds, excluding invisible hit extensions from text measurements. Some compact controls are below the preferred 44px size. Touch extensions improve address and option controls without shifting the approved layout.

The probe sampled 3,266 solid-background text nodes at the two reference sizes. Minimum measured contrast was 5.38 to 1. It checks 4.5 to 1 for normal text and 3 to 1 for qualifying large text. This excludes video, opacity effects, icons, disabled controls, reader-only content and native UI. Tests cover keyboard activation, focus styling, labelled fields, alert and status messaging, hidden balances and reduced motion. Physical screen reader, zoom, touch, high contrast and dynamic video readability checks remain open. This is not WCAG certification.

## Performance

| Measurement | Initial | Final |
| --- | ---: | ---: |
| Main JS, raw / gzip | 668.23 / 220.09 kB | 672.35 / 221.32 kB |
| CSS, raw / gzip | 62.85 / 15.51 kB | 42.45 / 9.12 kB |
| Main JS + CSS, gzip | 235.60 kB | 230.44 kB |
| Desktop FCP / LCP medians | 264 / 532 ms | 188 / 268 ms |
| Phone FCP / LCP medians | 184 / 200 ms | 144 / 192 ms |
| Maximum desktop / phone CLS | 0.000042 / 0 | 0.000042 / 0.000648 |
| First fixture wallet open | 205 ms | 75 ms |
| First QR view | 39 ms | 213 ms |
| Median QR / dashboard / Activity / theme frame | 17 / 17 / 17 / 17 ms | 17 / 17 / 17 / 17 ms |
| DOM nodes and listeners after 10 and 20 fixture cycles | 167 / 161 both times | 165 / 162 both times |
| Used heap after GC, cycles 10 → 20 | 9.71 → 9.77 MB | 9.59 → 9.60 MB |

Chrome PerformanceObserver recorded three local document navigations per device with motion enabled, routed dist assets and no bandwidth or CPU throttle. The sample ended after video playback passed 0.6 seconds. The before and after runs occurred at different machine loads. These are short lab observations, with no attribution of timing changes to a specific fix. Observed LCP and CLS were below 2.5 seconds and 0.1. Lighthouse, axe and standalone scoring tools were unavailable. No performance, accessibility or best-practices score is claimed.

The fixture probe measures time to an animation frame with expected UI present, including navigation and React work. It does not isolate encoder cost or real RPC latency. The first QR sample was slower in the final run. Repeated rendering took around one frame with stable DOM and listener counts. Investigate cold QR latency on slower phones before optimizing. The small post-GC heap difference cannot establish leak freedom. Removing old shell imports also excluded three unused font assets totalling 63.60 kB from dist. Both themes still use the approved fonts. The original desktop and phone loops remain 2,949.87 kB and 966.30 kB. Posters remain 509.38 kB and 210.70 kB. Visible balances retain the two-second polling cadence and hidden balance polls stop. Receive still monitors the open request.

## Final verification record

Commands were `npm test`, `npm run build` and `node --test --test-concurrency=2 tests/browser/*.test.mjs`. All browser test files in the configured script ran. The worker cap reduces competition for Chrome resources without changing assertions or timeouts. Node counts nested subtests, including individual visual views. Visual and geometry counts are evidence within the suite and must not be added to the test count.

| Run | Unit | Browser and integration | Total | Failed / skipped | Build |
| --- | ---: | ---: | ---: | ---: | --- |
| Initial | 25 | 110 | 135 | 0 / 0 | Passed |
| Final A | 28 | 141 | 169 | 0 / 0 | Passed |
| Final B | 28 | 141 | 169 | 0 / 0 | Passed |

There are 34 additional tests by the same counting method. Three unit tests cover request metadata, precision, safe errors, direct event identity and uncertain receipts. The browser increase includes 13 interaction journeys, a layout matrix and a visual suite containing 16 comparisons. The final browser runs took 168.7 and 446.6 seconds. Their production chunk hashes matched. The tests verified all reference hashes. A dist scan found no fixture hooks, test controls or demonstration request markers. Git checks cover staged and unstaged whitespace, new-file whitespace and the untouched reference tree.

Intermediate failures were investigated. The mobile label required a single text run. A new QR scenario exposed a missing concurrent chain ID stub, which caused a rejected request at the isolated browser boundary. Both reads are now deterministic in that harness. A matrix probe could run before React committed the next fixture under load. The render now uses flushSync in the test fixture and checks the share control actually opened. Geometry checks distinguish a deliberately expanded transparent hit zone from the text bounds. No approved comparison or existing test assertion was relaxed.

The first final run supplies the archived images. All 136 normal captures were identical across both complete runs. Of the 80 supplementary captures, the light 820 × 1180 poster differed in 27,400 RGB pixels, maximum channel difference 2, with zero over 32. This was a low-level rendering variation outside the approved reference dimensions. It did not affect the approved comparisons.

### Browser and media evidence

- Headless Chrome 159.0.8154.113 ran the full suite. A CDP virtual PRF authenticator exercised Mera and WebAuthn with ephemeral accounts. Test services intercepted RPC responses and simulated writes. The browser harness records page exceptions. New journey tests also reject console warnings and errors during those flows. No unexplained error remained in the final checks.
- Chrome and Edge 159.0.4402.78 passed a separate smoke check with a gated video response, a 390px touch viewport at DPR 2, poster selection, playback and pause. Desktop fixture checks covered theme, QR decoding, decimal review without payment and cancelling sign-out on both. Both browsers use Chromium. Playwright Firefox and WebKit engines were absent.
- Five consecutive loops on each device per complete run met the existing under-250 ms loop-boundary assertion. Maximum measured boundary intervals were 55 / 54 ms desktop / mobile in A and 57 / 45 ms in B. Total dropped frames per observation were 3 / 0 and 1 / 2. The checks also cover playback rejection, media error, reduced motion, source changes, pause and geometry.
- jsQR decoded real rendered SVG pixels for both themes at phone and desktop sizes. The new 320px A–B–A journey decoded the initial address, 1.01, 0.000001 and the cleared amount for each selected wallet. Invalid input removes the QR. The production WebAuthn test also decodes a 12.50 request. A live camera and external link handoff remain manual.

## Files changed

| Files | Purpose |
| --- | --- |
| `src/App.jsx`, `src/v3/AccessGate.jsx` | Gate notices, navigation lifetime, balance polling, refresh and message cleanup |
| `src/chain.js`, `src/activity.js`, `src/useActivity.js` | Receipt checks, sender filtering and avoiding a duplicate read |
| `src/format.js`, `src/payment.js`, new `src/paymentNotice.js` | Safe errors, unsupported request rejection and tab-local uncertain-payment reminder |
| `src/v3/PaymentFlow.jsx`, `src/v3/PaymentView.jsx` | Quote and pending lifetimes, guarded submission, receipt verification and V3 states |
| `src/v3/Dashboard.jsx`, `src/v3/WalletShell.jsx` | Balance and history formatting, focus and theme fallback |
| `src/main.jsx`, `src/v3/theme.css`, `src/v3/access.css`, `src/v3/payment.css`, `src/v3/receive.css`, `src/v3/wallet.css` | Common reset, obsolete imports, responsive layout, hit areas and safe areas |
| `tests/payment.test.mjs`, `tests/transfers.test.mjs` | Additional cases and realistic receipt identities in existing mocks |
| `tests/browser/payment-fixture.jsx`, `tests/browser/payment-mocks.mjs`, `tests/browser/payment-page.mjs` | Isolated screens, RPC lifecycle, realistic amounts and request URLs |
| New `tests/browser/coverage.test.mjs`, `tests/browser/final-visual.test.mjs`, `tests/browser/journeys.test.mjs` | Responsive, accessibility, visual and end-to-end coverage |
| `tests/README.md`, new `PROJECT_CONTEXT.md`, `MANUAL_TESTING.md`, `PHASE_7_REPORT.md` | Reproduction, project handoff, independent checks and this audit |

## Open boundaries and handoff

- **P2, UI and devices** Physical visual viewport behavior, native keyboard and biometrics, real assistive technology, camera and sharing need manual verification. The one slow first QR sample merits checking on a phone. Longer amounts may wrap at decimal boundaries. **P3** covers the low-level tablet poster variation and known platform PNG differences.
- **Authentication** Only the original working passkey can restore the wallet. Browser hints can be unavailable and synchronization is not guaranteed. Ending the tab session leaves any on-chain approvals intact. Browser emulation cannot prove physical authenticator behavior.
- **Architecture** The allowance and unconfirmed-payment reminder are local. A missing hash cannot prove whether a broadcast reached the network. The reminder can be acknowledged and cannot guarantee idempotency across tabs or devices. There is no automatic retry or durable reconciliation. Activity is bounded to recent logs and local records. Receive watches only during an open visit. Outside that view, a balance delta is not a receipt.
- **External Testnet** No real wallet, live transfers, approvals, faucets, gas sponsorship, explorer site or third-party liquidity was exercised. Use dedicated accounts and independent permission for live Testnet checks. A provider outage or unavailable CTK eligibility can block a manual scenario.
- **Future work** A production financial service needs independent security review, operational monitoring, durable reconciliation and an explicit decision on any backend. Mainnet needs separate network, contract, key custody, risk and deployment approval. None was implemented here.
- **Next phase** The isolated regression suite and documented component boundaries are suitable preparation for a separate TypeScript effort after review. No migration started. The working branch remains uncommitted. Suggested commit message is `fix(ui): harden Landfall V3 payment states and complete regression coverage`.
