import { useCallback, useEffect, useRef, useState } from "react";
import { mergeActivity, readActivity, receiptUnits, tokenAmount } from "./activity";
import { publicClient } from "./chain";
import { AGORA, monadTestnet } from "./config";
import { historyKey, historyReader } from "./history";
import { paymentNotice, setPaymentNotice } from "./paymentNotice";

function openHistory(me) {
  const config = { me, chainId: monadTestnet.id, token: AGORA.ausd, faucet: AGORA.ausdFaucet, pair: AGORA.pair };
  const key = historyKey(config);
  const store = { key, me, config, items: [], partial: true, notice: paymentNotice(me) };
  try {
    const saved = localStorage.getItem(key);
    // Only the original Testnet deployment may import the old address-only cache.
    const legacy = !saved && !import.meta.env.VITE_AUSD_ADDRESS && monadTestnet.id === 10143
      ? localStorage.getItem("landfall.activity." + me.toLowerCase()) : null;
    store.items = readActivity(saved ?? legacy);
    const height = saved && localStorage.getItem(key + ".height");
    if (height && /^\d{1,16}$/.test(height)) store.checkpoint = BigInt(height);
  } catch {
    store.storageError = "Saved activity is unavailable. Showing this session only.";
  }
  return store;
}

export default function useActivity(me, decimals, viewing) {
  const current = useRef(null);
  const [state, setState] = useState(null);

  useEffect(() => {
    const store = openHistory(me);
    current.current = store;
    setState({ ...store });
    return () => { current.current = null; };
  }, [me]);

  const save = useCallback((store, entries) => {
    if (current.current !== store) return;
    store.items = mergeActivity(store.items, entries);
    if (!store.storageError) {
      try {
        localStorage.setItem(store.key, JSON.stringify(store.items));
        if (store.checkpoint != null) localStorage.setItem(store.key + ".height", String(store.checkpoint));
      } catch {
        store.storageError = "New activity could not be saved on this device.";
      }
    }
    setState({ ...store });
  }, []);

  const recordIncoming = useCallback((entries) => {
    const store = current.current;
    if (store?.me === me) save(store, entries);
  }, [me, save]);

  const record = useCallback(async (entry) => {
    const store = current.current;
    if (store?.me !== me) return;
    const row = { ...entry, id: entry.hash, at: Date.now() };
    store.notice = paymentNotice(me);
    save(store, [row]);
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
      // Keep the successful faucet receipt link without guessing a payout.
    }
  }, [me, decimals, save]);

  const sync = useCallback(async (older = false) => {
    const store = current.current;
    if (store?.me !== me || decimals == null) return;
    if (store.loading) {
      if (!older) store.refreshRequested = true;
      return;
    }
    const active = () => current.current === store;
    store.reader ??= historyReader(publicClient, { ...store.config, decimals }, active, store.checkpoint);
    store.loading = true;
    store.error = "";
    store.notice = paymentNotice(me);
    setState({ ...store });
    function publish({ entries, incomplete, capped }, from, to) {
      if (!active()) return;
      if (!incomplete && !capped) {
        // Only a fully checked window may replace older indexed results.
        store.items = store.items.filter((row) => !row.blockNumber ||
          BigInt(row.blockNumber) < from || BigInt(row.blockNumber) > to);
      }
      if (store.notice && store.notice === paymentNotice(me) && entries.some((row) =>
        row.type === "out" && row.hash.toLowerCase() === store.notice.toLowerCase())) {
        setPaymentNotice(me, null);
        store.notice = null;
      }
      if (entries.length) save(store, entries);
    }
    try {
      const result = await store.reader(publish, older);
      if (!active()) return;
      Object.assign(store, result);
    } catch {
      if (!active()) return;
      store.error = "Some activity couldn’t be verified. Showing available records.";
    } finally {
      if (active()) {
        store.loading = false;
        save(store, []);
        if (store.refreshRequested) {
          store.refreshRequested = false;
          if (!store.error) sync();
        }
      }
    }
  }, [me, decimals, save]);

  useEffect(() => { sync(); }, [sync]);
  useEffect(() => { if (viewing) sync(); }, [viewing, sync]);

  return { history: state?.me === me ? state : { items: [], loading: true }, record, recordIncoming, sync };
}
