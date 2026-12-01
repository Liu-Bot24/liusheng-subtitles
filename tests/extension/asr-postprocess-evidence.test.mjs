import assert from "node:assert/strict";
import test from "node:test";

const { FuguangBrowserAsrPostprocess: postprocess } = await import(
  new URL("../../extension/src/background/browser-asr-postprocess.js", import.meta.url)
);

const CHUNK = { start: 0, end: 30, speechIntervalsReliable: false };

function normalizeOne(segment) {
  return postprocess.normalizeAsrSegments({ segments: [segment] }, 0, 30, { providerType: "openai" });
}

function distributedRun(phrase, quality, count = 8, spacing = 45) {
  const segments = [];
  for (let index = 0; index < count; index += 1) {
    const start = index * spacing;
    segments.push({ start, end: start + 1.5, text: phrase, ...(quality ? { asrQuality: quality } : {}) });
    segments.push({ start: start + 10, end: start + 11.5, text: `different line ${index}`, ...(quality ? { asrQuality: quality } : {}) });
  }
  return segments;
}

// Whisper emits its hallucinations with quality numbers inside its own acceptance thresholds, so those
// numbers must not be enough to keep a line the repeat or low-information rules flag.
const HALLUCINATION_QUALITY = { noSpeechProbability: 0.3, avgLogProbability: -0.4 };

test("frequent repeats are dropped even when their quality numbers look like speech", () => {
  for (const phrase of ["Thank you for watching", "请不吝点赞 订阅 转发 打赏支持明镜与点点栏目", "ご視聴ありがとうございました"]) {
    for (const quality of [undefined, HALLUCINATION_QUALITY, { noSpeechProbability: 0.01, avgLogProbability: -0.1 }]) {
      const output = postprocess.filterAsrDistributedRepeatedRuns(distributedRun(phrase, quality));
      assert.equal(output.some(segment => segment.text === phrase), false, phrase);
      assert.equal(output.filter(segment => segment.text.startsWith("different line")).length, 8);
    }
  }
});

test("a long low-information line is dropped whatever its quality numbers say", () => {
  for (const extra of [{}, { no_speech_prob: 0.4, avg_logprob: -0.5 }, { no_speech_prob: 0.02, avg_logprob: -0.15 }]) {
    assert.equal(normalizeOne({ start: 0, end: 3.5, text: "对对对", ...extra }).length, 0);
  }
  assert.equal(normalizeOne({ start: 0, end: 1.2, text: "对对对", no_speech_prob: 0.02, avg_logprob: -0.15 }).length, 1);
});

test("the no-speech check reads the quality numbers normalized segments actually carry", () => {
  const normalized = normalizeOne({
    start: 0,
    end: 9,
    text: "so long word",
    no_speech_prob: 0.9,
    avg_logprob: -0.2,
    words: [
      { start: 0, end: 0.5, word: "so", probability: 0.9 },
      { start: 0.5, end: 4.5, word: "long", probability: 0.9 },
      { start: 4.5, end: 9, word: "word", probability: 0.9 }
    ]
  });
  assert.ok(normalized[0]?.asrQuality, "normalized output keeps quality under asrQuality");
  assert.equal("rawSegment" in normalized[0], false);
  assert.equal(
    postprocess.filterAsrSegmentsByHallucinationGuard(normalized, CHUNK, { disableCustomRunFilters: true }).length,
    0
  );
});

test("credit-line repeats need both the distributed count and span; missing quality remains missing", () => {
  const phrase = "Thank you for watching";
  for (const n of [1, 7, 8, 9]) {
    for (const spacing of [12, 40, 45, 60]) {
      for (const q of [undefined, { noSpeechProbability: 0, avgLogProbability: 0 }]) {
        const output = postprocess.filterAsrDistributedRepeatedRuns(distributedRun(phrase, q, n, spacing));
        const meetsBoth = n >= 8 && (n - 1) * spacing + 1.5 >= 300;
        assert.equal(output.filter(s => s.text === phrase).length, meetsBoth ? 0 : n);
        assert.equal(output.filter(s => s.text.startsWith("different line")).length, n);
      }
    }
  }
  const segment = { start: 1, end: 2, text: "normal spoken sentence" };
  for (const noSpeech of [undefined, null, ""]) {
    for (const logProb of [undefined, null, ""]) {
      assert.deepEqual(normalizeOne({ ...segment, no_speech_prob: noSpeech, avg_logprob: logProb }),
        normalizeOne(segment));
    }
  }
});

test("isolated ordinary utterances survive even when their wording overlaps familiar subtitle credits", () => {
  for (const phrase of ["字幕由Amara.org社区提供", "中文字幕志愿者 李宗盛", "请不吝点赞 订阅 转发 打赏支持明镜与点点栏目"]) {
    for (const prefix of ["", "演讲者举例说，"]) {
      for (const start of [2, 12, 25]) {
        const text = prefix + phrase;
        const out = normalizeOne({ start, end: start + 2, text, no_speech_prob: 0.2, avg_logprob: -0.3 });
        assert.deepEqual(out.map(s => s.text), [text]);
      }
    }
  }
});
