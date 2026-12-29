import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import test from "node:test";
import { paymentPage } from "./payment-page.mjs";
import { capture, compare, localPage, openBrowser, reference, sizes, waitForLayout } from "./browser.mjs";

const folder = "test-results/phase-7";
test("quote, revert, slow confirmation and decimal error match V3", async (t) => {
  const browser = await openBrowser(t);
  mkdirSync(folder + "/screens", { recursive: true });
  const rows = ["view,htmlChanged,pngChanged,pngOver32,referencePngOver32,alignedHtmlChanged,alignedReferencePngChanged,alignedReferencePngOver32"];
  for (const [device, viewport] of Object.entries(sizes)) {
    for (const colorScheme of ["light", "dark"]) {
      const app = await paymentPage(browser, { viewport, colorScheme });
      const ref = await localPage(browser, { viewport, colorScheme });
      for (const n of [15, 16, 17, 21]) {
        const id = device + "-" + colorScheme + "-" + n;
        await t.test(id, async () => {
          await app.evaluate((n) => window.showPayment(n), n);
          await app.locator('[data-screen="' + n + '"] h1').waitFor();
          await waitForLayout(app);
          const actual = await app.screenshot({ animations: "disabled" });
          const png = readFileSync("design-reference/Screens/" + id + ".png");
          const html = await capture(ref, reference.slice(0, -1) + n + "&theme=" + colorScheme);
          const raw = await compare(app, actual, html);
          const vsPng = await compare(app, actual, png);
          const baseline = await compare(app, html, png);
          let aligned = raw, calibrated = baseline;
          if (n === 16) {
            // A reverted receipt is more specific than a generic network rejection.
            await ref.locator(".uLead p").evaluate((p) => {
              p.textContent = "The payment reverted onchain. No AUSD was sent.";
            });
            await waitForLayout(ref);
            const reverted = await ref.screenshot({ animations: "disabled" });
            aligned = await compare(app, actual, reverted);
            calibrated = await compare(app, reverted, png);
          }
          rows.push([id, raw.changed, vsPng.changed, vsPng.over32, baseline.over32,
            aligned.changed, calibrated.changed, calibrated.over32].join(","));
          writeFileSync(folder + "/screens/" + id + ".png", actual);
          writeFileSync(folder + "/" + id + "-layout-diff.png", Buffer.from(aligned.diff, "base64"));
          assert.equal(aligned.changed, 0);
          assert.equal(vsPng.changed, calibrated.changed);
          assert.equal(vsPng.over32, calibrated.over32);
        });
      }
      await app.close();
      await ref.close();
    }
  }
  writeFileSync(folder + "/comparisons.csv", rows.join("\n") + "\n");
});
