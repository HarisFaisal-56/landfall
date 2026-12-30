// Replaced imports in the in-memory payment integration build only.
// Keep the actual quote and submission helpers. No account keys or RPC transport.
import { encodeAbiParameters, padHex, toEventSelector } from "viem";
import { AGORA, monadTestnet } from "../../src/config.js";
import { publicClient } from "../../src/chain.js";
import { ledger } from "../ledger.mjs";
export { agoraRate, estimateCtkFee, publicClient, loadEligibility, quoteOtherToAusd, sendAusd, sendViaInstantSettlement } from "../../src/chain.js";

const me = "0x" + "1".repeat(40);
const hash = "0x" + "d".repeat(64);
const state = window.paymentTest = { writes: [], prompts: 0, ended: 0, percent: 80, result: "wait" };
const session = (address) => ({ account: { address }, session: { end() {
  state.ended++;
  if (state.endError) throw Error("Internal session error");
} } });
async function authenticate() {
  if (state.ledger) Object.assign(publicClient, ledger(AGORA.ausd, state.ledger));
  if (state.defer) await new Promise((resolve) => { state.resumeAuth = resolve; });
  if (state.initError) throw Object.assign(Error("Internal initialization error"), { code: "INITIALIZATION_FAILED" });
  if (state.failure) throw new DOMException("Internal authentication details", state.failure);
  if (state.reject) throw new DOMException("Cancelled", "AbortError");
  return session(state.wrong ? "0x" + "9".repeat(40) : me);
}
export const createAccount = async () => {
  state.creations = (state.creations || 0) + 1;
  return authenticate();
};
export const signIn = async (options) => {
  state.prompts++;
  state.discovery = options?.discover;
  return authenticate();
};
export const savedCredential = () => null;
export const forgetCredential = () => {};
export const passkeysSupported = () => true;
export { passkeyError } from "../../src/passkey.js";

export const loadTokens = async () => ({
  ausdDecimals: 6, ausdSymbol: "AUSD",
  pair: state.noPair ? null : { address: "0x" + "5".repeat(40), other: "0x" + "6".repeat(40), otherSymbol: "CTK", otherDecimals: 6 },
});
export const loadBalances = async (account) => {
  state.reads = (state.reads || 0) + 1;
  if (state.readFailure) throw Error("Network unavailable");
  if (state.delayRead && account === me) await new Promise((resolve) => { state.resumeRead = resolve; });
  const first = account === me;
  const ausd = state.ledger ? publicClient.balance(account) : state.empty ? 0n : first ? 250000000n : 47000000n;
  return { ausd,
    other: state.other === null ? null : BigInt(state.other ?? (first ? 50000000 : 15000000)), mon: BigInt(state.mon ?? 1) };
};
export const faucetWait = unexpected;
export const requestTestAusd = async () => {
  if (!state.faucet) return unexpected();
  state.writes.push(["requestFunds"]);
  state.to = me;
  state.result = "success";
  return hash;
};
export const requestGasTopUp = async () => state.gasDisabled ? "unavailable" : unexpected();
function unexpected() { throw Error("Unexpected request in payment test"); }

export function walletFor(account) {
  return {
    account,
    async writeContract({ functionName, args }) {
      if (state.rejected) throw Object.assign(Error("User rejected payment"), { code: 4001 });
      state.writes.push([functionName, ...args.map(String)]);
      if (state.unknown) throw Error("Timeout with internal request parameters");
      state.paid = args[1];
      state.to = functionName === "transfer" ? args[0] : args[3];
      return hash;
    },
  };
}
// Receive requests both reads concurrently. Stub both so a synchronous
// failure in one cannot strand an actual transport promise in the other.
publicClient.getChainId = async () => state.chainId ?? monadTestnet.id;
publicClient.getGasPrice = async () => 1n;
publicClient.estimateContractGas = async ({ functionName }) => {
  state.estimate = functionName;
  return BigInt(state.fee ?? 1);
};
publicClient.getBlockNumber = async () => 500n;
publicClient.getBlock = async () => ({ number: 500n });
publicClient.getLogs = async () => [];
publicClient.readContract = async ({ functionName, args }) => {
  if (functionName === "balanceOf") return 0n;
  if (functionName === "allowance") return BigInt(state.allowance ?? state.other ?? 50000000);
  if (functionName === "hasRole") {
    if (state.roleError) throw Error("RPC failure");
    const role = state.approved ?? true;
    if (state.delayRole) await new Promise((resolve) => { state.resumeRole = resolve; });
    return role;
  }
  if (functionName === "isPaused") return state.paused ?? false;
  if (functionName !== "getAmountsOut") return unexpected();
  if (state.offline) throw Error("Network unavailable");
  if (state.deferQuote) await new Promise((resolve) => { state.resumeQuote = resolve; });
  return [args[0], args[0] * BigInt(state.percent) / 100n];
};
function receipt() {
  const log = {
    address: AGORA.ausd, data: encodeAbiParameters([{ type: "uint256" }], [state.paid ?? 12500000n]),
    topics: [toEventSelector("Transfer(address,address,uint256)"), padHex(me, { size: 32 }), padHex(state.to, { size: 32 })],
  };
  return { transactionHash: hash, status: state.result, logs: state.noLogs ? [] : [log] };
}
publicClient.waitForTransactionReceipt = async () => {
  if (state.result === "wait") await new Promise((resolve) => { state.resume = resolve; });
  if (state.result === "timeout") throw Error("Confirmation timeout");
  return receipt();
};
publicClient.getTransactionReceipt = async () => {
  if (!["success", "reverted"].includes(state.result)) throw Error("Receipt unavailable");
  return receipt();
};
