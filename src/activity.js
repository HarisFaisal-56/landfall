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
      blockNumber: typeof item.blockNumber === "string" && /^\d{1,16}$/.test(item.blockNumber) ? item.blockNumber : null,
    };
  });
}

// The enclosing cache is scoped to chain, AUSD and owner. A local summary
// can replace at most one matching event, never every event sharing a hash.
export function mergeActivity(saved, additions) {
  const indexed = new Map();
  const local = new Map();
  for (const row of [...saved, ...additions]) {
    const hash = row.hash?.toLowerCase();
    if (hash && row.logIndex != null) indexed.set(hash + ":" + row.logIndex, row);
    else local.set(hash || row.id, row);
  }
  for (const [id, row] of indexed) {
    const hash = row.hash.toLowerCase();
    const summary = local.get(hash);
    if (!summary || summary.type !== row.type || summary.via === "agora") continue;
    if (summary.to && summary.to.toLowerCase() !== row.to?.toLowerCase()) continue;
    // Keep locally measured timing but prefer the chain's timestamp and amount.
    if (summary.to || row.type === "faucet") {
      indexed.set(id, { ...row, ms: summary.ms, via: summary.via });
      local.delete(hash);
    } else if (summary.amount === row.amount) {
      // Legacy records without a counterparty have only the original hash,
      // direction and amount to match. Consume this match once.
      indexed.set(id, summary);
      local.delete(hash);
    }
  }
  return [...indexed.values(), ...local.values()].sort((a, b) =>
    (b.at ?? 0) - (a.at ?? 0) || (b.logIndex ?? -1) - (a.logIndex ?? -1)
  ).slice(0, HISTORY_LIMIT);
}
