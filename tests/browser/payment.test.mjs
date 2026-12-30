import assert from "node:assert/strict";
import test from "node:test";
import { openBrowser, sizes } from "./browser.mjs";
import { paymentPage } from "./payment-page.mjs";

const to = "0x" + "2".repeat(40);

async function setup(t, viewport = sizes.desktop) {
  const browser = await openBrowser(t);
  const page = await paymentPage(browser, { viewport }, true);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const update = (next) => page.evaluate((data) => Object.assign(window.paymentTest, data) && true, next);
  const writes = () => page.evaluate(() => window.paymentTest.writes);
  await button("Create account").click();
  await button("Continue").click();
  await button("Send").click();
  const amount = page.getByLabel("Recipient gets", { exact: true });
  const recipient = page.getByLabel("Address or pay link");
  await recipient.fill(to);
  await amount.fill("12.50");
  return { page, button, amount, recipient, update, writes };
}

test("a reviewed direct transfer submits once, stays pending and only settles on success", async (t) => {
  const { page, button, amount, recipient, writes } = await setup(t);
  await recipient.fill("0x1234");
  await button("Review payment").click();
  await page.getByText(/Paste a valid/).waitFor();
  await recipient.fill("0x" + "1".repeat(40));
  await button("Review payment").click();
  await page.getByText(/own address/).waitFor();
  await recipient.fill("https://example.invalid/?to=" + to + "&amount=12,50");
  assert.equal(await amount.inputValue(), "");
  for (const value of ["12,50", "1e3", "-12", "0", "12.3456789"]) {
    await amount.fill(value);
    assert.ok(await button("Review payment").isDisabled());
  }
  await amount.fill("251");
  await button("Review payment").click();
  await page.getByText(/Insufficient AUSD/).waitFor();
  await recipient.fill("https://example.invalid/?to=" + to + "&amount=12.50");
  await amount.press("Enter");
  await button("Edit payment").click();
  assert.equal(await recipient.inputValue(), to);
  assert.equal(await amount.inputValue(), "12.50");
  await button("Review payment").press("Enter");
  await button("Send $12.50").evaluate((el) => { el.click(); el.click(); });
  await page.getByRole("heading", { name: "Sending AUSD" }).waitFor();
  await button("Check status").click();
  assert.equal(await page.getByText("Payment sent").count(), 0);
  assert.deepEqual(await writes(), [["transfer", to, "12500000"]]);
  await page.evaluate(() => { window.paymentTest.result = "success"; window.paymentTest.resume(); });
  await page.getByRole("heading", { name: "Payment sent" }).waitFor();
  const link = page.getByRole("link", { name: /View receipt/ });
  assert.ok((await link.getAttribute("href")).endsWith("0x" + "d".repeat(64)));
  await button("Back to overview").click();
  assert.equal(await page.getByRole("meter").getAttribute("aria-valuenow"), "87.5");
  assert.equal(await page.locator(".recent li").count(), 1);
});

test("over-limit payments require the correct passkey and update the renewed session", async (t) => {
  const { page, button, amount, writes, update } = await setup(t, sizes.mobile);
  await amount.fill("100.01");
  await button("Review payment").click();
  await button("Continue with passkey").click();
  await button("Back to review").click();
  await button("Continue with passkey").press("Space");
  await update({ reject: true });
  await button("Confirm with passkey").click();
  await page.getByText("Authentication cancelled. Your payment hasn’t been sent.", { exact: true }).waitFor();
  await update({ reject: false, wrong: true });
  await button("Confirm with passkey").click();
  await page.getByText(/different account/).waitFor();
  assert.deepEqual(await writes(), []);
  await update({ wrong: false, result: "success" });
  await button("Confirm with passkey").click();
  await page.getByRole("heading", { name: "Payment sent" }).waitFor();
  assert.deepEqual(await writes(), [["transfer", to, "100010000"]]);
  await button("Back to overview").click();
  assert.equal(await page.getByRole("meter").getAttribute("aria-valuenow"), "0");
  assert.equal(await page.evaluate(() => window.paymentTest.prompts), 3);
});

test("a late clipboard response cannot change an already reviewed payment", async (t) => {
  const { page, button, writes, update } = await setup(t);
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: { readText: () => new Promise((resolve) => { window.finishPaste = resolve; }) },
    });
  });
  await button("Paste").click();
  await button("Review payment").click();
  await page.evaluate(() => window.finishPaste("https://example.invalid/?to=0x" + "3".repeat(40) + "&amount=125"));
  await update({ result: "success" });
  await button("Send $12.50").click();
  await page.getByText("Payment sent").waitFor();
  assert.deepEqual(await writes(), [["transfer", to, "12500000"]]);
});

test("CTK quotes account for output units, unavailable rates, rate changes and actual receipt logs", async (t) => {
  const { page, button, amount, writes, update } = await setup(t);
  await update({ offline: true });
  await page.getByRole("switch").press("Space");
  await button("Retry").waitFor();
  assert.ok(await button("Review payment").isDisabled());
  await update({ offline: false });
  await button("Retry").click();
  await page.getByText(/Live rate · 1 AUSD ≈ 1.25 CTK/).waitFor();
  await amount.fill("41");
  await page.getByText(/Insufficient CTK/).waitFor();
  assert.ok(await button("Review payment").isDisabled());
  assert.deepEqual(await writes(), []);
  await amount.fill("12.50");
  await button("Review payment").click();
  await page.getByText("15.625 CTK", { exact: true }).waitFor();
  await update({ percent: 75 });
  await button("Pay with CTK").click();
  await page.getByText(/rate changed/).waitFor();
  assert.deepEqual(await writes(), []);
  await update({ percent: 80, result: "success" });
  await amount.fill("12.51");
  await amount.fill("12.50");
  await page.getByText(/Live rate · 1 AUSD ≈ 1.25 CTK/).waitFor();
  await button("Review payment").click();
  await button("Pay with CTK").click();
  await page.getByRole("heading", { name: "Payment sent" }).waitFor();
  const calls = await writes();
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].slice(0, 3), ["swapExactTokensForTokens", "15625000", "12500000"]);
  assert.equal(calls[0][4], to);
  await button("Back to overview").click();
  await page.getByText("−12.50", { exact: false }).waitFor();
});

test("rejection, changed balance, revert and delayed confirmation never create false success", async (t) => {
  const { page, button, writes, update } = await setup(t);
  const attempt = async () => {
    await button("Review payment").click();
    await button("Send $12.50").click();
  };
  await button("Review payment").click();
  await update({ empty: true });
  await button("Send $12.50").click();
  await page.getByText(/Insufficient AUSD/).waitFor();
  await update({ empty: false, rejected: true });
  await attempt();
  await page.getByText("User rejected payment").waitFor();
  assert.deepEqual(await writes(), []);
  await update({ rejected: false, result: "reverted" });
  await attempt();
  await page.getByText(/reverted onchain/).waitFor();
  assert.equal(await page.getByText("Payment sent").count(), 0);
  await update({ result: "timeout" });
  await attempt();
  await page.getByText(/Confirmation unavailable/).waitFor();
  await button("Check status").click();
  await page.getByText(/Check again shortly/).waitFor();
  assert.equal(await page.getByText("Payment sent").count(), 0);
  await update({ result: "success" });
  await button("Check status").press("Enter");
  await page.getByText("Payment sent").waitFor();
  assert.equal((await writes()).length, 2);
  await button("Back to overview").click();
  assert.equal(await page.locator(".recent li").count(), 1);
  assert.equal(await page.getByRole("meter").getAttribute("aria-valuenow"), "87.5");
});
