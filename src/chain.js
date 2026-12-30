import { createPublicClient, createWalletClient, http, parseUnits } from "viem";
import { AGORA, monadTestnet } from "./config";
import { erc20Abi, faucetAbi, pairAbi } from "./abi";

// Poll fast: Monad blocks are ~400ms, and the default 4s polling would hide that.
export const publicClient = createPublicClient({
  chain: monadTestnet,
  transport: http(),
  pollingInterval: 200,
});

export function walletFor(account) {
  return createWalletClient({ account, chain: monadTestnet, transport: http(), pollingInterval: 200 });
}

const read = (address, abi, functionName, args = []) => publicClient.readContract({ address, abi, functionName, args });

/** Token metadata for AUSD and the pair's other token, read once. */
export async function loadTokens() {
  const [ausdDecimals, ausdSymbol] = await Promise.all([
    read(AGORA.ausd, erc20Abi, "decimals"),
    read(AGORA.ausd, erc20Abi, "symbol").catch(() => "AUSD"),
  ]);
  let pair = null;
  try {
    const [t0, t1] = await Promise.all([
      read(AGORA.pair, pairAbi, "token0"),
      read(AGORA.pair, pairAbi, "token1"),
    ]);
    const other = t0.toLowerCase() === AGORA.ausd.toLowerCase() ? t1 : t0;
    const hasAusd = [t0, t1].some((t) => t.toLowerCase() === AGORA.ausd.toLowerCase());
    if (hasAusd) {
      const [d, s] = await Promise.all([
        read(other, erc20Abi, "decimals"),
        read(other, erc20Abi, "symbol"),
      ]);
      if (s === "CTK" && d === 18 && ausdDecimals === 6)
        pair = { address: AGORA.pair, other, otherDecimals: d, otherSymbol: s };
    }
  } catch {
    pair = null; // pair not reachable at this address; the app still sends AUSD directly
  }
  return { ausdDecimals: Number(ausdDecimals), ausdSymbol, pair };
}

export async function loadBalances(me, tokens) {
  const tasks = [
    read(AGORA.ausd, erc20Abi, "balanceOf", [me]),
    publicClient.getBalance({ address: me }),
  ];
  if (tokens.pair) tasks.push(read(tokens.pair.other, erc20Abi, "balanceOf", [me]).catch(() => null));
  const [ausd, mon, other = null] = await Promise.all(tasks);
  return { ausd, mon, other };
}

/** Account-specific pair permissions. Unknown reads block payment independently
 * of an explicit denial. ERC-20 allowance is separate from the swapper role. */
export async function loadEligibility(me, { pair }) {
  const [approved, paused, allowance] = await Promise.all([
    read(pair.address, pairAbi, "hasRole", ["APPROVED_SWAPPER", me]).catch(() => null),
    read(pair.address, pairAbi, "isPaused").catch(() => null),
    read(pair.other, erc20Abi, "allowance", [me, pair.address]).catch(() => null),
  ]);
  return { approved, paused, allowance };
}

/** How much AUSD the recipient gets for `amountIn` of the pair's other token. */
export async function quoteOtherToAusd(tokens, amountIn) {
  const amounts = await read(tokens.pair.address, pairAbi, "getAmountsOut", [amountIn, [tokens.pair.other, AGORA.ausd]]);
  return amounts[amounts.length - 1];
}

/** Agora's live rate: AUSD out for exactly 1 unit of the other token. */
export async function agoraRate(tokens) {
  const one = parseUnits("1", tokens.pair.otherDecimals);
  return quoteOtherToAusd(tokens, one);
}

function swapCall(pair, to, units, minimum) {
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 300);
  return {
    address: pair.address, abi: pairAbi, functionName: "swapExactTokensForTokens",
    args: [units, minimum, [pair.other, AGORA.ausd], to, deadline],
  };
}

// Estimate only the next possible call. Until approval is mined the pair
// cannot simulate a swap, so the swap must be checked again afterwards.
export async function estimateCtkFee(me, { pair }, to, units, value, allowance) {
  const call = allowance < units
    ? { address: pair.other, abi: erc20Abi, functionName: "approve", args: [pair.address, units] }
    : swapCall(pair, to, units, value);
  const [gas, price] = await Promise.all([
    publicClient.estimateContractGas({ ...call, account: me }), publicClient.getGasPrice(),
  ]);
  return gas * price;
}

/**
 * Send AUSD and time it from the moment the signed transaction leaves the
 * device until the receipt is back.
 */
export async function sendAusd(wallet, to, amount, onBroadcast, onSubmitting) {
  const t0 = performance.now();
  onSubmitting?.();
  const hash = await wallet.writeContract({ address: AGORA.ausd, abi: erc20Abi, functionName: "transfer", args: [to, amount] });
  const receipt = await paymentReceipt(hash, "transfer", onBroadcast);
  return { hash, ms: performance.now() - t0, received: amount, logs: receipt.logs };
}

async function paymentReceipt(hash, kind, onBroadcast) {
  onBroadcast?.(hash);
  const receipt = await publicClient.waitForTransactionReceipt({ hash, pollingInterval: 150 });
  if (receipt.transactionHash?.toLowerCase() !== hash.toLowerCase()) {
    throw new Error("The transaction was replaced. Check the original receipt.");
  }
  if (receipt.status === "reverted") {
    const error = new Error("The " + kind + " was reverted onchain.");
    error.reverted = true;
    throw error;
  }
  if (receipt.status !== "success") throw new Error("Confirmation unavailable.");
  return receipt;
}

/**
 * Pay with the pair's other token; Agora's Instant Settlement swaps it and
 * delivers AUSD straight to `to` in the same transaction.
 */
export async function sendViaInstantSettlement(wallet, tokens, to, amountIn, slippageBps = 30n, review) {
  const me = wallet.account.address;
  const allowance = await read(tokens.pair.other, erc20Abi, "allowance", [me, tokens.pair.address]);
  if (allowance < amountIn) {
    if (review?.needsApproval === false) throw Error("Approval changed");
    review?.checkSession();
    const h = await wallet.writeContract({ address: tokens.pair.other, abi: erc20Abi, functionName: "approve", args: [tokens.pair.address, amountIn] });
    const approval = await publicClient.waitForTransactionReceipt({ hash: h, pollingInterval: 150 });
    if (approval.status !== "success") throw new Error("Token approval was reverted. No payment was submitted.");
    if (approval.transactionHash?.toLowerCase() !== h.toLowerCase()) throw new Error("Approval confirmation unavailable.");
    await review?.revalidate?.();
  }
  const quoted = await quoteOtherToAusd(tokens, amountIn);
  if (review) {
    review.checkSession();
    if (review.value !== quoted) throw new Error("The CTK rate changed. Review a new quote before paying.");
  }
  const minOut = (quoted * (10000n - slippageBps)) / 10000n;
  const t0 = performance.now();
  review?.onSubmitting?.();
  const hash = await wallet.writeContract(swapCall(tokens.pair, to, amountIn, minOut));
  const receipt = await paymentReceipt(hash, "swap", review?.onBroadcast);
  return { hash, ms: performance.now() - t0, received: quoted, logs: receipt.logs };
}

/**
 * Ask this deployment's /api/drip to cover the first network fees.
 * Returns "funded" | "already-funded" | "unavailable".
 */
export async function requestGasTopUp(address) {
  try {
    const r = await fetch("/api/drip", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ address }),
    });
    if (!r.ok) return "unavailable";
    const j = await r.json();
    return j.status || "unavailable";
  } catch {
    return "unavailable";
  }
}

/** Seconds until Agora's shared faucet accepts the next request, and its drip interval. */
export async function faucetWait() {
  const [last, every, block] = await Promise.all([
    read(AGORA.ausdFaucet, faucetAbi, "lastDripTimestamp"),
    read(AGORA.ausdFaucet, faucetAbi, "maxDripFrequency"),
    publicClient.getBlock(),
  ]);
  return { left: Math.max(0, Number(last + every - block.timestamp)), every: Number(every) };
}

export async function requestTestAusd(wallet) {
  const hash = await wallet.writeContract({ address: AGORA.ausdFaucet, abi: faucetAbi, functionName: "requestFunds", args: [wallet.account.address] });
  const receipt = await publicClient.waitForTransactionReceipt({ hash, pollingInterval: 150 });
  if (receipt.transactionHash?.toLowerCase() !== hash.toLowerCase() || receipt.status !== "success")
    throw new Error("The AUSD faucet refused the request. It may have a cooldown.");
  return hash;
}
