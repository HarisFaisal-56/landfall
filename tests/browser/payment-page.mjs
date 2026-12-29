import { resolve } from "node:path";
import { readFileSync } from "node:fs";
import { build } from "vite";
import { localPage, origin } from "./browser.mjs";

// Both fixtures compile in memory and use the production stylesheet. Only the
// integration fixture replaces the wallet and RPC boundary for submission tests.
const cache = new Map();
export async function paymentPage(browser, options, integration = false) {
  if (!cache.has(integration)) {
    const result = await build({
      resolve: { alias: integration ? [{ find: /^\.\.?\/(chain|passkey)$/, replacement: resolve("tests/browser/payment-mocks.mjs").replaceAll("\\", "/") }] : [] },
      configFile: false, envFile: false, logLevel: "error",
      define: { "process.env.NODE_ENV": '"production"' },
      build: {
        write: false,
        rolldownOptions: { output: { codeSplitting: false } },
        lib: { entry: integration ? "tests/browser/payment-app.jsx" : "tests/browser/payment-fixture.jsx", formats: ["es"] },
      },
    });
    cache.set(integration, [result].flat().flatMap((bundle) => bundle.output).find((output) => output.isEntry).code);
  }
  const page = await localPage(browser, options);
  const css = readFileSync("dist/index.html", "utf8").match(/<link [^>]*href="[^"]+\.css"[^>]*>/)[0];
  if (!integration) await page.clock.setFixedTime(new Date("2026-12-21T11:00:00Z"));
  await page.route((url) => url.origin === origin && url.pathname === "/fixture", (route) => route.fulfill({
    contentType: "text/html", body: '<!doctype html><meta charset="utf-8">' + css +
      '<div id="root"></div><script type="module" src="/fixture.js"></script>',
  }));
  await page.route(origin + "/fixture.js", (route) => route.fulfill({ contentType: "text/javascript", body: cache.get(integration) }));
  await page.goto(origin + "/fixture");
  await page.locator(integration ? ".v3-landing" : ".wallet").waitFor();
  return page;
}
