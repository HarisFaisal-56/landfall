import { useLayoutEffect, useRef, useState } from "react";
import { createAccount, signIn, passkeyError } from "../passkey";
import Welcome from "./Welcome";
import AccessPanel from "./AccessPanel";
import PaymentView from "./PaymentView";
import { restartPayment } from "../paymentDraft";

// One user gesture starts one native ceremony. Mera can request a second
// assertion during creation. Invalidate late responses on timeout or exit.
export default function AccessGate({ initial, pending, expected, draft, notice, onReady, onBack, discard }) {
  const [page, setPage] = useState(initial);
  const [error, setError] = useState(initial === "locked" ? notice : "");
  const request = useRef(null);
  const resume = useRef({ expected, draft });
  const retry = useRef("signin");
  const switching = initial === "switch" || initial === "recovery";

  useLayoutEffect(() => {
    if (!draft) return;
    const id = setTimeout(() => {
      resume.current.draft = null;
      discard();
      setError(restartPayment);
    }, Math.max(0, draft.expiresAt - Date.now()));
    return () => clearTimeout(id);
  }, [draft, discard]);

  function invalidate() {
    const job = request.current;
    request.current = null;
    if (job) {
      clearTimeout(job.timer);
      job.controller.abort();
    }
  }
  useLayoutEffect(() => {
    function leave() {
      if (request.current) {
        invalidate();
        setPage(initial);
      }
    }
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      invalidate();
    };
  }, [initial]);

  function back() {
    invalidate();
    if (switching) return onBack();
    if (draft) discard();
    resume.current = {};
    setPage("landing");
    setError("");
  }

  async function start(kind) {
    if (request.current) return;
    const creating = kind === "create";
    const job = { controller: new AbortController() };
    request.current = job;
    retry.current = kind;
    setError("");
    setPage(creating ? "creating" : "authenticating");
    job.timer = setTimeout(() => {
      invalidate();
      setPage(creating ? "setupFailed" : "unavailable");
      setError(passkeyError({ name: "TimeoutError" }));
    }, creating ? 125000 : 65000);

    try {
      const options = { discover: kind === "choose", expected: resume.current.expected,
        signal: job.controller.signal };
      const result = await (creating ? createAccount(options) : signIn(options));
      if (request.current !== job) {
        result.session.end();
        return;
      }
      if (options.expected && options.expected !== result.account.address) {
        result.session.end();
        throw Object.assign(new Error(), { code: "ACCOUNT_MISMATCH" });
      }
      onReady(result, kind, resume.current.draft);
    } catch (e) {
      if (request.current !== job) return;
      const reason = e?.cause?.name || e?.name;
      if (reason !== "AbortError" || creating || switching) setError(passkeyError(e));
      if (creating || e?.code === "INITIALIZATION_FAILED") setPage("setupFailed");
      else if (reason === "AbortError" && !switching) setPage("cancelled");
      else if (reason === "NotFoundError" || ["PRF_UNAVAILABLE", "INPUT_INVALID"].includes(e?.code)) setPage("unavailable");
      else {
        setPage("failed");
        if (e?.code === "ACCOUNT_MISMATCH") {
          setError(switching ? "This passkey opens a different account. Use Switch or add account to open it."
            : "This passkey opens a different account. Go home to switch accounts.");
        }
      }
    } finally {
      if (request.current === job) {
        clearTimeout(job.timer);
        request.current = null;
      }
    }
  }

  if (page === "landing") return <Welcome go={start} pending={pending} notice={notice} />;
  if (page === "expired" && draft && !draft.hidden) {
    const home = () => { resume.current.draft = null; discard(); setPage("locked"); };
    const model = { step: "expired", me: draft.owner, to: draft.to, total: draft.amount, swap: draft.swap };
    return <PaymentView model={model} actions={{ home, back: home, navigate: home, lock: home, submit: () => start("signin") }} />;
  }
  const choose = ["unavailable", "setupFailed", "switch", "recovery"].includes(page);
  return <AccessPanel page={page} problem={error} alternate={() => start(page === "switch" ? "create" : "choose")}
    primary={() => start(choose ? "choose" : retry.current)}
    backLabel={switching && !request.current ? "Back to security" : undefined}
    secondary={back} />;
}
