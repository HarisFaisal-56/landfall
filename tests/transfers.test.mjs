import assert from "node:assert/strict";
import { test } from "node:test";
import { runnerImport } from "vite";

// Use Vite's normal ESM resolution for the client modules, without the local API or .env files.
const { module: chain } = await runnerImport("./src/chain.js", { configFile: false, envDir: false });
const to = "0x" + "2".repeat(40);
const pair = { address: "pair", other: "input-token" };

function harness(t, allowance, status = "success") {
  const calls = [];
  t.mock.method(chain.publicClient, "readContract", async ({ functionName }) => {
    calls.push(functionName);
    if (functionName === "allowance") return allowance;
    assert.equal(functionName, "getAmountsOut");
    return [1000n, 2000n];
  });
  t.mock.method(chain.publicClient, "waitForTransactionReceipt", async ({ hash }) => {
    calls.push("receipt:" + hash);
    return { status, transactionHash: hash };
  });
  const wallet = {
    account: { address: "sender" },
    async writeContract({ functionName, args }) {
      calls.push(functionName);
      if (functionName === "transfer") assert.deepEqual(args, [to, 1000n]);
      if (functionName === "approve") assert.deepEqual(args, [pair.address, 1000n]);
      if (functionName === "swapExactTokensForTokens") {
        assert.deepEqual(args.slice(0, 2), [1000n, 1994n]);
        assert.equal(args[2][0], pair.other);
        assert.equal(args[3], to);
      }
      return functionName;
    },
  };
  return { calls, wallet };
}

test("AUSD waits for a successful transfer receipt", async (t) => {
  const { calls, wallet } = harness(t);
  const result = await chain.sendAusd(wallet, to, 1000n);
  assert.deepEqual(calls, ["transfer", "receipt:transfer"]);
  assert.equal(result.received, 1000n);
});

test("reverted transfers do not return success", async (t) => {
  const { wallet } = harness(t, 0n, "reverted");
  await assert.rejects(chain.sendAusd(wallet, to, 1000n), /reverted/);
});

for (const allowance of [0n, 1000n]) {
  test(`settlement checks allowance ${allowance}, quotes and sends to the recipient`, async (t) => {
    const { calls, wallet } = harness(t, allowance);
    await chain.sendViaInstantSettlement(wallet, { pair }, to, 1000n);
    assert.deepEqual(calls, [
      "allowance", ...(allowance ? [] : ["approve", "receipt:approve"]),
      "getAmountsOut", "swapExactTokensForTokens", "receipt:swapExactTokensForTokens",
    ]);
  });
}
