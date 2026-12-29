import { useState } from "react";
import { allowance } from "../activity";
import { SESSION_LIMIT_USD } from "../config";
import AccessGate from "./AccessGate";
import AccessPanel, { AccessShell, AccountAddress } from "./AccessPanel";
import { Session } from "./WalletShell";
import Icon from "./WalletIcon";

export default function Security({ me, session, onLock, onPage, onSwitch, onSignOut, hidden }) {
  const [page, setPage] = useState("security");
  const back = () => setPage("security");
  const { spent, expiresAt, decimals } = session;
  const remaining = decimals == null ? null : allowance(spent, SESSION_LIMIT_USD, decimals, expiresAt, Date.now()).remaining;
  if (page === "signout") return <AccessPanel page={page} primary={onSignOut} secondary={back} />;
  if (page !== "security") return <AccessGate initial={page} expected={page === "recovery" ? me : undefined} onBack={back} onReady={onSwitch} />;

  return (
    <AccessShell page={page} navigate={onPage} onLock={onLock}>
      <section className="uBox security">
        <div className="uTitle">
          <button aria-label="Back to overview" onClick={() => onPage(false)}><Icon name="ArrowLeft" /></button>
          <h1>Account security</h1>
        </div>
        <AccountAddress me={me} />
        <div className="uLine"><span>Passkey</span><strong className="uStatus"><Icon name="CircleCheck" size={17} />Verified</strong></div>
        <Session {...session} hidden={hidden} />
        <p className="securityInfo">
          {remaining == null ? "Checking allowance. " : remaining === 0n ? "Limit reached. Your next payment needs your passkey. " : ""}
          Ending this session locks Landfall in this tab.
        </p>
        <button className="uButton" onClick={onLock}><Icon name="LockKeyhole" size={19} />End session</button>
        {[["recovery", "Account recovery"], ["switch", "Switch or add account"], ["signout", "Sign out"]].map(([next, text]) =>
          <button key={next} className="securityAction" onClick={() => setPage(next)}>{text}<Icon name="ArrowRight" size={18} /></button>
        )}
      </section>
    </AccessShell>
  );
}
