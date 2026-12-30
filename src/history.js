import { parseEventLogs, zeroAddress } from "viem";
import { erc20Abi } from "./abi.js";
import { HISTORY_LIMIT, tokenAmount, transfer } from "./activity.js";

// The default Testnet endpoint rejects wide log ranges. Historical balances
// guide discovery only. A balance change is never a transfer or a receipt.
const WINDOW = 100n;
const OVERLAP = 12n;
const SEARCH_DEPTH = 1048576n;
const PROBE_BUDGET = 48;
const WINDOW_BUDGET = 6;
const hashPattern = /^0x[0-9a-f]{64}$/i;
const same = (a, b) => typeof a === "string" && typeof b === "string" && a.toLowerCase() === b.toLowerCase();

export const historyKey = ({ chainId, token, me }) =>
  ["landfall.activity.v2", chainId, token.toLowerCase(), me.toLowerCase()].join(".");

function matches(candidate, log) {
  return !log.removed && same(log.address, candidate.address) && same(log.transactionHash, candidate.transactionHash) &&
    same(log.blockHash, candidate.blockHash) && log.blockNumber === candidate.blockNumber &&
    log.logIndex === candidate.logIndex && same(log.args.from, candidate.args.from) &&
    same(log.args.to, candidate.args.to) && log.args.value === candidate.args.value;
}

function cached(map, key, load) {
  if (!map.has(key)) map.set(key, load());
  return map.get(key);
}

/** Verify an inclusive window against receipt events and canonical blocks.
 * Records contain a decimal string for display and no JSON-unsafe BigInts. */
export async function recentTransfers(client, config, fromBlock, toBlock, active = () => true) {
  const { token, me, decimals, faucet, pair } = config;
  if (fromBlock < 0n || toBlock < fromBlock || toBlock - fromBlock >= WINDOW) throw Error("Invalid history range");
  const query = { address: token, event: transfer, strict: true, fromBlock, toBlock };
  const pages = await Promise.allSettled([{ to: me }, { from: me }].map((args) => client.getLogs({ ...query, args })));
  let incomplete = pages.some((page) => page.status === "rejected");
  const candidates = new Map();
  for (const page of pages) {
    if (page.status !== "fulfilled") continue;
    for (const log of page.value) {
      const { from, to, value } = log.args ?? {};
      if (log.removed || !same(log.address, token) || !(value > 0n) || same(from, me) === same(to, me) ||
        same(to, zeroAddress) || same(to, pair) || same(to, faucet)) continue;
      if (!hashPattern.test(log.transactionHash) || !hashPattern.test(log.blockHash) ||
        !Number.isSafeInteger(log.logIndex) || log.logIndex < 0 || typeof log.blockNumber !== "bigint" ||
        log.blockNumber < fromBlock || log.blockNumber > toBlock) {
        incomplete = true;
        continue;
      }
      candidates.set(log.transactionHash.toLowerCase() + ":" + log.logIndex, log);
    }
  }

  const receipts = new Map(), blocks = new Map(), entries = [];
  const sorted = [...candidates.values()].sort((a, b) => Number(b.blockNumber - a.blockNumber) || b.logIndex - a.logIndex);
  for (const candidate of sorted.slice(0, HISTORY_LIMIT)) {
    if (!active()) break;
    const { transactionHash: hash, blockNumber, blockHash, logIndex, args: { from, to, value } } = candidate;
    try {
      const receipt = await cached(receipts, hash, () => client.getTransactionReceipt({ hash }));
      if (!active()) break;
      if (receipt.status !== "success" || !same(receipt.transactionHash, hash) ||
        receipt.blockNumber !== blockNumber || !same(receipt.blockHash, blockHash)) throw Error("Unconfirmed activity");
      const logs = parseEventLogs({ abi: [transfer], logs: receipt.logs, strict: true });
      if (!logs.some((log) => matches(candidate, log))) throw Error("Missing transfer event");
      const funding = same(receipt.to, faucet) && (same(from, faucet) || same(from, zeroAddress));
      if (!funding && (same(from, zeroAddress) || same(from, faucet))) continue;
      const block = await cached(blocks, blockNumber, () => client.getBlock({ blockNumber }));
      if (block.number !== blockNumber || !same(block.hash, blockHash) || !block.timestamp) throw Error("Block changed");
      entries.push({
        id: hash.toLowerCase() + ":" + logIndex, hash, logIndex, blockNumber: String(blockNumber), blockHash,
        at: Number(block.timestamp) * 1000, from, to, amount: tokenAmount(value, decimals), exact: true,
        type: funding ? "faucet" : same(to, me) ? "in" : "out",
        via: same(from, pair) ? "agora" : undefined,
      });
    } catch {
      // A delayed receipt cannot invalidate another independently proven row.
      incomplete = true;
    }
  }
  return { entries, incomplete, capped: sorted.length > HISTORY_LIMIT };
}

/** One reader per signed-in account. Search intervals are (low, high].
 * The stack survives partial pages, while a new session starts at the last
 * completed checkpoint. Equal endpoints can hide round trips, so history is
 * always described as partial. No continuous historical polling. */
export function historyReader(client, config, active, checkpoint = null) {
  const stack = [];
  const balances = new Map();
  let scanned = checkpoint;
  let recentHead;
  let older;
  let completed;
  const balance = async (blockNumber) => {
    if (!balances.has(blockNumber)) {
      const value = await client.readContract({
        address: config.token, abi: erc20Abi, functionName: "balanceOf", args: [config.me], blockNumber,
      });
      if (typeof value !== "bigint") throw Error("Unavailable historical balance");
      balances.set(blockNumber, value);
    }
    return balances.get(blockNumber);
  };

  return async function sync(publish, loadOlder = false) {
    if (await client.getChainId() !== config.chainId) throw Error("Wrong history network");
    if (!active()) return;
    const head = (await client.getBlock({ blockTag: "finalized" })).number;
    if (typeof head !== "bigint" || head < 0n) throw Error("No finalized block");
    if (!active()) return;
    if (scanned > head || recentHead > head) {
      scanned = null;
      recentHead = older = completed = undefined;
      stack.length = 0;
      balances.clear();
    }
    let windows = WINDOW_BUDGET;
    let remaining = HISTORY_LIMIT;
    const read = async (from, to) => {
      const page = await recentTransfers(client, config, from, to, active);
      if (!active()) return;
      windows--;
      remaining -= page.entries.length;
      publish(page, from, to);
      if (page.incomplete) throw Error("Partial history");
    };

    const first = head >= WINDOW ? head - WINDOW + 1n : 0n;
    if (head !== recentHead) {
      const tail = recentHead == null ? first : recentHead - OVERLAP + 1n;
      await read(tail > first ? tail : first, head);
      if (!active()) return;
      const start = recentHead ?? scanned;
      const floor = first > SEARCH_DEPTH ? first - SEARCH_DEPTH : 0n;
      if (first > 1n && (start == null || start < first - 1n)) {
        const low = start != null && start > floor ? start : floor;
        stack.push([low, first - 1n]);
      }
      older ??= first - 1n;
      recentHead = head;
    }
    if (loadOlder && !stack.length && older >= 0n) {
      // Explicit sequential pages also find offsetting transfers where a
      // balance-guided scan has no signal.
      while (windows && remaining > 0 && active() && older >= 0n) {
        const from = older >= WINDOW ? older - WINDOW + 1n : 0n;
        await read(from, older);
        older = from - 1n;
      }
    }
    let probes = 0;
    while (active() && windows && remaining > 0 && stack.length && probes < PROBE_BUDGET) {
      const [low, high] = stack.at(-1);
      if (high - low <= WINDOW) {
        await read(low + 1n, high);
        stack.pop();
        continue;
      }
      const mid = (low + high) / 2n;
      const left = await balance(low);
      if (!active()) return;
      const right = await balance(high);
      if (!active()) return;
      const middle = await balance(mid);
      probes += 1;
      stack.pop();
      if (left !== middle) stack.push([low, mid]);
      if (middle !== right) stack.push([mid, high]);
    }
    if (!stack.length) {
      scanned = recentHead;
      completed = String(scanned);
      balances.clear();
    }
    return { checkpoint: completed, more: stack.length > 0 || older >= 0n, searching: stack.length > 0 };
  };
}
