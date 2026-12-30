import assert from "node:assert/strict";
import test from "node:test";
import { encodeAbiParameters, toFunctionSelector, toEventSelector, padHex } from "viem";
import { localPage, openBrowser, origin, sizes } from "./browser.mjs";

test("production dashboard uses the passkey account, on-chain reads and local receipts", async (t) => {
  const browser = await openBrowser(t);
  const page = await localPage(browser, { viewport: sizes.mobile, colorScheme: "light" });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2", ctap2Version: "ctap2_1", transport: "internal",
      hasResidentKey: true, hasUserVerification: true, isUserVerified: true, hasPrf: true,
    },
  });
  const blocked = [];
  const sender = "0x" + "3".repeat(40);
  const hash = "0x" + "4".repeat(64);
  const encode = (type, value) => encodeAbiParameters([{ type }], [value]);
  let address;
  let balance = 1997654321n;
  let requests = 0;
  let log;
  await page.route("https://**", (route) => {
    const { id, method, params } = route.request().postDataJSON();
    let result;
    if (method === "eth_chainId") result = "0x279f";
    else if (method === "eth_getBalance") {
      address = params[0];
      result = "0xff";
    } else if (method === "eth_call") {
      const selector = params[0].data.slice(0, 10);
      if (selector === toFunctionSelector("decimals()")) result = encode("uint8", 6);
      else if (selector === toFunctionSelector("symbol()")) result = encode("string", "AUSD");
      else if (selector === toFunctionSelector("balanceOf(address)")) result = encode("uint256", balance);
      else result = "0x";
    } else if (method === "eth_blockNumber") {
      result = "0x123";
    } else if (method === "eth_getLogs") {
      requests++;
      const { topics, address: token } = params[0];
      const recipient = padHex(address, { size: 32 }).toLowerCase();
      if (topics[2]?.toLowerCase() === recipient) {
        result = balance === 1997654321n ? [] : [log = {
          address: token, blockNumber: "0x122", logIndex: "0x0", transactionIndex: "0x0",
          blockHash: hash, transactionHash: hash, removed: false,
          topics: [toEventSelector("Transfer(address,address,uint256)"), padHex(sender, { size: 32 }), recipient],
          data: encode("uint256", 77770000n),
        }];
      } else if (topics[1]?.toLowerCase() === recipient) result = [];
      else { blocked.push(method); return route.abort(); }
    } else if (method === "eth_getTransactionReceipt" && params[0] === hash) {
      result = { transactionHash: hash, status: "0x1", logs: [log], transactionIndex: "0x0",
        blockHash: hash, blockNumber: "0x122", from: sender, to: log.address };
    } else if (method === "eth_getBlockByNumber") {
      const head = balance === 1997654321n ? "0x123" : "0x124";
      result = { timestamp: "0x67580ba0", number: params[0] === "finalized" ? head : "0x122", hash, transactions: [] };
    } else {
      blocked.push(method);
      return route.abort();
    }
    return route.fulfill({ json: { jsonrpc: "2.0", id, result } });
  });
  const click = (name) => page.getByRole("button", { name, exact: true }).click();
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: {
      writeText: async (text) => { window.copied = text; },
    } });
  });
  await page.goto(origin);
  await click("Create account");
  await click("Continue");
  await page.getByText("$1,997.654321").waitFor();
  assert.equal(await page.getByRole("meter").getAttribute("aria-valuenow"), "100");
  assert.equal(await page.locator(".ticks .used").count(), 48);
  await page.getByRole("button", { name: /Copy account address/ }).click();
  assert.equal((await page.evaluate(() => window.copied)).toLowerCase(), address.toLowerCase());
  await click("Switch theme");
  balance += 77770000n;
  await page.getByText("+77.77").waitFor();
  assert.equal(await page.locator(".counterparty").innerText(), "0x3333…3333");
  assert.ok((await page.locator(".receiptLink").getAttribute("href")).endsWith(hash));
  await click("View all");
  await page.waitForFunction(() => !!document.querySelector(".records li"));
  await click("Sent");
  await page.getByText("No matching transfers", { exact: true }).waitFor();
  await click("Received");
  assert.equal(await page.locator(".records li").count(), 1);
  await click("Back to Overview");
  await click("Send");
  await click("Back to home");
  assert.equal(await page.locator(".v3").getAttribute("data-theme"), "dark");
  await click("Lock now");
  await click("Unlock with passkey");
  await page.getByText("+77.77").waitFor();
  assert.equal(await page.locator(".recent li").count(), 1);
  assert.ok(requests >= 4);
  assert.deepEqual(blocked, []);
});
