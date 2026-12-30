import { passkeysSupported, savedCredential } from "../passkey";
import { shortAddr } from "../format";
import { ArrowUpRight, Brand, Button, Fingerprint, V3Surface } from "./primitives";
import BoatMedia from "./BoatMedia";
import "./landing.css";

export default function Welcome({ pending, notice, go }) {
  const hasSaved = !!savedCredential();
  const supported = passkeysSupported();

  const primary = hasSaved ? "signin" : "create";
  const secondary = hasSaved ? "create" : "signin";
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
              {window.isSecureContext ? "Passkeys aren’t available on this device or browser." : "Open Landfall on a secure HTTPS connection to use passkeys."}
              {" "}You need your original passkey to reopen an account.
            </p>
          )}
          <div className="actions">
            <Button variant="lime" disabled={!supported} onClick={() => go(primary)}>
              {hasSaved && <Fingerprint />}
              {hasSaved ? "Unlock with passkey" : "Create account"}
              {!hasSaved && <ArrowUpRight />}
            </Button>
            <Button variant="outline" disabled={!supported} onClick={() => go(secondary)}>
              {!hasSaved && <Fingerprint />}
              {hasSaved ? "Create a new account instead" : "I already have an account"}
            </Button>
          </div>
        </section>
      </main>
    </V3Surface>
  );
}
