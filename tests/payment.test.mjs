import assert from "node:assert/strict";
import test from "node:test";
import { encodeAbiParameters, maxUint256, padHex, parseUnits, toEventSelector } from "viem";
import { receiptUnits } from "../src/activity.js";
import { friendlyError } from "../src/format.js";
import { runnerImport } from "vite";
import { fundingError, paymentRecipient, paymentUnits, quotePayment, recipientError } from "../src/payment.js";

const me = "0x" + "a".repeat(40);
const to = "0x" + "1".repeat(40);
const link = "https://example.invalid/?to=" + to;
const tokens = { ausdDecimals: 6, pair: { otherDecimals: 18, otherSymbol: "CTK" } };
const { module: chain } = await runnerImport("./src/chain.js", { configFile: false, envDir: false });

test("untrusted request metadata and private error details never become payment instructions", () => {
  for (const key of ["chain", "network", "token", "currency", "asset", "chainId", "recipient"]) {
    assert.equal(paymentRecipient(link + "&" + key + "=other"), null);
  }
  assert.equal(paymentRecipient("https://name@example.invalid/?to=" + to), null);
  assert.deepEqual(paymentRecipient("  " + to + "  "), { to, amount: "" });
  assert.equal(paymentUnits(maxUint256.toString(), 0), maxUint256);
  assert.equal(paymentUnits((maxUint256 + 1n).toString(), 0), null);
  assert.doesNotMatch(friendlyError(Error("unexpected provider details 123")), /details|123/);
});

test("direct AUSD confirmation only counts the sender’s transfers to the selected recipient", () => {
  const token = "0x" + "b".repeat(40);
  const event = (from, target) => ({
    address: token, data: encodeAbiParameters([{ type: "uint256" }], [37n]),
    topics: [toEventSelector("Transfer(address,address,uint256)"), padHex(from), padHex(target)],
  });
  const unrelated = [event(token, to), event(me, token), { ...event(me, to), removed: true },
    { ...event(me, to), address: me }];
  assert.equal(receiptUnits(unrelated, token, to, me), 0n);
  assert.equal(receiptUnits([...unrelated, event(me, to)], token, to, me), 37n);
});

test("missing receipt identity or ambiguous status is neither a settlement nor a known revert", async (t) => {
  const wallet = { writeContract: async () => "0xabc" };
  for (const receipt of [{ status: "success" }, { status: "pending", transactionHash: "0xabc" }]) {
    const mock = t.mock.method(chain.publicClient, "waitForTransactionReceipt", async () => receipt);
    await assert.rejects(chain.sendAusd(wallet, to, 10n), (e) => !e.reverted && /replaced|unavailable/.test(e.message));
    mock.mock.restore();
  }
});

test("payment fields and links cannot silently change the intended value", () => {
  for (const input of ["12,50", "1e3", "0", "0.0000001", "-1", ".5", "1.2.3", "5.", "12 USD", "9".repeat(79)]) {
    assert.equal(paymentUnits(input, 6), null);
    assert.ok(paymentRecipient(link + "&amount=" + encodeURIComponent(input)).invalidAmount);
  }
  assert.equal(paymentUnits("0.000001", 6), 1n);
  assert.equal(paymentUnits("123456789.012345", 6), 123456789012345n);
  assert.deepEqual(paymentRecipient(link + "&amount=12.50"), { to, amount: "12.50" });
  assert.equal(paymentRecipient(link + "&to=" + me), null);
  assert.equal(paymentRecipient("javascript:pay?to=" + me), null);
  assert.ok(paymentRecipient(link + "&amount=25&amount=40").invalidAmount);
  for (const input of ["", me, "0x" + "0".repeat(40), "0x1234", "0x48A1…D7B2"]) assert.ok(recipientError(input, me));
  assert.equal(recipientError(to, me), "");
});

test("CTK cost uses each token's native units and verifies the final output", async () => {
  const calls = [];
  const result = await quotePayment(25000000n, tokens, 976562n, async (_, units) => {
    calls.push(units);
    return units * 1000n / (1024n * 10n ** 12n);
  });
  assert.equal(result.rate, "1.024");
  assert.ok(result.units >= parseUnits("25.6", 18));
  assert.equal(calls.at(-1), result.units);
  assert.ok(calls.length <= 6);
  await assert.rejects(quotePayment(10n, tokens, 0n, async () => 1n));
  await assert.rejects(quotePayment(10n, tokens, 1000000n, async () => 11n), /exact quote/);
});

test("both funding paths enforce the correct balance, gas and pair eligibility", () => {
  const direct = { value: 10n, via: "ausd" };
  const swap = { value: 10n, via: "agora", units: 500n };
  const bal = { ausd: 10n, mon: 1n, approved: true, other: 500n, paused: false, allowance: 0n };
  assert.equal(fundingError(direct, tokens, bal), "");
  assert.equal(fundingError(swap, tokens, bal), "");
  assert.match(fundingError(direct, tokens, { ...bal, ausd: 9n }), /AUSD/);
  assert.match(fundingError(swap, tokens, { ...bal, other: 499n }), /CTK/);
  assert.match(fundingError(swap, tokens, { ...bal, mon: 0n }), /MON/);
  assert.match(fundingError(swap, tokens, { ...bal, approved: false }), /approved/);
  assert.match(fundingError(swap, tokens, { ...bal, paused: true }), /paused/);
  assert.match(fundingError(swap, {}, bal), /unavailable/);
});

test("reverted approval or expiry after approval stops before the CTK swap", async (t) => {
  const writes = [];
  const wallet = { account: { address: me }, async writeContract({ functionName }) {
    writes.push(functionName);
    return "0xabc";
  } };
  let status = "reverted";
  t.mock.method(chain.publicClient, "readContract", async ({ functionName }) => functionName === "allowance" ? 0n : [10n, 8n]);
  t.mock.method(chain.publicClient, "waitForTransactionReceipt", async ({ hash }) => ({ status, transactionHash: hash }));
  const reviewed = { value: 8n, checkSession() {} };
  await assert.rejects(chain.sendViaInstantSettlement(wallet, tokens, to, 10n, 0n, reviewed), /approval was reverted/);
  status = "success";
  let checks = 0;
  reviewed.checkSession = () => { if (++checks === 2) throw Error("expired"); };
  await assert.rejects(chain.sendViaInstantSettlement(wallet, tokens, to, 10n, 0n, reviewed), /expired/);
  assert.deepEqual(writes, ["approve", "approve"]);
});

test("a successful replacement receipt cannot settle the original transfer", async (t) => {
  const wallet = { writeContract: async () => "0xabc" };
  t.mock.method(chain.publicClient, "waitForTransactionReceipt", async () => ({ status: "success", transactionHash: "0xdef" }));
  await assert.rejects(chain.sendAusd(wallet, to, 10n), /replaced/);
});
