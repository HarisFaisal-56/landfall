import { formatUnits, maxUint256, parseUnits, zeroAddress } from "viem";
import { parseRecipient } from "./format.js";

// Money entered by the payer must never be rounded, stripped or interpreted
// as a different amount. In particular 12,50 must not turn into 1250.
export function paymentUnits(text, decimals) {
  if (!/^\d{1,78}(?:\.\d+)?$/.test(text) || (text.split(".")[1]?.length ?? 0) > decimals) return null;
  const value = parseUnits(text, decimals);
  return value > 0n && value <= maxUint256 ? value : null;
}

export function paymentRecipient(text) {
  const parsed = parseRecipient(text);
  if (!parsed || text.trim() === parsed.to) return parsed;
  const url = new URL(text);
  if (!["https:", "http:"].includes(url.protocol) || url.searchParams.getAll("to").length !== 1) return null;
  if (url.username || url.password || [...url.searchParams.keys()].some((key) =>
    /^(chain(id)?|network|currency|asset|token|contract|recipient|address)$/i.test(key))) return null;
  const amounts = url.searchParams.getAll("amount");
  if (amounts.length > 1 || (amounts.length && !paymentUnits(amounts[0], 6))) {
    return { to: parsed.to, amount: "", invalidAmount: true };
  }
  return { to: parsed.to, amount: amounts[0] || "" };
}

export function recipientError(to, me) {
  if (!to || paymentRecipient(to)?.to !== to || to.toLowerCase() === zeroAddress) {
    return "Paste a valid Landfall address or pay link.";
  }
  return to.toLowerCase() === me.toLowerCase() ? "That’s your own address. Pick someone else." : "";
}

export function fundingError(payment, tokens, balance, hidden = false) {
  const fees = balance.mon === 0n || balance.mon < (balance.fee ?? 0n)
    ? "Network fees aren’t covered. Add test MON from Overview." : "";
  if (payment.via !== "agora") return fees || (balance.ausd < payment.value ? "Insufficient AUSD balance." : "");
  if (!tokens.pair) return "CTK conversion is unavailable. You can still send AUSD.";
  const issues = [];
  const { other, approved, paused, allowance } = balance;
  if (other == null) issues.push("Unable to check your CTK balance. Try again.");
  else if (payment.units && other < payment.units) {
    const amount = (units) => formatUnits(units, tokens.pair.otherDecimals);
    issues.push(hidden ? "Insufficient CTK balance." :
      "Insufficient CTK. You have " + amount(other) + " CTK and need " + amount(payment.units) + " CTK.");
  }
  if (fees) issues.push(fees);
  if (balance.feeError) issues.push(balance.feeError);
  if (paused) issues.push("Agora’s CTK conversion is paused.");
  if (approved === false) issues.push("This account isn’t approved for Agora Instant Settlement. Use AUSD instead.");
  if (paused == null || approved == null || allowance == null)
    issues.push("Couldn’t verify all CTK permissions. Try again.");
  return issues.join(" ");
}

// The pair only quotes exact input. Start at the one-token rate and refine
// against the actual trade size. Never offer a guessed or rounded AUSD payout.
export async function quotePayment(target, tokens, rate, quote) {
  if (rate <= 0n || target <= 0n) throw Error("No usable conversion rate.");
  const scale = 10n ** BigInt(tokens.pair.otherDecimals);
  let units = (target * scale + rate - 1n) / rate;
  const tried = new Set();
  while (units > 0n && units <= maxUint256 && !tried.has(units) && tried.size < 6) {
    tried.add(units);
    const out = await quote(tokens, units);
    if (out === target) {
      const cost = units * 10n ** BigInt(tokens.ausdDecimals) * 1000000n;
      const divisor = target * scale;
      const price = (cost + divisor / 2n) / divisor;
      return { units, rate: price ? formatUnits(price, 6) : "<0.000001" };
    }
    if (!out) break;
    units = out < target ? (units * target + out - 1n) / out : units * target / out;
  }
  throw Error("No exact quote for this amount. Change the amount or pay with AUSD.");
}
