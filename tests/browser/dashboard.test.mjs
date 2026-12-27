import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import test from "node:test";
import { build } from "vite";
import { capture, compare, localPage, openBrowser, origin, reference, sizes, waitForLayout } from "./browser.mjs";

// Compile only the component fixture in memory. Use the shipped stylesheet and
// assets. The actual signed-in app is exercised separately with virtual WebAuthn.
let fixture;
async function walletPage(browser, options) {
  if (!fixture) {
    const result = await build({
      configFile: false, envFile: false, logLevel: "error",
      define: { "process.env.NODE_ENV": '"production"' },
      build: { write: false, lib: { entry: "tests/browser/wallet-fixture.jsx", formats: ["es"] } },
    });
    fixture = [result].flat().flatMap((bundle) => bundle.output).find((output) => output.isEntry).code;
  }
  const page = await localPage(browser, options);
  const css = readFileSync("dist/index.html", "utf8").match(/<link [^>]*href="[^"]+\.css"[^>]*>/)[0];
  await page.clock.setFixedTime(new Date("2026-12-21T11:00:00Z"));
  await page.route(origin + "/fixture", (route) => route.fulfill({
    contentType: "text/html", body: '<!doctype html><meta charset="utf-8">' + css +
      '<div id="root"></div><script type="module" src="/fixture.js"></script>',
  }));
  await page.route(origin + "/fixture.js", (route) => route.fulfill({ contentType: "text/javascript", body: fixture }));
  await page.goto(origin + "/fixture");
  await page.locator(".wallet").waitFor();
  return page;
}

test("V3 dashboard and activity match the approved HTML and calibrated PNGs", async (t) => {
  const browser = await openBrowser(t);
  mkdirSync("test-results", { recursive: true });
  for (const [device, viewport] of Object.entries(sizes)) {
    for (const colorScheme of ["light", "dark"]) {
      const page = await walletPage(browser, { viewport, colorScheme });
      const approved = await localPage(browser, { viewport, colorScheme });
      for (const screen of [3, 4]) {
        const id = device + "-" + colorScheme + "-0" + screen;
        await t.test(id, async () => {
          if (screen === 4) {
            await page.getByRole("button", { name: "View all" }).click();
            await page.mouse.move(0, 0);
          }
          const html = await capture(approved, reference.slice(0, -1) + screen + "&theme=" + colorScheme);
          await waitForLayout(page);
          const actual = await page.screenshot({ animations: "disabled" });
          const golden = readFileSync("design-reference/Screens/" + id + ".png");
          const baseline = await compare(page, html, golden);
          const vsPng = await compare(page, actual, golden);
          const vsHtml = await compare(page, actual, html);
          console.log(id, "PNG >32 (HTML / app)", baseline.over32, vsPng.over32, "HTML changed", vsHtml.changed);
          writeFileSync("test-results/" + id + ".png", actual);
          writeFileSync("test-results/" + id + "-html-diff.png", Buffer.from(vsHtml.diff, "base64"));
          writeFileSync("test-results/" + id + "-diff.png", Buffer.from(vsPng.diff, "base64"));
          assert.equal(vsHtml.changed, 0);
          assert.equal(vsPng.over32, baseline.over32);
        });
      }
      await approved.close();
      await page.close();
    }
  }
});

test("wallet controls, privacy, filters, empty and error states work across viewport sizes", async (t) => {
  const browser = await openBrowser(t);
  const page = await walletPage(browser, { viewport: sizes.desktop, colorScheme: "light" });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const count = () => page.locator(".recent li").count();
  const assertFits = async (width) => {
    await page.setViewportSize({ width, height: 844 });
    await waitForLayout(page);
    const issues = await page.evaluate(() => {
      const errors = [];
      if (document.documentElement.scrollWidth > innerWidth) errors.push("document");
      for (const el of document.querySelectorAll(".wallet button,.wallet h1,.wallet h2,.net,.amountDisplay,.topline,.allowance,.recent li,.stampTime,.counterparty")) {
        const box = el.getBoundingClientRect();
        if (!box.width) continue;
        if (box.left < 0 || box.right > innerWidth || el.scrollWidth > el.clientWidth + 1) errors.push(el.className || el.textContent);
      }
      const copy = document.querySelector(".accountCopy")?.getBoundingClientRect();
      const eye = document.querySelector(".privacy")?.getBoundingClientRect();
      if (copy && copy.top < eye.bottom && copy.left < eye.right) errors.push("overlapping address and privacy");
      return errors;
    });
    assert.deepEqual(issues, [], "overflow at " + width + " " + issues);
  };
  const widths = [320, 350, 360, 375, 376, 390, 430, 600, 760, 761, 800, 949, 950, 951, 1050, 1150, 1151, 1280, 1440, 1920];
  assert.equal(await count(), 4);
  assert.equal(await page.getByRole("meter").getAttribute("aria-valuenow"), "75");
  assert.equal(await page.locator(".ticks .used").count(), 36);
  for (const width of widths) await assertFits(width);
  await button("Switch theme").click();
  assert.equal(await page.locator(".v3").getAttribute("data-theme"), "dark");
  await button("Hide amounts").press("Space");
  assert.equal(await page.getByRole("meter").count(), 0);
  assert.equal(await page.locator(".ticks .used").count(), 0);
  assert.doesNotMatch(await page.locator("main").innerText(), /2,480|25\.00|\$75/);
  await button("View all").click();
  assert.equal(await count(), 6);
  assert.doesNotMatch(await page.locator("main").innerText(), /25\.00|350\.00/);
  for (const filter of ["Received", "Sent", "All"]) {
    await button(filter).click();
    assert.equal(await button(filter).getAttribute("aria-pressed"), "true");
    assert.equal(await count(), filter === "All" ? 6 : 3);
    if (filter !== "All") assert.deepEqual(await page.locator(".kind").allInnerTexts(), Array(3).fill(filter));
  }
  await button("Back to Overview").click();
  await button("Show amounts").click();
  await button("View all").click();
  for (const width of widths) await assertFits(width);
  await button("Back to Overview").click();
  await page.evaluate(() => window.setWalletFixture({
    bal: { ausd: 2n ** 256n - 1n, mon: 1n }, spent: 99999999n,
    history: { items: [{ id: "old", type: "in", amount: "123,456,789,000.000001" }] },
  }));
  await page.getByText("$0.000001", { exact: true }).waitFor();
  assert.equal(await page.getByRole("meter").getAttribute("aria-valuenow"), "0.000001");
  for (const width of [320, 390, 761, 1024, 1440]) await assertFits(width);
  await page.evaluate(() => window.setWalletFixture({ bal: null, decimals: null, history: { items: [], loading: true } }));
  await page.getByText("Checking activity…").waitFor();
  assert.ok(await button("Send").isDisabled());
  assert.equal(await page.getByRole("meter").count(), 0);
  await page.evaluate(() => window.setWalletFixture({ bal: { ausd: 0n, mon: 0n }, history: { items: [] } }));
  await page.getByText("No payments yet").waitFor();
  assert.ok(await button("Get test AUSD").isDisabled());
  await page.evaluate(() => window.setWalletFixture({ history: { items: [], error: "History unavailable" } }));
  await button("Retry").waitFor();
  assert.equal(await page.locator(".recent li").count(), 0);
});
