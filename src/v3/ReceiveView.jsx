import { useEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import { addressUrl, APP_NAME } from "../config";
import { payLink, shortAddr } from "../format";
import { paymentUnits } from "../payment";
import PaymentView, { Title } from "./PaymentView";
import Icon from "./WalletIcon";
import "./receive.css";

function PayCode({ link }) {
  // Draw the encoder's matrix in the reference's SVG coordinate system,
  // with a four-module quiet zone on every side in both themes.
  const code = useMemo(() => {
    if (!link) return null;
    try {
      const { modules } = QRCode.create(link);
      const size = modules.size + 8;
      let path = "";
      modules.data.forEach((dark, i) => {
        if (dark) path += "M" + i % modules.size + " " + Math.floor(i / modules.size) + "h1v1h-1z";
      });
      return { path, viewBox: "-4 -4 " + size + " " + size };
    } catch {
      return null;
    }
  }, [link]);
  return (
    <div className="uBox uQR">
      <div>
        {code ? (
          <svg className="payCode" role="img" aria-label="QR code with your pay link" viewBox={code.viewBox} shapeRendering="crispEdges">
            <path fill="#041b14" d={code.path} />
          </svg>
        ) : <span role="status">{link ? "QR unavailable. Copy the pay link." : "Enter a valid amount"}</span>}
      </div>
      <b><Icon name="ScanLine" size={20} />Scan to pay</b>
    </div>
  );
}

function ShareDetails({ me, home, notice }) {
  const [amount, setAmount] = useState("");
  const [open, setOpen] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const request = useRef(0);
  const link = useMemo(() => !amount || paymentUnits(amount, 6) ? payLink(me, amount) : "", [me, amount]);

  useEffect(() => {
    if (!feedback?.success) return;
    const timer = setTimeout(() => setFeedback(null), 2500);
    return () => clearTimeout(timer);
  }, [feedback]);

  async function copy(value, label) {
    const id = ++request.current;
    setFeedback(null);
    try {
      await navigator.clipboard.writeText(value);
      if (id === request.current) setFeedback({ success: label + " copied" });
    } catch {
      if (id === request.current) setFeedback({ error: "Couldn’t copy. Select the " + label.toLowerCase() + " below.", value });
    }
  }

  async function share() {
    const id = ++request.current;
    setFeedback(null);
    try {
      await navigator.share({ title: "Pay me with " + APP_NAME, url: link });
    } catch (e) {
      if (id === request.current && e.name !== "AbortError") setFeedback({ error: "Sharing unavailable. Copy the pay link instead." });
    }
  }

  return (
    <div className="uFlow uReceive">
      <Title back={home} label="home">Receive AUSD</Title>
      <div className="uGrid">
        <PayCode link={link} />
        <div className="uBox uShare">
          <h2>Share your details</h2>
          <p>Receive AUSD on Monad Testnet with your QR code, address or pay link.</p>
          <button className="uCopy" title={me} aria-label={"Copy address " + me} onClick={() => copy(me, "Address")}>
            <span>Account address<strong>{shortAddr(me)}</strong></span><Icon name="Copy" size={19} />
          </button>
          <button className="uButton" disabled={!link} onClick={() => copy(link, "Pay link")}>
            <Icon name="Link2" size={20} />Copy pay link
          </button>
          <button className="uFine" aria-controls="shareOptions" aria-expanded={open} onClick={() => setOpen(!open)}>
            <Icon name={open ? "X" : "Plus"} size={16} />{open ? "Hide amount and sharing options"
              : !link ? "Edit invalid amount" : amount ? "Requested amount · $" + amount : "Request a specific amount"}
          </button>
          <div id="shareOptions" hidden={!open}>
            <a href={addressUrl(me)} target="_blank" rel="noreferrer">{me}</a>
            <label htmlFor="requestAmount">Ask for an amount (optional)</label>
            <div className="uField">
              <span>$</span>
              <input id="requestAmount" value={amount} inputMode="decimal" placeholder="0.00" autoComplete="off"
                aria-invalid={!link} aria-describedby="amountProblem" onChange={(e) => {
                  request.current++;
                  setFeedback(null);
                  setAmount(e.target.value);
                }} />
              AUSD
            </div>
            <div className="paymentProblem" id="amountProblem" role="alert">
              {!link && "Enter a positive amount with a decimal point and up to six decimal places, or leave it blank."}
            </div>
            {navigator.share && <button className="uButton subtle" disabled={!link} onClick={share}>Share pay link</button>}
          </div>
          {feedback?.error && <div className="paymentProblem" role="alert">{feedback.error}
            {feedback.value && <input readOnly aria-label="Copy manually" value={feedback.value} onFocus={(e) => e.target.select()} />}
          </div>}
          {feedback?.success && <div className="walletToast" role="status">{feedback.success}</div>}
          {notice && <div className="paymentProblem" role="status">{notice}</div>}
        </div>
      </div>
    </div>
  );
}

export default function ReceiveView({ me, onPage, onLock, received, notice }) {
  const actions = { home: () => onPage(false), navigate: onPage, lock: onLock };
  const model = received ? { step: "received", from: received.from, total: received.amount, hash: received.hash }
    : { step: "receive" };
  return (
    <PaymentView model={model} actions={actions}>
      {received ? null : <ShareDetails key={me} me={me} home={actions.home} notice={notice} />}
    </PaymentView>
  );
}
