import { useEffect, useRef, useState } from "react";
import { txUrl } from "../config";
import { shortAddr } from "../format";
import { V3Surface } from "./primitives";
import { Navigation, Session, useWalletTheme } from "./WalletShell";
import Icon from "./WalletIcon";
import "./payment.css";

export function Amount({ text, unit = "AUSD", hidden }) {
  const [whole, cents] = text.split(".");
  return (
    <div className="uAmount" style={{ "--digits": hidden ? 8 : Math.max(8, text.length) }}>
      <span>{hidden ? "••••••" : <>
        {(unit === "AUSD" ? "$" : "") + whole}{cents && <em>{"." + cents}</em>}
      </>}</span>
      <small>{unit}</small>
    </div>
  );
}

function Line({ label, children }) {
  return <div className="uLine"><span>{label}</span><strong>{children}</strong></div>;
}

export function Title({ children, back, label, busy }) {
  return (
    <div className="uTitle">
      <button disabled={busy} aria-label={"Back to " + label} onClick={back}><Icon name="ArrowLeft" /></button>
      <h1>{children}</h1>
    </div>
  );
}

function Address({ value }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <button className="paymentAddress" aria-expanded={expanded} title={value}
      aria-label={(expanded ? "Collapse address " : "Show full address ") + value}
      onClick={() => setExpanded(!expanded)}>
      {expanded || value.length <= 16 ? value : shortAddr(value)}
    </button>
  );
}

function Entry({ model, actions, notify }) {
  const { me, balance, session, hidden, to, amount, symbol, swap, quote, quoteError, pendingQuote,
    invalidAmount, problem, invalidTo, validAmount, over, limit, error, balanceError, previous } = model;

  async function copy() {
    try {
      await navigator.clipboard.writeText(me);
      notify("Address copied");
    } catch {
      notify("Clipboard unavailable. Copy your address from Receive.");
    }
  }

  return (
    <div className="uFlow">
      <Title back={actions.home} label="home">Send AUSD</Title>
      <div className="uGrid">
        <div className="uSource">
          <div className="uBalance">
            <div className="uEyebrow"><Icon name="WalletMinimal" size={20} />Available balance</div>
            <Amount text={balance} unit={swap ? symbol : "AUSD"} hidden={hidden} />
            <button className="uId" onClick={copy} aria-label="Copy account address" title={me}>
              {shortAddr(me)}<Icon name="Copy" size={15} />
            </button>
          </div>
          <Session {...session} hidden={hidden} />
          {balanceError && <div className="paymentProblem" role="alert">{balanceError}</div>}
        </div>
        <form className="uBox uForm" noValidate onSubmit={(e) => { e.preventDefault(); actions.review(); }}>
          {model.restored && <div role="status">Payment details restored. Review again before paying.</div>}
          <div>
            <label htmlFor="addr">Address or pay link</label>
            <div className="uField">
              <input id="addr" autoComplete="off" spellCheck={false} autoCapitalize="off" autoCorrect="off"
                value={to} onChange={(e) => actions.recipient(e.target.value)} placeholder="0x… address or pay link"
                aria-invalid={!!invalidTo} aria-describedby="recipientProblem" />
              <button type="button" onClick={actions.paste}><Icon name="Clipboard" size={16} />Paste</button>
            </div>
            <div className="paymentProblem" id="recipientProblem" role="alert">{invalidTo}</div>
          </div>
          <div>
            <label htmlFor="amt">Recipient gets</label>
            <div id="moneyBox" className={"uField uMoney" + (invalidAmount ? " bad" : "")}>
              <span>$</span>
              <input id="amt" inputMode="decimal" autoComplete="off" placeholder="0.00"
                value={amount} onChange={(e) => actions.amount(e.target.value)} aria-invalid={!!invalidAmount}
                aria-describedby="problem paymentAuth"
                style={amount.length > 7 ? { fontSize: "clamp(16px," + Math.min(2.35, 29 / amount.length) + "cqw,25px)" } : undefined} />
              <b>AUSD</b>
            </div>
            <div id="problem" role="alert">{problem}</div>
            <span id="paymentAuth" className="paymentReader" aria-live="polite">
              {validAmount && (over ? "Fingerprint (over this session’s $" + limit + ")" : "No additional prompt, you’re inside your session")}
            </span>
          </div>
          <div className="uToggle">
            <button type="button" role="switch" className="uSwitch" aria-checked={swap} onClick={actions.switchToken}>
              <span><Icon name="Coins" size={18} /></span>{"Pay with " + symbol}<span className="uTrack" />
            </button>
            <div id="estimate" aria-live="polite">
              {pendingQuote && <div className="loadingRow"><Icon name="LoaderCircle" />{" Getting a " + symbol + " quote…"}</div>}
              {swap && quote && <>
                <Line label="Estimated cost">{"≈ " + quote.cost + " " + symbol}</Line>
                <p>{quote.label + " · 1 AUSD ≈ " + quote.rate + " " + symbol}</p>
              </>}
              {quoteError && <div role="alert">{quoteError} <button type="button" onClick={actions.retry}>Retry</button></div>}
              {model.blocker && <div className="paymentProblem" role="alert">{model.blocker}
                {quote && <> <button type="button" onClick={actions.retry}>Retry</button></>}
              </div>}
            </div>
          </div>
          {error && error !== model.blocker && <div className="paymentProblem" role="alert">{error}</div>}
          {previous && <div className="paymentProblem" role="alert">
            A previous payment may have been sent. Check Activity
            {previous !== "unknown" && <> or <a href={txUrl(previous)} target="_blank" rel="noreferrer">the receipt</a></>}
            {" "}before sending again.
            <button type="button" className="uButton subtle" onClick={actions.acknowledge}>I checked the previous payment</button>
          </div>}
          <button type="submit" className="uButton" disabled={!validAmount || pendingQuote || !!quoteError || !!previous || !!balanceError || !!model.blocker}>
            {pendingQuote ? "Getting quote…" : "Review payment"}<Icon name={pendingQuote ? "LoaderCircle" : "ArrowRight"} size={19} />
          </button>
        </form>
      </div>
    </div>
  );
}

function Review({ model, actions }) {
  const { step, over, remaining, me, to, total, swap, symbol, quote, busy, error } = model;
  const expired = step === "expired";
  const pass = step === "confirm" || expired;
  const requires = pass || over;
  const action = pass ? "Confirm with passkey" : over ? "Continue with passkey" : swap ? "Pay with " + symbol : "Send $" + total;
  const message = expired ? "Your session ended. Confirm with your passkey to continue."
    : model.hidden ? (requires ? "Confirm this payment with your passkey." : "Within your fingerprint-free limit.") : requires
    ? "This payment exceeds the $" + remaining + " remaining limit. Confirm with your passkey."
    : "Within your $" + remaining + " fingerprint-free limit.";
  return (
    <div className="uFlow">
      <Title back={actions.back} label={pass ? "review" : "payment"} busy={busy}>
        {expired ? "Session expired" : pass ? "Confirm with passkey" : "Review payment"}
      </Title>
      <div className="uGrid">
        <section className="uReview">
          <div className="uEyebrow"><Icon name="ArrowUpRight" />Recipient gets</div>
          <Amount text={total} />
          <div className="uJourney">
            <div><Icon name="WalletMinimal" size={19} /><span>From<strong>{expired ? shortAddr(me) : <Address value={me} />}</strong></span></div>
            <div><Icon name="ArrowDownLeft" size={20} /><span>To<strong>{expired ? shortAddr(to) : <Address value={to} />}</strong></span></div>
          </div>
        </section>
        <div className="uBox">
          <h2>Payment details</h2>
          <div className="uDetails">
            <Line label="Network">Monad Testnet</Line>
            {swap && quote && <Line label={quote.label}>{"1 AUSD ≈ " + quote.rate + " " + symbol}</Line>}
            <Line label="You pay">{swap ? (quote ? quote.cost + " " + symbol : "CTK · New quote required") : total + " AUSD"}</Line>
            {model.needsApproval && <Line label="Token approval">Approve {quote.cost} CTK first</Line>}
          </div>
          <div className={"uHint" + (requires ? " uAmber" : "")}>
            <Icon name={expired ? "Clock3" : "Fingerprint"} size={22} /><div>{message}</div>
          </div>
          {(model.blocker || model.balanceError || error) && <div className="paymentProblem" role="alert">{model.blocker || model.balanceError || error}</div>}
          <button className="uButton" disabled={busy || !!model.blocker || !!model.balanceError} onClick={actions.submit}>
            <Icon name={requires ? "Fingerprint" : "ArrowUpRight"} size={20} />
            {busy ? "Waiting for passkey…" : action}
          </button>
          <button className="uButton subtle" disabled={busy} onClick={pass ? actions.home : actions.back}>
            {pass ? "Cancel" : "Edit payment"}
          </button>
        </div>
      </div>
    </div>
  );
}

function Ticket({ model, actions }) {
  const { step, to, total, hash, elapsed, swap, quote, symbol, error } = model;
  const checking = step === "checking";
  const pending = step === "sending" || checking;
  const failed = step === "reverted";
  const received = step === "received";
  const funded = step === "funded";
  const [title, description] = {
    funded: ["Test funds added", "Your test AUSD is ready to use. It has no cash value."],
    received: ["Payment received", "The funds are now in your balance."],
    sending: ["Sending AUSD", "Waiting for confirmation. Keep this payment open to avoid sending it twice."],
    settled: ["Payment sent", "Your payment reached the recipient."],
    checking: ["Still checking", "Confirmation is taking longer than usual. Check the status before sending again."],
    reverted: ["Payment failed", "The payment reverted onchain. No AUSD was sent."],
  }[step];
  const tone = pending ? " uAmber" : failed ? " uRed" : "";
  const state = pending ? "Pending" : failed ? "Failed" : "Settled";
  const status = (
    <span className={"uStatus" + tone}>
      <Icon name={pending ? "Clock3" : failed ? "CircleAlert" : "CircleCheck"} size={17} />
      {step === "settled" ? "Settled in " + elapsed + " s" : state}
    </span>
  );
  return (
    <div className="uCenter">
      <section className="uBox uTicket" aria-live="polite">
        <div className="uLead">
          <div className={"uDisc" + tone}><Icon name={funded ? "Plus" : received ? "ArrowDownLeft" : pending ? "Clock3" : failed ? "X" : "Check"} size={31} /></div>
          <h1>{title}</h1>
          <Amount text={total} />
          <p>{description}</p>
        </div>
        <div className="uPerf" />
        <div className="uDetails">
          {funded ? <Line label="Source">Test funds</Line>
            : <Line label={received ? "From" : "To"}><Address value={received ? model.from : to} /></Line>}
          <Line label="Network">Monad Testnet</Line>
          {swap && <Line label={pending || failed ? "Estimated cost" : "Paid with"}>{quote.cost + " " + symbol}</Line>}
          <Line label="Status">{hash ? (
            <a href={txUrl(hash)} target="_blank" rel="noreferrer" title="View receipt on MonadVision"
              aria-label={state + " · View receipt on MonadVision"}>{status}</a>
          ) : status}</Line>
        </div>
        {error && <div className="paymentProblem" role="alert">{error}</div>}
        <button className="uButton" onClick={pending ? actions.check : failed ? actions.revisit : actions.home}>
          {pending ? <><Icon name="RefreshCw" size={20} />Check status</> : <>{failed ? "Review payment" : "Back to overview"}<Icon name="ArrowRight" size={19} /></>}
        </button>
        {failed && <button className="uButton subtle" onClick={actions.home}>Back to overview</button>}
      </section>
    </div>
  );
}

export default function PaymentView({ model, actions, children }) {
  const { dark, toggle } = useWalletTheme();
  const [message, notify] = useState("");
  const main = useRef(null);
  const { step, busy } = model;
  useEffect(() => {
    window.scrollTo(0, 0);
    main.current.focus({ preventScroll: true });
    notify("");
  }, [step]);
  useEffect(() => {
    if (!message) return;
    const id = setTimeout(() => notify(""), 3000);
    return () => clearTimeout(id);
  }, [message]);

  return (
    <V3Surface theme={dark ? "dark" : "light"}>
      <div className="wallet payment">
        <Navigation {...{ dark, toggle }} busy={busy || step === "sending" || step === "checking"} onLock={actions.lock} navigate={actions.navigate} />
        <main tabIndex={-1} ref={main}>
          {children ?? (step === "entry" ? <Entry {...{ model, actions, notify }} />
            : step === "review" || step === "confirm" || step === "expired" ? <Review {...{ model, actions }} />
            : <Ticket {...{ model, actions }} />)}
        </main>
        {message && <div className="walletToast" role="status">{message}</div>}
      </div>
    </V3Surface>
  );
}
