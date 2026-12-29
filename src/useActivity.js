import { useCallback, useEffect, useRef, useState } from "react";
import { mergeActivity, readActivity, receiptUnits, recentTransfers, tokenAmount } from "./activity";
import { publicClient } from "./chain";
import { AGORA } from "./config";

export default function useActivity(me, decimals, viewing) {
  const current = useRef(null);
  const [state, setState] = useState(null);

  useEffect(() => {
    if (!me) {
      setState(null);
      return;
    }
    const key = "landfall.activity." + me.toLowerCase();
    const store = { key, me, items: [] };
    try {
      store.items = readActivity(localStorage.getItem(key));
    } catch {
      store.storageError = "Saved activity is unavailable. Showing this session only.";
    }
    current.current = store;
    setState({ ...store });
    return () => { current.current = null; };
  }, [me]);

  const save = useCallback((store, entries) => {
    store.items = mergeActivity(store.items, entries);
    if (!store.storageError) {
      try {
        localStorage.setItem(store.key, JSON.stringify(store.items));
      } catch {
        store.storageError = "New activity could not be saved on this device.";
      }
    }
    setState({ ...store });
  }, []);

  const recordIncoming = useCallback((entries) => {
    const store = current.current;
    if (store && store.me === me) save(store, entries);
  }, [me, save]);

  const record = useCallback(async (entry) => {
    const store = current.current;
    if (!store || store.me !== me) return;
    const row = { ...entry, id: entry.hash, at: Date.now() };
    save(store, [row]);
    // Settled sends already have their verified amount. Only a faucet
    // request still needs a separate receipt read to learn its payout.
    if (entry.type !== "faucet") return;
    try {
      const receipt = await publicClient.getTransactionReceipt({ hash: entry.hash });
      if (current.current !== store || receipt.status !== "success" || receipt.transactionHash !== entry.hash) return;
      const units = receiptUnits(receipt.logs, AGORA.ausd, entry.to ?? me);
      if (units > 0n) {
        const confirmed = { ...row, amount: tokenAmount(units, decimals), exact: true };
        save(store, [confirmed]);
        return confirmed;
      }
    } catch {
      // Keep the confirmed receipt link even if the optional detail read fails.
    }
  }, [me, decimals, save]);

  const sync = useCallback(async () => {
    const store = current.current;
    if (!store || store.me !== me || decimals == null || store.loading) return;
    store.loading = true;
    store.error = "";
    setState({ ...store });
    try {
      const entries = await recentTransfers(publicClient, AGORA.ausd, me, decimals);
      if (current.current !== store) return;
      store.loading = false;
      if (entries.length) save(store, entries);
      else setState({ ...store });
    } catch {
      if (current.current !== store) return;
      store.loading = false;
      store.error = "Couldn’t check recent transfers on Monad. Showing saved activity only.";
      setState({ ...store });
    }
  }, [me, decimals, save]);

  useEffect(() => {
    if (viewing) sync();
  }, [viewing, sync]);

  return { history: state?.me === me && state ? state : { items: [], loading: true }, record, recordIncoming, sync };
}
