// Optional offline measurement. Pass an unpacked extension and a scratch directory in this worktree.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PACKAGE || "playwright");
const extension = path.resolve(process.argv[2]);
const profile = mkdtempSync(path.join(path.resolve(process.argv[3]), "profile-"));
const pageUrl = "https://subtitles.example.test/watch";
const count = 10_000;
const context = await chromium.launchPersistentContext(profile, {
  headless: true, executablePath: process.env.PLAYWRIGHT_BROWSER_EXECUTABLE || chromium.executablePath(),
  offline: true, ignoreDefaultArgs: ["--disable-extensions"],
  args: ["--disable-extensions-except=" + extension, "--load-extension=" + extension,
    "--disable-background-networking", "--disable-component-update", "--no-proxy-server",
    "--host-resolver-rules=MAP * ~NOTFOUND"]
});
try {
  await context.route(/^https?:/, route => route.request().url() === pageUrl ?
    route.fulfill({ contentType: "text/html", body: "<!doctype html><video width=640 height=360></video>" }) :
    route.abort());
  const page = await context.newPage();
  await page.goto(pageUrl);
  const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker", { timeout: 10000 });
  const panelUrl = new URL("/src/sidepanel/sidepanel.html", worker.url()).href;
  const cdp = await context.newCDPSession(page);
  async function usedHeap() {
    await cdp.send("HeapProfiler.collectGarbage");
    return (await cdp.send("Runtime.getHeapUsage")).usedSize;
  }
  const initialHeap = await usedHeap();
  const attach = await worker.evaluate(async ({ pageUrl, count }) => {
    const [tab] = await chrome.tabs.query({ url: pageUrl });
    const stamp = s => [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60]
      .map(v => String(v).padStart(2, "0")).join(":") + ".000";
    const vtt = "WEBVTT\n\n" + Array.from({ length: count }, (_, i) => stamp(2 * i) + " --> " + stamp(2 * i + 1) +
      "\n" + "一段用于播放和跳转的字幕".repeat(3) + i + "\n").join("\n");
    return chrome.tabs.sendMessage(tab.id, { type: "FUGUANG_ATTACH_VTT", vtt, jobId: "benchmark", origin: "job-automatic" },
      { frameId: 0 });
  }, { pageUrl, count });
  assert.ok(attach?.ok, JSON.stringify(attach));
  const overlayHeapBytes = await usedHeap() - initialHeap;
  const playback = await page.evaluate(count => {
    const video = document.querySelector("video");
    const samples = [];
    let lastText;
    for (let round = 0; round < 8; round++) {
      const start = performance.now();
      for (let i = 0; i < 128; i++) {
        video.currentTime = (i * 7919 % count) * 2 + 0.5;
        video.dispatchEvent(new Event("timeupdate"));
      }
      if (round) samples.push(performance.now() - start);
      lastText = document.querySelector("[data-fuguang-caption-text]")?.textContent;
    }
    return { ms: samples.sort((a, b) => a - b)[3], lastText };
  }, count);
  assert.ok(playback.lastText?.endsWith(String(127 * 7919 % count)), playback.lastText);

  const panel = await context.newPage();
  await panel.goto(panelUrl);
  const exports = await panel.evaluate(count => {
    const results = {};
    for (const lastOnly of [true, false]) {
      const cues = Array.from({ length: count }, (_, i) => ({
        start: i, end: i + 1, text: "Subtitle " + i, sourceText: "Original " + i, sourceOnly: lastOnly && i < count - 1
      }));
      for (const method of ["cuesToVtt", "cuesToSrt"]) {
        const samples = [];
        const repeats = lastOnly ? 1 : 10;
        let output;
        for (let round = 0; round < 8; round++) {
          const t = performance.now();
          for (let i = 0; i < repeats; i++) output = globalThis[method](cues, "translated");
          if (round) samples.push((performance.now() - t) / repeats);
        }
        results[(lastOnly ? "lastTranslated." : "allTranslated.") + method] = { ms: samples.sort((a, b) => a - b)[3], output };
      }
    }
    return results;
  }, count);
  const exportsMs = {}, hashes = {};
  for (const [key, { ms, output }] of Object.entries(exports)) {
    assert.ok(output.includes("Subtitle 9999"));
    assert.equal(output.includes("Subtitle 0\n"), key.startsWith("allTranslated."));
    exportsMs[key] = ms;
    hashes[key] = createHash("sha256").update(output).digest("hex");
  }
  console.log(JSON.stringify({ browser: (await cdp.send("Browser.getVersion")).product, count, events: 128,
    playbackMs: playback.ms, overlayHeapBytes, exportsMs, hashes }));
} finally {
  await context.close();
}
