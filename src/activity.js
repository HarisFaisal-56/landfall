import { formatUnits, parseAbiItem, parseEventLogs, parseUnits } from "viem";

export const HISTORY_LIMIT = 30;
export const transfer = parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 value)");
const hashPattern = /^0x[\da-f]{64}$/i;
const addressPattern = /^0x[\da-f]{40}$/i;

export function tokenAmount(units, decimals, compact = false) {
  const [whole, part = ""] = formatUnits(units, decimals).split(".");
  const grouped = BigInt(whole).toLocaleString("en-US");
  return compact && !part ? grouped : grouped + "." + part.padEnd(2, "0");
}

// A faucet balance delta can include unrelated deposits, and the swap quote
// can differ from execution. Only count the receipt's AUSD paid to this target.
export function receiptUnits(logs, token, target, sender) {
  const events = parseEventLogs({ abi: [transfer], logs, strict: true });
  return events.reduce((sum, log) => {
    if (log.removed || log.address.toLowerCase() !== token.toLowerCase()
      || log.args.to.toLowerCase() !== target.toLowerCase()
      || (sender && log.args.from.toLowerCase() !== sender.toLowerCase())) return sum;
    return sum + log.args.value;
  }, 0n);
}

export function allowance(spent, limitUsd, decimals, expiresAt, now) {
  const limit = parseUnits(String(limitUsd), decimals);
  const minutes = Math.max(0, Math.ceil((expiresAt - now) / 60000));
  const remaining = minutes && spent < limit ? limit - spent : 0n;
  const ticks = limit > 0n ? Number((remaining * 48n + limit - 1n) / limit) : 0;
  return { limit, remaining, minutes, ticks };
}

export function transferDate(time, now) {
  if (!time) return null;
  const date = new Date(time);
  const today = new Date(now);
  const yesterday = new Date(now);
  yesterday.setDate(today.getDate() - 1);
  const day = date.toDateString() === today.toDateString() ? "Today"
    : date.toDateString() === yesterday.toDateString() ? "Yesterday"
    : date.toLocaleDateString("en-US", {
      month: "short", day: "numeric", year: date.getFullYear() === today.getFullYear() ? undefined : "numeric",
    });
  return { day, clock: date.toTimeString().slice(0, 5), iso: date.toISOString() };
}

// Pre-V3 entries used the local recording time as the first part of their ID.
// Older balance increases have no receipt or sender and must stay unverified.
export function readActivity(json) {
  const list = JSON.parse(json ?? "[]");
  if (!Array.isArray(list)) throw Error("Invalid activity");
  return list.slice(0, HISTORY_LIMIT).map((item) => {
    const missingFaucetAmount = item?.type === "faucet" && item.amount === null &&
      typeof item.hash === "string" && hashPattern.test(item.hash);
    const knownAmount = typeof item?.amount === "string" && /^\d{1,80}(,\d{3}){0,26}(\.\d{1,80})?$/.test(item.amount);
    if (!item || !["in", "out", "faucet"].includes(item.type) || typeof item.id !== "string"
      || (!missingFaucetAmount && !knownAmount)) {
      throw Error("Invalid transfer");
    }
    const at = item.at ?? Number(item.id.match(/^\d{13}(?=-)/)?.[0]);
    return {
      ...item,
      at: Number.isSafeInteger(at) && at > 0 && at < 8.64e15 ? at : null,
      from: typeof item.from === "string" && addressPattern.test(item.from) ? item.from : null,
      to: typeof item.to === "string" && addressPattern.test(item.to) ? item.to : null,
      hash: typeof item.hash === "string" && hashPattern.test(item.hash) ? item.hash : null,
    };
  });
}

export function mergeActivity(saved, additions) {
  // Keep the local receipt for a send or faucet. Distinct Transfer events in
  // the same transaction have distinct log indexes.
  const entries = [...additions, ...saved];
  const local = new Set(entries.filter((r) => r.hash && r.logIndex == null).map((r) => r.hash));
  const unique = new Map();
  for (const entry of entries) {
    if (entry.logIndex != null && local.has(entry.hash)) continue;
    const key = entry.logIndex == null ? entry.hash || entry.id : entry.id;
    if (!unique.has(key)) unique.set(key, entry);
  }
  return [...unique.values()].sort((a, b) => (b.at ?? 0) - (a.at ?? 0)).slice(0, HISTORY_LIMIT);
}

// A bounded, read-only lookup on the existing RPC. No wallet client, indexer
// credentials, or unbounded scan back to genesis.
export async function recentTransfers(client, token, me, decimals) {
  const end = await client.getBlockNumber();
  const query = {
    address: token, event: transfer, strict: true,
    fromBlock: end >= 99n ? end - 99n : 0n, toBlock: end,
  };
  const [incoming, outgoing] = await Promise.all([
    client.getLogs({ ...query, args: { to: me } }),
    client.getLogs({ ...query, args: { from: me } }),
  ]);
  const own = me.toLowerCase();
  const transfers = [...incoming, ...outgoing].filter((log) =>
    !log.removed && log.address.toLowerCase() === token.toLowerCase() &&
    log.blockNumber != null && log.logIndex != null && hashPattern.test(log.transactionHash) &&
    log.args.value > 0n && (log.args.from.toLowerCase() === own) !== (log.args.to.toLowerCase() === own)
  ).sort((a, b) => Number(b.blockNumber - a.blockNumber) || b.logIndex - a.logIndex).slice(0, HISTORY_LIMIT);
  const times = new Map();
  return Promise.all(transfers.map(async (log) => {
    const { blockNumber, transactionHash: hash, logIndex, args: { from, to, value } } = log;
    if (!times.has(blockNumber)) {
      times.set(blockNumber, client.getBlock({ blockNumber }).then((block) => Number(block.timestamp) * 1000));
    }
    return {
      id: hash + ":" + logIndex, hash, logIndex, from, to, at: await times.get(blockNumber),
      type: to.toLowerCase() === own ? "in" : "out", amount: tokenAmount(value, decimals),
    };
  }));
}
