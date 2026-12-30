import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import ReceiveFlow from "./v3/ReceiveFlow";
import PaymentFlow from "./v3/PaymentFlow";
import { paymentRecipient } from "./payment";
import { AGORA, APP_NAME, monadTestnet, SESSION_MINUTES } from "./config";
import { canResume, restartPayment } from "./paymentDraft";
import { paymentNotice } from "./paymentNotice";
import { signIn } from "./passkey";
import Dashboard from "./v3/Dashboard";
import useActivity from "./useActivity";
import { tokenAmount } from "./activity";
import AccessGate from "./v3/AccessGate";
import AccessPanel from "./v3/AccessPanel";
import Security from "./v3/Security";
import PaymentView from "./v3/PaymentView";
import {
  faucetWait,
  loadBalances,
  loadTokens,
  publicClient,
  requestGasTopUp,
  requestTestAusd,
  walletFor,
} from "./chain";
import { FAUCET_BUSY, duration, friendlyError, seconds } from "./format";

const SESSION_MS = SESSION_MINUTES * 60 * 1000;

/* ---------------------------------------------------------------- utils */

// Read the pay link once at load, outside React, so re-renders can't lose it.
const INITIAL_GATE = (() => {
  const found = paymentRecipient(window.location.href);
  const requested = new URLSearchParams(window.location.search).has("to");
  if (requested) window.history.replaceState(null, "", window.location.pathname);
  return { initial: "landing", pending: found,
    notice: requested && !found ? "This pay link isn’t supported. Ask for a new Landfall link." :
      found?.invalidAmount ? "This link has an invalid amount. Confirm the amount with the recipient." : undefined };
})();

export default function App() {
  const [auth, setAuth] = useState(null);
  const [gate, setGate] = useState(INITIAL_GATE);
  const version = useRef(0);

  function open(result, kind, prefill) {
    const id = ++version.current;
    setAuth({ ...result, id, startedAt: Date.now(), spent: 0n, fresh: kind === "create", prefill: prefill ?? gate.pending });
    setGate({ initial: "landing" });
  }

  function close(next) {
    setAuth(null);
    setGate(next);
  }

  return auth ? <Wallet key={auth.id} auth={auth} setAuth={setAuth} close={close} open={open} />
    : <AccessGate {...gate} onReady={open} discard={() => setGate((g) => ({ ...g, draft: null }))} />;
}

// Every sign-in gets a fresh subtree, including account-specific requests,
// balances, history, drafts, copy feedback and allowance state.
function Wallet({ auth, setAuth, close, open }) {
  const [pending, setPending] = useState(auth.prefill);
  const [screen, setScreen] = useState(auth.fresh ? "created" : "opening");
  const [destination, setDestination] = useState(pending ? "send" : "home");
  const [retry, setRetry] = useState(0);
  const [funding, setFunding] = useState(null);
  const draft = useRef(auth.prefill?.expiresAt ? auth.prefill : null);
  // Consume the one-shot prefill. Keeping it on auth would outlive cancellation.
  useLayoutEffect(() => {
    if (auth.prefill) setAuth((cur) => cur?.id === auth.id ? { ...cur, prefill: null } : cur);
  }, [auth.id, auth.prefill, setAuth]);
  const closed = useRef(false);
  const [tokens, setTokens] = useState(null);
  const [bal, setBal] = useState(null);
  const [gas, setGas] = useState("idle");
  const [hidden, setHidden] = useState(!!auth.prefill?.hidden);
  const [balanceError, setBalanceError] = useState("");
  const poll = useRef(0);
  const login = useRef(0);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const toastTimer = useRef();
  const lastAusd = useRef(null);
  const expectingFaucet = useRef(false);
  const firstTxShown = useRef(false);

  const me = auth?.account.address;
  const { history, record, recordIncoming, sync } = useActivity(me, tokens?.ausdDecimals, screen === "activity");
  const wallet = useMemo(() => (auth ? walletFor(auth.account) : null), [auth?.account]); // eslint-disable-line react-hooks/exhaustive-deps

  const showToast = useCallback((text, ms = 5000) => {
    setToast(text);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), ms);
  }, []);

  /** Time-to-first-transaction, measured from when this page started loading. */
  const noteFirstTx = useCallback(() => {
    if (firstTxShown.current || !auth?.fresh) return;
    firstTxShown.current = true;
    showToast(`First transaction confirmed ${seconds(performance.now())} after you opened ${APP_NAME}.`, 7000);
  }, [auth?.fresh, showToast]);

  useLayoutEffect(() => () => {
    clearTimeout(toastTimer.current);
    login.current++;
    poll.current++;
  }, []);

  function end(initial, replacement) {
    if (closed.current) return;
    closed.current = true;
    login.current++;
    poll.current++;
    try {
      auth.session.end();
    } catch {
      try { replacement?.result.session.end(); } catch { /* Both sessions are discarded below. */ }
      close({ initial: "landing", notice: "Couldn’t verify session closure. Close this tab before continuing." });
      return;
    }
    if (replacement) open(replacement.result, replacement.kind);
    else close({ initial, expected: initial === "landing" ? undefined : me,
      notice: initial === "locked" && draft.current ? "Locking cleared your payment. Start again after unlocking." : "",
      draft: initial === "expired" ? draft.current : null });
  }

  function lock() { end("locked"); }

  function onPage(activity) {
    draft.current = null;
    setPending(null);
    setScreen(activity ? "activity" : "home");
  }

  useEffect(() => {
    if (screen === "ending") end("landing");
  }, [screen]);

  // Token metadata. Retry until it loads: one RPC hiccup at startup shouldn't leave the app stuck on "…".
  useEffect(() => {
    if (!me) return;
    let stop = false;
    let timer;
    const restoring = draft.current;
    const attempt = () =>
      Promise.all([loadTokens(), restoring ? publicClient.getChainId() : null])
        .then(([t, chainId]) => {
          if (stop) return;
          if (restoring && (chainId !== monadTestnet.id || !canResume(restoring, {
            owner: me, chainId, token: AGORA.ausd, decimals: t.ausdDecimals,
          }) || paymentNotice(me))) {
            draft.current = null;
            setPending(null);
            setDestination("home");
            showToast(restartPayment, 12000);
          }
          setTokens(t);
          setError("");
        })
        .catch(() => {
          if (stop) return;
          setError("Couldn’t load account details. Retrying on Monad Testnet…");
          timer = setTimeout(attempt, 3000);
        });
    attempt();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [me, retry, showToast]);

  // Session expiry: wipe the signing key and send the user back to unlock.
  useEffect(() => {
    if (!auth) return;
    const check = () => {
      if (Date.now() >= auth.startedAt + SESSION_MS) end("expired");
    };
    const t = setTimeout(() => end("expired"), Math.max(0, auth.startedAt + SESSION_MS - Date.now()));
    document.addEventListener("visibilitychange", check);
    window.addEventListener("pageshow", check);
    // A history restore can bring back the entire document, including refs.
    window.addEventListener("pagehide", lock);
    return () => {
      clearTimeout(t);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("pageshow", check);
      window.removeEventListener("pagehide", lock);
    };
  }, [auth.session, auth.startedAt]);

  const receiving = screen === "receive";
  const refresh = useCallback(async () => {
    if (!me || !tokens) return;
    const request = ++poll.current;
    try {
      const b = await loadBalances(me, tokens);
      if (request !== poll.current) return;
      setBalanceError("");
      const prev = lastAusd.current;
      if (!receiving && prev != null && b.ausd > prev && !expectingFaucet.current) {
        // Receive has its own receipt-verified reader and activity updates.
        sync();
        showToast("Your AUSD balance increased.");
      }
      if (!receiving && prev != null && b.ausd < prev) sync();
      lastAusd.current = b.ausd;
      setBal({ ...b, me });
    } catch {
      if (request === poll.current) setBalanceError(lastAusd.current == null ? "Couldn’t load your balance. Retrying on Monad Testnet…"
        : "Couldn’t refresh your balance. Showing the last successful update.");
    }
  }, [me, tokens, sync, showToast, receiving]);

  useEffect(() => {
    if (!me || !tokens) return;
    let timer;
    let active = true;
    let reading = false;
    async function update() {
      clearTimeout(timer);
      if (reading || document.hidden) return;
      reading = true;
      await refresh();
      reading = false;
      if (active && !document.hidden) timer = setTimeout(update, 2000);
    }
    update();
    document.addEventListener("visibilitychange", update);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", update);
      clearTimeout(timer);
      poll.current++;
    };
  }, [refresh, me, tokens]);

  // Cover a new account's first network fees through this deployment's /api/drip.
  useEffect(() => {
    if (!me || bal?.me !== me || bal.mon !== 0n || gas !== "idle") return;
    const owner = login.current;
    setGas("topping");
    requestGasTopUp(me).then((status) => {
      if (login.current !== owner) return;
      setGas(status === "unavailable" ? "unavailable" : "done");
      if (status === "funded") refresh();
    });
  }, [bal, gas, me, refresh]);

  // Account derivation is complete before setup. Network reads can fail
  // independently and retry without creating another passkey.
  useEffect(() => {
    if (screen !== "opening") return;
    if (bal && tokens) {
      if (pending?.expiresAt && Date.now() >= pending.expiresAt) {
        onPage(false);
        showToast(restartPayment, 12000);
        return;
      }
      setScreen(destination === "start" && bal.ausd > 0n ? "home" : destination);
      return;
    }
    if (error || balanceError) {
      setScreen("offline");
      return;
    }
    const timer = setTimeout(() => setScreen("offline"), 15000);
    return () => clearTimeout(timer);
  }, [screen, destination, bal, tokens, error, balanceError, pending, showToast]);

  function retryOpening() {
    setBalanceError("");
    setError("");
    if (!tokens) setRetry((n) => n + 1);
    else refresh();
    setScreen("opening");
  }

  async function faucet() {
    if (closed.current || expectingFaucet.current || Date.now() >= auth.startedAt + SESSION_MS) return;
    const owner = login.current;
    setBusy("faucet");
    setError("");
    expectingFaucet.current = true;
    try {
      const hash = await requestTestAusd(wallet);
      if (login.current !== owner) return;
      const receipt = await record({ type: "faucet", amount: null, hash });
      if (login.current !== owner) return;
      if (screen === "start") {
        if (receipt) {
          setFunding({ step: "funded", hash, total: receipt.amount });
          setScreen("funded");
        } else {
          showToast("Request confirmed. Check Activity for the receipt.");
          setScreen("home");
        }
      }
      await refresh();
      if (login.current !== owner) return;
      noteFirstTx();
    } catch (e) {
      if (login.current !== owner) return;
      const msg = friendlyError(e, "Couldn’t confirm the request. Check Activity before trying again.");
      setError(msg);
      if (msg === FAUCET_BUSY) {
        // Say exactly how long, read from the faucet contract itself.
        faucetWait()
          .then(({ left, every }) => {
            if (login.current === owner && left > 0)
              setError(
                `Agora's test-dollar faucet is shared by everyone testing and gives out one request every ${duration(every)}. Try again in about ${duration(left)}.`
              );
          })
          .catch(() => {});
      }
    } finally {
      if (login.current === owner) {
        expectingFaucet.current = false;
        setBusy("");
      }
    }
  }

  /** Above the session's limits, ask for the passkey again before signing. */
  async function reconfirm() {
    const owner = login.current;
    const res = await signIn({ expected: me, remember: false });
    if (owner !== login.current || Date.now() >= auth.startedAt + SESSION_MS) {
      res.session.end();
      throw new Error("Your session ended. Unlock to continue.");
    }
    if (res.account.address !== me) {
      res.session.end();
      throw Object.assign(new Error("Different account"), { code: "ACCOUNT_MISMATCH" });
    }
    try {
      auth.session.end();
    } catch {
      try { res.session.end(); } finally { end("landing"); }
      throw new Error("Couldn’t renew the session.");
    }
    const next = { ...res, id: auth.id, startedAt: Date.now(), spent: 0n, fresh: auth.fresh };
    setAuth(next);
    return next;
  }

  function paymentSettled({ to, via, received, hash, ms }, signingSession) {
    setAuth((cur) => cur?.session === signingSession ? { ...cur, spent: cur.spent + received } : cur);
    record({ type: "out", to, amount: tokenAmount(received, tokens.ausdDecimals), hash, ms, via, exact: true });
    sync();
    setPending(null);
    noteFirstTx();
    refresh();
  }

  if (screen === "created") return <AccessPanel page="created" me={me} primary={() => {
    setDestination(pending ? "send" : "start");
    setScreen("opening");
  }} />;
  if (screen === "opening" || screen === "offline") return <AccessPanel page={screen}
    primary={retryOpening} secondary={() => {
      if (draft.current) showToast(restartPayment, 12000);
      onPage(false);
    }} />;
  if (screen === "start") return <AccessPanel page="start" balance={tokenAmount(bal.ausd, tokens.ausdDecimals)}
    primary={faucet} secondary={() => onPage(false)} busy={busy && "Requesting…"}
    disabled={bal.mon === 0n || bal.ausd > 0n}
    problem={error || balanceError || (bal.mon === 0n && "Network fees aren’t covered yet. Skip to overview to add MON.")} />;
  if (screen === "funded") return <PaymentView model={funding}
    actions={{ home: () => onPage(false), lock, navigate: onPage }} />;
  if (screen === "ending") return <AccessPanel page="ending" />;
  if (screen === "security") return <Security me={me} hidden={hidden} onPage={onPage} onLock={lock}
    session={{ spent: auth.spent, expiresAt: auth.startedAt + SESSION_MS, decimals: tokens?.ausdDecimals }}
    onSignOut={() => setScreen("ending")} onSwitch={(result, kind) => {
      if (Date.now() >= auth.startedAt + SESSION_MS || closed.current) {
        try { result.session.end(); } finally { end("expired"); }
        return;
      }
      end("landing", { result, kind });
    }} />;

  if (screen === "send" && tokens && bal)
    return (
      <PaymentFlow
        auth={auth}
        tokens={tokens}
        bal={bal}
        balanceError={balanceError}
        hidden={hidden}
        prefill={pending}
        draft={draft}
        onPage={onPage}
        onLock={lock}
        reconfirm={reconfirm}
        onSettled={paymentSettled}
      />
    );
  if (receiving) return (
    <ReceiveFlow key={me} me={me} decimals={tokens?.ausdDecimals} refresh={refresh} record={recordIncoming}
      onPage={(activity) => setScreen(activity ? "activity" : "home")} onLock={lock} />
  );
  return (
    <>
      <Dashboard
        full={screen === "activity"}
        onPage={(activity) => setScreen(activity ? "activity" : "home")}
        hidden={hidden}
        toggleAmounts={() => setHidden((value) => !value)}
        spent={auth.spent}
        expiresAt={auth.startedAt + SESSION_MS}
        me={me}
        decimals={tokens?.ausdDecimals}
        bal={bal}
        gas={gas}
        history={history}
        retry={sync}
        balanceError={error || balanceError}
        toast={toast}
        busy={busy}
        onSecurity={() => setScreen("security")}
        onSend={() => setScreen("send")}
        onReceive={() => setScreen("receive")}
        onFaucet={faucet}
        onLock={lock}
      />
    </>
  );
}
