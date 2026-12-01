import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const output = {};
vm.runInNewContext(readFileSync(new URL("../../extension/src/sidepanel/subtitle-output.js", import.meta.url), "utf8"), output);

test("VTT and SRT agree with the display rules for every short sequence of source, translated and empty cues", () => {
  // The fourth class is a non-source cue whose markup cleans to empty; it must not suppress fallback.
  const kinds = ["source", "both", "translation", "empty"];
  for (let number = 0; number < 64; number++) {
    const roles = Array.from({ length: 3 }, (_, i) => kinds[Math.floor(number / 4 ** i) % 4]);
    const cues = roles.map((role, i) => ({
      start: i, end: i + 1, sourceOnly: role === "source",
      sourceText: ["source", "both"].includes(role) ? "s" + i : "",
      text: role === "empty" ? "<b> </b>" : (role === "source" ? "s" : "t") + i
    }));
    const hasTranslation = roles.some(role => role === "both" || role === "translation");
    for (const mode of ["translated", "source", "bilingual"]) {
      for (const running of [false, true]) {
        output.setSubtitleOutputRuntimeStateProvider(() => ({ mode, isRunning: running }));
        for (const allowRunningSourcePreview of [false, true]) {
          for (const allowCompletedSourceFallback of [false, true]) {
            const lines = [];
            for (const [i, role] of roles.entries()) {
              if (role === "empty") continue;
              if (mode === "source" && role === "translation") continue;
              if (role === "source" && mode === "translated" &&
                  (hasTranslation || !(running ? allowRunningSourcePreview : allowCompletedSourceFallback))) continue;
              if (role === "source" && mode === "bilingual" && running && !allowRunningSourcePreview) continue;
              const text = role === "source" || mode === "source" ? "s" + i :
                role === "both" && mode === "bilingual" ? "s" + i + "\nt" + i : "t" + i;
              lines.push({ time: "00:00:0" + i + ".000 --> 00:00:0" + (i + 1) + ".000", text });
            }
            const options = { allowRunningSourcePreview, allowCompletedSourceFallback };
            const label = JSON.stringify({ roles, mode, running, options });
            const vtt = ["WEBVTT", "", ...lines.flatMap(({ time, text }) => [time, text, ""])].join("\n");
            const srt = lines.map(({ time, text }, i) => [i + 1, time.replaceAll(".", ","), text].join("\n")).join("\n\n");
            assert.equal(output.cuesToVtt(cues, mode, options), vtt, label);
            assert.equal(output.cuesToSrt(cues, mode, options), srt ? srt + "\n" : "", label);
          }
        }
      }
    }
  }
});

test("edits on the same array become visible on the next export", () => {
  output.setSubtitleOutputRuntimeStateProvider(() => ({ mode: "translated", isRunning: false }));
  const cues = [{ start: 0, end: 1, text: "original", sourceOnly: true }];
  assert.match(output.cuesToVtt(cues), /original/);
  cues.push({ start: 1, end: 2, text: "translated" });
  assert.doesNotMatch(output.cuesToVtt(cues), /original/);
  cues[1].text = "<b> </b>";
  assert.match(output.cuesToVtt(cues), /original/);
});
