import assert from "node:assert/strict";
import test from "node:test";
import { encodeAbiParameters, padHex, toEventSelector, zeroAddress } from "viem";
import { incomingReader } from "../src/incoming.js";

const addr = (digit) => "0x" + digit.repeat(40);
const hex = (digit) => "0x" + digit.repeat(64);
const token = addr("1"), me = addr("2"), sender = addr("3"), faucet = addr("4");
const chainId = 10143, hash = hex("a"), blockHash = hex("b");
const args = { from: sender, to: me, value: 12500001n };
const event = { transactionHash: hash, blockNumber: 501n, blockHash, logIndex: 2, address: token, args };

function raw({ args: { from, to, value }, ...log }) {
  return { ...log,
    topics: [toEventSelector("Transfer(address,address,uint256)"), padHex(from, { size: 32 }), padHex(to, { size: 32 })],
    data: encodeAbiParameters([{ type: "uint256" }], [value]) };
}

function setup() {
  const state = {
    chainId, head: 500n, logs: [event], active: true, reads: 0, ranges: [],
    receipt: { transactionHash: hash, blockNumber: 501n, blockHash, status: "success", logs: [raw(event)] },
    block: { hash: blockHash, number: 501n, timestamp: 1750000000n },
  };
  const client = {
    getChainId: async () => state.chainId,
    getBlockNumber: async () => state.head,
    async getLogs(query) {
      state.ranges.push(query);
      if (state.fail) throw Error("Offline");
      return state.logs;
    },
    async getTransactionReceipt() {
      state.reads++;
      if (state.delay) throw Error("Pending");
      return state.receipt;
    },
    getBlock: async () => state.block,
  };
  const read = incomingReader(client, { token, me, chainId, faucet }, () => state.active);
  state.poll = () => read(6);
  return state;
}

test("fresh chain head excludes previous payments, self, mint, faucet, zero, removed, foreign and unrelated logs", async () => {
  const s = setup();
  assert.deepEqual(await s.poll(), []);
  assert.equal(s.ranges.length, 0);
  s.head++;
  s.logs = [
    { ...event, blockNumber: 500n }, { ...event, blockNumber: 502n }, { ...event, removed: true },
    { ...event, address: sender }, { ...event, logIndex: null },
    ...[{ from: me }, { from: zeroAddress }, { from: faucet }, { to: sender }, { value: 0n }]
      .map((change) => ({ ...event, args: { ...args, ...change } })),
  ];
  assert.deepEqual(await s.poll(), []);
  assert.equal(s.reads, 0);
  assert.equal(s.ranges[0].address, token);
  assert.deepEqual(s.ranges[0].args, { to: me });
  assert.equal(s.ranges[0].fromBlock, 501n);
});

test("canonical incoming AUSD logged once per transaction index with the exact block time and amount", async () => {
  const s = setup();
  await s.poll();
  s.head++;
  s.logs.push(event);
  s.receipt.logs.push(raw(event), raw({ ...event, logIndex: 5 }), raw({ ...event, logIndex: 6, address: sender }));
  const rows = await s.poll();
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], { id: hash + ":2", type: "in", hash, logIndex: 2, at: 1750000000000,
    from: sender, to: me, amount: "12.500001" });
  assert.equal(rows[1].id, hash + ":5");
  assert.deepEqual(await s.poll(), []);
  assert.equal(s.reads, 1);
});

test("receipt reverts, mismatched logs, transaction identities, block forks and wrong networks cannot confirm", async () => {
  const s = setup();
  s.chainId = 1;
  await assert.rejects(s.poll(), /network/);
  s.chainId = chainId;
  await s.poll();
  s.head++;
  s.receipt.transactionHash = hex("d");
  await assert.rejects(s.poll(), /confirmation/);
  s.receipt.transactionHash = hash;
  s.block.hash = hex("e");
  await assert.rejects(s.poll(), /confirmation/);
  s.chainId = 1;
  await assert.rejects(s.poll(), /network/);
  for (const change of [{ status: "reverted" }, { logs: [] },
    ...[{ address: me }, { removed: true }, { logIndex: 6 }, { transactionHash: hex("d") },
      { args: { ...args, to: sender } }, { args: { ...args, value: 10n } }]
      .map((item) => ({ logs: [raw({ ...event, ...item })] }))]) {
    const row = setup();
    await row.poll();
    row.head++;
    Object.assign(row.receipt, change);
    assert.deepEqual(await row.poll(), []);
  }
});

test("RPC retry keeps the cursor, catches up in bounded ranges and retains a delayed receipt", async () => {
  const s = setup();
  await s.poll();
  s.head = 840n;
  s.fail = true;
  await assert.rejects(s.poll(), /Offline/);
  s.fail = false;
  s.delay = true;
  await assert.rejects(s.poll(), /confirmation/);
  s.logs = [];
  s.delay = false;
  assert.equal((await s.poll())[0].amount, "12.500001");
  assert.equal(s.ranges[0].fromBlock, s.ranges[1].fromBlock);
  assert.ok(s.ranges[2].fromBlock > s.ranges[1].fromBlock);
  assert.ok(s.ranges.every((r) => r.toBlock - r.fromBlock < 100n));
});

test("locking during an in-flight poll discards the response", async () => {
  const s = setup();
  await s.poll();
  s.head++;
  const pending = s.poll();
  s.active = false;
  assert.deepEqual(await pending, []);
  assert.equal(s.reads, 0);
});
