import { useLayoutEffect, useRef, useState } from "react";
import { publicClient } from "../chain";
import { AGORA, monadTestnet } from "../config";
import { incomingReader } from "../incoming";
import ReceiveView from "./ReceiveView";

export default function ReceiveFlow({ me, decimals, refresh, record, onPage, onLock }) {
  const [received, setReceived] = useState(null);
  const [notice, setNotice] = useState("");
  // Metadata can finish loading after Receive opens. Keep the original
  // block boundary when it arrives or the balance callback changes.
  const latest = useRef(null);
  useLayoutEffect(() => { latest.current = { decimals, refresh }; }, [decimals, refresh]);

  useLayoutEffect(() => {
    if (received) return;
    let active = true;
    let timer;
    const poll = incomingReader(publicClient, {
      me, chainId: monadTestnet.id, token: AGORA.ausd, faucet: AGORA.ausdFaucet,
    }, () => active);
    async function check() {
      try {
        const entries = await poll(latest.current.decimals);
        if (!active) return;
        setNotice("");
        if (entries.length) {
          record(entries);
          setReceived(entries[0]);
          latest.current.refresh();
          return;
        }
      } catch {
        if (!active) return;
        setNotice("Can’t confirm incoming payments yet. Retrying on Monad Testnet…");
      }
      timer = setTimeout(check, 2000);
    }
    check();
    return () => { active = false; clearTimeout(timer); };
  }, [me, record, received]);

  return <ReceiveView me={me} received={received} onPage={onPage} onLock={onLock}
    notice={notice || (decimals == null ? "Loading AUSD details…" : "")} />;
}
