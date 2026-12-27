// Replaced imports in the in-memory payment integration build only.
// Keep the actual quote and submission helpers. No account keys or RPC transport.
import { encodeAbiParameters, padHex, toEventSelector } from "viem";
import { AGORA } from "../../src/config.js";
import { publicClient } from "../../src/chain.js";
export { agoraRate, publicClient, quoteOtherToAusd, sendAusd, sendViaInstantSettlement } from "../../src/chain.js";

const me = "0x" + "1".repeat(40);
const hash = "0x" + "d".repeat(64);
const state = window.paymentTest = { writes: [], prompts: 0, ended: 0, percent: 80, result: "wait" };
const session = (address) => ({ account: { address }, session: { end: () => state.ended++ } });
export const createAccount = async () => session(me);
export const signIn = async () => {
  state.prompts++;
  if (state.reject) throw Error("Passkey cancelled");
  return session(state.wrong ? "0x" + "9".repeat(40) : me);
};
export const savedCredential = () => null;
export const forgetCredential = () => {};
export const passkeysSupported = () => true;
export const passkeyError = (e) => e.message;

export const loadTokens = async () => ({
  ausdDecimals: 6, ausdSymbol: "AUSD",
  pair: { address: "0x" + "5".repeat(40), other: "0x" + "6".repeat(40), otherSymbol: "CTK", otherDecimals: 6 },
});
export const loadBalances = async () => ({
  ausd: state.empty ? 0n : 250000000n, other: 50000000n, approved: true, mon: 1n,
});
export const faucetWait = unexpected;
export const requestTestAusd = unexpected;
export const requestGasTopUp = unexpected;
function unexpected() { throw Error("Unexpected request in payment test"); }

export function walletFor(account) {
  return {
    account,
    async writeContract({ functionName, args }) {
      if (state.rejected) throw Error("User rejected payment");
      state.writes.push([functionName, ...args.map(String)]);
      state.to = functionName === "transfer" ? args[0] : args[3];
      return hash;
    },
  };
}
publicClient.getBlockNumber = unexpected;
publicClient.readContract = async ({ functionName, args }) => {
  if (functionName === "allowance") return 50000000n;
  if (functionName !== "getAmountsOut") return unexpected();
  if (state.offline) throw Error("Network unavailable");
  return [args[0], args[0] * BigInt(state.percent) / 100n];
};
function receipt() {
  const log = {
    address: AGORA.ausd, data: encodeAbiParameters([{ type: "uint256" }], [12500000n]),
    topics: [toEventSelector("Transfer(address,address,uint256)"), padHex(me, { size: 32 }), padHex(state.to, { size: 32 })],
  };
  return { transactionHash: hash, status: state.result, logs: [log] };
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
