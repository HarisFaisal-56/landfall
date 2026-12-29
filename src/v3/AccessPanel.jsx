import { useEffect, useRef, useState } from "react";
import { shortAddr } from "../format";
import { Amount } from "./PaymentView";
import { V3Surface } from "./primitives";
import { Navigation, useWalletTheme } from "./WalletShell";
import Icon from "./WalletIcon";
import "./access.css";

const panels = {
  created: ["KeyRound", "Account created", "Keep your passkey available. You’ll need it to open this account again.", "Continue"],
  start: ["Coins", "Try your first payment", "Get test AUSD to try sending a payment on Monad Testnet. Test funds have no cash value.", "Get test AUSD", "Plus", "Skip for now"],
  locked: ["LockKeyhole", "Account locked", "Your fingerprint-free session has ended. Use your passkey to open your account.", "Unlock with passkey", "Fingerprint", "Back to home"],
  expired: ["Clock3", "Session expired", "Your account is locked. Use your passkey to start a new session.", "Unlock with passkey", "Fingerprint", "Back to home"],
  opening: ["Wallet", "Opening your account", "Checking your balance on Monad Testnet.", null, null, "Back to overview"],
  offline: ["WifiOff", "Connection lost", "We couldn’t reach Monad Testnet. Check your connection and try again.", "Try again", "RefreshCw", "Back to overview"],
  cancelled: ["Fingerprint", "Sign-in cancelled", "Your account is still locked. Use your passkey when you’re ready to sign in.", "Try again", "Fingerprint", "Back to home"],
  creating: ["KeyRound", "Creating your account", "Follow the passkey instructions on your device.", null, null, "Cancel"],
  authenticating: ["Fingerprint", "Checking your passkey", "Follow the passkey instructions on your device.", null, null, "Cancel"],
  failed: ["CircleAlert", "Couldn’t sign in", "Try your passkey again or choose another available Landfall passkey.", "Try again", "Fingerprint", "Back to home"],
  setupFailed: ["KeyRound", "Setup interrupted", "If your device saved a passkey, use it to open your account before creating another one.", "Use an existing passkey", "Fingerprint", "Back to home"],
  unavailable: ["KeyRound", "Passkey unavailable", "Use a device or passkey manager that has your original Landfall passkey. Without it, Landfall can’t restore your account.", "Choose a passkey", "Fingerprint", "Back to home"],
  recovery: ["KeyRound", "Access your account", "Open this same site and choose your original passkey. Landfall can’t restore access if that passkey is lost. A new passkey opens a separate account.", "Choose a passkey", "Fingerprint", "Back to security"],
  switch: ["Wallet", "Switch account", "Choose an existing Landfall passkey or create a separate account. Opening an account ends your current session.", "Choose a passkey", "Fingerprint", "Back to security"],
  signout: ["LockKeyhole", "Sign out?", "This ends the session in this tab. Your passkey and saved activity won’t be deleted. On-chain permissions are unchanged.", "Sign out", "LockKeyhole", "Cancel"],
  ending: ["LockKeyhole", "Signing out", "Ending the session in this tab."],
};

export function AccountAddress({ me }) {
  const [status, setStatus] = useState("");
  useEffect(() => {
    if (status !== "copied") return;
    const timeout = setTimeout(() => setStatus(""), 2500);
    return () => clearTimeout(timeout);
  }, [status]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(me);
      setStatus("copied");
    } catch {
      setStatus("failed");
    }
  }
  return <>
    <button className="uCopy" title={me} onClick={copy} aria-label={"Copy account address " + me}>
      <span>Account address<strong>{shortAddr(me)}</strong></span><Icon name="Copy" size={19} />
    </button>
    {status === "copied" && <div className="walletToast" role="status">Address copied</div>}
    {status === "failed" && <div className="paymentProblem" role="alert">Copy unavailable. Select your address below.
      <input className="manualAddress" aria-label="Account address" readOnly value={me} onFocus={(e) => e.target.select()} />
    </div>}
  </>;
}

export function AccessShell({ page, children, onLock, navigate }) {
  const { dark, toggle } = useWalletTheme();
  const main = useRef(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    main.current.focus({ preventScroll: true });
  }, [page]);
  return (
    <V3Surface theme={dark ? "dark" : "light"}>
      <div className="wallet payment access">
        <Navigation {...{ dark, toggle, navigate, onLock }} compact={!onLock} />
        <main tabIndex={-1} ref={main}>
          <div className="uCenter">{children}</div>
        </main>
      </div>
    </V3Surface>
  );
}

export default function AccessPanel({ page, me, balance, primary, secondary, backLabel,
  alternate, problem, busy, disabled }) {
  const [icon, title, detail, action, symbol, back] = panels[page];
  const step = page === "created" ? 1 : page === "start" ? 2 : null;
  const waiting = !action;
  const extra = page === "switch" ? "Create another account" : page === "failed" ? "Choose another passkey" : null;
  return (
    <AccessShell page={page}>
      <section className="uBox uAuth" aria-labelledby="accessTitle">
        <div className="uAuthHead">
          <div className={"uDisc" + (["offline", "failed"].includes(page) ? " uRed" : "")}>
            <Icon name={icon} size={31} />
          </div>
          {step && <div className="uSteps">{"Step " + step + " of 2"}<div><i /><i className={step === 2 ? "complete" : ""} /></div></div>}
        </div>
        <h1 id="accessTitle">{title}</h1>
        <p role={waiting ? "status" : undefined}>{detail}</p>
        {page === "created" && <AccountAddress me={me} />}
        {page === "start" && <div className="uStart">Available balance<Amount text={balance} /></div>}
        {waiting && <div className="uShimmer" role="progressbar" aria-label={title} />}
        {problem && <div className="paymentProblem" role="alert">{problem}</div>}
        {action && <button className="uButton" onClick={primary} disabled={!!busy || disabled}>
          {symbol && <Icon name={symbol} size={20} />}{busy || action}{!symbol && <Icon name="ArrowRight" size={19} />}
        </button>}
        {extra && <button className="uButton subtle" onClick={alternate}>{extra}</button>}
        {back && <button className="uButton subtle" disabled={!!busy} onClick={secondary}>{backLabel || back}</button>}
      </section>
    </AccessShell>
  );
}
