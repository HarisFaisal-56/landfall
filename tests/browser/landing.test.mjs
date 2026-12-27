import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import test from "node:test";
import { capture, compare, localPage, openBrowser, origin, reference, sizes } from "./browser.mjs";

test("the landing matches the V3 HTML and its calibrated PNG baseline", async (t) => {
  const browser = await openBrowser(t);
  mkdirSync("test-results", { recursive: true });
  for (const [device, viewport] of Object.entries(sizes)) {
    for (const colorScheme of ["light", "dark"]) {
      await t.test(device + " " + colorScheme, async () => {
        const id = `${device}-${colorScheme}-00`;
        const page = await localPage(browser, { viewport, colorScheme });
        const golden = readFileSync(`design-reference/Screens/${id}.png`);
        const html = await capture(page, reference + "&theme=" + colorScheme);
        const baseline = await compare(page, html, golden);
        console.log(id, "reference vs PNG, channel delta > 32:", baseline.over32);
        const videos = [];
        page.on("request", (request) => {
          if (request.url().endsWith(".mp4")) videos.push(request.url());
        });
        const app = await capture(page, origin);
        const vsPng = await compare(page, app, golden);
        const vsHtml = await compare(page, app, html);
        console.log(id, "app vs PNG, delta > 32:", vsPng.over32, "different pixels vs HTML:", vsHtml.changed);
        writeFileSync(`test-results/${id}.png`, app);
        writeFileSync(`test-results/${id}-diff.png`, Buffer.from(vsPng.diff, "base64"));
        writeFileSync(`test-results/${id}-html-diff.png`, Buffer.from(vsHtml.diff, "base64"));
        assert.equal(vsHtml.changed, 0);
        assert.equal(vsPng.over32, baseline.over32);
        assert.deepEqual(videos, []);
        assert.equal(await page.locator(".v3").getAttribute("data-theme"), colorScheme);
        assert.equal(await page.getByRole("button", { name: "Create account" }).count(), 1);
        assert.equal(await page.getByRole("button", { name: "I already have an account" }).count(), 1);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        await page.close();
      });
    }
  }
});
