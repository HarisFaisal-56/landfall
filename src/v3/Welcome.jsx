import { useState } from "react";
import { createAccount, forgetCredential, passkeyError, passkeysSupported, savedCredential, signIn } from "../passkey";
import { shortAddr } from "../format";
import { ArrowUpRight, Brand, Button, Fingerprint, V3Surface } from "./primitives";
import BoatMedia from "./BoatMedia";
import "./landing.css";

export default function Welcome({ pending, notice, onReady }) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const hasSaved = !!savedCredential();
  const supported = passkeysSupported();

  async function go(kind) {
    setBusy(kind);
    setError("");
    try {
      const res = kind === "create" ? await createAccount() : await signIn();
      onReady(res, kind);
    } catch (e) {
      setError(passkeyError(e));
    } finally {
      setBusy("");
    }
  }

  const primary = hasSaved ? "signin" : "create";
  const secondary = hasSaved ? "create" : "signin";
  const disabled = !!busy || !supported;
  const waiting = "Waiting for your passkey…";

  return (
    <V3Surface>
      <main className="v3-landing">
        <BoatMedia />
        <Brand />
        <section className="intro" aria-labelledby="headline">
          <h1 id="headline">
            Send dollars <br className="desktop-break" />home <br className="mobile-break" />
            with your <br className="desktop-break" />fingerprint<span>.</span>
          </h1>
          <p className="subtitle">Send and receive AUSD on Monad Testnet.</p>
          {notice && <p className="message" role="status">{notice}</p>}
          {pending && (
            <p className="message">
              Someone asked you to pay {pending.amount ? `$${pending.amount}` : ""} to {shortAddr(pending.to)}. Sign in
              to continue.
            </p>
          )}
          {!supported && (
            <p className="message" role="alert">
              Passkeys need a secure page. Open this over https (or localhost on this computer).
            </p>
          )}
          {error && <p className="message" role="alert">{error}</p>}
          <div className="actions" aria-busy={!!busy}>
            <Button variant="lime" disabled={disabled} onClick={() => go(primary)}>
              {hasSaved && <Fingerprint />}
              {busy === primary ? waiting : hasSaved ? "Unlock with passkey" : "Create account"}
              {!hasSaved && <ArrowUpRight />}
            </Button>
            <Button
              variant="outline"
              disabled={disabled}
              onClick={() => {
                if (hasSaved) forgetCredential();
                go(secondary);
              }}
            >
              {!hasSaved && <Fingerprint />}
              {busy === secondary ? waiting : hasSaved ? "Create a new account instead" : "I already have an account"}
            </Button>
          </div>
        </section>
      </main>
    </V3Surface>
  );
}
