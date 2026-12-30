import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import test from "node:test";
import { openBrowser, sizes, waitForLayout } from "./browser.mjs";
import { paymentPage } from "./payment-page.mjs";

const folder = "test-results/phase-7";
const views = [[320,568], [360,800], [375,667], [390,844], [393,852], [412,915], [430,932],
  [768,1024], [820,1180], [1024,768], [1280,720], [1366,768], [1440,900], [1536,864], [1920,1080],
  [667,375], [844,390], [720,450]];
const screens = [...Array.from({ length: 23 }, (_, n) => n), "security", "switch", "recovery", "signout",
  "expired", "creating", "authenticating", "setupFailed", "unavailable", "failed", "ending"];
const variants = {
  request: [0, { pending: { to: "0x" + "2".repeat(40), amount: "9".repeat(68) + ".123456" } }],
  loading: [3, { bal: null, history: { items: [], loading: true } }],
  unconnected: [3, { bal: null, balanceError: "Couldn’t load your balance. Retrying on Monad Testnet…" }],
  empty: [3, { bal: { ausd: 0n, mon: 0n }, history: { items: [] } }],
  masked: [3, { hidden: true }], exhausted: ["security", { session: { spent: 100000000n, decimals: 6, expiresAt: Date.UTC(2026,11,21,11,12) } }],
  quoteError: [6, { quote: null, quoteError: "Couldn’t get a quote in time. Try again or pay with AUSD." }],
  eligibility: [6, { balance: "0.00", blocker: "Insufficient CTK. You have 0 CTK and need 25.6 CTK. Network fees aren’t covered. Add test MON from Overview. This account isn’t approved for Agora Instant Settlement. Use AUSD instead." }],
  partial: [4, { history: { partial: true, more: true, searching: true, items: [] } }],
  failedHistory: [4, { history: { partial: true, error: "Some activity couldn’t be verified. Showing available records.", items: [] } }],
  permission: [7, { needsApproval: true, swap: true, quote: { cost: "25.60", rate: "1.024", label: "Live rate" } }],
  expiredSwap: [19, { swap: true }],
  restored: [5, { restored: true }],
  authError: [8, { error: "We couldn’t complete authentication. Please try again." }],
  pending: [5, { previous: "0x" + "e".repeat(64) }],
  delayed: [17, { error: "Confirmation unavailable. Check status or open the receipt before sending again." }],
  share: [11, {}], retry: [11, { notice: "Can’t confirm incoming payments yet. Retrying on Monad Testnet…" }],
};

// Only opaque, solid backgrounds. Video, translucent layers, icons, disabled
// controls and offscreen reader-only content need separate manual review.
function inspect({ contrast }) {
  const problems = [];
  const ratios = [];
  const luminance = (rgb) => rgb.match(/\d+/g).reduce((sum, c, i) => {
    const s = Number(c) / 255;
    return sum + [0.2126, 0.7152, 0.0722][i] * (s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4);
  }, 0);
  if (document.documentElement.scrollWidth > innerWidth) problems.push("page");
  if (document.querySelectorAll("h1").length !== 1) problems.push("heading");
  for (const node of document.querySelectorAll("button, a, input, main, .uBox, .uAmount, .uLine, .uJourney, .uQR, .payCode, .recent, li, .allowance, .limitTotal, .sessionHead, .amountDisplay, .uGrid, h1, h2, p, label, .uStatus, .topline")) {
    const rect = node.getBoundingClientRect();
    if (!rect.width || !rect.height) continue;
    const name = node.getAttribute("class") || node.tagName;
    // The mobile copy target extends 5px into the main gutter. Measure the
    // actual target and viewport independently of the visible-overflow main.
    if (rect.left < -0.5 || rect.right > innerWidth + 0.5 ||
      (!node.matches("input,svg,main") && node.scrollWidth > node.clientWidth + 1)) problems.push(name);
    if (node.matches("button,a,input") && !(node.textContent.trim() || node.ariaLabel || node.labels?.length))
      problems.push("unlabelled " + name);
    if (node.matches(".uFine") && rect.height < 44) problems.push("request amount target");
    if (node.matches("button") && !node.matches(".paymentAddress") &&
        (rect.width < 24 || rect.height < 24)) problems.push("target " + name);
    if (node.matches("button")) {
      // Range excludes transparent pseudo-elements expanding touch targets.
      const range = document.createRange();
      range.selectNodeContents(node);
      const bounds = range.getBoundingClientRect();
      if (bounds.height && (bounds.top < rect.top - 1 || bounds.bottom > rect.bottom + 1))
        problems.push("clipped " + name);
      const pseudo = getComputedStyle(node, "::after");
      const extension = Math.max(0, -parseFloat(pseudo.top) || 0) + Math.max(0, -parseFloat(pseudo.bottom) || 0);
      if (rect.height + extension < 24) problems.push("small " + name);
    }
    if (node.matches(".amountDisplay") && node.querySelector("small").offsetHeight >
      parseFloat(getComputedStyle(node.querySelector("small")).fontSize) * 1.5) problems.push("split currency");
  }
  if (contrast) {
    for (const node of document.querySelectorAll(".wallet *")) {
      if (!node.offsetWidth || node.closest(":disabled,.paymentReader") ||
        ![...node.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim())) continue;
      const style = getComputedStyle(node);
      let bg;
      for (let parent = node; parent; parent = parent.parentElement) {
        bg = getComputedStyle(parent).backgroundColor;
        if (bg !== "rgba(0, 0, 0, 0)") break;
      }
      if (!bg.startsWith("rgb(") || !style.color.startsWith("rgb(")) continue;
      const light = luminance(bg), ink = luminance(style.color);
      const ratio = (Math.max(light, ink) + 0.05) / (Math.min(light, ink) + 0.05);
      const size = parseFloat(style.fontSize);
      const threshold = size >= 24 || (size >= 18.67 && Number(style.fontWeight) >= 700) ? 3 : 4.5;
      ratios.push(ratio);
      if (ratio < threshold) problems.push("contrast " + node.className + " " + ratio.toFixed(2));
    }
  }
  return { problems, ratios };
}

test("all V3 states fit both themes, portrait, landscape and 200% equivalent reflow", async (t) => {
  const browser = await openBrowser(t);
  const failures = [];
  const data = [];
  const cases = [...screens, ...Object.keys(variants)];
  mkdirSync(folder + "/extra", { recursive: true });
  for (const colorScheme of ["light", "dark"]) {
    const page = await paymentPage(browser, { viewport: sizes.mobile, colorScheme });
    await page.mouse.move(0, 0);
    for (const [width, height] of views) {
      await page.setViewportSize({ width, height });
      for (const name of cases) {
        const [screen, overrides] = variants[name] ?? [name, {}];
        await page.evaluate(async ([screen, props, name]) => {
          window.showPayment(screen, { ...props, variant: name });
          if (name === "share") {
            document.querySelector(".uFine").click();
            await Promise.resolve();
            if (!document.querySelector("#requestAmount").offsetWidth) throw Error("Share panel did not open");
          }
          document.body.getBoundingClientRect();
          await document.fonts.ready;
        }, [screen, overrides, name]);
        const label = [width, height, colorScheme, name].join("-");
        assert.equal(await page.locator("[data-screen]").getAttribute("data-screen"), String(screen), label);
        const { problems, ratios } = await page.evaluate(inspect, { contrast: width === 390 || width === 1440 });
        if (problems.length) failures.push([label, ...new Set(problems)]);
        data.push({ label, problems, contrastSamples: ratios.length, min: ratios.length ? Math.min(...ratios) : null });
        if ((variants[name] && [390, 1440].includes(width)) ||
          ([320, 820, 844].includes(width) && [0, 3, 6, 7, "share", "security"].includes(name))) {
          await waitForLayout(page);
          await page.screenshot({ path: folder + "/extra/" + label + ".png", fullPage: true, animations: "disabled" });
        }
      }
    }
    await page.close();
  }
  writeFileSync(folder + "/coverage.json", JSON.stringify(data, null, 2));
  assert.deepEqual(failures, []);
});
