import assert from "node:assert/strict";
import test from "node:test";
import { openBrowser, origin, sizes } from "./browser.mjs";
import { paymentPage } from "./payment-page.mjs";
import { decodeQR } from "./decode-qr.mjs";

const payer = "0x" + "1".repeat(40);
const recipient = "0x" + "2".repeat(40);
const other = "0x" + "9".repeat(40);
const hash = "0x" + "d".repeat(64);
const request = origin + "/fixture?to=" + recipient + "&amount=12.50";

async function setup(t, viewport = sizes.desktop) {
  const browser = await openBrowser(t);
  const page = await paymentPage(browser, { viewport, colorScheme: "light" }, true);
  const errors = [];
  page.on("console", (message) => {
    if (["error", "warning"].includes(message.type())) errors.push(message.type());
  });
  t.after(() => assert.deepEqual(errors, []));
  const button = (name) => page.getByRole("button", { name, exact: true });
  const click = (name) => button(name).click();
  const change = (fields) => page.evaluate((fields) => { Object.assign(window.paymentTest, fields); }, fields);
  const writes = () => page.evaluate(() => window.paymentTest.writes);
  const login = () => click("I already have an account");
  const amount = page.locator("#amt");
  const address = page.locator("#addr");
  async function enter(value = "12.50") {
    await click("Send");
    await address.fill(recipient);
    await amount.fill(value);
  }
  return { page, button, click, change, writes, login, amount, address, enter };
}

test("first visit to sign-out with funding skipped and no persistent theme storage", async (t) => {
  const { page, button, click, change, writes } = await setup(t, sizes.mobile);
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async (value) => { window.copied = value; } } });
    Object.defineProperty(window, "localStorage", { get() { throw new DOMException("Blocked", "SecurityError"); } });
  });
  await change({ empty: true });
  await click("Create account");
  await click("Continue");
  await click("Skip for now");
  await click("Switch theme");
  await click("Receive");
  await button("Copy address " + payer).press("Enter");
  await page.getByText("Address copied").waitFor();
  assert.equal(await page.evaluate(() => window.copied), payer);
  await click("Back to home");
  await click("Account security and session settings");
  assert.equal(await page.locator(".v3").getAttribute("data-theme"), "dark");
  await click("Sign out");
  await click("Cancel");
  await click("Sign out");
  await click("Sign out");
  await page.locator(".v3-landing").waitFor();
  assert.equal(await page.evaluate(() => window.paymentTest.ended), 1);
  assert.deepEqual(await writes(), []);
});

test("a delayed passkey response during payment cannot reopen a locked account", async (t) => {
  const { page, login, enter, change, click, writes } = await setup(t);
  await login();
  await enter("150");
  await click("Review payment");
  await click("Continue with passkey");
  await change({ defer: true });
  await click("Confirm with passkey");
  await page.waitForFunction(() => !!window.paymentTest.resumeAuth);
  await click("Switch theme");
  await click("Lock now");
  await page.evaluate(() => window.paymentTest.resumeAuth());
  await page.waitForFunction(() => window.paymentTest.ended === 2);
  await page.getByText("Account locked").waitFor();
  assert.deepEqual(await writes(), []);
});

test("resized keyboard viewport keeps decimal entry and approval reachable", async (t) => {
  const { page, login, enter, amount, button, writes } = await setup(t, sizes.mobile);
  await login();
  await enter("0.000001");
  await amount.focus();
  await page.setViewportSize({ width: 390, height: 370 });
  await amount.scrollIntoViewIfNeeded();
  const bounds = await amount.boundingBox();
  assert.ok(bounds.y >= 0 && bounds.y + bounds.height <= 370);
  await amount.press("Enter");
  const send = button("Send $0.000001");
  await send.scrollIntoViewIfNeeded();
  assert.ok(await send.isEnabled());
  assert.deepEqual(await writes(), []);
});

test("signed-out request, theme changes, keyboard review and explicit authorization reach Activity", async (t) => {
  const { page, click, login, address, amount, change, writes } = await setup(t);
  await page.goto(request);
  await page.getByText(/Someone asked you to pay \$12.50/).waitFor();
  assert.equal(page.url(), origin + "/fixture");
  await login();
  await address.waitFor();
  await click("Switch theme");
  assert.equal(await address.inputValue(), recipient);
  assert.equal(await amount.inputValue(), "12.50");
  await amount.press("Enter");
  await page.getByRole("heading", { name: "Review payment" }).waitFor();
  assert.deepEqual(await writes(), []);
  assert.equal(await page.locator(".v3").getAttribute("data-theme"), "dark");
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement.matches(":focus-visible") &&
    getComputedStyle(document.activeElement).outlineStyle !== "none"), true);
  await change({ result: "success" });
  await click("Send $12.50");
  await click("Back to overview");
  await click("Activity");
  await click("Sent");
  assert.ok((await page.locator(".receiptLink").getAttribute("href")).endsWith(hash));
  await click("Back to Overview");
  assert.deepEqual(await writes(), [["transfer", recipient, "12500000"]]);
});

test("unsupported request never substitutes an amount or submits", async (t) => {
  const { page, login, writes } = await setup(t);
  await page.goto(request + "&chainId=1");
  await page.getByText(/link isn’t supported/).waitFor();
  await login();
  await page.locator(".funds").waitFor();
  assert.equal(await page.locator("#amt").count(), 0);
  assert.deepEqual(await writes(), []);
});

test("expired CTK review needs the original wallet, a new rate and an explicit payment", async (t) => {
  const { page, click, login, change, writes, enter } = await setup(t);
  await login();
  await enter();
  await page.getByRole("switch").click();
  await click("Review payment");
  await page.getByText("15.625 CTK", { exact: true }).waitFor();
  await page.evaluate(() => {
    const time = Date.now() + 16 * 60000;
    Date.now = () => time;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await change({ wrong: true, percent: 50 });
  await click("Confirm with passkey");
  await page.getByText(/different account/).waitFor();
  await change({ wrong: false, result: "success" });
  await click("Try again");
  await page.getByText(/Live rate · 1 AUSD ≈ 2 CTK/).waitFor();
  await click("Review payment");
  await page.getByText("25.00 CTK", { exact: true }).waitFor();
  assert.deepEqual(await writes(), []);
  await click("Pay with CTK");
  await page.getByText("Payment sent").waitFor();
  assert.equal((await writes()).length, 1);
});

test("CTK quote age and timeouts invalidate results, including late responses", async (t) => {
  const { page, login, change, enter, button, click, writes } = await setup(t);
  await page.clock.install();
  await login();
  await enter();
  await change({ deferQuote: true });
  await page.getByRole("switch").click();
  await page.waitForFunction(() => !!window.paymentTest.resumeQuote);
  await page.clock.fastForward(21000);
  await button("Retry").waitFor();
  await change({ deferQuote: false });
  await page.evaluate(() => window.paymentTest.resumeQuote());
  assert.ok(await button("Review payment").isDisabled());
  await click("Retry");
  await click("Review payment");
  await button("Pay with CTK").waitFor();
  await change({ percent: 50 });
  await page.clock.fastForward(61000);
  await page.getByText(/quote expired/).waitFor();
  await page.getByText(/Live rate · 1 AUSD ≈ 2 CTK/).waitFor();
  assert.deepEqual(await writes(), []);
});

test("a CTK payment above the allowance explicitly reauthenticates before settlement", async (t) => {
  const { page, change, login, enter, click, writes } = await setup(t);
  await change({ other: "200000000", result: "success" });
  await login();
  await enter("120");
  await page.getByRole("switch").click();
  await click("Review payment");
  await click("Continue with passkey");
  assert.deepEqual(await writes(), []);
  await click("Confirm with passkey");
  await page.getByText("Payment sent").waitFor();
  assert.equal(await page.evaluate(() => window.paymentTest.prompts), 2);
  assert.equal((await writes())[0][1], "150000000");
  assert.ok((await page.getByRole("link", { name: /View receipt/ }).getAttribute("href")).endsWith(hash));
});

test("unverified AUSD logs, repeated checks and reload cannot silently create another payment", async (t) => {
  const { page, login, enter, button, click, writes, change } = await setup(t);
  await login();
  await enter();
  await change({ noLogs: true, result: "success" });
  await click("Review payment");
  await click("Send $12.50");
  await page.getByText(/receipt doesn’t confirm/).waitFor();
  await click("Check status");
  assert.equal(await page.getByText("Payment sent").count(), 0);
  assert.equal((await writes()).length, 1);
  await page.reload();
  await login();
  await enter();
  assert.ok(await button("Review payment").isDisabled());
  assert.ok((await page.getByRole("link", { name: "the receipt" }).getAttribute("href")).endsWith(hash));
  await click("I checked the previous payment");
  await click("Review payment");
  assert.deepEqual(await writes(), []);
});

test("unknown broadcast result without a hash keeps the draft out of retry and survives locking", async (t) => {
  const { page, login, enter, button, click, change, writes } = await setup(t);
  await login();
  await enter();
  await change({ unknown: true });
  await click("Review payment");
  await click("Send $12.50");
  await page.getByText(/Submission uncertain/).waitFor();
  assert.doesNotMatch(await page.locator("main").innerText(), /internal request/);
  await click("Check status");
  assert.equal((await writes()).length, 1);
  await click("Lock now");
  await click("Unlock with passkey");
  await enter();
  assert.ok(await button("Review payment").isDisabled());
  assert.equal(await page.locator(".paymentProblem a").count(), 0);
  assert.equal((await writes()).length, 1);
});

test("QR pixels track edits, clearing and A–B–A account switching at 320px", async (t) => {
  const { page, click, login, change, writes } = await setup(t, { width: 320, height: 568 });
  await login();
  for (const [index, account] of [payer, other, payer].entries()) {
    if (index) {
      await click("Account security and session settings");
      await click("Switch or add account");
      await change({ wrong: index === 1 });
      await click("Choose a passkey");
    }
    await page.getByText(index === 1 ? "$47.00" : "$250.00", { exact: true }).waitFor();
    await click("Receive");
    const link = origin + "/fixture?to=" + account;
    assert.equal(await decodeQR(page), link);
    await click("Amount and sharing options");
    for (const amount of ["1.01", "0.000001", ""]) {
      await page.locator("#requestAmount").fill(amount);
      await click("Switch theme");
      assert.equal(await decodeQR(page), link + (amount ? "&amount=" + amount : ""));
    }
    await click("Back to home");
  }
  assert.deepEqual(await writes(), []);
});

test("hiding a page invalidates pending authentication, and history never replays payment actions", async (t) => {
  const { page, change, login, enter, click, writes } = await setup(t);
  await change({ defer: true });
  await login();
  await page.waitForFunction(() => !!window.paymentTest.resumeAuth);
  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    window.paymentTest.resumeAuth();
  });
  await page.locator(".v3-landing").waitFor();
  assert.equal(await page.evaluate(() => window.paymentTest.ended), 1);
  await change({ defer: false });
  await login();
  await enter();
  await click("Review payment");
  await page.goto(origin + "/fixture?visit=second");
  await page.goBack();
  await page.locator(".v3-landing,.uAuth").waitFor();
  assert.equal(await page.locator("#amt,.uReview,.uTicket").count(), 0);
  await page.goForward();
  await page.locator(".v3-landing").waitFor();
  assert.deepEqual(await writes(), []);
});

test("failed balance refresh blocks review until a fresh read, paused tabs stop polling", async (t) => {
  const { page, login, enter, button, change, writes } = await setup(t);
  await page.clock.install();
  await login();
  await enter();
  await change({ readFailure: true });
  await page.clock.fastForward(2500);
  await page.getByText(/last successful update/).waitFor();
  assert.ok(await button("Review payment").isDisabled());
  const reads = await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    document.dispatchEvent(new Event("visibilitychange"));
    return window.paymentTest.reads;
  });
  await page.clock.fastForward(10000);
  assert.equal(await page.evaluate(() => window.paymentTest.reads), reads);
  await change({ readFailure: false });
  await page.evaluate(() => {
    delete document.hidden;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.waitForFunction(() => !document.querySelector(".uForm button[type=submit]").disabled);
  assert.deepEqual(await writes(), []);
});
