import assert from "node:assert/strict";
import { join } from "node:path";
import { chromium } from "playwright-core";

export const origin = "http://localhost";
export const reference = origin + "/reference/Landfall-V3-Unified.html?export&screen=0";
export const sizes = { desktop: { width: 1440, height: 900 }, mobile: { width: 390, height: 844 } };

export async function openBrowser(t) {
  const browser = await chromium.launch({ channel: "chrome", chromiumSandbox: true });
  const errors = [];
  browser.on("context", (context) => context.on("weberror", (error) => errors.push(error.error().name)));
  t.after(async () => {
    await browser.close();
    assert.deepEqual(errors, []);
  });
  return browser;
}

// No listening server, production credentials, or outbound browser connections.
export async function localPage(browser, options = {}) {
  const page = await browser.newPage({
    reducedMotion: "reduce", deviceScaleFactor: 1, locale: "en-US", timezoneId: "UTC",
    serviceWorkers: "block", ...options,
  });
  page.setDefaultTimeout(8000);
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin || route.request().method() !== "GET") return route.abort();
    const path = url.pathname;
    if (/^\/reference\/(Landfall-V3-Unified\.html|(hero|poster)-(mobile|desktop)\.(jpg|mp4))$/.test(path)) {
      return route.fulfill({ path: join("design-reference", path.slice("/reference/".length)) });
    }
    if (path === "/" || /^\/(assets\/)?[\w.-]+$/.test(path)) {
      return route.fulfill({ path: join("dist", path === "/" ? "index.html" : path) });
    }
    return route.abort();
  });
  return page;
}

export async function waitForLayout(page) {
  await page.evaluate(async () => {
    await Promise.all([...document.images].map((image) => image.decode()));
    await document.fonts.ready;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
}

export async function capture(page, url) {
  await page.goto(url);
  await page.getByRole("heading", { level: 1 }).waitFor();
  await waitForLayout(page);
  return page.screenshot({ animations: "disabled" });
}

// Keep the pixel metric identical to the pre-implementation browser calibration.
export async function compare(page, actual, expected) {
  return page.evaluate(async ([a, b]) => {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const pixels = async (data) => {
      const image = new Image();
      image.src = "data:image/png;base64," + data;
      await image.decode();
      if (image.width !== innerWidth || image.height !== innerHeight) throw Error("Wrong screenshot dimensions");
      canvas.width = image.width;
      canvas.height = image.height;
      ctx.drawImage(image, 0, 0);
      return ctx.getImageData(0, 0, innerWidth, innerHeight);
    };
    const first = await pixels(a);
    const second = await pixels(b);
    const diff = ctx.createImageData(innerWidth, innerHeight);
    let changed = 0, over32 = 0;
    for (let i = 0; i < first.data.length; i += 4) {
      let max = 0;
      for (let j = i; j < i + 3; j++) {
        diff.data[j] = Math.abs(first.data[j] - second.data[j]);
        max = Math.max(max, diff.data[j]);
      }
      diff.data[i + 3] = 255;
      if (max > 0) changed++;
      if (max > 32) over32++;
    }
    ctx.putImageData(diff, 0, 0);
    return { changed, over32, diff: canvas.toDataURL().split(",")[1] };
  }, [actual.toString("base64"), expected.toString("base64")]);
}
