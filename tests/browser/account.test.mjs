import assert from "node:assert/strict";
import test from "node:test";
import { encodeAbiParameters, toFunctionSelector } from "viem";
import { localPage, openBrowser, origin } from "./browser.mjs";
import { decodeQR } from "./decode-qr.mjs";

test("deep link survives sign-in and the URL is cleaned", async (t) => {
  const browser = await openBrowser(t);
  const page = await localPage(browser);
  const to = "0x" + "1".repeat(40);
  const url = `${origin}/?to=${to}&amount=12.50`;
  await page.goto(url);
  await page.getByText(/Someone asked you to pay \$12.50/).waitFor();
  assert.equal(page.url(), origin + "/");

  // Exercise the browser's real PRF extension and Mera in an ephemeral Chrome profile.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2", ctap2Version: "ctap2_1", transport: "internal",
      hasResidentKey: true, hasUserVerification: true, isUserVerified: true, hasPrf: true,
    },
  });

  // Only test reads are served. No live RPC, faucet, signatures for payments or broadcasts.
  const reads = new Map([
    [toFunctionSelector("decimals()"), ["uint8", 6]],
    [toFunctionSelector("symbol()"), ["string", "AUSD"]],
    [toFunctionSelector("balanceOf(address)"), ["uint256", 250000000n]],
  ]);
  const unexpected = [];
  await page.route("https://**", (route) => {
    const { id, method, params } = route.request().postDataJSON();
    let result;
    if (method === "eth_getBalance") result = "0xff";
    else if (method === "eth_chainId") result = "0x279f";
    else if (method === "eth_blockNumber") result = "0x123";
    else if (method === "eth_call") {
      const read = reads.get(params[0].data.slice(0, 10));
      result = read ? encodeAbiParameters([{ type: read[0] }], [read[1]]) : "0x";
    } else {
      unexpected.push(method);
      return route.abort();
    }
    return route.fulfill({ json: { jsonrpc: "2.0", id, result } });
  });
  const click = (name) => page.getByRole("button", { name, exact: true }).click();
  await click("Create account");
  await click("Continue");
  const recipient = page.getByPlaceholder("0x… address or pay link");
  await recipient.waitFor();
  assert.equal(await recipient.inputValue(), to);
  const amount = page.locator('input[inputmode="decimal"]');
  assert.equal(await amount.inputValue(), "12.50");
  await amount.fill("100");
  await page.getByText(/inside your session/).waitFor();
  await amount.fill("100.01");
  await page.getByText(/Fingerprint \(over/).waitFor();

  await click("Back to home");
  await click("Receive");
  await click("Amount and sharing options");
  const address = await page.locator("#shareOptions a").innerText();
  const qr = page.getByRole("img", { name: "QR code with your pay link" });
  await qr.waitFor();
  const original = await qr.locator("path").getAttribute("d");
  await amount.fill("12.50");
  await page.waitForFunction((src) => {
    const image = document.querySelector(".payCode path");
    return image && image.getAttribute("d") !== src;
  }, original);
  assert.equal(await decodeQR(page), origin + "/?to=" + address + "&amount=12.50");
  await click("Back to home");
  await click("Lock now");
  await click("Unlock with passkey");
  await click("Receive");
  await click("Amount and sharing options");
  assert.ok((await page.locator("#shareOptions a").innerText()) === address, "same passkey restores same address");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await click("I already have an account");
  await click("Receive");
  await click("Amount and sharing options");
  assert.ok((await page.locator("#shareOptions a").innerText()) === address, "discoverable passkey recovers the address");
  await click("Back to home");
  await click("Account security and session settings");
  await click("Switch or add account");
  await click("Create another account");
  await page.getByRole("heading", { name: "Account created" }).waitFor();
  const second = await page.locator(".uCopy").getAttribute("title");
  assert.notEqual(second, address);
  await click("Continue");
  await click("Account security and session settings");
  await click("Sign out");
  await click("Sign out");
  await click("Unlock with passkey");
  await click("Account security and session settings");
  assert.equal(await page.locator(".uCopy").getAttribute("title"), second);
  assert.deepEqual(unexpected, []);
});

test("a browser without passkey support shows guidance and cannot submit", async (t) => {
  const browser = await openBrowser(t);
  const page = await localPage(browser);
  await page.addInitScript(() => { delete window.PublicKeyCredential; });
  await page.goto(origin);
  await page.getByRole("alert").waitFor();
  assert.equal(await page.locator("button:disabled").count(), 2);
});
