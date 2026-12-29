import { createRoot } from "react-dom/client";
import AccessPanel from "../../src/v3/AccessPanel";
import Security from "../../src/v3/Security";
import PaymentView from "../../src/v3/PaymentView";
import ReceiveView from "../../src/v3/ReceiveView";

// Only the isolated visual harness supplies the reference's example values.
const root = createRoot(document.getElementById("root"));
const screens = { 5: "entry", 6: "entry", 7: "review", 8: "confirm", 9: "sending", 10: "settled", 19: "expired", 20: "funded" };
window.showPayment = (n, overrides = {}) => {
  if (n === 11 || n === 12) {
    const received = n === 12 ? {
      from: "0x48A10000000000000000000000000000001aD7B2", amount: "25.00", hash: "0x" + "a".repeat(64),
    } : null;
    root.render(<div data-screen={n}>
      <ReceiveView key={n} me="0x71C4000000000000000000000000000000018F2A" received={received} {...overrides} />
    </div>);
    return;
  }
  const panel = { 1: "created", 2: "start", 13: "locked", 14: "opening", 18: "cancelled", 22: "offline" }[n];
  if (panel || typeof n === "string") {
    const me = "0x71C4000000000000000000000000000000018F2A";
    const session = { spent: 25000000n, decimals: 6, expiresAt: Date.parse("2026-12-21T11:12:00Z") };
    root.render(<div data-screen={n}>
      {n === "security" ? <Security me={me} session={session} onLock={() => {}} {...overrides} />
        : <AccessPanel key={n} page={panel || n} me={me} balance="0.00" {...overrides} />}
    </div>);
    return;
  }
  const swap = n === 6;
  const model = {
    step: screens[n], me: "0x71C4" + "0".repeat(32) + "8F2A", to: "0x48A1…D7B2",
    amount: n === 8 ? "125.00" : "25.00", total: n === 20 ? "10.00" : n === 8 ? "125.00" : "25.00",
    symbol: "CTK", swap, balance: swap ? "600.00" : "2,480.50", validAmount: true,
    quote: swap ? { cost: "25.60", label: "Sample rate", rate: "1.024" } : undefined,
    session: { spent: 25000000n, decimals: 6, expiresAt: Date.parse("2026-12-21T11:12:00Z") },
    over: n === 8, remaining: "75", limit: "100", elapsed: "1.5",
    hash: n >= 9 ? "0x" + "a".repeat(64) : undefined,
    ...overrides,
  };
  root.render(<div data-screen={n}><PaymentView key={n} model={model} actions={{}} /></div>);
};
window.showPayment(5);
