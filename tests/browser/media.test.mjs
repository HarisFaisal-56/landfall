import assert from "node:assert/strict";
import test from "node:test";
import { localPage, openBrowser, origin, reference, sizes, waitForLayout } from "./browser.mjs";

test("playing video preserves the approved landing geometry at the target viewports", async (t) => {
  const browser = await openBrowser(t);
  const page = await localPage(browser, { reducedMotion: "no-preference" });
  const approved = await localPage(browser);
  await approved.goto(reference);
  await page.goto(origin);
  const geometry = async (tab) => {
    await waitForLayout(tab);
    return tab.evaluate(() => {
      const elements = document.querySelectorAll(".logo, .v3-brand, h1, .intro p, .actions button, .media > *");
      return [...elements].map((el) => {
        const { x, y, width, height } = el.getBoundingClientRect();
        const { objectPosition, objectFit } = getComputedStyle(el);
        return [x, y, width, height, objectPosition, objectFit];
      });
    });
  };
  for (const [width, height] of [[1920, 1080], [1440, 900], [1280, 720], [430, 932],
    [390, 844], [375, 812], [360, 800]]) {
    const device = width < 700 ? "mobile" : "desktop";
    await Promise.all([page, approved].map((tab) => tab.setViewportSize({ width, height })));
    await approved.locator(`img[src*="poster-${device}"]`).waitFor();
    await page.waitForFunction((device) => {
      const v = document.querySelector("video");
      return v && v.currentSrc.includes(device) && v.currentTime > 0 && !v.paused;
    }, device);
    const actual = await geometry(page);
    assert.equal(actual.length, 6);
    assert.deepEqual(actual, await geometry(approved), `geometry at ${width} × ${height}`);
    const button = await page.locator(".motion-toggle").boundingBox();
    assert.ok(button.x > actual[1][0] + actual[1][2] && button.y + button.height <= actual[2][1]);
  }
});

test("one muted inline video completes five consecutive loops per device", async (t) => {
  const browser = await openBrowser(t);
  for (const [device, viewport] of Object.entries(sizes)) {
    const page = await localPage(browser, { viewport, reducedMotion: "no-preference" });
    const clips = new Set();
    page.on("request", (request) => {
      if (request.url().endsWith(".mp4")) clips.add(request.url());
    });
    await page.goto(origin);
    await page.waitForFunction(() => document.querySelector("video")?.readyState >= 2);
    const video = page.locator("video");
    const state = await video.evaluate((v) => [v.muted, v.playsInline, v.loop, v.autoplay, v.videoWidth]);
    assert.deepEqual(state, [true, true, true, true, device === "desktop" ? 1920 : 720]);

    // Observe presented frames rather than counting elapsed timers or seeking the video.
    const stats = await video.evaluate((v) => new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(Error("Loop playback stalled")), 24000);
      const wraps = [];
      let last, maxGap = 0;
      function frame(now, info) {
        if (last) {
          const gap = info.expectedDisplayTime - last.expectedDisplayTime;
          maxGap = Math.max(maxGap, gap);
          if (info.mediaTime < last.mediaTime) wraps.push(Math.round(gap));
        }
        last = info;
        if (wraps.length < 5) return v.requestVideoFrameCallback(frame);
        clearTimeout(timeout);
        resolve({ wraps, maxGap, dropped: v.getVideoPlaybackQuality().droppedVideoFrames });
      }
      v.requestVideoFrameCallback(frame);
    }));
    console.log(device, stats);
    assert.equal(stats.wraps.length, 5);
    assert.ok(stats.wraps.every((ms) => ms < 250), "prolonged stall at a loop boundary");
    assert.equal(clips.size, 1);
    assert.ok([...clips][0].includes("hero-" + device + "-loop"));
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.locator(`img[src*="poster-${device}"]`).waitFor();
    assert.equal(await video.count(), 0);
    assert.equal(await page.locator(".motion-toggle").count(), 0);
    await page.close();
  }
});

test("tab visibility respects a keyboard pause, including after a breakpoint change", async (t) => {
  const browser = await openBrowser(t);
  const page = await localPage(browser, { viewport: sizes.mobile, reducedMotion: "no-preference" });
  await page.goto(origin);
  const hidden = (value) => page.evaluate((hidden) => {
    Object.defineProperty(document, "hidden", { configurable: true, value: hidden });
    document.dispatchEvent(new Event("visibilitychange"));
  }, value);
  const playing = () => page.waitForFunction(() => document.querySelector("video")?.paused === false);
  const paused = () => page.waitForFunction(() => document.querySelector("video")?.paused === true);
  await playing();
  await hidden(true);
  await paused();
  await hidden(false);
  await playing();
  await page.getByRole("button", { name: "Pause background video" }).press("Space");
  await paused();
  await hidden(true);
  await hidden(false);
  await paused();
  await page.setViewportSize(sizes.desktop);
  await page.locator('video[src*="hero-desktop"]').waitFor();
  await paused();
  assert.equal(await page.locator("video").count(), 1);
  await page.getByRole("button", { name: "Play background video" }).press("Enter");
  await playing();
});

test("autoplay rejection leaves the correct poster and working account controls", async (t) => {
  const browser = await openBrowser(t);
  const page = await localPage(browser, { viewport: sizes.mobile, reducedMotion: "no-preference" });
  await page.addInitScript(() => {
    HTMLMediaElement.prototype.play = () => Promise.reject(new DOMException("Blocked", "NotAllowedError"));
  });
  await page.goto(origin);
  await page.locator('img[src*="poster-mobile"]').waitFor();
  assert.equal(await page.locator("video").count(), 0);
  assert.equal(await page.locator(".motion-toggle").count(), 0);
  assert.ok(await page.getByRole("button", { name: "Create account" }).isEnabled());
});

test("resizing across the 700px breakpoint replaces the clip, playback failure uses the poster", async (t) => {
  const browser = await openBrowser(t);
  const page = await localPage(browser, { viewport: { width: 700, height: 800 }, reducedMotion: "no-preference" });
  await page.goto(origin);
  await page.locator('video[src*="hero-desktop"]').waitFor();
  await page.route("**/*.mp4", (route) => route.abort());
  await page.setViewportSize({ width: 699, height: 800 });
  await page.locator('img[src*="poster-mobile"]').waitFor();
  assert.equal(await page.locator("video").count(), 0);
  assert.ok(await page.getByRole("button", { name: "Create account" }).isEnabled());
});

test("heading and both actions stay within the landing on narrow, tablet and wide screens", async (t) => {
  const browser = await openBrowser(t);
  const page = await localPage(browser);
  await page.goto(origin);
  await page.locator("h1").waitFor();
  const failures = [];
  for (const [width, height] of [[320, 568], [375, 667], [699, 730], [700, 730], [800, 400],
    [950, 768], [1109, 768], [1110, 768], [1280, 625], [1920, 900]]) {
    await page.setViewportSize({ width, height });
    await page.locator(width < 700 ? 'img[src*="poster-mobile"]' : 'img[src*="poster-desktop"]').waitFor();
    await waitForLayout(page);
    const overflow = await page.evaluate(() => {
      const main = document.querySelector("main");
      return [...main.querySelectorAll("button, h1, .subtitle")].flatMap((el) => {
        const { left, right, bottom } = el.getBoundingClientRect();
        if (left >= 0 && right <= innerWidth && bottom <= main.offsetHeight && el.scrollWidth <= el.clientWidth) return [];
        return [[innerWidth, el.tagName, left, right, bottom, main.offsetHeight, el.scrollWidth, el.clientWidth]];
      });
    });
    failures.push(...overflow);
  }
  assert.deepEqual(failures, []);
});
