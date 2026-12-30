import assert from "node:assert/strict";
import test from "node:test";
import { openBrowser, sizes } from "./browser.mjs";
import { paymentPage } from "./payment-page.mjs";

const a = "0x" + "1".repeat(40);
const b = "0x" + "9".repeat(40);
const transfer = (tx, height, units) => ({ tx, height, units, from: a, to: b });
const earlier = [transfer(1, 327, 10000000), transfer(2, 755, 5000000)];
const last = transfer(3, 2001, 2000000);
function chain(complete = true) {
  return { initial: { [a]: "10000000000" }, head: complete ? 2001 : 2000, rows: complete ? [...earlier, last] : earlier };
}
const button = (page, name) => page.getByRole("button", { name, exact: true });
const click = (page, name) => button(page, name).click();
async function open(page, owner, ledger = chain()) {
  await page.evaluate((data) => { Object.assign(window.paymentTest, data); }, { wrong: owner === b, ledger });
  await click(page, "I already have an account");
}
async function verify(page, owner, complete = true) {
  const incoming = owner === b;
  const direction = incoming ? ".inward" : ".outward";
  const amounts = complete ? ["2.00", "5.00", "10.00"] : ["5.00", "10.00"];
  if (await page.locator(".funds").count()) {
    const expected = incoming ? (complete ? "17" : "15") : (complete ? "9,983" : "9,985");
    await page.getByText("$" + expected + ".00", { exact: true }).waitFor();
  }
  await page.getByText(/Older transfers may be missing/).waitFor();
  assert.equal(await page.locator(".recent li").count(), amounts.length);
  assert.deepEqual(await page.locator(direction + " .net").allTextContents(),
    amounts.map((amount) => (incoming ? "+" : "−") + amount + "AUSD"));
  const links = await page.locator(".receiptLink").evaluateAll((links) => links.map((link) => link.href));
  assert.equal(new Set(links).size, amounts.length);
  assert.equal(await page.getByText("Payment received", { exact: true }).count(), 0);
}

test("verified outgoing evidence reconciles a hash reminder, never an unknown submission", async (t) => {
  const browser = await openBrowser(t);
  const page = await paymentPage(browser, { viewport: sizes.desktop }, true);
  const key = "landfall.unconfirmed." + a;
  await page.evaluate((key) => sessionStorage.setItem(key, "0x" + "3".padStart(64, "0")), key);
  await open(page, a);
  await verify(page, a);
  assert.equal(await page.evaluate((key) => sessionStorage.getItem(key), key), null);
  await page.reload();
  await page.evaluate((key) => sessionStorage.setItem(key, "unknown"), key);
  await open(page, a);
  await verify(page, a);
  await page.getByText(/previous payment is unconfirmed/).waitFor();
  assert.equal(await page.evaluate((key) => sessionStorage.getItem(key), key), "unknown");
  assert.deepEqual(await page.evaluate(() => window.paymentTest.writes), []);
});

test("inactive 10 + 5, fresh sender, live 2, reload, isolated cache loss and repeated refresh reconcile once", async (t) => {
  const browser = await openBrowser(t);
  const receiver = await paymentPage(browser, { viewport: sizes.mobile }, true);
  const sender = await paymentPage(browser, { viewport: sizes.desktop }, true);
  assert.notEqual(sender.context(), receiver.context());
  for (const [page, owner] of [[receiver, b], [sender, a]]) {
    await open(page, owner, chain(false));
    await page.locator(".funds").waitFor();
    await verify(page, owner, false);
    await click(page, "View all");
    await verify(page, owner, false);
    await click(page, "Back to Overview");
  }
  await click(receiver, "Receive");
  await receiver.waitForFunction(() => window.paymentTest.ledger.watching);
  for (const page of [sender, receiver]) {
    await page.evaluate((row) => {
      const state = window.paymentTest.ledger;
      state.rows.push(row);
      state.head = row.height;
    }, last);
  }
  await receiver.getByRole("heading", { name: "Payment received" }).waitFor();
  assert.match(await receiver.locator(".uAmount").innerText(), /\$2\.00/);
  await click(receiver, "Back to overview");
  for (const [page, owner] of [[receiver, b], [sender, a]]) {
    await verify(page, owner);
    await click(page, "View all");
    await verify(page, owner);
    for (let i = 0; i < 2; i++) {
      await click(page, "Refresh");
      await verify(page, owner);
    }
    await page.reload();
    await open(page, owner);
    await page.locator(".funds").waitFor();
    await verify(page, owner);
    await click(page, "Account security and session settings");
    await click(page, "Sign out");
    await click(page, "Sign out");
    await page.locator(".v3-landing").waitFor();
    await page.evaluate(() => {
      for (const key of Object.keys(localStorage)) if (key.startsWith("landfall.activity.")) localStorage.removeItem(key);
    });
    await open(page, owner);
    await page.locator(".funds").waitFor();
    await verify(page, owner);
    assert.deepEqual(await page.evaluate(() => window.paymentTest.writes), []);
  }
});

test("history retry retains verified rows, delayed requests cannot cross accounts, storage is optional", async (t) => {
  const browser = await openBrowser(t);
  const page = await paymentPage(browser, { viewport: sizes.desktop }, true);
  await page.evaluate(() => Object.defineProperty(window, "localStorage", { get() { throw Error("Blocked"); } }) && true);
  await open(page, a, { ...chain(), offline: true });
  await page.getByText(/Some activity couldn’t be verified/).waitFor();
  assert.equal(await page.getByText("No payments yet").count(), 0);
  await page.evaluate(() => { window.paymentTest.ledger.offline = false; });
  await click(page, "Retry");
  await verify(page, a);
  await page.evaluate(() => { Object.assign(window.paymentTest.ledger, { head: 2002, offline: true }); });
  await click(page, "View all");
  await page.getByText(/Some activity couldn’t be verified/).waitFor();
  assert.equal(await page.locator(".outward").count(), 3);
  await page.evaluate(() => { Object.assign(window.paymentTest.ledger, { offline: false, defer: true }); });
  await click(page, "Retry");
  await page.waitForFunction(() => window.paymentTest.ledger.waiting?.length === 2);
  await click(page, "Back to Overview");
  await click(page, "Account security and session settings");
  await click(page, "Switch or add account");
  await page.evaluate(() => { window.paymentTest.ledger.defer = false; window.paymentTest.wrong = true; });
  await click(page, "Choose a passkey");
  await page.locator(".funds").waitFor();
  await verify(page, b);
  await page.evaluate(() => window.paymentTest.ledger.waiting.forEach((resolve) => resolve()));
  await verify(page, b);
  assert.equal(await page.locator(".outward").count(), 0);
});
