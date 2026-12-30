import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import drip from "../api/drip.js";
import { cleanAmount, FAUCET_BUSY, friendlyError, money, parseAmount, parseRecipient, payLink } from "../src/format.js";

const to = "0x" + "1".repeat(40);

test("approved V3 files are unchanged, including all 92 screenshots", () => {
  const hashes = readFileSync("tests/reference.sha256", "utf8").trim().split(/\r?\n/);
  assert.equal(hashes.length, 98);
  for (const line of hashes) {
    const [expected, file] = line.split("  ");
    assert.equal(createHash("sha256").update(readFileSync("design-reference/" + file)).digest("hex"), expected, file);
  }
});

test("the original two clips, posters and embedded V3 font files remain intact", () => {
  const assets = "src/v3/assets/";
  for (const device of ["desktop", "mobile"]) {
    for (const file of [`hero-${device}.mp4`, `poster-${device}.jpg`]) {
      assert.ok(readFileSync(assets + file).equals(readFileSync("design-reference/" + file)), file);
    }
  }
  const html = readFileSync("design-reference/Landfall-V3-Unified.html", "utf8");
  const embedded = [...html.matchAll(/data:font\/\w+;base64,([a-zA-Z0-9+/=]+)/g)];
  const fonts = ["inter-regular.ttf", "inter-bold.ttf", "ledger-inter.woff2"];
  assert.equal(embedded.length, fonts.length);
  fonts.forEach((file, index) => {
    assert.ok(readFileSync(assets + file).equals(Buffer.from(embedded[index][1], "base64")), file);
  });
});

test("amounts use integer token units and displayed quotes round down", () => {
  assert.equal(parseAmount("25.000001", 6), 25000001n);
  assert.equal(parseAmount("0.01", 18), 10n ** 16n);
  for (const input of ["", ".", "-1", "0", "1.2.3"]) assert.equal(parseAmount(input, 6), null);
  assert.equal(money(9995000n, 6), "9.99");
  assert.equal(money(2480500000n, 6), "2,480.50");
});

// Characterize the existing behavior separately from V3's pending validation change.
test("known issue for screen 21: decimal commas are stripped before validation", () => {
  assert.equal(cleanAmount("12,50"), "1250");
  assert.equal(parseRecipient(`https://example.invalid/?to=${to}&amount=12,50`).amount, "1250");
});

test("pay links round trip on the active origin with an optional amount", (t) => {
  globalThis.window = { location: new URL("https://example.invalid/app?discard=1") };
  t.after(() => delete globalThis.window);
  for (const amount of ["", "12.50"]) {
    const link = payLink(to, amount);
    assert.equal(link, `https://example.invalid/app?to=${to}` + (amount ? "&amount=12.50" : ""));
    assert.deepEqual(parseRecipient(link), { to, amount });
  }
  assert.deepEqual(parseRecipient(to), { to, amount: "" });
  assert.equal(parseRecipient("https://example.invalid/?to=0x123"), null);
});

test("recognizes nested faucet errors and distinguishes approval and network errors", () => {
  assert.equal(friendlyError({ walk: () => ({ data: { errorName: "MaxFrequencyExceeded" } }) }), FAUCET_BUSY);
  assert.match(friendlyError({ walk: () => ({ data: { errorName: "AddressIsNotRole" } }) }), /approve/);
  assert.doesNotMatch(friendlyError(new Error("Network error hasRole APPROVED_SWAPPER")), /approve/);
  assert.match(friendlyError(new Error("Failed to fetch")), /connection/);
});

test("gas sponsorship rejects GET and unconfigured POST before any RPC", async () => {
  delete process.env.FUNDER_PRIVATE_KEY;
  const res = { status(n) { this.code = n; return this; }, json() {} };
  for (const [method, code] of [["GET", 405], ["POST", 503]]) {
    await drip({ method, body: { address: to } }, res);
    assert.equal(res.code, code);
  }
});
