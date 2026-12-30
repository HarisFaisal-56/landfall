import assert from "node:assert/strict";
import test from "node:test";
import { openBrowser, sizes } from "./browser.mjs";
import { paymentPage } from "./payment-page.mjs";
import { decodeQR } from "./decode-qr.mjs";

const first = "0x" + "1".repeat(40);
const other = "0x" + "9".repeat(40);
const recipient = "0x" + "2".repeat(40);

async function harness(t, viewport = sizes.desktop) {
  const browser = await openBrowser(t);
  const page = await paymentPage(browser, { viewport }, true);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const click = (name) => button(name).click();
  const heading = (name) => page.getByRole("heading", { name, exact: true }).waitFor();
  const change = (fields) => page.evaluate((fields) => { Object.assign(window.paymentTest, fields); }, fields);
  const state = (field) => page.evaluate((field) => window.paymentTest[field], field);
  const login = async () => {
    await click("Create account");
    await heading("Account created");
    await click("Continue");
  };
  const security = async () => {
    await button("Account security and session settings").press("Enter");
    await heading("Account security");
  };
  const expire = () => page.evaluate(() => {
    const now = Date.now() + 16 * 60 * 1000;
    Date.now = () => now;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  return { page, button, click, heading, change, state, security, login, expire };
}

test("one creation ceremony, cancellation discards late sessions, failed initialization retries by passkey", async (t) => {
  const { page, button, heading, change, state, click } = await harness(t);
  await change({ defer: true });
  await button("Create account").evaluate((b) => { b.click(); b.click(); });
  await heading("Creating your account");
  assert.equal(await state("creations"), 1);
  await click("Cancel");
  await page.evaluate(() => window.paymentTest.resumeAuth());
  await page.waitForFunction(() => window.paymentTest.ended === 1);
  await page.locator(".v3-landing").waitFor();
  await change({ defer: false, initError: true });
  await click("Create account");
  await heading("Setup interrupted");
  assert.equal(await page.locator(".wallet .moneyActions").count(), 0);
  assert.doesNotMatch(await page.locator("body").innerText(), /Internal initialization/);
  await change({ initError: false });
  await click("Use an existing passkey");
  await page.getByText("$250.00").waitFor();
  assert.equal(await state("creations"), 2);
  assert.equal(await state("discovery"), true);
  assert.deepEqual(await state("writes"), []);
});

test("sign-in cancellation, unavailable credential, non-sensitive errors, picker retry and connection recovery", async (t) => {
  const { page, change, state, heading, click } = await harness(t);
  await change({ failure: "AbortError" });
  await click("I already have an account");
  await heading("Sign-in cancelled");
  await change({ failure: "NotAllowedError" });
  await click("Try again");
  await heading("Couldn’t sign in");
  await page.getByText(/couldn’t complete authentication/).waitFor();
  await change({ failure: "NotFoundError" });
  await click("Try again");
  await heading("Passkey unavailable");
  await page.getByText(/can’t restore your account/).waitFor();
  await change({ failure: "SecurityError" });
  await click("Choose a passkey");
  await heading("Couldn’t sign in");
  assert.doesNotMatch(await page.locator("body").innerText(), /Internal authentication/);
  await change({ failure: null, readFailure: true });
  await click("Try again");
  await heading("Connection lost");
  await change({ readFailure: false });
  await click("Try again");
  await page.getByText("$250.00").waitFor();
  assert.equal(await state("prompts"), 5);
  assert.equal(await state("discovery"), true);
  assert.deepEqual(await state("writes"), []);
});

test("skip funding and return to the overview without authorizing any write", async (t) => {
  const { page, change, login, button, state, security } = await harness(t, { width: 320, height: 568 });
  await change({ empty: true });
  await login();
  await button("Skip for now").press("Enter");
  await page.locator(".amountDisplay").waitFor();
  await security();
  await button("Sign out").focus();
  assert.ok(await button("Sign out").evaluate((el) => el.matches(":focus-visible") && parseFloat(getComputedStyle(el).outlineWidth) >= 2));
  assert.deepEqual(await state("writes"), []);
});

test("new wallet funding only shows the receipt amount after confirmation", async (t) => {
  const { page, login, state, change, heading, click } = await harness(t);
  await change({ empty: true, faucet: true });
  await login();
  await heading("Try your first payment");
  assert.deepEqual(await state("writes"), []);
  await click("Get test AUSD");
  await heading("Test funds added");
  assert.match(await page.locator(".uAmount").innerText(), /12\.50/);
  assert.deepEqual(await state("writes"), [["requestFunds"]]);
  await click("Back to overview");
  await page.locator(".recent .receiptLink").waitFor();
});

test("security settings, recovery guidance, account isolation, stale RPC, QR, copy, theme and sign out", async (t) => {
  const { page, button, login, security, change, click, heading, state } = await harness(t, sizes.mobile);
  await page.evaluate((address) => {
    localStorage.setItem("landfall.activity." + address, JSON.stringify([{ id: "1", type: "in", amount: "19.99" }]));
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async (text) => { window.copied = text; } } });
  }, first);
  await login();
  await page.getByText("+19.99").waitFor();
  await security();
  const theme = await page.locator(".v3").getAttribute("data-theme");
  await click("Switch theme");
  assert.notEqual(await page.locator(".v3").getAttribute("data-theme"), theme);
  await click("Copy account address " + first);
  assert.equal(await page.evaluate(() => window.copied), first);
  await click("Account recovery");
  await page.getByText(/Landfall can’t restore access/).waitFor();
  await click("Back to security");
  await click("Switch or add account");
  await change({ delayRead: true, wrong: true });
  await page.waitForFunction(() => !!window.paymentTest.resumeRead);
  await button("Choose a passkey").press("Enter");
  await page.getByText("$47.00").waitFor();
  assert.equal(await state("ended"), 1);
  assert.equal(await state("discovery"), true);
  await page.evaluate(() => window.paymentTest.resumeRead());
  await page.getByText("$47.00").waitFor();
  assert.doesNotMatch(await page.locator("body").innerText(), /19\.99|250\.00/);
  assert.equal(await page.getByRole("meter").getAttribute("aria-valuenow"), "100");
  await click("Send");
  await page.getByRole("switch").click();
  await page.getByText("15.00", { exact: true }).waitFor();
  await click("Back to home");
  await click("Receive");
  assert.equal(new URL(await decodeQR(page)).searchParams.get("to"), other);
  await click("Copy pay link");
  assert.equal(new URL(await page.evaluate(() => window.copied)).searchParams.get("to"), other);
  await click("Back to home");
  await security();
  await click("Sign out");
  await click("Cancel");
  await heading("Account security");
  assert.equal(await state("ended"), 1);
  await click("Sign out");
  await click("Sign out");
  await page.locator(".v3-landing").waitFor();
  assert.equal(await state("ended"), 2);
  assert.ok(await page.evaluate((address) => !!localStorage.getItem("landfall.activity." + address), first));
});

test("recovery requires the active account’s passkey and leaves a different wallet unopened", async (t) => {
  const { page, login, change, state, security, click, heading } = await harness(t);
  await login();
  await security();
  await click("Account recovery");
  await change({ wrong: true });
  await click("Choose a passkey");
  await page.getByText(/different account/).waitFor();
  assert.equal(await state("ended"), 1);
  await click("Back to security");
  await heading("Account security");
  assert.equal(await page.locator(".uCopy").getAttribute("title"), first);
  await change({ wrong: false });
  await click("Account recovery");
  await click("Choose a passkey");
  await page.getByText("$250.00").waitFor();
  assert.equal(await state("ended"), 2);
  assert.deepEqual(await state("writes"), []);
});

test("revoke, wrong account rejection, successful unlock, clock expiry and sign-out failure", async (t) => {
  const { page, login, security, change, click, heading, state, expire } = await harness(t);
  await login();
  await security();
  await click("End session");
  await heading("Account locked");
  assert.equal(await state("ended"), 1);
  assert.equal(await page.locator(".amountDisplay").count(), 0);
  await change({ wrong: true });
  await click("Unlock with passkey");
  await page.getByText(/different account/).waitFor();
  assert.equal(await state("ended"), 2);
  await change({ wrong: false });
  await click("Try again");
  await page.getByText("$250.00").waitFor();
  await expire();
  await heading("Session expired");
  assert.equal(await state("ended"), 3);
  await click("Unlock with passkey");
  await security();
  await change({ endError: true });
  await click("Sign out");
  await click("Sign out");
  await page.getByText(/verify session closure/).waitFor();
  assert.equal(await page.locator(".wallet").count(), 0);
});

test("expired review requires the original passkey, a fresh review and explicit send", async (t) => {
  const { page, login, state, change, click, heading, expire, security } = await harness(t);
  await login();
  await click("Send");
  await page.locator("#addr").fill(recipient);
  await page.locator("#amt").fill("100");
  await click("Review payment");
  await heading("Review payment");
  await expire();
  await heading("Session expired");
  await click("Confirm with passkey");
  await page.locator("#amt").waitFor();
  assert.equal(await page.locator("#amt").inputValue(), "100");
  assert.equal(await page.locator("#addr").inputValue(), recipient);
  assert.deepEqual(await state("writes"), []);
  await change({ result: "success" });
  await click("Review payment");
  await click("Send $100.00");
  await heading("Payment sent");
  await click("Back to overview");
  await security();
  await page.getByText(/Limit reached/).waitFor();
  assert.equal(await page.getByRole("meter").getAttribute("aria-valuenow"), "0");
  assert.equal((await state("writes")).length, 1);
});

test("a switch pending when the session expires cannot reopen a wallet", async (t) => {
  const { page, login, change, state, security, click, heading, expire } = await harness(t);
  await login();
  await security();
  await change({ defer: true, wrong: true });
  await click("Switch or add account");
  await click("Choose a passkey");
  await heading("Checking your passkey");
  await expire();
  await heading("Session expired");
  await page.evaluate(() => window.paymentTest.resumeAuth());
  await page.waitForFunction(() => window.paymentTest.ended === 2);
  assert.equal(await state("prompts"), 1);
  await heading("Session expired");
  assert.deepEqual(await state("writes"), []);
});
