import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ReceiveFlow from "./v3/ReceiveFlow";
import PaymentFlow from "./v3/PaymentFlow";
import { paymentRecipient } from "./payment";
import { APP_NAME, SESSION_MINUTES } from "./config";
import { signIn } from "./passkey";
import Dashboard from "./v3/Dashboard";
import useActivity from "./useActivity";
import { tokenAmount } from "./activity";
import Welcome from "./v3/Welcome";
import {
  faucetWait,
  loadBalances,
  loadTokens,
  requestGasTopUp,
  requestTestAusd,
  walletFor,
} from "./chain";
import { FAUCET_BUSY, duration, friendlyError, seconds } from "./format";

const SESSION_MS = SESSION_MINUTES * 60 * 1000;

/* ---------------------------------------------------------------- utils */

// Read the pay link once at load, outside React, so re-renders can't lose it.
const PAY_LINK_AT_LOAD = (() => {
  const found = paymentRecipient(window.location.href);
  if (found) window.history.replaceState(null, "", window.location.pathname);
  return found;
})();

export default function App() {
  const [pending, setPending] = useState(PAY_LINK_AT_LOAD);
  // auth: { account, session, startedAt, spent, fresh }
  const [auth, setAuth] = useState(null);
  const [notice, setNotice] = useState("");
  const [screen, setScreen] = useState("home");
  const [tokens, setTokens] = useState(null);
  const [bal, setBal] = useState(null);
  const [gas, setGas] = useState("idle");
  const [hidden, setHidden] = useState(false);
  const [balanceError, setBalanceError] = useState("");
  const poll = useRef(0);
  const login = useRef(0);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const lastAusd = useRef(null);
  const expectingFaucet = useRef(false);
  const firstTxShown = useRef(false);

  const me = auth?.account.address;
  const { history, record, recordIncoming, sync } = useActivity(me, tokens?.ausdDecimals, screen === "activity");
  const wallet = useMemo(() => (auth ? walletFor(auth.account) : null), [auth?.account]); // eslint-disable-line react-hooks/exhaustive-deps

  const showToast = useCallback((text, ms = 5000) => {
    setToast(text);
    setTimeout(() => setToast((t) => (t === text ? "" : t)), ms);
  }, []);

  /** Time-to-first-transaction, measured from when this page started loading. */
  const noteFirstTx = useCallback(() => {
    if (firstTxShown.current || !auth?.fresh) return;
    firstTxShown.current = true;
    showToast(`First transaction confirmed ${seconds(performance.now())} after you opened ${APP_NAME}.`, 7000);
  }, [auth?.fresh, showToast]);

  useEffect(() => {
    login.current++;
    poll.current++;
    setBusy("");
    setBalanceError("");
    setToast("");
    setError("");
    setHidden(false);
    expectingFaucet.current = false;
    lastAusd.current = null;
    setGas("idle");
    if (!me) {
      setBal(null);
      setTokens(null);
    }
  }, [me]);

  // Token metadata. Retry until it loads: one RPC hiccup at startup shouldn't leave the app stuck on "…".
  useEffect(() => {
    if (!me) return;
    let stop = false;
    let timer;
    const attempt = () =>
      loadTokens()
        .then((t) => {
          if (stop) return;
          setTokens(t);
          setError("");
        })
        .catch((e) => {
          if (stop) return;
          setError(friendlyError(e));
          timer = setTimeout(attempt, 3000);
        });
    attempt();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [me]);

  // Session expiry: wipe the signing key and send the user back to unlock.
  useEffect(() => {
    if (!auth) return;
    const t = setTimeout(() => {
      auth.session.end();
      setAuth(null);
      setScreen("home");
      setNotice(`Your ${SESSION_MINUTES}-minute session ended, so the signing key was wiped from this tab. Unlock to keep going.`);
    }, Math.max(0, auth.startedAt + SESSION_MS - Date.now()));
    return () => clearTimeout(t);
  }, [auth?.session, auth?.startedAt]); // eslint-disable-line react-hooks/exhaustive-deps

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
      lastAusd.current = b.ausd;
      setBal({ ...b, me });
    } catch (e) {
      if (request === poll.current) setBalanceError(lastAusd.current == null ? friendlyError(e)
        : "Couldn’t refresh your balance. Showing the last successful update.");
    }
  }, [me, tokens, sync, showToast, receiving]);

  useEffect(() => {
    if (!me || !tokens) return;
    let timer;
    let active = true;
    async function update() {
      await refresh();
      if (active) timer = setTimeout(update, 2000);
    }
    update();
    return () => {
      active = false;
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

  function onReady(res, kind) {
    setAuth({ ...res, startedAt: Date.now(), spent: 0n, fresh: kind === "create" });
    setNotice("");
    setScreen(pending ? "send" : "home");
  }

  function lock() {
    auth?.session.end();
    setAuth(null);
    setBal(null);
    setTokens(null);
    setScreen("home");
    setNotice("");
  }

  async function faucet() {
    const owner = login.current;
    setBusy("faucet");
    setError("");
    expectingFaucet.current = true;
    try {
      const hash = await requestTestAusd(wallet);
      if (login.current !== owner) return;
      record({ type: "faucet", amount: null, hash });
      const b = await loadBalances(me, tokens);
      if (login.current !== owner) return;
      poll.current++;
      lastAusd.current = b.ausd;
      setBal({ ...b, me });
      noteFirstTx();
    } catch (e) {
      if (login.current !== owner) return;
      const msg = friendlyError(e);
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
    const res = await signIn();
    if (owner !== login.current || Date.now() >= auth.startedAt + SESSION_MS) {
      res.session.end();
      throw new Error("Your session ended. Unlock to continue.");
    }
    if (res.account.address !== me) {
      res.session.end();
      throw new Error("That passkey opens a different account. Use the one you're signed in with.");
    }
    auth.session.end();
    const next = { ...res, startedAt: Date.now(), spent: 0n, fresh: auth.fresh };
    setAuth(next);
    return next;
  }

  function paymentSettled({ to, via, received, hash, ms }, signingSession) {
    setAuth((cur) => cur?.session === signingSession ? { ...cur, spent: cur.spent + received } : cur);
    record({ type: "out", to, amount: tokenAmount(received, tokens.ausdDecimals), hash, ms, via, exact: true });
    setPending(null);
    noteFirstTx();
    refresh();
  }

  if (!auth) return <Welcome pending={pending} notice={notice} onReady={onReady} />;

  const errorLine = error && (
    <p className="error floating" role="alert" onClick={() => setError("")}>
      {error}
    </p>
  );

  if (screen === "send" && tokens && bal)
    return (
      <PaymentFlow
        auth={auth}
        tokens={tokens}
        bal={bal}
        hidden={hidden}
        prefill={pending}
        onPage={(activity) => { setPending(null); setScreen(activity ? "activity" : "home"); }}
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
        balanceError={balanceError}
        toast={toast}
        busy={busy}
        onSend={() => setScreen("send")}
        onReceive={() => setScreen("receive")}
        onFaucet={faucet}
        onLock={lock}
      />
      {errorLine}
    </>
  );
}
