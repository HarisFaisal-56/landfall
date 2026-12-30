import {
  createPasskeyWithPrfOutput,
  getPasskeyPrfOutput,
  createSecp256k1SigningSession,
} from "@category-labs/mera";
import { toViemAccount } from "@category-labs/mera/viem";
import { nonceManager } from "viem";
import { deriveEvmPrivateKey } from "./derive";
import { APP_NAME } from "./config";

const STORE_KEY = "landfall.passkey.v1";

/** Only credential metadata is stored. The private key lives in memory for this tab only. */
export function savedCredential() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    const saved = raw ? JSON.parse(raw) : null;
    return typeof saved?.credentialId === "string" && saved.credentialId ? saved : null;
  } catch {
    return null;
  }
}

function saveCredential(meta) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(meta));
  } catch {
    /* private mode: the user just signs in again next time */
  }
}

// Only commit a credential hint once its account has initialized and the
// initiating view is still active. Never clear the old hint to show a picker.
function initialize(res, options, metadata) {
  try {
    if (options.signal?.aborted) throw new DOMException("Cancelled", "AbortError");
    const result = toAccount(res.prfOutput);
    if (options.expected && options.expected !== result.account.address) {
      result.session.end();
      throw Object.assign(new Error("Different account"), { code: "ACCOUNT_MISMATCH" });
    }
    if (metadata) saveCredential(metadata);
    return result;
  } catch (error) {
    if (error.code === "ACCOUNT_MISMATCH" || options.signal?.aborted) throw error;
    throw Object.assign(new Error("Account initialization failed"), { code: "INITIALIZATION_FAILED" });
  } finally {
    res.prfOutput.fill(0);
  }
}

function toAccount(prfOutput) {
  const privateKey = deriveEvmPrivateKey(prfOutput);
  try {
    const session = createSecp256k1SigningSession({ privateKey });
    try {
      return { account: toViemAccount(session, { nonceManager }), session };
    } catch (error) {
      session.end();
      throw error;
    }
  } finally {
    privateKey.fill(0);
  }
}

/** New account: one Face ID / fingerprint prompt (two on some devices). */
export async function createAccount(options = {}) {
  // Independent of the random credential user handle and all key material.
  const suffix = crypto.getRandomValues(new Uint32Array(1))[0].toString(16).padStart(8, "0").toUpperCase();
  const label = `${APP_NAME} · Account ${suffix}`;
  const res = await createPasskeyWithPrfOutput({
    timeout: 60000,
    rp: { id: window.location.hostname, name: APP_NAME },
    user: { name: label, displayName: label },
  });
  return initialize(res, options, { credentialId: res.credentialId, transports: res.transports, label });
}

/** Returning user. With no saved credential the device lists every Landfall passkey it has. */
export async function signIn(options = {}) {
  const saved = options.discover ? null : savedCredential();
  const res = await getPasskeyPrfOutput({
    timeout: 60000,
    rpId: window.location.hostname,
    credential: saved ? { credentialId: saved.credentialId, transports: saved.transports } : undefined,
  });
  return initialize(res, options, options.remember === false || saved?.credentialId === res.credentialId ? null : { credentialId: res.credentialId });
}

// Mera wraps native exceptions. NotAllowedError can also indicate a timeout,
// device policy or missing credential. It does not prove cancellation.
export function passkeyError(e, payment = false) {
  const reason = e?.cause?.name || e?.name;
  if (e?.code === "ACCOUNT_MISMATCH") return "That passkey opens a different account.";
  if (reason === "AbortError") return payment
    ? "Authentication cancelled. Your payment hasn’t been sent." : "Authentication cancelled.";
  if (reason === "TimeoutError") return "Authentication timed out. Please try again.";
  if (reason === "SecurityError") return "Open Landfall on its original secure site to use your passkey.";
  if (reason === "NotSupportedError" || ["PRF_UNAVAILABLE", "CRYPTO_UNAVAILABLE"].includes(e?.code))
    return "This browser or passkey manager doesn’t support Landfall passkeys.";
  if (reason === "NotFoundError") return "No available passkey was found. Try your original passkey.";
  return "We couldn’t complete authentication. Please try again.";
}

export function passkeysSupported() {
  return typeof window !== "undefined" && !!window.PublicKeyCredential && window.isSecureContext;
}
