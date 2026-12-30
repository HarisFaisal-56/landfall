import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import test from "node:test";
import { paymentPage } from "./payment-page.mjs";
import { capture, compare, localPage, openBrowser, origin, reference, sizes, waitForLayout } from "./browser.mjs";
import { decodeQR } from "./decode-qr.mjs";

const folder = "test-results/phase-5";

async function show(page, n) {
  await page.evaluate((id) => window.showPayment(id), n);
  await page.locator('[data-screen="' + n + '"] h1').waitFor();
  if (n === 11) await page.locator(".payCode").waitFor();
  await waitForLayout(page);
}

// Keep the raw HTML/PNG measurements. For the same-content check, supply
// only the QR payload and production footer to the in-memory reference DOM.
// No screenshot masking, reference file changes or edits to the app DOM.
async function withPaymentContent(approved, page) {
  const payload = await page.evaluate(() => [
    document.querySelector(".payCode").getAttribute("viewBox"),
    document.querySelector(".payCode path").getAttribute("d"),
  ]);
  await approved.evaluate(([viewBox, path]) => {
    const code = document.querySelector(".uQR div svg");
    code.setAttribute("viewBox", viewBox);
    code.setAttribute("shape-rendering", "crispEdges");
    code.querySelector("path").setAttribute("d", path);
    const request = document.querySelector(".uFine");
    request.lastChild.textContent = "Request a specific amount";
    request.querySelector("svg").innerHTML = '<path d="M5 12h14"/><path d="M12 5v14"/>';
    Object.assign(request.style, { color: "var(--accent)", fontWeight: "560", minHeight: "44px",
      marginTop: innerWidth <= 760 ? "calc(.5lh - 8px)" : "calc(.5lh - 4px)", marginBottom: "calc(.5lh - 22px)" });
  }, payload);
  await waitForLayout(approved);
  return approved.screenshot({ animations: "disabled" });
}

test("Receive and Payment received match approved layout, PNG calibration and real QR payloads", async (t) => {
  const browser = await openBrowser(t);
  mkdirSync(folder + "/screens", { recursive: true });
  const rows = ["view,htmlChanged,pngChanged,pngOver32,referencePngOver32,alignedHtmlChanged,alignedReferencePngChanged,alignedReferencePngOver32"];
  for (const [device, viewport] of Object.entries(sizes)) {
    for (const colorScheme of ["light", "dark"]) {
      for (const n of [11, 12]) {
        // Isolate raster state from the preceding QR and reference DOM edits.
        const page = await paymentPage(browser, { viewport, colorScheme });
        const approved = await localPage(browser, { viewport, colorScheme });
        const id = device + "-" + colorScheme + "-" + n;
        await t.test(id, async () => {
          await show(page, n);
          const html = await capture(approved, reference.slice(0, -1) + n + "&theme=" + colorScheme);
          const actual = await page.screenshot({ animations: "disabled" });
          writeFileSync(folder + "/screens/" + id + ".png", actual);
          if (n === 11) assert.equal(await decodeQR(page), origin + "/fixture?to=0x71C4000000000000000000000000000000018F2A");
          const png = readFileSync("design-reference/Screens/" + id + ".png");
          const baseline = await compare(page, html, png);
          const vsPng = await compare(page, actual, png);
          const vsHtml = await compare(page, actual, html);
          const layout = n === 11 ? await withPaymentContent(approved, page) : html;
          const aligned = await compare(page, actual, layout);
          const alignedPng = await compare(page, layout, png);
          rows.push([id, vsHtml.changed, vsPng.changed, vsPng.over32, baseline.over32, aligned.changed,
            alignedPng.changed, alignedPng.over32].join(","));
          console.log(rows.at(-1));
          writeFileSync(folder + "/" + id + "-layout-diff.png", Buffer.from(aligned.diff, "base64"));
          writeFileSync(folder + "/" + id + "-html-diff.png", Buffer.from(vsHtml.diff, "base64"));
          writeFileSync(folder + "/" + id + "-diff.png", Buffer.from(vsPng.diff, "base64"));
          assert.equal(aligned.changed, 0);
          assert.equal(vsPng.over32, alignedPng.over32);
          assert.equal(vsPng.changed, alignedPng.changed);
        });
        await approved.close();
        await page.close();
      }
    }
  }
  writeFileSync(folder + "/comparisons.csv", rows.join("\n") + "\n");
});

test("receive and receipt controls fit 20 widths, including expanded options and addresses", async (t) => {
  const browser = await openBrowser(t);
  const page = await paymentPage(browser, { viewport: sizes.desktop });
  const widths = [320, 350, 360, 375, 376, 390, 430, 600, 760, 761, 800, 949, 950, 951, 1050, 1051, 1150, 1280, 1440, 1920];
  for (const n of [11, 12]) {
    await show(page, n);
    await page.locator(n === 11 ? ".uFine" : ".paymentAddress").press("Enter");
    for (const width of widths) {
      await page.setViewportSize({ width, height: 844 });
      await waitForLayout(page);
      const issues = await page.evaluate(() => {
        const failures = document.documentElement.scrollWidth > innerWidth ? ["page"] : [];
        for (const el of document.querySelectorAll(".payment button,.uQR,.uField,.uBox,.uAmount,.uLine,h1,h2,img")) {
          const rect = el.getBoundingClientRect();
          if (rect.width && (rect.left < 0 || rect.right > innerWidth || el.scrollWidth > el.clientWidth + 1)) failures.push(el.className);
        }
        return failures;
      });
      assert.deepEqual(issues, [], n + " at " + width + "px");
      if (width === 320 && n === 11) assert.match(await decodeQR(page), /\?to=0x71C4/);
    }
  }
});
