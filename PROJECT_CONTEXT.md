# Landfall project context

Landfall is a browser wallet for sending and receiving test AUSD on Monad Testnet. A passkey opens a locally derived account. A payer can send AUSD directly or use an eligible account and the configured Agora pair to pay with CTK. This branch is a Testnet demonstration. Do not use it for real funds.

## Running the project

Use Node 24, npm and a desktop Google Chrome installation. Run from the checkout root.

```sh
npm ci
npm run dev
npm test
npm run build
node --test --test-concurrency=2 tests/browser/*.test.mjs
```

Use the localhost URL printed by Vite. Physical phones need an existing secure origin with the same relying party as their passkeys. The development server includes the existing local drip handler. A configured funder can automatically sponsor an account with zero MON. For completely isolated verification use the test commands. Do not run funding scripts during QA.

`npm run test:browser` combines the build and browser suite with Node's default concurrency. The explicit command above bounds Chrome processes on smaller machines. `npm run preview` serves the build. There is no configured standalone linter or formatter.

## Code map

| Area | Implementation |
| --- | --- |
| Entry | `index.html`, `src/main.jsx` and React 18 StrictMode. Vite 8 builds JavaScript and JSX. |
| State | `src/App.jsx` holds the access gate, session and a keyed Wallet subtree. Each new login gets a fresh subtree. Components use React state and refs, with effects for requests, cleanup, focus and timers. Navigation uses component state rather than client routes. |
| Access | `src/v3/Welcome.jsx`, `BoatMedia.jsx`, `AccessGate.jsx`, `AccessPanel.jsx`, `Security.jsx`, `src/passkey.js` and `src/derive.js`. |
| Wallet | `src/v3/WalletShell.jsx`, `Dashboard.jsx`, `src/useActivity.js`, `src/history.js`, `src/activity.js` and `src/format.js`. Dashboard and Activity share one reader and list. |
| Payments | `src/payment.js`, `src/paymentDraft.js`, `src/paymentNotice.js`, `src/v3/PaymentFlow.jsx`, `PaymentView.jsx` and `payment.css`. |
| Receive | `src/v3/ReceiveFlow.jsx`, `ReceiveView.jsx`, `src/incoming.js` and `receive.css`. |
| Chain | viem public and account clients in `src/chain.js`. Network and addresses live in `src/config.js`, ABIs in `src/abi.js`. The existing optional gas service is `api/drip.js`. The Vite dev middleware is in `vite.config.js`. |
| Design | `src/v3/theme.css`, screen styles, `primitives.jsx`, `WalletIcon.jsx` and local `assets/`. `public/` serves static resources. The legacy `src/styles.css` is retained outside the build. |
| Validation | Node test runner, Playwright Core, Vite in-memory fixtures, virtual WebAuthn, jsQR and PNG comparisons under `tests/`. Generated evidence goes in ignored `test-results/`. |

## Identity and session model

Mera handles native WebAuthn creation and assertion with the PRF extension. The hostname is the relying party ID. The app derives an EVM account from PRF output using the existing Scure BIP-39/BIP-32 path and Mera signing session. Key material stays local. The UI never offers key export. Initialization checks account identity for restricted reauthentication. A credential hint is saved only after initialization. A cancelled or stale response is discarded.

The default allowance is 100 AUSD for 15 minutes. The meter uses exact token units. The app checks the spending limit and deadline before submission. A larger payment requires same-account authentication. Locking, expiry, navigation away and sign-out end this tab’s local session. Switching uses the native picker or new account creation. Ending a session does not revoke token approvals. This allowance is scoped to the local session, with no shared spending ledger across browsers or devices.

New registrations request the same name and display name with a random eight-digit hexadecimal suffix. The suffix is independent of the WebAuthn user handle and key material. Existing credentials keep their platform names. The platform decides what to show. Check the account address before paying. A generic prompt denial is ambiguous and can be retried.

An unsigned review can survive ordinary expiry in the same tab for up to 30 minutes from review. It holds only the owner, network, token, recipient, original amount text, method, privacy flag and deadline. A quote timeout preserves intent. Deliberate editing, cancellation, manual lock, switching, sign-out, reload or starting submission discard it. On unlock the original account and network must match. Fresh balances, precision and address checks precede a new review. CTK requires a fresh quote and permissions. Unlock never pays. A discarded or reloaded page cannot recover this memory.

Local storage holds a credential hint, theme choice and scoped Activity. A separate tab-scoped reminder stores only an unconfirmed hash or unknown marker per address. A verified outgoing event for that hash can reconcile the reminder. An unknown submission needs manual investigation. Storage restrictions can prevent persistence.

Recovery requires the original working passkey on a compatible provider for the same site. There is no independent reset, backup confirmation, alternate recovery service or guaranteed account list. A new passkey creates a different account.

## Money and network behavior

- Account creation first initializes the local wallet. Network metadata and balances then load separately. A returning user can retry failed reads without registering again. Optional test funding uses the deployed faucet. UI confirmation uses actual receipt amounts.
- Visible wallets refresh balances about two seconds after each completed poll. A failed refresh labels the previous value. Approval of a payment performs another balance check. A zero MON balance can trigger the existing gas top-up request.
- The supported pay request is an HTTP(S) URL with one `to` address and an optional `amount` using up to six decimal places. A raw address is accepted in Send. A link prepopulates fields and never signs. The landing gate removes the request from the displayed URL. The qrcode encoder builds a fresh SVG matrix with four quiet modules around it. Copy and optional native sharing use the same link.
- The active payment flow uses `paymentUnits` and BigInt. Never parse payer inputs with the legacy cleaning helpers. Reject invalid addresses, self-transfers, zero, negatives, decimal commas, excess precision and uint256 overflow. Review always precedes signing.
- AUSD uses ERC-20 transfer. CTK requires the configured pair, AUSD with six decimals and CTK with eighteen, an unpaused route, the payer’s Agora APPROVED_SWAPPER role, token funds and MON. An ERC-20 allowance shortfall requires a separate approval. Failed permission reads block the route. A price comes from getAmountsOut using native integer scales, up to six refinements and exact recipient output. UI limits are 60 seconds of freshness and a 20-second timeout. The displayed rate is rounded. A quote grants no permission.
- The app estimates the next possible approval or swap with the actual payer and compares gas times gas price against MON. It checks balances, network, permissions and exact output before authorization, again after a required passkey and after approval. An approval can persist even if the subsequent swap fails. Gas prices and liquidity can change. Only original successful receipts and matching AUSD delivery establish settlement.
- A known revert can return to review. Ambiguous writes stay unresolved. Status checks read receipts without sending again. Outgoing settlement requires the original successful receipt and matching AUSD events. A direct payment also checks the original sender and exact amount. Swap output is read from the receipt. Approval and transfer are separate operations.
- Receive tracks new blocks during the current visit. Chain, AUSD contract, recipient, sender exclusions, receipt, transaction hash, log index, block hash and canonical block are checked. A balance change alone never shows Payment received. A visit has no background push service.

## Activity coverage

Opening an account starts a read independently of the balance and Receive. Activity, balance changes, settlement and manual refresh can resync. The reader checks chain identity and the finalized head, queries both indexed AUSD Transfer directions, and validates the exact event in a successful receipt and canonical block. A historical balance is only a search hint. Hash and log index identify an event inside a network, token and wallet scope. Chain timestamps order results. Local direct receipts merge with one matching event. CTK-funded sends remain distinct local receipts because the payer did not send AUSD directly. Legacy balance observations stay unverified.

The first window spans at most 100 blocks. Subsequent updates use up to 12 overlapping blocks. The reader subdivides intervals within the previous 1,048,576 blocks using historical balance reads. Each pass allows six windows and 48 subdivisions. Continue search resumes pending intervals. Search older blocks walks contiguous pages and can find offsetting transfers. Save the newest 30 items and the completed height per chain, AUSD contract and account. The default deployment can import older address-only entries. Session memory works without storage. On failure keep available records and offer retry. No historical work is scheduled periodically.

Coverage is partial. Equal endpoint balances can hide transfers, pruned state can stop a search, and a public endpoint may lag or limit results. A complete ledger would require an approved archive or indexed feed with canonical event cursors, reorg repair and settlement attribution. For future typing, separate chain units from display strings, model unknown permission and receipt states explicitly, then type reader results, unsigned intents, hooks and view props. Keep external data validation at runtime.

## Configuration names

Client build variables are public. Use `VITE_MONAD_RPC_URL`, `VITE_AUSD_ADDRESS`, `VITE_AUSD_FAUCET`, `VITE_AGORA_PAIR`, `VITE_SESSION_MINUTES` and `VITE_SESSION_LIMIT_USD` only for their existing roles. Server and utility scripts reference `MONAD_RPC_URL`, `FUNDER_PRIVATE_KEY`, `DRIP_MON`, `DRIP_PER_IP_PER_HOUR`, `DRIP_PER_MINUTE`, `MON_AMOUNT`, `AUSD_FAUCET`, `AUSD_ADDRESS` and `AGORA_PAIR`. Never expose funder material through Vite, logs, fixtures or documentation.

## Design and handoff

The approved source is `design-reference/Landfall-V3-Unified.html` and 92 supplied PNGs. Preserve the reference inventory in `tests/reference.sha256`. Use LedgerInter in the wallet and Inter for the landing, the existing deep emerald palette, light and dark tokens and container breakpoints. Preserve the cinematic loops, poster fallbacks, reduced-motion behavior and manual pause.

Phases 1 through 6 established the design system, cinematic landing, dashboard and Activity, payments, Receive and links, then security and account access. See [Phase 7](PHASE_7_REPORT.md), [Phase 7.1 stabilization](PHASE_7_1_REPORT.md) and [manual checks](MANUAL_TESTING.md).

Next decisions belong to the owner. Review this branch, run real-device and separately authorized Testnet checks, then consider a dedicated TypeScript migration covering unit types, receipts, state transitions and fixture boundaries. Long-term work includes independent security review, reliable transaction reconciliation and a separate decision on production infrastructure. Mainnet needs its own readiness and risk review.

Future contributors should preserve unrelated work, keep tests isolated, and leave reference hashes and comparison strictness intact. Never use real credentials or transactions for automated checks. Do not change wallet derivation, chain configuration, signing, deployment or contract behavior as part of UI work. Obtain explicit scope for migration, commits, remote actions or deployment.
