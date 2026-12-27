import { useState } from "react";
import { createRoot } from "react-dom/client";
import Dashboard from "../../src/v3/Dashboard";

const account = (ends) => "0x" + ends.slice(0, 4) + "0".repeat(32) + ends.slice(4);
const items = [
  ["48A1D7B2", "21T10:42", "25.00", "in"],
  ["92BCA612", "21T09:15", "25.00", "out"],
  ["33C00BE9", "20T16:20", "125.00", "out"],
  ["F02AC8ED", "20T13:05", "80.00", "in"],
  ["417DCE30", "18T14:29", "15.00", "out"],
  ["762CB09C", "17T08:10", "350.00", "in"],
].map(([id, date, amount, type], i) => ({
  id, at: Date.parse("2026-12-" + date + ":00Z"), amount, type,
  hash: "0x" + String(i + 1).repeat(64), [type === "in" ? "from" : "to"]: account(id),
}));

function Fixture() {
  const [full, setFull] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [values, setValues] = useState({});
  window.setWalletFixture = setValues;
  return (
    <Dashboard full={full} onPage={setFull} hidden={hidden} toggleAmounts={() => setHidden(!hidden)}
      history={{ items }} me={account("71C48F2A")} bal={{ ausd: 2480500000n, mon: 1n }} decimals={6}
      spent={25000000n} expiresAt={Date.parse("2026-12-21T11:12:00Z")} {...values} />
  );
}

createRoot(document.getElementById("root")).render(<Fixture />);
