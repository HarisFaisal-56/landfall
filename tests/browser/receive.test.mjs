import assert from "node:assert/strict";
import test from "node:test";
import { encodeAbiParameters, padHex, toEventSelector, toFunctionSelector, toHex } from "viem";
import { localPage, openBrowser, origin, sizes } from "./browser.mjs";
import { decodeQR } from "./decode-qr.mjs";
import { paymentPage } from "./payment-page.mjs";

const button = (page, name) => page.getByRole("button", { name, exact: true });
const hash = "0x" + "d".repeat(64);
const sender = "0x" + "1".repeat(40);
const blockHash = "0x" + "c".repeat(64);
const encode = (type, value) => encodeAbiParameters([{ type }], [value]);

// Real production receiver and ephemeral WebAuthn credential. Serve only
// allowlisted read methods in this browser, never contact an RPC endpoint.
async function receiver(t, browser) {
  const page = await localPage(browser, { viewport: sizes.mobile });
  page.setDefaultTimeout(15000);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: {
    protocol: "ctap2", ctap2Version: "ctap2_1", transport: "internal",
    hasResidentKey: true, hasUserVerification: true, isUserVerified: true, hasPrf: true,
  } });
  const state = { head: 500, network: 10143, balance: 250000000n, checks: 0, receipts: 0, unexpected: [] };
  await page.route("https://**", (route) => {
    const { id, method, params } = route.request().postDataJSON();
    let result;
    if (method === "eth_getBalance") {
      state.me = params[0];
      result = "0xff";
    } else if (method === "eth_call") {
      const selector = params[0].data.slice(0, 10);
      if (selector === toFunctionSelector("decimals()")) {
        state.token = params[0].to;
        result = encode("uint8", 6);
      } else if (selector === toFunctionSelector("symbol()")) result = encode("string", "AUSD");
      else if (selector === toFunctionSelector("balanceOf(address)")) result = encode("uint256", state.balance);
      else result = "0x";
    } else if (method === "eth_chainId") {
      state.checks++;
      result = toHex(state.network);
    } else if (method === "eth_blockNumber") result = toHex(state.head);
    else if (method === "eth_getLogs") {
      const { address, topics, fromBlock, toBlock } = params[0];
      const matches = state.log && BigInt(fromBlock) <= 501n && BigInt(toBlock) >= 501n &&
        topics[2]?.toLowerCase() === state.log.topics[2].toLowerCase() && address === state.token;
      result = matches ? [state.log, state.log] : [];
    } else if (method === "eth_getTransactionReceipt" && params[0] === hash) {
      state.receipts++;
      result = state.confirmed ? { transactionHash: hash, status: "0x1", logs: [state.log],
        transactionIndex: "0x0", blockHash, blockNumber: "0x1f5", from: sender, to: state.token } : null;
    } else if (method === "eth_getBlockByNumber" && params[0] === "finalized") {
      result = { number: toHex(state.head), transactions: [] };
    } else if (method === "eth_getBlockByNumber" && params[0] === "0x1f5") {
      result = { timestamp: toHex(Math.floor(Date.now() / 1000)), hash: blockHash, number: "0x1f5", transactions: [] };
    } else {
      state.unexpected.push(method);
      return route.abort();
    }
    return route.fulfill({ json: { jsonrpc: "2.0", id, result } });
  });
  t.after(() => assert.deepEqual(state.unexpected, []));
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { value: {
    writeText: async (value) => {
      if (window.deny) throw Error("Permission denied");
      window.copied = value;
    },
  } }));
  await page.goto(origin);
  await button(page, "Create account").click();
  await button(page, "Continue").click();
  await page.getByText("$250.00").waitFor();
  await button(page, "Receive").press("Enter");
  await page.locator(".payCode").waitFor();
  return { page, state };
}

test("two wallets share, paste, review and authorize a payment before a verified incoming receipt", async (t) => {
  const browser = await openBrowser(t);
  const { page: a, state } = await receiver(t, browser);
  await a.locator(".uCopy").press("Enter");
  await a.getByText("Address copied").waitFor();
  const address = await a.evaluate(() => window.copied);
  assert.equal(address.toLowerCase(), state.me.toLowerCase());
  assert.equal(await decodeQR(a), origin + "/?to=" + address);
  await button(a, "Request a specific amount").press("Space");
  assert.equal(await a.locator(".uFine").getAttribute("aria-expanded"), "true");
  assert.ok((await a.locator(".uFine").boundingBox()).height >= 44);
  const amount = a.getByLabel("Ask for an amount (optional)");
  for (const value of ["25", "0.123456", ""]) {
    await amount.fill(value);
    assert.equal(await decodeQR(a), origin + "/?to=" + address + (value ? "&amount=" + value : ""));
  }
  for (const invalid of ["0", "12,50", "-1", "1e3", "1.1234567"]) {
    await amount.fill(invalid);
    assert.ok(await button(a, "Copy pay link").isDisabled());
    assert.equal(await a.locator(".payCode").count(), 0);
  }
  await amount.fill("12.50");
  await button(a, "Switch theme").click();
  await button(a, "Copy pay link").press("Enter");
  await a.getByText("Pay link copied").waitFor();
  const link = await a.evaluate(() => window.copied);
  assert.equal(link, origin + "/?to=" + address + "&amount=12.50");
  assert.equal(await decodeQR(a), link);

  const b = await paymentPage(browser, { viewport: sizes.desktop }, true);
  await b.evaluate((text) => {
    Object.defineProperty(navigator, "clipboard", { value: { readText: async () => text } });
  }, link);
  await button(b, "Create account").click();
  await button(b, "Continue").click();
  await button(b, "Send").click();
  await button(b, "Paste").press("Enter");
  await b.waitForFunction((value) => document.getElementById("addr").value === value, address);
  assert.equal(await b.locator("#amt").inputValue(), "12.50");
  await button(b, "Review payment").press("Enter");
  assert.deepEqual(await b.evaluate(() => window.paymentTest.writes), []);
  await button(b, "Send $12.50").press("Enter");
  await b.waitForFunction(() => !!window.paymentTest.resume);
  const writes = await b.evaluate(() => window.paymentTest.writes);
  assert.deepEqual(writes, [["transfer", address, "12500000"]]);
  state.head++;
  state.log = { transactionHash: hash, blockHash, address: state.token, blockNumber: "0x1f5",
    logIndex: "0x0", transactionIndex: "0x0", removed: false, data: encode("uint256", BigInt(writes[0][2])),
    topics: [toEventSelector("Transfer(address,address,uint256)"), padHex(sender, { size: 32 }), padHex(writes[0][1], { size: 32 })] };
  await a.getByText(/Can’t confirm incoming/).waitFor();
  assert.ok(state.receipts > 0);
  assert.equal(await a.getByText("Payment received").count(), 0);
  await b.evaluate(() => { window.paymentTest.result = "success"; window.paymentTest.resume(); });
  await b.getByRole("heading", { name: "Payment sent" }).waitFor();
  state.balance += BigInt(writes[0][2]);
  state.confirmed = true;
  await a.getByRole("heading", { name: "Payment received" }).waitFor();
  assert.match(await a.locator(".uAmount").innerText(), /\$12\.50/);
  await a.locator(".paymentAddress").press("Enter");
  assert.equal(await a.locator(".paymentAddress").innerText(), sender);
  for (const [page, value] of [[a, "+12.50"], [b, "−12.50"]]) {
    assert.ok((await page.getByRole("link", { name: /View receipt/ }).getAttribute("href")).endsWith("/tx/" + hash));
    await button(page, "Back to overview").press("Enter");
    await page.getByText(value).waitFor();
    assert.equal(await page.locator(".recent li").count(), 1);
    assert.ok((await page.locator(".receiptLink").getAttribute("href")).endsWith(hash));
  }
  await a.getByText("$262.50").waitFor();
  await button(a, "View all").click();
  await button(a, "Received").click();
  await a.getByText("+12.50").waitFor();
  assert.equal(await a.locator(".records li").count(), 1);
  await button(a, "Back to Overview").click();
  await button(a, "Receive").click();
  const checks = state.checks;
  await a.waitForTimeout(2400);
  assert.ok(state.checks > checks);
  assert.equal(await a.getByText("Payment received").count(), 0);
});

test("manual clipboard fallback, wrong network, balance-only change, lock and switched passkeys", async (t) => {
  const browser = await openBrowser(t);
  const { page, state } = await receiver(t, browser);
  const first = await decodeQR(page);
  await page.evaluate(() => { window.deny = true; });
  await page.locator(".uCopy").click();
  await page.getByRole("alert").waitFor();
  assert.equal((await page.getByLabel("Copy manually").inputValue()).toLowerCase(), state.me.toLowerCase());
  await button(page, "Copy pay link").click();
  await page.getByText(/Couldn’t copy. Select the pay link/).waitFor();
  assert.equal(await page.getByLabel("Copy manually").inputValue(), first);
  assert.equal(await page.getByText(/copied/).count(), 0);
  state.network = 1;
  state.balance += 1000000n;
  await page.getByText(/Can’t confirm incoming/).waitFor();
  state.network = 10143;
  await page.getByText(/Can’t confirm incoming/).waitFor({ state: "hidden" });
  assert.equal(await page.getByText("Payment received").count(), 0);
  await button(page, "Lock now").click();
  await page.getByRole("heading", { name: "Account locked" }).waitFor();
  await button(page, "Back to home").click();
  await page.locator(".v3-landing").waitFor();
  const checks = state.checks;
  await page.waitForTimeout(2400);
  assert.equal(state.checks, checks);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await button(page, "Create account").click();
  await button(page, "Continue").click();
  await page.getByText("$251.00").waitFor();
  await button(page, "Receive").click();
  const second = await decodeQR(page);
  assert.notEqual(second, first);
  assert.equal(new URL(second).searchParams.get("to").toLowerCase(), state.me.toLowerCase());
  assert.equal(await page.locator(".paymentProblem").filter({ hasText: /Couldn’t copy/ }).count(), 0);
});
