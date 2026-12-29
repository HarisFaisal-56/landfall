import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AGORA, SESSION_LIMIT_USD, SESSION_MINUTES } from "../config";
import { allowance, receiptUnits, tokenAmount } from "../activity";
import { friendlyError, shortAddr } from "../format";
import { passkeyError } from "../passkey";
import { fundingError, paymentRecipient, paymentUnits, quotePayment, recipientError } from "../payment";
import { agoraRate, loadBalances, publicClient, quoteOtherToAusd, sendAusd, sendViaInstantSettlement, walletFor } from "../chain";
import PaymentView from "./PaymentView";

const sessionEnd = (auth) => auth.startedAt + SESSION_MINUTES * 60000;
const invalid = "Enter a positive amount like 12.50 using a decimal point.";

function useQuote(enabled, value, tokens, refresh) {
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (!enabled || !value || !tokens.pair) return;
    let active = true;
    const key = { value, tokens, refresh };
    const timer = setTimeout(async () => {
      try {
        const rate = await agoraRate(tokens);
        const quote = await quotePayment(value, tokens, rate, (t, units) => {
          if (!active) throw Error("Quote cancelled");
          return quoteOtherToAusd(t, units);
        });
        if (active) setResult({ ...key, quote: { ...quote, label: "Live rate", cost: tokenAmount(quote.units, tokens.pair.otherDecimals) } });
      } catch (e) {
        if (active) setResult({ ...key, error: friendlyError(e) });
      }
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [enabled, value, tokens, refresh]);

  return enabled && result?.value === value && result.tokens === tokens && result.refresh === refresh ? result : null;
}

export default function PaymentFlow({ auth, tokens, bal, hidden, prefill, draft, onPage, onLock, reconfirm, onSettled }) {
  const me = auth.account.address;
  const decimals = tokens.ausdDecimals;
  const symbol = tokens.pair?.otherSymbol || "CTK";
  const [to, setTo] = useState(prefill?.to ?? "");
  const [amount, setAmount] = useState(prefill?.amount ?? "");
  const [swap, setSwap] = useState(!!prefill?.swap && !!tokens.pair);
  const [touched, setTouched] = useState(!!prefill?.invalidAmount);
  const [invalidTo, setInvalidTo] = useState("");
  const [error, setError] = useState("");
  const [step, setStep] = useState("entry");
  const [reviewed, setReviewed] = useState(null);
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [hash, setHash] = useState("");
  const [settled, setSettled] = useState(null);
  const active = useRef(null);
  const clipboardRequest = useRef(0);
  const mounted = useRef(false);

  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; active.current = null; };
  }, []);

  const value = reviewed?.value ?? paymentUnits(amount, decimals);
  const session = { spent: auth.spent, expiresAt: sessionEnd(auth), decimals };
  const { limit, remaining } = allowance(auth.spent, SESSION_LIMIT_USD, decimals, session.expiresAt, Date.now());
  const result = useQuote(step === "entry" && swap, value, tokens, refresh);
  const quote = reviewed?.quote ?? result?.quote;
  const over = value != null && value > remaining;
  const invalidAmount = touched && !value;

  // Keep only the unsigned review fields for a same-account restart.
  // Never resume a submission or reuse a quote after authentication.
  useLayoutEffect(() => {
    if (!draft || !reviewed || busy || hidden || !["review", "confirm"].includes(step)) return;
    draft.current = {
      prefill: { to: reviewed.to, amount, swap },
      view: { step: "expired", me: shortAddr(me), to: shortAddr(reviewed.to), total: tokenAmount(reviewed.value, decimals),
        swap, quote: swap ? { ...reviewed.quote, label: "Reviewed rate" } : undefined, symbol },
    };
    return () => { draft.current = null; };
  }, [draft, reviewed, busy, hidden, step, amount, swap, me, decimals, symbol]);

  function recipient(text) {
    clipboardRequest.current++;
    setError("");
    setInvalidTo("");
    const parsed = paymentRecipient(text);
    setTo(parsed?.to ?? text.trim());
    if (parsed?.amount || parsed?.invalidAmount) {
      setAmount(parsed.amount);
      setTouched(true);
    }
  }

  async function paste() {
    const request = ++clipboardRequest.current;
    try {
      const text = await navigator.clipboard.readText();
      if (request !== clipboardRequest.current) return;
      if (!text) throw Error();
      recipient(text);
    } catch {
      if (request === clipboardRequest.current) setInvalidTo("Paste into the address field manually.");
    }
  }

  function switchToken() {
    setError("");
    if (!swap && !tokens.pair) {
      setError("CTK conversion is unavailable. You can still send AUSD.");
      return;
    }
    setSwap(!swap);
    setRefresh((n) => n + 1);
  }

  function review() {
    clipboardRequest.current++;
    const problem = recipientError(to, me);
    setInvalidTo(problem);
    setTouched(true);
    if (problem) document.getElementById("addr").focus();
    if (problem || !value || (swap && !quote)) return;
    const payment = { to, value, units: swap ? quote.units : value, via: swap ? "agora" : "ausd", quote };
    const reason = fundingError(payment, tokens, bal);
    if (reason) return setError(reason);
    setReviewed(payment);
    setError("");
    setStep("review");
  }

  function edit() {
    setError("");
    setReviewed(null);
    setRefresh((n) => n + 1);
    setStep("entry");
  }

  function fail(job, message) {
    if (active.current !== job) return;
    active.current = null;
    setBusy(false);
    setHash("");
    edit();
    setError(message);
  }

  function finish(job, logs, ms) {
    if (active.current !== job) return;
    const payment = job.payment;
    const received = payment.via === "agora" ? receiptUnits(logs, AGORA.ausd, payment.to) : payment.value;
    if (received <= 0n) {
      setError("The swap receipt doesn’t confirm the recipient’s AUSD amount. Check the receipt before sending again.");
      return;
    }
    active.current = null;
    setError("");
    setSettled({ received, ms });
    setStep("settled");
    setBusy(false);
    onSettled({ ...payment, received, hash: job.hash, ms }, job.session);
  }

  async function submit() {
    if (active.current || !reviewed || settled) return;
    if (over && step !== "confirm") return setStep("confirm");
    const job = { payment: reviewed, started: performance.now() };
    active.current = job;
    setBusy(true);
    setError("");
    let signing = auth;
    if (over) {
      try {
        signing = await reconfirm();
      } catch (e) {
        if (active.current !== job) return;
        active.current = null;
        setBusy(false);
        setError(e?.code ? passkeyError(e) : friendlyError(e));
        return;
      }
    }
    if (active.current !== job) return;
    job.session = signing.session;
    setStep("sending");

    function checkSession() {
      if (!mounted.current || job !== active.current || Date.now() >= sessionEnd(signing)) {
        throw Error("Your session ended. Unlock to continue.");
      }
      if (signing === auth && signing.spent + reviewed.value > limit) throw Error("Confirm with your passkey first.");
    }

    function onBroadcast(tx) {
      job.hash = tx;
      if (active.current === job) setHash(tx);
    }

    try {
      const current = await loadBalances(me, tokens);
      const reason = fundingError(reviewed, tokens, current);
      if (reason) throw Error(reason);
      checkSession();
      const wallet = walletFor(signing.account);
      // The form promises a recipient amount. Use the existing zero-slippage
      // option and verify the exact output again after any token approval.
      const receipt = reviewed.via === "agora"
        ? await sendViaInstantSettlement(wallet, tokens, reviewed.to, reviewed.units, 0n, {
          checkSession, value: reviewed.value, onBroadcast,
        })
        : await sendAusd(wallet, reviewed.to, reviewed.units, onBroadcast);
      finish(job, receipt.logs, receipt.ms);
    } catch (e) {
      if (active.current !== job) return;
      if (job.hash && !e.reverted) {
        setError("Confirmation unavailable. Check status or open the receipt before sending again.");
      } else {
        fail(job, friendlyError(e));
      }
    }
  }

  async function check() {
    const job = active.current;
    if (!job || job.checking) return;
    if (!job.hash) return setError("Waiting for submission. No transaction hash is available yet.");
    job.checking = true;
    try {
      const receipt = await publicClient.getTransactionReceipt({ hash: job.hash });
      if (receipt.transactionHash !== job.hash) throw Error();
      if (receipt.status === "success") finish(job, receipt.logs, performance.now() - job.started);
      else if (receipt.status === "reverted") fail(job, "The payment reverted. No AUSD was sent.");
    } catch {
      if (active.current === job) setError("Waiting for confirmation. Check again shortly.");
    } finally {
      job.checking = false;
    }
  }

  const navigate = (activity) => {
    if (!active.current) onPage(activity);
  };
  const actions = {
    recipient, paste, switchToken, review, submit, check, navigate, lock: onLock,
    home: () => navigate(false),
    retry: () => setRefresh((n) => n + 1),
    back: () => { if (step === "confirm") { setStep("review"); setError(""); } else edit(); },
    amount: (text) => { clipboardRequest.current++; setTouched(true); setAmount(text); setError(""); },
  };
  const model = {
    step, session, me, hidden, to: reviewed?.to ?? to, amount, swap, quote, symbol, invalidTo, invalidAmount, over, error, busy, hash,
    total: tokenAmount(settled?.received ?? value ?? 0n, decimals),
    balance: swap ? tokenAmount(bal.other, tokens.pair.otherDecimals) : tokenAmount(bal.ausd, decimals),
    limit: tokenAmount(limit, decimals, true), remaining: tokenAmount(remaining, decimals, true),
    validAmount: !!value, problem: invalidAmount ? invalid : "",
    pendingQuote: swap && !!value && !result && step === "entry", quoteError: result?.error,
    elapsed: settled && (settled.ms / 1000).toFixed(1),
  };
  return <PaymentView model={model} actions={actions} />;
}
