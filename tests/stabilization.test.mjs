import assert from "node:assert/strict";
import test from "node:test";
import { runnerImport } from "vite";
import { historyReader, historyKey, recentTransfers } from "../src/history.js";
import { mergeActivity } from "../src/activity.js";
import { canResume, unsignedDraft } from "../src/paymentDraft.js";
import { fundingError } from "../src/payment.js";
import { ledger } from "./ledger.mjs";

const address = (n) => "0x" + n.repeat(40);
const token = address("a"), me = address("b"), to = address("c");
const config = { token, me, decimals: 6, chainId: 10143, pair: address("d"), faucet: address("e") };
const row = { from: me, to, height: 950, tx: 1, units: "12000001" };
const active = () => true;

test("incremental history restores a sparse transfer, reuses checkpoints and avoids unbounded reads", async () => {
  const data = { initial: { [me]: "80000000" }, rows: [row], head: 300000 };
  const rpc = ledger(token, data);
  const reader = historyReader(rpc, config, active);
  const entries = [];
  const publish = (page) => entries.push(...page.entries);
  const result = await reader(publish);
  assert.equal(entries[0].amount, "12.000001");
  assert.equal(entries[0].type, "out");
  assert.equal(result.checkpoint, String(data.head));
  assert.ok(data.probes <= 20 && data.windows <= 4);
  const counts = [data.probes, data.windows, data.receipts];
  await reader(publish);
  assert.deepEqual([data.probes, data.windows, data.receipts], counts);
  data.head += 1;
  await historyReader(rpc, config, active, BigInt(result.checkpoint))(publish);
  assert.equal(data.probes, counts[0]);
  assert.equal(data.windows, counts[1] + 2);
  assert.equal(data.receipts, 1);
});

test("net-zero gaps have a bounded sequential path and receipt events keep independent indexes", async () => {
  const state = { initial: { [me]: "80000000" }, head: 1300, rows: [
    row, { ...row, index: 3 }, { ...row, tx: 2, height: 961, from: to, to: me, units: "24000002" },
  ] };
  const reader = historyReader(ledger(token, state), config, active);
  let rows = [];
  const publish = ({ entries }) => { rows = mergeActivity(rows, entries); };
  await reader(publish);
  assert.equal(rows.length, 0);
  await reader(publish, true);
  assert.equal(rows.length, 3);
  assert.equal(state.receipts, 2);
  assert.equal(rows[0].type, "in");
  assert.deepEqual(rows.slice(1).map((r) => r.logIndex), [3, 0]);
  const { hash, amount } = rows[1];
  const local = { type: "out", to, hash, amount, id: hash, ms: 70 };
  assert.equal(mergeActivity([local], rows).length, 3);
  assert.equal(mergeActivity(rows, [local]).length, 3);
});

test("mismatched chain, receipt, event or block cannot establish payment history", async () => {
  const state = { initial: {}, head: 1000, rows: [row], chainId: 1 };
  const rpc = ledger(token, state);
  await assert.rejects(historyReader(rpc, config, active)(() => {}), /network/);
  assert.equal(state.windows, undefined);
  for (const patch of [{ status: "reverted" }, { transactionHash: token }, { blockNumber: 1n },
    { blockHash: token }, { logs: [] }]) {
    const getTransactionReceipt = async (args) => ({ ...await rpc.getTransactionReceipt(args), ...patch });
    const result = await recentTransfers({ ...rpc, getTransactionReceipt }, config, 901n, 1000n);
    assert.deepEqual(result.entries, []);
    assert.ok(result.incomplete);
  }
  const getBlock = async (args) => ({ ...await rpc.getBlock(args), hash: token });
  assert.ok((await recentTransfers({ ...rpc, getBlock }, config, 901n, 1000n)).incomplete);
  assert.notEqual(historyKey(config), historyKey({ ...config, me: to }));
  assert.notEqual(historyKey(config), historyKey({ ...config, token: to }));
  assert.notEqual(historyKey(config), historyKey({ ...config, chainId: 1 }));
});

test("activity isolates additional wallets, excludes internal pair transfers and labels settlement receipts", async () => {
  const owner = address("7");
  const rows = [{ ...row, from: owner, to: config.pair }, { ...row, tx: 2, from: config.pair, to: owner, units: 13 },
    { ...row, tx: 3, from: owner, units: 1 }, row];
  const events = await recentTransfers(ledger(token, { rows }), { ...config, me: owner }, 901n, 1000n);
  assert.equal(events.entries.length, 2);
  assert.equal(events.entries.find((e) => e.type === "in").via, "agora");
  assert.equal(events.entries.find((e) => e.type === "out").amount, "0.000001");
});

test("a draft carries only unsigned intent, expires and is bound to one network, token, wallet and precision", () => {
  const identity = { owner: me, ...config };
  const draft = unsignedDraft({ ...identity, to, amount: "0.123456", swap: true, hidden: false,
    signed: true, quote: {}, session: {}, approved: true }, 1000);
  assert.deepEqual(Object.keys(draft).sort(), ["amount", "chainId", "expiresAt", "hidden", "owner", "swap", "to", "token"]);
  assert.ok(canResume(draft, identity, 2000));
  assert.equal(canResume(draft, identity, draft.expiresAt), false);
  for (const mismatch of [{ owner: to }, { chainId: 1 }, { token: me }, { decimals: 5 }])
    assert.equal(canResume(draft, { ...identity, ...mismatch }, 2000), false);
  assert.equal(canResume({ ...draft, to: me }, identity, 2000), false);
});

test("the swapper role, ERC-20 allowance, paused state and CTK funds have independent failure semantics", async (t) => {
  const { module: chain } = await runnerImport("./src/chain.js", { configFile: false, envDir: false });
  const tokens = { pair: { address: config.pair, other: to, otherDecimals: 18 } };
  const account = { via: "agora", units: 5000000000000000001n };
  let role = true;
  t.mock.method(chain.publicClient, "readContract", async ({ functionName, args }) => {
    if (functionName === "hasRole") {
      assert.deepEqual(args, ["APPROVED_SWAPPER", me]);
      if (role == null) throw Error("network");
      return role;
    }
    if (functionName === "allowance") {
      assert.deepEqual(args, [me, config.pair]);
      return 0n;
    }
    assert.equal(functionName, "isPaused");
    return false;
  });
  const check = async (other) => fundingError(account, tokens, {
    other, mon: 1n, ...await chain.loadEligibility(me, tokens),
  });
  assert.equal(await check(account.units), "");
  assert.match(await check(account.units - 1n), /5\.000000000000000001/);
  assert.match(await check(null), /Unable to check/);
  role = false;
  assert.match(await check(account.units), /isn’t approved/);
  role = null;
  assert.match(await check(account.units), /Couldn’t verify/);
  assert.doesNotMatch(await check(account.units), /isn’t approved/);
});
