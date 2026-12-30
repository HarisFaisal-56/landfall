# Landfall V3 manual review

Use isolated test accounts only. No one needs your credential information. Keep screenshots and bug reports free of account identifiers, QR payloads and device prompts. Never share passkey material. Mark the browser version, OS, viewport, result and time of each check privately.

## Focused Phase 7.1 retest

Use the same secure site and the revised build with sponsorship disabled for read-only checks. Use dedicated Testnet accounts. No new transfer is needed for these checks.

1. [ ] In Windows Hello, create two test credentials close together. Compare visible labels in Chrome and Edge. Reopen an older credential and verify its original address privately.
2. [ ] Open the previous sender and receiver in separate browser profiles without opening Receive. Compare Recent and Activity against the original three receipts. Use Continue search if offered. Check direction, time, explorer link and one row per event. After the search horizon moves past those blocks, use a recent known receipt instead. Toggle offline, retry and switch accounts. Keep real storage intact.
3. [ ] On a phone, open Receive, tap Request a specific amount, edit and clear it. Scan the QR in both themes, compare the copied link and cancel before payment. Check the input above the keyboard.
4. [ ] With a dedicated test account, review an over-limit payment and dismiss Windows Hello before granting access. Check the language, unchanged details and absence of a new transaction. Avoid completing the prompt.
5. [ ] On the original ineligible wallet, select CTK for 5 AUSD. Verify the actual CTK shortfall and role message together, plus a fee warning if MON is missing. Confirm review is blocked. Switch explicitly to AUSD and verify both fields.
6. [ ] In Edge, leave an unsigned 5 AUSD review in a background tab through normal expiry. Return before 30 minutes from review. Retry after cancelling or choosing a different passkey. Only the original account may resume. Check fresh funds and review, then cancel. Repeat with CTK only if separately eligible. Manual lock and reload should discard intent.

Any actual CTK settlement requires a separate authorized test with Agora access, CTK, MON and liquidity. Verify the approval if needed and the original swap receipt with the exact AUSD recipient and amount. Never retry an uncertain payment solely because the history list is incomplete.

## Preparation

- [ ] **Laptop** Run `npm ci`, `npm test`, `npm run build`, then `node --test --test-concurrency=2 tests/browser/*.test.mjs`. Expect a successful build, no skipped tests and no real payments. The browser tests create isolated temporary profiles.
- [ ] **Local review** Run `npm run dev` and open the localhost URL. Check that the network label says Monad Testnet. Use an unfunded development setup without a configured sponsor if avoiding automatic gas requests. With live configuration, opening a zero-MON wallet can request a sponsored top-up.
- [ ] **Phone review** Use an already authorized HTTPS test installation of this exact revision. A phone visiting a laptop’s LAN address over HTTP cannot establish the required passkey context. Passkeys registered on localhost may not be available on another hostname. Record the phone checks as blocked if no matching secure site is available.
- [ ] Repeat the device checks in Windows Chrome and Edge, Android Chrome and iPhone Safari. Try both themes, a narrow portrait screen, landscape and enlarged text. Keep each device’s result separate.

## Without authorizing a payment

1. [ ] Open the landing page with motion allowed. Expect one muted inline boat video, correct composition, working keyboard-accessible pause and resume, and smooth loops. Background the browser and return. A manually paused video should stay paused. Enable reduced motion and reload. Expect the poster with working actions. Simulate a slow connection and blocked media. Expect a readable poster or fallback and reachable actions.
2. [ ] **Physical passkey** Select Create account once. Cancel the system prompt. Expect retry or guidance with no open account. Create a dedicated test credential and complete native verification. Some devices prompt twice. Expect Account created only after initialization. Continue and skip optional funding. Check the address privately.
3. [ ] Hide and show amounts, switch theme, visit Activity, try all filters and return. Expect hidden values to stay concealed and the theme to persist. For a new empty wallet, expect no invented transfers. A recorded transfer links to the correct explorer transaction. Confirm that Back to Overview returns to the same account.
4. [ ] **Physical passkey** Open Account security by selecting the fingerprint-free session panel. Cancel sign-out, then confirm it. Expect the landing page, no wallet details, no deleted passkey and no claim of revoked token approvals. Sign in with the original passkey. Confirm the exact address matches step 2.
5. [ ] **Physical passkey** Select End session, unlock, then open Account recovery. Verify the loss warning. Select the original passkey and confirm the same account. If a second test passkey is available, verify it is rejected during same-account recovery. Never delete a credential to simulate loss.
6. [ ] **Two test accounts** Use Switch or add account to open B. Check the address, balances, history, allowance, QR and copied link. Return to A. Expect each account’s own data only. Switch with a slow connection and cancel an in-progress prompt. Older responses must never reopen the previous account.
7. [ ] **Camera and two devices** On Receive, copy the address and link. Scan in each theme using an independent camera. Expect the active site and address. Add 12.50, change it to 0.000001 and clear it. Each scan and copy must reflect the latest request. Try 12,50 and zero. Expect no actionable QR or copy-link button. Deny clipboard permission and check manual selection.
8. [ ] Share a valid request from A to signed-out B. Verify the amount and shortened recipient before signing in. After opening B, verify the exact recipient on review. Paste the same link into Send. Expect no automatic signature or payment. Stop before the final payment action.
9. [ ] Try an invalid address, your own address, 0, -1, 12,50, 1e3, seven decimal places and an amount above your balance. None should reach authorization. Try the smallest supported unit with sufficient funds. Open review, expand both addresses and go back. Expect unchanged fields. Change theme mid-entry and rotate with the keyboard open.
10. [ ] **Real device session** With an eligible test balance, leave an unsigned review open through the configured expiry. Expect a locked session. Use the original passkey. Inspect the fields and fresh CTK quote where applicable. A new explicit review must precede payment. Do not submit during this check.
11. [ ] Go offline during opening or quote retrieval, then reconnect. Expect understandable retry text and no fabricated zero or success. Refresh at review. Expect sign-in and no automatic replay. Use browser Back and Forward. These follow document history, while in-app arrows return between wallet views.
12. [ ] Use Tab, Shift+Tab, Enter and Space, then repeat with a screen reader. Check headings, focus, address labels, switch state, meter, errors, progress and receipt links. At actual 200% browser zoom check reflow, visible buttons and long addresses. Verify Safari safe areas, Android keyboard resizing and tap targets manually.

## Separate optional Monad Testnet checks

These checks require explicit owner authorization and dedicated Testnet assets. Do not perform them on mainnet. Stop if the chain, amount, fee or recipient is unexpected. An uncertain submission must be investigated by its hash and Activity before any repeat attempt.

1. [ ] **Testnet assets** Verify the source has sufficient test MON for network fees and test AUSD. If separately approved, try the optional test faucet. Expect a receipt-backed amount or an honest cooldown or network message. Never rely on a promised payout.
2. [ ] **Two wallets** Leave A’s Receive screen open and online before sending. Use B to open A’s request for a small approved test amount. Confirm the complete recipient and network. Authorize once. Expect Pending until the original receipt succeeds, then a settled receipt on B and a single incoming confirmation on A. Compare amounts, hashes, balances, Activity directions and timestamps against the explorer.
3. [ ] **CTK eligibility required** On an approved Testnet account, check CTK balance and quote, allow a quote to age and verify it refreshes. If separately authorized, accept the reviewed CTK cost and confirm once. A token approval may precede the swap. Verify actual AUSD delivery in the original swap receipt. Record this as blocked if the account lacks approval, liquidity or funds.
4. [ ] **Physical biometrics and allowance** Check the remaining allowance after a confirmed payment. With an eligible balance and explicit permission, review a payment over the remainder. Expect the original account’s passkey before signing. Cancel first and verify no payment. Avoid unnecessary transfers.
5. [ ] If a receipt is delayed, use Check status and the explorer. A pending or mismatched receipt must never show success. After a reload or lock, verify the reminder before another payment. Never intentionally interrupt a live broadcast to generate a test case. Use the offline suite for forced failures.

Record unresolved discrepancies with the screen, preconditions and expected versus observed behavior. Pause merge approval for any incorrect recipient, account leakage, missing authentication or duplicate submission.
