import assert from "node:assert/strict";
import test from "node:test";
import { encodeAbiParameters, padHex, toEventSelector } from "viem";
import { allowance, mergeActivity, readActivity, receiptUnits, tokenAmount, transferDate } from "../src/activity.js";
import { historyReader, recentTransfers } from "../src/history.js";

const token = "0x" + "1".repeat(40);
const me = "0x" + "2".repeat(40);
const other = "0x" + "3".repeat(40);
const hash = "0x" + "4".repeat(64);

test("faucet and swap amounts only count AUSD paid to the actual recipient", () => {
  const event = {
    address: token,
    topics: [toEventSelector("Transfer(address,address,uint256)"), padHex(other, { size: 32 }), padHex(me, { size: 32 })],
    data: encodeAbiParameters([{ type: "uint256" }], [12340000n]),
  };
  const logs = [event, { ...event, address: other }, { ...event, removed: true }];
  assert.equal(receiptUnits(logs, token, me), 12340000n);
  assert.equal(receiptUnits(logs, token, other), 0n);
  const saved = readActivity(JSON.stringify([{ type: "faucet", amount: null, hash, id: hash }]));
  assert.equal(saved[0].amount, null);
  const updated = mergeActivity(saved, [{ ...saved[0], amount: "12.34", exact: true }]);
  assert.equal(updated.length, 1);
  assert.equal(updated[0].amount, "12.34");
});

test("session meter uses exact signing units, configured limit and deadline", () => {
  const now = Date.now();
  assert.deepEqual(allowance(25000000n, 100, 6, now + 720000, now),
    { limit: 100000000n, remaining: 75000000n, minutes: 12, ticks: 36 });
  assert.equal(allowance(1n, 20, 18, now + 1, now).remaining, 19999999999999999999n);
  assert.equal(allowance(999999n, 1, 6, now + 1, now).ticks, 1);
  assert.equal(allowance(0n, 25, 6, now + 1, now).minutes, 1);
  assert.equal(allowance(0n, 25, 6, now, now).remaining, 0n);
  assert.equal(allowance(31000000n, 25, 6, now + 1, now).ticks, 0);
  assert.equal(allowance(0n, 0, 6, now + 1, now).ticks, 0);
  assert.equal(tokenAmount(40000000000000000000000001n, 6), "40,000,000,000,000,000,000.000001");
  assert.equal(tokenAmount(50000n, 6), "0.05");
});

test("legacy observations retain their recorded time and never acquire a receipt or sender", () => {
  const [entry] = readActivity('[{"type":"in","amount":"1.20","id":"1760000000000-0.5"}]');
  assert.equal(entry.at, 1760000000000);
  assert.equal(entry.hash, null);
  assert.equal(entry.from, null);
  assert.throws(() => readActivity("{}"));
  assert.throws(() => readActivity('[{"type":"in","id":"x","amount":"fake"}]'));
  assert.equal(transferDate(null, Date.now()), null);
  const today = new Date(2026, 0, 1, 1).getTime();
  const yesterday = transferDate(new Date(2025, 11, 31, 23, 2).getTime(), today);
  assert.equal(yesterday.day, "Yesterday");
  assert.equal(yesterday.clock, "23:02");
});

test("history uses bounded account-specific AUSD logs, block times and unique event indexes", async () => {
  const log = {
    address: token, args: { from: other, to: me, value: 1000001n },
    transactionHash: hash, blockNumber: 499n, blockHash: hash, logIndex: 2,
  };
  let blocks = 0;
  const client = {
    getBlockNumber: async () => 500n,
    getLogs: async ({ address, args, fromBlock, toBlock, event }) => {
      assert.deepEqual([address, fromBlock, toBlock, event.name], [token, 401n, 500n, "Transfer"]);
      if (args.to === me) return [log, { ...log, logIndex: 4 }, { ...log, removed: true },
        { ...log, address: other }, { ...log, args: { ...log.args, from: me } }];
      assert.equal(args.from, me);
      return [{ ...log, transactionHash: "0x" + "5".repeat(64), args: { from: me, to: other, value: 2500000n } }];
    },
    getTransactionReceipt: async ({ hash: tx }) => {
      const outgoing = tx !== hash;
      const logs = (outgoing ? [2] : [2, 4]).map((logIndex) => ({
        address: token, blockHash: hash, blockNumber: 499n, logIndex, transactionHash: tx,
        topics: [toEventSelector("Transfer(address,address,uint256)"), padHex(outgoing ? me : other), padHex(outgoing ? other : me)],
        data: encodeAbiParameters([{ type: "uint256" }], [outgoing ? 2500000n : 1000001n]),
      }));
      return { transactionHash: tx, blockHash: hash, blockNumber: 499n, status: "success", logs };
    },
    getBlock: async ({ blockNumber }) => {
      blocks++;
      assert.equal(blockNumber, 499n);
      return { timestamp: 1700000000n, hash, number: blockNumber };
    },
  };
  const config = { token, me, decimals: 6, chainId: 10143 };
  const { entries: events, incomplete } = await recentTransfers(client, config, 401n, 500n);
  assert.equal(incomplete, false);
  assert.equal(blocks, 1);
  assert.equal(events.length, 3);
  assert.equal(events[0].at, 1700000000000);
  assert.equal(events[0].amount, "1.000001");
  assert.equal(events[2].type, "out");
  assert.equal(events[2].amount, "2.50");
  assert.equal(mergeActivity(events, events).length, 3);
  const receipt = { id: "local", hash: events[2].hash, at: 1700000001000, type: "out", amount: "2.50" };
  const merged = mergeActivity([receipt], events);
  assert.equal(merged.length, 3);
  assert.equal(merged[0], receipt);
  const offline = { getChainId: async () => 10143, getBlock: async () => { throw Error("offline"); } };
  await assert.rejects(historyReader(offline, config, () => true)(() => {}), /offline/);
});
