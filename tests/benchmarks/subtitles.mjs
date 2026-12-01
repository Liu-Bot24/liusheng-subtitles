// Run from the worktree root: node --expose-gc tests/benchmarks/subtitles.mjs [git-revision | working]
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import vm from "node:vm";
import { createHarness } from "../helpers/subtitle-overlay.mjs";

const revision = process.argv[2] || "working";
function source(path) {
  return revision === "working" ? readFileSync(path, "utf8") :
    execFileSync("git", ["show", revision + ":" + path], { encoding: "utf8" });
}
if (!global.gc) throw new Error("Run node with --expose-gc");

function median(fn) {
  fn(); // warm up before measuring
  const samples = Array.from({ length: 7 }, () => {
    const start = performance.now();
    fn();
    return performance.now() - start;
  });
  return samples.sort((a, b) => a - b)[3];
}

const count = 10_000;
function stamp(seconds) {
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(n => String(n).padStart(2, "0")).join(":") + ".000";
}
const body = Array.from({ length: count }, (_, i) => {
  return stamp(i * 2) + " --> " + stamp(i * 2 + 1) + "\n" + "一段用于播放和跳转的字幕".repeat(3) + i + "\n";
}).join("\n");
const vtt = "WEBVTT\n\n" + body;
const harness = createHarness({ source: source("extension/src/content/subtitle-overlay.js") });
await harness.ready();
const video = harness.videos[0];
global.gc();
const heapBeforeAttach = process.memoryUsage().heapUsed;
const attached = await harness.send({ type: "FUGUANG_ATTACH_VTT", vtt, origin: "job-automatic", jobId: "benchmark" });
assert.ok(attached.ok);
global.gc();
const overlayHeapBytes = process.memoryUsage().heapUsed - heapBeforeAttach;

function updateVideo(cueIndex) {
  video.currentTime = cueIndex * 2 + 0.5;
  video.dispatchEvent({ type: "timeupdate" });
}

const events = 128;
const playbackMs = median(() => {
  for (let i = 0; i < events; i++) updateVideo((i * 7919) % count);
});
assert.ok(harness.overlayText().endsWith(String(((events - 1) * 7919) % count)));
const panel = {};
vm.runInNewContext(source("extension/src/sidepanel/subtitle-output.js"), panel);
const exportsMs = {};
const hashes = {};
for (const scenario of ["lastTranslated", "allTranslated"]) {
  const cues = Array.from({ length: count }, (_, i) => ({
    start: i, end: i + 1, text: "Subtitle " + i, sourceText: "Original " + i,
    sourceOnly: scenario === "lastTranslated" && i < count - 1
  }));
  for (const method of ["cuesToVtt", "cuesToSrt"]) {
    let result;
    const name = scenario + "." + method;
    exportsMs[name] = median(() => { result = panel[method](cues, "translated"); });
    assert.ok(result.includes("Subtitle 9999"));
    assert.equal(result.includes("Subtitle 0\n"), scenario === "allTranslated");
    hashes[name] = createHash("sha256").update(result).digest("hex").slice(0, 16);
  }
}
console.log(JSON.stringify({ revision, count, events, playbackMs, overlayHeapBytes, exportsMs, hashes }));
