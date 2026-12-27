import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import test from "node:test";
import { paymentPage } from "./payment-page.mjs";
import { capture, compare, localPage, openBrowser, reference, sizes, waitForLayout } from "./browser.mjs";

const folder = "test-results/phase-4";
const screens = [5, 6, 7, 8, 9, 10];

async function show(page, n, overrides) {
  await page.evaluate(([id, props]) => window.showPayment(id, props), [n, overrides]);
  await page.locator('[data-screen="' + n + '"] h1').waitFor();
  await waitForLayout(page);
}

test("all six payment screens match the rendered HTML and approved PNG baselines", async (t) => {
  const browser = await openBrowser(t);
  mkdirSync(folder + "/screens", { recursive: true });
  const rows = ["view,htmlChanged,pngChanged,pngOver32,referencePngOver32"];
  for (const [device, viewport] of Object.entries(sizes)) {
    for (const colorScheme of ["light", "dark"]) {
      const page = await paymentPage(browser, { viewport, colorScheme });
      const approved = await localPage(browser, { viewport, colorScheme });
      for (const n of screens) {
        const id = device + "-" + colorScheme + "-" + String(n).padStart(2, "0");
        await t.test(id, async () => {
          await show(page, n);
          const html = await capture(approved, reference.slice(0, -1) + n + "&theme=" + colorScheme);
          const actual = await page.screenshot({ animations: "disabled" });
          const png = readFileSync("design-reference/Screens/" + id + ".png");
          const baseline = await compare(page, html, png);
          const vsPng = await compare(page, actual, png);
          const vsHtml = await compare(page, actual, html);
          rows.push([id, vsHtml.changed, vsPng.changed, vsPng.over32, baseline.over32].join(","));
          console.log(rows.at(-1));
          writeFileSync(folder + "/screens/" + id + ".png", actual);
          writeFileSync(folder + "/" + id + "-html-diff.png", Buffer.from(vsHtml.diff, "base64"));
          writeFileSync(folder + "/" + id + "-diff.png", Buffer.from(vsPng.diff, "base64"));
          assert.equal(vsHtml.changed, 0);
          assert.equal(vsPng.over32, baseline.over32);
          assert.equal(vsPng.changed, baseline.changed);
        });
      }
      await approved.close();
      await page.close();
    }
  }
  writeFileSync(folder + "/comparisons.csv", rows.join("\n") + "\n");
});

test("payment layouts fit 320–1920px, including full addresses and large balances", async (t) => {
  const browser = await openBrowser(t);
  const page = await paymentPage(browser, { viewport: sizes.desktop });
  const widths = [320, 350, 360, 375, 376, 390, 430, 600, 760, 761, 800, 949, 950, 951, 1050, 1051, 1150, 1280, 1440, 1920];
  const failures = [];
  for (const n of screens) {
    await show(page, n, {
      to: "0x" + "b".repeat(40), amount: "12345678.012345", total: "12,345,678.012345",
      balance: "1,234,567,890.123456", session: { spent: 1234567n, decimals: 6, expiresAt: Date.parse("2026-12-21T11:12:00Z") },
    });
    for (const button of await page.locator(".paymentAddress").all()) await button.click();
    for (const width of widths) {
      await page.setViewportSize({ width, height: 844 });
      await waitForLayout(page);
      const issues = await page.evaluate(() => {
        const list = [];
        if (document.documentElement.scrollWidth > innerWidth) list.push("page");
        const nodes = document.querySelectorAll(".payment button,.uBox,.uMoney,.uAmount,.uJourney,.sessionHead,.uStatus,.uLine,.uTitle,h1,h2");
        for (const node of nodes) {
          const rect = node.getBoundingClientRect();
          if (!rect.width) continue;
          if (rect.left < 0 || rect.right > innerWidth || node.scrollWidth > node.clientWidth + 1) list.push(node.className || node.tagName);
        }
        return list;
      });
      if (issues.length) failures.push([n, width, ...issues]);
    }
  }
  assert.deepEqual(failures, []);
});
