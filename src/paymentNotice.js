// A tab-local reminder, never a source of transaction status or authorization.
// No credentials, amounts, signing data, drafts or recipient details are stored.
const pending = new Map();
const keyFor = (account) => "landfall.unconfirmed." + account.toLowerCase();

export function paymentNotice(account) {
  const key = keyFor(account);
  let value = pending.get(key);
  if (value === undefined) {
    try { value = sessionStorage.getItem(key); } catch { /* Memory only. */ }
  }
  if (!value) return null;
  return /^0x[0-9a-f]{64}$/i.test(value) ? value : "unknown";
}

export function setPaymentNotice(account, value) {
  const key = keyFor(account);
  pending.set(key, value);
  try {
    if (value) sessionStorage.setItem(key, value);
    else sessionStorage.removeItem(key);
  } catch { /* Private browsing can disable storage. */ }
}
