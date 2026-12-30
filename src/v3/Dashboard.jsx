import { useEffect, useRef, useState } from "react";
import { Navigation, Session, useWalletTheme } from "./WalletShell";
import { MON_FAUCET, txUrl } from "../config";
import { tokenAmount, transferDate } from "../activity";
import { seconds, shortAddr } from "../format";
import { ArrowUpRight, V3Surface } from "./primitives";
import Icon from "./WalletIcon";

function Funds({ me, bal, decimals, hidden, toggle, copy, onReceive, onSend }) {
  const label = hidden ? "Show amounts" : "Hide amounts";
  const text = !hidden && bal && decimals != null ? tokenAmount(bal.ausd, decimals) : "";
  const [whole, fraction] = text.split(".");
  return (
    <section className="funds" aria-labelledby="fundTitle">
      <div className="fundHead">
        <h1 id="fundTitle">Available balance</h1>
        <button className="privacy" aria-label={label} title={label} onClick={toggle}>
          <Icon name={hidden ? "EyeOff" : "Eye"} size={19} />
        </button>
      </div>
      <div className="amountDisplay" aria-live="polite">
        <span className={text.length > 9 ? "longAmount" : undefined} style={{ "--digits": text.length + 1 }}>
          {hidden ? "••••••" : !text ? "…" : <>{"$" + whole}<em>{"." + fraction}</em></>}
        </span>
        <small>AUSD</small>
      </div>
      <div className="moneyActions">
        <button className="sendAction" onClick={onSend} disabled={!bal}><ArrowUpRight />Send</button>
        <button className="receiveAction" onClick={onReceive}><Icon name="ArrowDownLeft" />Receive</button>
        <button className="accountCopy" title={me} aria-label={"Copy account address " + me} onClick={copy}>
          {shortAddr(me)}<Icon name="Copy" size={15} />
        </button>
      </div>
    </section>
  );
}

function Transfer({ item, hidden, now }) {
  const incoming = item.type !== "out";
  const address = incoming ? item.from : item.to;
  const date = transferDate(item.at, now);
  const status = item.hash ? "Settled" : "Unverified";
  const details = item.ms != null ? " · " + seconds(item.ms) + (item.via === "agora" ? " via Agora" : "") : "";
  const name = item.type === "faucet" ? "Test funds" : incoming && item.via === "agora"
    ? "Agora settlement" : address ? shortAddr(address) : "Unverified";
  const direction = incoming ? "Received" : "Sent";
  const estimate = !item.exact && (item.via === "agora" || item.type === "faucet");
  const value = item.amount == null ? "—" : (incoming ? "+" : "−") + (estimate ? "≈" : "") + item.amount;
  return (
    <li className={incoming ? "inward" : "outward"}>
      <span className="transferSymbol">{incoming ? <Icon name="ArrowDownLeft" /> : <ArrowUpRight />}</span>
      <b className="kind">{direction}</b>
      <span className="counterparty" title={address || undefined}>{name}</span>
      {date ? (
        <time className="stampTime" dateTime={date.iso} title={new Date(item.at).toLocaleString()}>
          {date.day}<i />{date.clock}
        </time>
      ) : <span className="stampTime">Time unavailable</span>}
      <span className="transferStatus">{item.hash && <Icon name="CircleCheck" size={16} />}{status}</span>
      <span className={!hidden && value.length > 10 ? "net longNet" : "net"}>
        {hidden ? "••••" : value.length > 10 && value.includes(".")
          ? <>{value.slice(0, value.indexOf("."))}<wbr />{value.slice(value.indexOf("."))}</> : value}
        <small>AUSD</small>
      </span>
      {item.hash && (
        <a className="receiptLink" href={txUrl(item.hash)} target="_blank" rel="noreferrer"
          aria-label={direction + " · " + name + " · " + status + details + " · Open receipt"}
          title={"Open receipt" + details} />
      )}
    </li>
  );
}

function Records({ history, full, filter, hidden, navigate, retry }) {
  const rows = full ? history.items.filter((item) =>
    filter === "All" || (filter === "Sent" ? item.type === "out" : item.type !== "out")
  ) : history.items.slice(0, 4);
  const now = Date.now();
  return (
    <section className={full ? "recent records" : "recent"} aria-label={full ? "All transactions" : "Recent activity"}>
      {!full && (
        <div className="recentHead">
          <h2>Recent activity</h2>
          <button onClick={() => navigate(true)}>View all <Icon name="ArrowRight" size={17} /></button>
        </div>
      )}
      {history.storageError && <p role="status" className="walletNote">{history.storageError}</p>}
      {history.notice && <p className="walletNote" role="status">
        A previous payment is unconfirmed. Check before sending again.
        {history.notice !== "unknown" && <> <a href={txUrl(history.notice)} target="_blank" rel="noreferrer">Check receipt</a></>}
      </p>}
      {history.error && <p role="status" className="walletNote">{history.error} <button onClick={() => retry()}>Retry</button></p>}
      {rows.length ? (
        <>
          <div className="columns" aria-hidden="true">
            <span>Transfer</span><span>Address</span><span>Date and time</span><span>Status</span><span>Amount</span>
          </div>
          <ul aria-label={full ? "Transfer history" : "Recent transfers"}>
            {rows.map((item) => <Transfer key={item.id} item={item} hidden={hidden} now={now} />)}
          </ul>
        </>
      ) : (
        <div className="noTx" role="status">
          <Icon name="History" size={23} />
          {history.loading ? "Checking activity…" : history.error || history.storageError ? "No records available" : (
            <>
              <b>{full && filter !== "All" ? "No matching transfers" : history.partial ? "No recent transfers found" : "No payments yet"}</b>
              {!history.partial && <p>Your transfers will appear here.</p>}
            </>
          )}
        </div>
      )}
      {history.partial && !history.error && <div className="walletNote historyCoverage" role="status">
        {history.loading ? (rows.length ? "Checking activity…" : null) : <>
          Recent AUSD activity. Older transfers may be missing.
          {full && <button onClick={() => retry(false)}>Refresh</button>}
          {full && history.more && <button onClick={() => retry(true)}>{history.searching ? "Continue search" : "Search older blocks"}</button>}
        </>}
      </div>}
    </section>
  );
}

function ActivityBar({ filter, setFilter, navigate }) {
  return (
    <div className="activityBar">
      <div className="activityTitle">
        <button aria-label="Back to Overview" onClick={() => navigate(false)}><Icon name="ArrowLeft" /></button>
        <h1>Activity</h1>
      </div>
      <div className="filters" role="group" aria-label="Transfer direction">
        {["All", "Received", "Sent"].map((item) => (
          <button key={item} aria-pressed={item === filter} onClick={() => setFilter(item)}>{item}</button>
        ))}
      </div>
    </div>
  );
}

function Funding({ bal, gas, busy, onFaucet, copy }) {
  if (!bal || (bal.mon && bal.ausd)) return null;
  return (
    <section className="funding" aria-label="Before your first send">
      {bal.mon === 0n && (gas === "topping" ? <span role="status">Covering your first network fees…</span> : (
        <>
          Network fees (MON)
          <a href={MON_FAUCET} target="_blank" rel="noreferrer">Open MON faucet</a>
          <button onClick={copy}>Copy my address</button>
        </>
      ))}
      {bal.ausd === 0n && (
        <button onClick={onFaucet} disabled={!!busy || bal.mon === 0n}>
          <Icon name="Plus" size={19} />{busy === "faucet" ? "Requesting…" : "Get test AUSD"}
        </button>
      )}
    </section>
  );
}

export default function Dashboard({ full, onPage, hidden, toggleAmounts, onLock, history, retry,
  me, bal, balanceError, decimals, spent, expiresAt, toast, onSend, onReceive, gas, busy, onFaucet, onSecurity }) {
  const { dark, toggle } = useWalletTheme();
  const [filter, setFilter] = useState("All");
  const [message, setMessage] = useState("");
  const main = useRef(null);
  useEffect(() => {
    if (!message) return;
    const timeout = setTimeout(() => setMessage(""), 3000);
    return () => clearTimeout(timeout);
  }, [message]);

  useEffect(() => {
    window.scrollTo(0, 0);
    main.current.focus({ preventScroll: true });
  }, [full]);

  function navigate(activity) {
    setFilter("All");
    onPage(activity);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(me);
      setMessage("Address copied");
    } catch {
      setMessage("Copy unavailable. Select your address in Receive.");
    }
  }

  return (
    <V3Surface theme={dark ? "dark" : "light"}>
      <div className="wallet">
        <Navigation full={full} navigate={navigate} dark={dark} toggle={toggle} onLock={onLock} />
        <main className={full ? "ledger" : undefined} ref={main} tabIndex={-1}>
          {full ? <ActivityBar filter={filter} setFilter={setFilter} navigate={navigate} /> : (
            <>
              <div className="topBlock">
                <Funds {...{ me, bal, decimals, hidden, copy, onSend, onReceive }} toggle={toggleAmounts} />
                <Session {...{ spent, decimals, expiresAt, hidden, onSecurity }} />
              </div>
              {balanceError && <p className="walletNote" role="alert">{balanceError}</p>}
              <Funding {...{ bal, gas, busy, copy, onFaucet }} />
            </>
          )}
          <Records {...{ full, history, filter, hidden, navigate, retry }} />
        </main>
        {(message || toast) && <p className="walletToast" role="status">{message || toast}</p>}
      </div>
    </V3Surface>
  );
}
