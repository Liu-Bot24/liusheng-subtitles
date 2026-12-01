import assert from "node:assert/strict";
import test from "node:test";
import { createHarness } from "../helpers/subtitle-overlay.mjs";

function vtt(cues) {
  return "WEBVTT\n\n" + cues.map(({ start, end, text }) =>
    `00:0${start} --> 00:0${end}\n${text}\n`).join("\n");
}

test("playback selects the latest active start, breaking ties by file order", async () => {
  const harness = createHarness();
  await harness.ready();
  const video = harness.videos[0];
  // Every ordered file of one to three cues over these endpoints, including reversed and empty intervals.
  for (let length = 1; length <= 3; length++) {
    for (let file = 0; file < 9 ** length; file++) {
      const cues = Array.from({ length }, (_, index) => {
        const pair = Math.floor(file / 9 ** index) % 9;
        return { start: Math.floor(pair / 3), end: pair % 3, text: String(index) };
      });
      const attached = await harness.send({ type: "FUGUANG_ATTACH_VTT", vtt: vtt(cues) });
      assert.ok(attached.ok);
      for (const time of [-0.5, 0, 0.5, 1, 1.5, 2, 2.5]) {
        const active = cues.filter((cue, index) => cue.start < cue.end && cue.start <= time &&
          (time < cue.end || (index === length - 1 && time === cue.end)));
        const winner = active.sort((a, b) => a.start - b.start).at(-1);
        video.currentTime = time;
        video.dispatchEvent({ type: "timeupdate" });
        assert.equal(harness.overlayText(), winner?.text ?? "", JSON.stringify({ cues, time }));
      }
    }
  }
});

test("job refresh compares the parsed cue sequence even when text contains separators", async () => {
  const harness = createHarness();
  await harness.ready();
  const attach = (cues, revision) => harness.send({
    type: "FUGUANG_ATTACH_VTT", origin: "job-automatic", jobId: "subtitles",
    attachmentRevision: revision, vtt: vtt(cues)
  });
  for (let i = 1; i <= 5; i++) {
    const separate = [{ start: 0, end: 1, text: "A" }, { start: i, end: i + 1, text: "B" }];
    const joined = [{ ...separate[0], text: "A\u0001" + i + "\u0000" + (i + 1) + "\u0000B" }];
    assert.ok((await attach(separate, i * 2)).ok);
    assert.ok((await attach(joined, i * 2 + 1)).ok);
    const { state } = await harness.send({ type: "FUGUANG_GET_VIDEO_STATE" });
    assert.equal(state.subtitleCueCount, 1);
    harness.videos[0].currentTime = 0.5;
    harness.videos[0].dispatchEvent({ type: "timeupdate" });
    assert.equal(harness.overlayText(), joined[0].text);
  }
});

test("older automatic messages cannot undo a newer attach or detach across reordered delivery", async () => {
  for (let actions = 0; actions < 8; actions++) {
    for (const order of [[1, 2, 3], [1, 3, 2], [2, 1, 3], [2, 3, 1], [3, 1, 2], [3, 2, 1]]) {
      const harness = createHarness();
      await harness.ready();
      harness.videos[0].currentTime = 0.5;
      let highest = 0;
      let shown = "";
      for (const generation of order) {
        const attach = Boolean(actions & (1 << (generation - 1)));
        const text = "generation " + generation;
        const reply = await harness.send({ type: attach ? "FUGUANG_ATTACH_VTT" : "FUGUANG_DETACH_PRELOAD_VTT",
          preloadGeneration: generation, automaticOnly: true, vtt: vtt([{ start: 0, end: 1, text }]) });
        assert.equal(reply.ok, generation >= highest);
        if (generation >= highest) {
          highest = generation;
          shown = attach ? text : "";
        }
        assert.equal(harness.overlayText(), shown);
      }
    }
  }
});
