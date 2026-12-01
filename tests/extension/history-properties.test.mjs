import assert from "node:assert/strict";
import test from "node:test";
import { FuguangBrowserAsrPostprocess as asr } from "../../extension/src/background/browser-asr-postprocess.js";
import { FuguangBrowserMediaCandidates as media } from "../../extension/src/background/browser-media-candidates.js";
import { FuguangBrowserTranslationProvider as translation } from "../../extension/src/background/browser-translation-provider.js";
import { FuguangBrowserTranslationPipeline as pipeline } from "../../extension/src/background/browser-translation-pipeline.js";
import { FuguangJobStore } from "../../extension/src/background/job-store.js";
import { FuguangJobContract } from "../../extension/src/shared/job-contract.js";
import { FuguangHlsUrlHelpers as hls } from "../../extension/src/shared/hls-url-helpers.js";
import { FuguangMediaHeaderRules as headers } from "../../extension/src/background/media-header-rules.js";

test("account status wins over moderation codes and wording; a blocked account differs from a blocked response", () => {
  for (const status of [401, 402, 403, 404, 429]) {
    for (const providerCode of ["", "content_filter", "data_inspection_failed", "account_blocked_by_risk_control"]) {
      for (const message of ["Your account has been blocked", "Content blocked by your organization's safety policy",
        "The output contained an API key and violated our content policy", "Model unavailable"]) {
        const e = Object.assign(new Error(message), { status, providerCode });
        const moderation = providerCode !== "account_blocked_by_risk_control" && !message.includes("account has") &&
          (["content_filter", "data_inspection_failed"].includes(providerCode) || message.includes("policy"));
        const label = JSON.stringify({ status, providerCode, message });
        assert.equal(translation.browserTranslationErrorIsContentPolicy(e), status === 403 && moderation, label);
        if (status !== 429) assert.equal(translation.browserTranslationErrorIsPermanent(e), status !== 403 || !moderation, label);
      }
    }
  }
});

test("TS duration does not come from the player for a network segment on either CDN", () => {
  for (const host of ["cdn.example.test", "upos-sz-mirror.bilivideo.com"]) {
    for (const duration of [7, 60, 660, 3600]) {
      for (const marker of [{ ext: "ts" }, { contentType: "video/mp2t" }, { suffix: ".TS" }]) {
        for (const source of ["webrequest", "fetch-url", "media-element"]) {
          const candidate = { url: "https://" + host + "/chunk" + (marker.suffix || "") + "?n=1", kind: "media", source, ...marker };
          assert.equal(media.isMpegTsSegmentCandidate(candidate), source !== "media-element");
          assert.equal(media.isMpegTsSegmentCandidate({ ...candidate, url: "file:///sample.ts" }), false);
          if (source === "media-element") continue;
          const grouped = media.getGroupedCandidatesForState({ candidates: [candidate],
            context: { duration, hasMedia: true }, page: { url: "https://www.bilibili.com/video/BV1x" } });
          assert.ok(grouped.length > 0);
          assert.ok(grouped.every(entry => entry.duration == null), JSON.stringify({ host, marker, duration, source }));
        }
      }
    }
  }
});

test("only valid VAD intervals contribute; merging preserves coverage, order independence and idempotence", () => {
  const candidates = [{ start: -1, end: 1 }, { start: 1.1, end: 2 }, { start: 2.21, end: 3 },
    { start: 0, end: 3 }, { start: 1, end: 1 }, { start: NaN, end: 2 }];
  for (let pattern = 0; pattern < candidates.length ** 3; pattern++) {
    const input = Array.from({ length: 3 }, (_, i) => candidates[Math.floor(pattern / candidates.length ** i) % candidates.length]);
    const out = asr.mergeAsrSpeechIntervals(input);
    assert.deepEqual(asr.mergeAsrSpeechIntervals([...input].reverse()), out);
    assert.deepEqual(asr.mergeAsrSpeechIntervals(out), out);
    assert.ok(out.every((v, i) => v.end > v.start && (!i || v.start > out[i - 1].end + 0.15)));
    for (const v of input.filter(v => v.end > v.start)) assert.ok(out.some(s => s.start <= v.start && s.end >= v.end));
    assert.ok(out.every(v => input.some(s => s.start === v.start && s.end > s.start) &&
      input.some(s => s.end === v.end && s.end > s.start)));
  }
});

test("snapshot writes require the live run, owner, epoch and unexpired lease together", async () => {
  const job = { id: "job", runToken: "run", status: "running", stage: "translation", updatedAt: 100 };
  for (let mask = 0; mask < 8; mask++) {
    for (const checkedAt of [100, 149, 150, 151]) {
      const store = FuguangJobStore.createMemory();
      await store.putSnapshot({ job: { ...job }, chunks: [] });
      const lease = await store.claimRun(job.id, job.runToken, { ownerId: "owner", claimedAt: 100, leaseDurationMs: 50 });
      const before = await store.getJob(job.id);
      const result = await store.putSnapshotIfOwned({ job: { ...job, stage: "changed",
        runToken: mask & 1 ? "old" : job.runToken }, chunks: [] }, {
        executionOwnerId: mask & 2 ? "retired" : "owner",
        executionEpoch: lease.job.executionEpoch + (mask & 4 ? 1 : 0), checkedAt
      });
      const allowed = mask === 0 && checkedAt < 150;
      assert.equal(result.applied, allowed, JSON.stringify({ mask, checkedAt }));
      const after = await store.getJob(job.id);
      if (allowed) assert.equal(after.stage, "changed");
      else assert.deepEqual(after, before);
    }
  }
});

test("HLS companion URLs preserve the signed query and stay on their rendition host", () => {
  for (const host of ["cdn.example.test", "video.twimg.com"]) {
    for (const path of ["/show/720p/video.m3u8", "/show/video/index-f9-v1.m3u8", "/pl/avc1/1280x720/index.m3u8"]) {
      for (const query of ["", "?q=a%2Fb&tag=16", "?q=1&q=2"]) {
        const input = new URL("https://" + host + path + query);
        for (const collect of [hls.buildAudioSiblingUrls, hls.buildLikelyAudioCompanionPlaylistUrls]) {
          const variants = collect(input.href);
          assert.equal(new Set(variants).size, variants.length);
          if (path.includes("video") || host === "video.twimg.com") assert.ok(variants.length);
          for (const variant of variants.map(v => new URL(v))) {
            assert.equal(variant.origin, input.origin);
            assert.equal(variant.search, query);
            assert.notEqual(variant.pathname, input.pathname);
          }
        }
      }
    }
  }
});

test("local paths identify distinct files across volumes, parent directories and quality labels", () => {
  const fingerprints = new Set();
  for (const disk of ["D:", "E:"]) for (const dir of ["Show A", "Show B"]) {
    for (const quality of ["720p", "1080p", "1920x1080"]) {
      const url = new URL("file:///" + disk + "/" + dir + "/" + quality + "/video.mp4").href;
      const fp = media.candidateFingerprint({ url, kind: "video" });
      assert.ok(!fingerprints.has(fp), url);
      fingerprints.add(fp);
      assert.equal(media.candidateFingerprint({ url, kind: "video", seenAt: 200 }), fp);
    }
  }
});

test("media header rules use only observed HTTP(S) hosts and only requests outside a tab", () => {
  const urls = ["https://cdn.example.test/v", "http://audio.example.test/a", "https://cdn.example.test/other",
    "file:///D:/video.mp4", "blob:https://page.example.test/id", "invalid"];
  for (let mask = 0; mask < 1 << urls.length; mask++) {
    const chosen = urls.filter((_, i) => mask & (1 << i));
    const expected = [...new Set(chosen.filter(u => /^https?:/.test(u)).map(u => new URL(u).hostname))].sort();
    const domains = headers.mediaHeaderRuleDomainsFromUrls(chosen);
    assert.deepEqual([...domains].sort(), expected);
    if (domains.length) {
      const rule = headers.buildMediaHeaderRule(250001, "https://page.example.test/watch", "https://page.example.test", domains);
      assert.deepEqual(rule.condition.tabIds, [-1]);
      assert.deepEqual(rule.condition.requestDomains, expected);
      assert.deepEqual(rule.action.requestHeaders.map(h => h.header), ["referer", "origin"]);
    }
  }
});

test("persisted ASR capability snapshots retain field ordering, deduplicate fields and omit unrelated input", () => {
  const fields = ["vad_filter", "no_speech_threshold", "vad_filter", "", " language "];
  for (let mask = 0; mask < 1 << fields.length; mask++) {
    const supplied = fields.filter((_, i) => mask & (1 << i));
    const endpoint = "https://asr.example.test/v1/audio/speech/timestamps";
    const job = FuguangJobContract.createJobLedgerEntry({ job: { id: "fixture", runToken: "test" },
      asrCapabilities: { supportedRequestFields: supplied, speechTimestampsEndpoint: endpoint, other: "discard" } });
    assert.deepEqual(job.asrCapabilities, {
      supportedRequestFields: [...new Set(supplied.map(s => s.trim()).filter(Boolean))], speechTimestampsEndpoint: endpoint
    });
  }
});

test("out-of-order provider items stay aligned to the original times and segment identities", async () => {
  const segments = Array.from({ length: 3 }, (_, i) => ({
    start: 0.125 + i * 2, end: 1.25 + i * 2, chunkIndex: 3, segmentIndex: 8 + i, text: "source " + i
  }));
  for (const order of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) {
    const items = order.map(i => ({ i, text: "译文" + i }));
    let calls = 0;
    const out = await pipeline.translateBrowserSegments(segments, { providerType: "openai", baseUrl: "https://example.test", model: "mock" },
      "zh", {}, { requestTransport: async () => {
        calls++;
        return Response.json({ choices: [{ message: { content: JSON.stringify({ items }) } }] });
      } });
    assert.deepEqual(out, segments.map((s, i) => ({ ...s, text: "译文" + i })));
    assert.equal(calls, 1);
  }
});

test("a permanent account error produces one transport call for any single batch in the tested range", async () => {
  for (const size of [1, 7, 30, 60]) {
    for (const status of [401, 402, 403, 404]) {
      let calls = 0;
      const segments = Array.from({ length: size }, (_, i) => ({ start: i, end: i + 1, text: "line " + i }));
      const work = pipeline.translateBrowserSegments(segments, { providerType: "openai", baseUrl: "https://example.test", model: "mock" },
        "zh", {}, { requestTransport: async () => {
          calls++;
          return Response.json({ error: { code: "content_filter", message: "Your account has been blocked for a policy violation" } }, { status });
        } });
      await assert.rejects(work);
      assert.equal(calls, 1, JSON.stringify({ size, status }));
    }
  }
});
