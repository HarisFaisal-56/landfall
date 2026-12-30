import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AGORA, monadTestnet, SESSION_LIMIT_USD, SESSION_MINUTES } from "../config";
import { allowance, receiptUnits, tokenAmount } from "../activity";
import { friendlyError } from "../format";
import { unsignedDraft } from "../paymentDraft";
import { passkeyError } from "../passkey";
import { paymentNotice, setPaymentNotice } from "../paymentNotice";
import { fundingError, paymentRecipient, paymentUnits, quotePayment, recipientError } from "../payment";
import { agoraRate, estimateCtkFee, loadBalances, loadEligibility, publicClient, quoteOtherToAusd, sendAusd, sendViaInstantSettlement, walletFor } from "../chain";
import PaymentView from "./PaymentView";

const sessionEnd = (auth) => auth.startedAt + SESSION_MINUTES * 60000;
const invalid = "Enter a positive amount like 12.50 using a decimal point.";
// UI freshness only. The pair's exact output is still checked before signing.
const quoteLifetime = 60000;

function useQuote(enabled, value, tokens, me, to, other, refresh) {
  const [result, setResult] = useState(null);
  useEffect(() => {
    setResult(null);
    if (!enabled || !value || !tokens.pair) return;
    let active = true;
    const key = { value, tokens, me, to, other, refresh };
    const deadline = setTimeout(() => {
      active = false;
      setResult({ ...key, error: "Couldn’t get a quote in time. Try again or pay with AUSD." });
    }, 20000);
    const timer = setTimeout(async () => {
      try {
        const [chainId, rate, eligibility] = await Promise.all([
          publicClient.getChainId(), agoraRate(tokens), loadEligibility(me, tokens),
        ]);
        if (chainId !== monadTestnet.id) {
          if (active) setResult({ ...key, error: "Couldn’t verify Monad Testnet. Check your connection." });
          return;
        }
        const quote = await quotePayment(value, tokens, rate, (t, units) => {
          if (!active) throw Error("Quote cancelled");
          return quoteOtherToAusd(t, units);
        });
        if (active && !recipientError(to, me) && other != null && other >= quote.units &&
          eligibility.approved && eligibility.paused === false && eligibility.allowance != null) {
          try {
            eligibility.fee = await estimateCtkFee(me, tokens, to, quote.units, value, eligibility.allowance);
          } catch (e) {
            eligibility.feeError = friendlyError(e, "Couldn’t verify the CTK payment and network fee. Try again.");
          }
        }
        if (active) setResult({ ...key, quote: { ...quote, eligibility, expires: Date.now() + quoteLifetime,
          label: "Live rate", cost: tokenAmount(quote.units, tokens.pair.otherDecimals) } });
      } catch (e) {
        if (active) setResult({ ...key, error: friendlyError(e, "No exact quote. Try another amount or pay with AUSD.") });
      } finally {
        clearTimeout(deadline);
      }
    }, 250);
    return () => { active = false; clearTimeout(timer); clearTimeout(deadline); };
  }, [enabled, value, tokens, me, to, other, refresh]);

  return enabled && result?.value === value && result.tokens === tokens && result.me === me &&
    result.to === to && result.other === other && result.refresh === refresh ? result : null;
}

export default function PaymentFlow({ auth, tokens, bal, balanceError, hidden, prefill, draft, onPage, onLock, reconfirm, onSettled }) {
  const me = auth.account.address;
  const decimals = tokens.ausdDecimals;
  const symbol = tokens.pair?.otherSymbol || "CTK";
  const [to, setTo] = useState(prefill?.to ?? "");
  const [amount, setAmount] = useState(prefill?.amount ?? "");
  const [swap, setSwap] = useState(!!prefill?.swap);
  const [restored, setRestored] = useState(!!prefill?.expiresAt);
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
  const result = useQuote(step === "entry" && swap, value, tokens, me, to, bal.other, refresh);
  const quote = reviewed?.quote ?? result?.quote;
  const blocker = swap && (!tokens.pair || quote)
    ? fundingError({ via: "agora", units: quote?.units }, tokens, { ...bal, ...quote?.eligibility }, hidden) : "";
  const needsApproval = !!quote && quote.eligibility.allowance != null && quote.eligibility.allowance < quote.units;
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
    function checkAge() {
      if (Date.now() >= quote.expires && Date.now() < session.expiresAt) expireQuote();
    }
    document.addEventListener("visibilitychange", checkAge);
    return () => { clearTimeout(id); document.removeEventListener("visibilitychange", checkAge); };
  }, [quote, busy, step, session.expiresAt]);

  function expireQuote() {
    if (active.current) return;
    edit(true);
    setError("The CTK quote expired. Review the updated rate before paying.");
  }

  function discard() {
    draft.current = null;
    setRestored(false);
  }

  function recipient(text) {
    discard();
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
    discard();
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
    const payment = { to, value, units: swap ? quote.units : value, via: swap ? "agora" : "ausd", quote, needsApproval };
    const reason = swap ? blocker : fundingError(payment, tokens, bal);
    if (reason) return setError(reason);
    draft.current = unsignedDraft({ owner: me, chainId: monadTestnet.id, token: AGORA.ausd, to, amount, swap, hidden });
    setRestored(false);
    setReviewed(payment);
    setError("");
    setStep("review");
  }

  function edit(requoting = false) {
    if (!requoting) discard();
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

  // Re-read before a passkey prompt, again after it, and after any approval.
  // Never authorize a new approval the payer didn't see on review.
  async function validate(afterApproval = false) {
    const [chainId, current, eligibility, output] = await Promise.all([
      publicClient.getChainId(), loadBalances(me, tokens),
      swap && loadEligibility(me, tokens), swap && quoteOtherToAusd(tokens, reviewed.units),
    ]);
    if (chainId !== monadTestnet.id) return "Couldn’t verify Monad Testnet. Check your connection.";
    const reason = fundingError(reviewed, tokens, { ...current, ...eligibility }, hidden);
    if (reason || !swap) return reason;
    if (output !== reviewed.value || Date.now() >= quote.expires) return "The CTK rate changed or expired. Review a new quote before paying.";
    if ((afterApproval || !reviewed.needsApproval) && eligibility.allowance < reviewed.units) return "CTK approval changed. Review again.";
    const fee = await estimateCtkFee(me, tokens, reviewed.to, reviewed.units, reviewed.value, eligibility.allowance);
    if (current.mon < fee) return "Network fees aren’t covered. Add test MON from Overview.";
    return "";
  }

  async function submit() {
    if (active.current || !reviewed || settled || previous || Date.now() >= session.expiresAt) return;
    if (blocker || balanceError || !["review", "confirm"].includes(step)) return;
    if (quote && Date.now() >= quote.expires) return expireQuote();
    if (over && step !== "confirm") return setStep("confirm");
    const job = { payment: reviewed, started: performance.now() };
    active.current = job;
    setBusy(true);
    setError("");
    let signing = auth;
    if (over) {
      try {
        const problem = await validate();
        if (problem) return fail(job, problem);
      } catch {
        return fail(job, "Couldn’t verify this payment. Try again.");
      }
      if (active.current !== job || Date.now() >= session.expiresAt) return;
      try {
        signing = await reconfirm();
      } catch (e) {
        if (active.current !== job) return;
        active.current = null;
        setBusy(false);
        setError(passkeyError(e, true));
        return;
      }
    }
    if (active.current !== job) return;
    discard();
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
      const reason = await validate();
      if (reason) return fail(job, reason);
      checkSession();
      const wallet = walletFor(signing.account);
      // The form promises a recipient amount. Use the existing zero-slippage
      // option and verify the exact output again after any token approval.
      const receipt = reviewed.via === "agora"
        ? await sendViaInstantSettlement(wallet, tokens, reviewed.to, reviewed.units, 0n, {
          checkSession, value: reviewed.value, onBroadcast, onSubmitting,
          needsApproval: reviewed.needsApproval,
          revalidate: async () => {
            checkSession();
            const problem = await validate(true);
            if (problem) throw Object.assign(Error("Approval changed"), { problem });
          },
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
        if (e.message === "Approval changed") return fail(job, e.problem || "CTK approval changed. Review again.");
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
    amount: (text) => { discard(); clipboardRequest.current++; setTouched(true); setAmount(text); setError(""); },
  };
  const model = {
    step, session, me, hidden, to: reviewed?.to ?? to, amount, swap, quote, symbol, invalidTo, invalidAmount, over, error, busy, hash,
    total: tokenAmount(settled?.received ?? value ?? 0n, decimals),
    balance: swap ? (bal.other == null || !tokens.pair ? "—" : tokenAmount(bal.other, tokens.pair.otherDecimals)) : tokenAmount(bal.ausd, decimals),
    limit: tokenAmount(limit, decimals, true), remaining: tokenAmount(remaining, decimals, true),
    previous, balanceError, validAmount: !!value, problem: invalidAmount ? invalid : "",
    pendingQuote: swap && !!tokens.pair && !!value && !result && step === "entry", quoteError: result?.error,
    blocker, needsApproval, restored,
    elapsed: settled && (settled.ms / 1000).toFixed(1),
  };
  return <PaymentView model={model} actions={actions} />;
}
