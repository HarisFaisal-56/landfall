import { paymentUnits, recipientError } from "./payment.js";

// Tab memory only. No credentials, quote, approval or submission state.
// Expiration is absolute, independent of session renewal and timer throttling.
const lifetime = 30 * 60 * 1000;
export const restartPayment = "This payment couldn’t be restored. Check Activity and start again.";

export function unsignedDraft({ owner, chainId, token, to, amount, swap, hidden }, now = Date.now()) {
  return { owner, chainId, token, to, amount, swap, hidden, expiresAt: now + lifetime };
}

export function canResume(draft, { owner, chainId, token, decimals }, now = Date.now()) {
  return draft.owner === owner && draft.chainId === chainId && draft.token === token &&
    now < draft.expiresAt && !recipientError(draft.to, owner) && !!paymentUnits(draft.amount, decimals);
}
