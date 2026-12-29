import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AGORA, SESSION_LIMIT_USD, SESSION_MINUTES } from "../config";
import { allowance, receiptUnits, tokenAmount } from "../activity";
import { friendlyError, shortAddr } from "../format";
import { passkeyError } from "../passkey";
import { paymentNotice, setPaymentNotice } from "../paymentNotice";
import { fundingError, paymentRecipient, paymentUnits, quotePayment, recipientError } from "../payment";
import { agoraRate, loadBalances, publicClient, quoteOtherToAusd, sendAusd, sendViaInstantSettlement, walletFor } from "../chain";
import PaymentView from "./PaymentView";

const sessionEnd = (auth) => auth.startedAt + SESSION_MINUTES * 60000;
const invalid = "Enter a positive amount like 12.50 using a decimal point.";
// UI freshness only. The pair's exact output is still checked before signing.
const quoteLifetime = 60000;

function useQuote(enabled, value, tokens, refresh) {
  const [result, setResult] = useState(null);
  useEffect(() => {
    setResult(null);
    if (!enabled || !value || !tokens.pair) return;
    let active = true;
    const key = { value, tokens, refresh };
    const deadline = setTimeout(() => {
      active = false;
      setResult({ ...key, error: "Couldn’t get a quote in time. Try again or pay with AUSD." });
    }, 20000);
    const timer = setTimeout(async () => {
      try {
        const rate = await agoraRate(tokens);
        const quote = await quotePayment(value, tokens, rate, (t, units) => {
          if (!active) throw Error("Quote cancelled");
          return quoteOtherToAusd(t, units);
        });
        if (active) setResult({ ...key, quote: { ...quote, expires: Date.now() + quoteLifetime,
          label: "Live rate", cost: tokenAmount(quote.units, tokens.pair.otherDecimals) } });
      } catch (e) {
        if (active) setResult({ ...key, error: friendlyError(e, "No exact quote. Try another amount or pay with AUSD.") });
      } finally {
        clearTimeout(deadline);
      }
    }, 250);
    return () => { active = false; clearTimeout(timer); clearTimeout(deadline); };
  }, [enabled, value, tokens, refresh]);

  return enabled && result?.value === value && result.tokens === tokens && result.refresh === refresh ? result : null;
}

export default function PaymentFlow({ auth, tokens, bal, balanceError, hidden, prefill, draft, onPage, onLock, reconfirm, onSettled }) {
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
  const [previous, setPrevious] = useState(() => paymentNotice(me));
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

  useEffect(() => {
    if (step !== "sending") return;
    const id = setTimeout(() => setStep("checking"), 15000);
    return () => clearTimeout(id);
  }, [step]);

  useEffect(() => {
    if (!quote || busy || !["entry", "review", "confirm"].includes(step)) return;
    const id = setTimeout(expireQuote, Math.max(0, quote.expires - Date.now()));
    return () => clearTimeout(id);
  }, [quote, busy, step]);

  function expireQuote() {
    if (active.current) return;
    edit();
    setError("The CTK quote expired. Review the updated rate before paying.");
  }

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
    if (previous || balanceError) return;
    if (quote && Date.now() >= quote.expires) return expireQuote();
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

  function fail(job, message, reverted = false) {
    if (active.current !== job) return;
    active.current = null;
    setBusy(false);
    if (job.submitting) setPaymentNotice(me, null);
    if (reverted) {
      setError("");
      setStep("reverted");
      return;
    }
    setHash("");
    edit();
    setError(message);
  }

  function finish(job, logs, ms) {
    if (active.current !== job) return;
    const payment = job.payment;
    const direct = payment.via === "ausd";
    const received = receiptUnits(logs, AGORA.ausd, payment.to, direct ? me : undefined);
    if (direct ? received !== payment.value : received < payment.value) {
      setStep("checking");
      setError("The receipt doesn’t confirm this AUSD amount. Check the receipt before sending again.");
      return;
    }
    active.current = null;
    setPaymentNotice(me, null);
    setError("");
    setSettled({ received, ms });
    setStep("settled");
    setBusy(false);
    onSettled({ ...payment, received, hash: job.hash, ms }, job.session);
  }

  async function submit() {
    if (active.current || !reviewed || settled || previous || Date.now() >= session.expiresAt) return;
    if (quote && Date.now() >= quote.expires) return expireQuote();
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
        setError(passkeyError(e));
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
      if (reviewed.quote && Date.now() >= reviewed.quote.expires) throw Error("Quote expired");
    }

    function onSubmitting() {
      checkSession();
      job.submitting = true;
      setPaymentNotice(me, "unknown");
    }

    function onBroadcast(tx) {
      job.hash = tx;
      if (active.current === job) {
        setPaymentNotice(me, tx);
        setHash(tx);
      }
    }

    try {
      const current = await loadBalances(me, tokens);
      const reason = fundingError(reviewed, tokens, current);
      if (reason) return fail(job, reason);
      checkSession();
      const wallet = walletFor(signing.account);
      // The form promises a recipient amount. Use the existing zero-slippage
      // option and verify the exact output again after any token approval.
      const receipt = reviewed.via === "agora"
        ? await sendViaInstantSettlement(wallet, tokens, reviewed.to, reviewed.units, 0n, {
          checkSession, value: reviewed.value, onBroadcast, onSubmitting,
        })
        : await sendAusd(wallet, reviewed.to, reviewed.units, onBroadcast, onSubmitting);
      finish(job, receipt.logs, receipt.ms);
    } catch (e) {
      if (active.current !== job) return;
      if (job.hash && e.reverted) {
        fail(job, "", true);
      } else if (job.hash) {
        setStep("checking");
        setError("Confirmation unavailable. Check status or open the receipt before sending again.");
      } else if (e.code === 4001 || e.name === "UserRejectedRequestError") {
        fail(job, "User rejected payment");
      } else if (job.submitting) {
        setStep("checking");
        setError("Submission uncertain. Lock and reopen your account to check Activity before sending again.");
      } else {
        const changed = e.message === "Quote expired" || e.message === "The CTK rate changed. Review a new quote before paying.";
        fail(job, changed ? "The CTK rate changed or expired. Review a new quote before paying." : friendlyError(e));
      }
    }
  }

  async function check() {
    const job = active.current;
    if (!job || job.checking) return;
    if (!job.hash) return setError("No transaction hash yet. Check Activity after unlocking before sending again.");
    job.checking = true;
    try {
      const receipt = await publicClient.getTransactionReceipt({ hash: job.hash });
      if (receipt.transactionHash !== job.hash) throw Error();
      if (receipt.status === "success") finish(job, receipt.logs, performance.now() - job.started);
      else if (receipt.status === "reverted") fail(job, "", true);
      else throw Error();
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
    acknowledge: () => { setPaymentNotice(me, null); setPrevious(null); },
    revisit: () => {
      setHash("");
      if (swap) edit();
      else setStep("review");
    },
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
    previous, balanceError, validAmount: !!value, problem: invalidAmount ? invalid : "",
    pendingQuote: swap && !!value && !result && step === "entry", quoteError: result?.error,
    elapsed: settled && (settled.ms / 1000).toFixed(1),
  };
  return <PaymentView model={model} actions={actions} />;
}
