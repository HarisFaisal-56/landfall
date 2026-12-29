import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import test from "node:test";
import { paymentPage } from "./payment-page.mjs";
import { capture, compare, localPage, openBrowser, reference, sizes, waitForLayout } from "./browser.mjs";

const folder = "test-results/phase-6";
const approved = [1, 2, 13, 14, 18, 19, 20, 22];
const additional = ["security", "switch", "recovery", "signout", "expired", "creating", "authenticating",
  "setupFailed", "unavailable", "failed", "ending"];
async function show(page, id) {
  await page.evaluate((id) => window.showPayment(id), id);
  await page.locator('[data-screen="' + id + '"] h1').waitFor();
  await waitForLayout(page);
}

test("V3 account screens match the approved layout and PNG calibration", async (t) => {
  const browser = await openBrowser(t);
  mkdirSync(folder + "/screens", { recursive: true });
  const rows = ["view,htmlChanged,pngChanged,pngOver32,referencePngOver32,alignedHtmlChanged,alignedReferencePngChanged,alignedReferencePngOver32"];
  for (const [device, viewport] of Object.entries(sizes)) {
    for (const colorScheme of ["light", "dark"]) {
      const page = await paymentPage(browser, { viewport, colorScheme });
      const ref = await localPage(browser, { viewport, colorScheme });
      for (const n of [...approved, ...additional]) {
        const id = device + "-" + colorScheme + "-" + String(n).padStart(2, "0");
        await show(page, n);
        const actual = await page.screenshot({ animations: "disabled" });
        writeFileSync(folder + "/screens/" + id + ".png", actual);
        if (!approved.includes(n)) continue;
        await t.test(id, async () => {
          const html = await capture(ref, reference.slice(0, -1) + n + "&theme=" + colorScheme);
          const png = readFileSync("design-reference/Screens/" + id + ".png");
          const raw = await compare(page, actual, html);
          const vsPng = await compare(page, actual, png);
          const baseline = await compare(page, html, png);
          let aligned = raw, calibrated = baseline;
          if (n === 2) {
            // The faucet ABI does not guarantee the amount in the demo text.
            await ref.locator(".uAuth p").evaluate((p) => {
              p.textContent = "Get test AUSD to try sending a payment on Monad Testnet. Test funds have no cash value.";
            });
            await waitForLayout(ref);
            const truthful = await ref.screenshot({ animations: "disabled" });
            aligned = await compare(page, actual, truthful);
            calibrated = await compare(page, truthful, png);
          }
          rows.push([id, raw.changed, vsPng.changed, vsPng.over32, baseline.over32, aligned.changed,
            calibrated.changed, calibrated.over32].join(","));
          console.log(rows.at(-1));
          writeFileSync(folder + "/" + id + "-html-diff.png", Buffer.from(aligned.diff, "base64"));
          writeFileSync(folder + "/" + id + "-png-diff.png", Buffer.from(vsPng.diff, "base64"));
          assert.equal(aligned.changed, 0);
          assert.equal(vsPng.changed, calibrated.changed);
          assert.equal(vsPng.over32, calibrated.over32);
        });
      }
      await ref.close();
      await page.close();
    }
  }
  writeFileSync(folder + "/comparisons.csv", rows.join("\n") + "\n");
});

test("access controls fit narrow phones, tablets and desktop screens", async (t) => {
  const browser = await openBrowser(t);
  const page = await paymentPage(browser, { viewport: sizes.desktop });
  const failures = [];
  for (const id of [...approved, ...additional]) {
    await show(page, id);
    for (const width of [320, 375, 390, 430, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: width < 390 ? 568 : 844 });
      await waitForLayout(page);
      const issues = await page.evaluate(() => {
        const bad = document.documentElement.scrollWidth > innerWidth ? ["page"] : [];
        for (const node of document.querySelectorAll("button,.uBox,.uAmount,h1,h2,.limitTotal,.sessionHead,.uLine,p")) {
          const r = node.getBoundingClientRect();
          if (!r.width) continue;
          if (r.left < 0 || r.right > innerWidth || node.scrollWidth > node.clientWidth + 1 ||
              (node.matches("button:not(.paymentAddress)") && (r.width < 40 || r.height < 40))) bad.push(node.className || node.tagName);
        }
        return bad;
      });
      if (issues.length) failures.push([id, width, ...issues]);
    }
  }
  assert.deepEqual(failures, []);
});
