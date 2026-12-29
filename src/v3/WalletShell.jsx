import { useEffect, useState } from "react";
import { formatUnits } from "viem";
import { SESSION_LIMIT_USD } from "../config";
import { allowance, tokenAmount } from "../activity";
import { Brand, Fingerprint, useMediaQuery } from "./primitives";
import Icon from "./WalletIcon";
import "./wallet.css";

let tabPreference;

export function useWalletTheme() {
  const systemDark = useMediaQuery("(prefers-color-scheme: dark)");
  const [theme, setTheme] = useState(() => {
    try { return tabPreference ?? localStorage.getItem("landfall.theme"); } catch { return tabPreference; }
  });
  const dark = theme ? theme === "dark" : systemDark;

  function toggle() {
    const next = dark ? "light" : "dark";
    tabPreference = next;
    setTheme(next);
    try { localStorage.setItem("landfall.theme", next); } catch { /* Private browsing */ }
  }

  return { dark, toggle };
}

export function Navigation({ full, navigate, dark, toggle, onLock, busy = false, compact = false }) {
  return (
    <header className="cap">
      <div className="topline">
        <Brand />
        {!compact && <nav className="routes" aria-label="Account">
          <button disabled={busy} aria-current={full === false ? "page" : undefined} onClick={() => navigate(false)}>Overview</button>
          <button disabled={busy} aria-current={full ? "page" : undefined} onClick={() => navigate(true)}>Activity</button>
        </nav>}
        <div className="utilities">
          <span className="chain">Monad Testnet</span>
          <button className="theme" onClick={toggle} aria-label="Switch theme" title="Switch theme">
            <Icon name={dark ? "Sun" : "Moon"} size={20} />
          </button>
          {!compact && <button className="secure" onClick={onLock} aria-label="Lock now" title="Lock now">
            <Icon name="LockKeyhole" size={17} /><span>Lock now</span>
          </button>}
        </div>
      </div>
    </header>
  );
}

export function Session({ spent, decimals, expiresAt, hidden, onSecurity }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const data = decimals == null ? null : allowance(spent, SESSION_LIMIT_USD, decimals, expiresAt, now);
  const concealed = hidden || !data;
  const minutes = data?.minutes ?? Math.max(0, Math.ceil((expiresAt - now) / 60000));
  return (
    <section className="allowance" aria-labelledby="sessionHeading">
      <div className="sessionHead">
        <Fingerprint /><h2 id="sessionHeading">Fingerprint-free session</h2>
        <span className="expiry"><Icon name="Clock3" size={15} />{minutes + " min left"}</span>
      </div>
      <div className="limitTotal">
        <strong>{hidden ? "••••" : data ? "$" + tokenAmount(data.remaining, decimals, true) : "…"}</strong>
        {concealed ? "remaining" : "of $" + tokenAmount(data.limit, decimals, true) + " remaining"}
      </div>
      <div className="ticks" {...(concealed || data.limit === 0n ? { "aria-hidden": true } : {
        role: "meter", "aria-label": "Session allowance remaining", "aria-valuemin": 0,
        "aria-valuemax": formatUnits(data.limit, decimals), "aria-valuenow": formatUnits(data.remaining, decimals),
      })}>
        {Array.from({ length: 48 }, (_, i) => <i key={i} className={!concealed && i < data.ticks ? "used" : ""} />)}
      </div>
      <p>Larger payments require your passkey.</p>
      {onSecurity && <button className="openSecurity" title="Account security" aria-label="Account security and session settings" onClick={onSecurity} />}
    </section>
  );
}
