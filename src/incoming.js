import { parseEventLogs, zeroAddress } from "viem";
import { tokenAmount, transfer } from "./activity.js";

const same = (a, b) => typeof a === "string" && a.toLowerCase() === b.toLowerCase();
const hashPattern = /^0x[0-9a-f]{64}$/i;

function incoming(log, token, me, faucet) {
  const { from, to, value } = log.args ?? {};
  return !log.removed && same(log.address, token) && same(to, me) && value > 0n &&
    /^0x[0-9a-f]{40}$/i.test(from) && !same(from, me) && !same(from, zeroAddress) && !same(from, faucet) &&
    Number.isSafeInteger(log.logIndex) && log.logIndex >= 0 && hashPattern.test(log.transactionHash) &&
    hashPattern.test(log.blockHash);
}

// Filtered logs are hints. Only the successful receipt in the canonical block
// can supply the amount, sender and indexed activity entries.
async function verify(client, candidate, { token, me, faucet, decimals }, active) {
  const { transactionHash: hash, blockNumber, blockHash } = candidate;
  const receipt = await client.getTransactionReceipt({ hash });
  if (!active() || receipt.status === "reverted") return [];
  if (receipt.status !== "success" || !same(receipt.transactionHash, hash) ||
    receipt.blockNumber !== blockNumber || !same(receipt.blockHash, blockHash)) throw Error("Unconfirmed receipt");
  const events = parseEventLogs({ abi: [transfer], logs: receipt.logs, strict: true });
  const matches = events.filter((log) => incoming(log, token, me, faucet) &&
    same(log.transactionHash, hash) && log.blockNumber === blockNumber && same(log.blockHash, blockHash));
  if (!matches.some((log) => log.logIndex === candidate.logIndex && same(log.args.from, candidate.args.from)
    && log.args.value === candidate.args.value)) return [];

  const block = await client.getBlock({ blockNumber });
  if (block.number !== blockNumber || !same(block.hash, blockHash) || !block.timestamp) throw Error("Block changed");
  const entries = new Map();
  for (const { logIndex, args: { from, to, value } } of matches) {
    const id = hash + ":" + logIndex;
    entries.set(id, { id, hash, logIndex, from, to, at: Number(block.timestamp) * 1000,
      type: "in", amount: tokenAmount(value, decimals) });
  }
  return [...entries.values()];
}

// Each visit has a fresh high-water mark. Re-read a short overlap for slow log
// indexes and keep outstanding receipt checks even after their blocks age out.
export function incomingReader(client, config, active = () => true) {
  let first, next;
  const waiting = new Map();
  const finished = new Set();
  return async function poll(decimals) {
    const [chain, head] = await Promise.all([client.getChainId(), client.getBlockNumber({ cacheTime: 0 })]);
    if (chain !== config.chainId) throw Error("Wrong network");
    if (!active()) return [];
    if (first == null) first = next = head + 1n;
    if (decimals == null || head < first) return [];

    const fromBlock = next - 12n > first ? next - 12n : first;
    const toBlock = head < fromBlock + 99n ? head : fromBlock + 99n;
    if (fromBlock > toBlock) return [];
    const logs = await client.getLogs({
      address: config.token, event: transfer, args: { to: config.me }, strict: true, fromBlock, toBlock,
    });
    if (!active()) return [];
    for (const log of logs) {
      if (log.blockNumber == null || log.blockNumber < fromBlock || log.blockNumber > toBlock ||
        !incoming(log, config.token, config.me, config.faucet)) continue;
      const key = log.transactionHash.toLowerCase();
      if (!finished.has(key)) waiting.set(key, log);
    }
    next = toBlock + 1n;

    const entries = [];
    for (const [key, candidate] of waiting) {
      if (!active()) return [];
      try {
        const rows = await verify(client, candidate, { ...config, decimals }, active);
        if (!active()) return [];
        entries.push(...rows);
        finished.add(key);
        waiting.delete(key);
      } catch {
        // A delayed receipt must not block another payment in the same range.
      }
    }
    if (!entries.length && waiting.size) throw Error("Waiting for confirmation");
    return entries;
  };
}
