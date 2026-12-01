import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const overlaySource = fs.readFileSync(new URL("../../extension/src/content/subtitle-overlay.js", import.meta.url), "utf8");

const OVERLAY_ID = "fuguang-caption-overlay-v2";
const LEGACY_OVERLAY_ID = "fuguang-caption-overlay";

class FakeVTTCue {
  constructor(startTime, endTime, text) {
    this.startTime = startTime;
    this.endTime = endTime;
    this.text = text;
  }
}

class FakeTextTrack {
  constructor(kind, label, language) {
    this.kind = kind;
    this.label = label;
    this.language = language;
    this.mode = "disabled";
    this.cues = [];
  }

  addCue(cue) {
    this.cues.push(cue);
  }

  removeCue(cue) {
    this.cues = this.cues.filter(item => item !== cue);
  }
}

class FakeElement {
  constructor(tagName = "div") {
    this.tagName = tagName.toUpperCase();
    this.id = "";
    this.hidden = false;
    this._textContent = "";
    this.textContentWrites = 0;
    this.dataset = {};
    this.children = [];
    this.parentElement = null;
    this.isConnected = true;
    this.offsetWidth = 480;
    this.offsetHeight = 80;
    this.clientWidth = 480;
    this.clientHeight = 80;
    this.display = "block";
    this.visibility = "visible";
    this.opacity = "1";
    this.listeners = new Map();
    this.style = {
      values: new Map(),
      setProperty: (name, value) => this.style.values.set(name, String(value))
    };
    const classes = new Set();
    this.classList = {
      add: (...names) => names.forEach(name => classes.add(name)),
      remove: (...names) => names.forEach(name => classes.delete(name)),
      contains: name => classes.has(name)
    };
  }

  set textContent(value) {
    this._textContent = String(value ?? "");
    this.textContentWrites += 1;
  }

  get textContent() {
    return this._textContent || "";
  }

  set innerHTML(value) {
    this._innerHTML = value;
    this.children = [];
    if (String(value).includes("data-fuguang-caption-text")) {
      const handle = new FakeElement("div");
      handle.dataset.fuguangDragHandle = "";
      const text = new FakeElement("div");
      text.dataset.fuguangCaptionText = "";
      this.appendChild(handle);
      this.appendChild(text);
    }
  }

  get innerHTML() {
    return this._innerHTML || "";
  }

  appendChild(child) {
    child.parentElement = this;
    child.isConnected = true;
    this.children.push(child);
    this.ownerDocument?.registerElement(child);
    child.ownerDocument = this.ownerDocument;
    return child;
  }

  remove() {
    if (this.parentElement) {
      this.parentElement.children = this.parentElement.children.filter(child => child !== this);
    }
    this.ownerDocument?.unregisterElement(this);
    this.parentElement = null;
    this.isConnected = false;
  }

  addEventListener(type, listener) {
    if (!this.listeners.has(type)) {
      this.listeners.set(type, new Set());
    }
    this.listeners.get(type).add(listener);
  }

  removeEventListener(type, listener) {
    this.listeners.get(type)?.delete(listener);
  }

  dispatchEvent(event) {
    const listeners = [...(this.listeners.get(event.type) || [])];
    for (const listener of listeners) {
      listener(event);
    }
    return true;
  }

  querySelector(selector) {
    if (selector === "[data-fuguang-caption-text]") {
      return this.children.find(child => Object.hasOwn(child.dataset, "fuguangCaptionText")) || null;
    }
    if (selector === "[data-fuguang-drag-handle]") {
      return this.children.find(child => Object.hasOwn(child.dataset, "fuguangDragHandle")) || null;
    }
    return null;
  }

  querySelectorAll() {
    return [];
  }

  setAttribute(name, value) {
    this[name] = String(value);
  }

  removeAttribute(name) {
    delete this[name];
  }

  getBoundingClientRect() {
    return { left: 0, top: 0, right: this.clientWidth, bottom: this.clientHeight, width: this.clientWidth, height: this.clientHeight };
  }
}

class FakeMedia extends FakeElement {
  constructor({ width = 640, height = 360, currentTime = 0, paused = false } = {}) {
    super("video");
    this.clientWidth = width;
    this.clientHeight = height;
    this.videoWidth = width;
    this.videoHeight = height;
    this.currentTime = currentTime;
    this.duration = 120;
    this.paused = paused;
    this.ended = false;
    this.readyState = 4;
    this.currentSrc = "https://media.example.test/video.mp4";
    this.src = this.currentSrc;
    this.textTracks = [];
  }

  addTextTrack(kind, label, language) {
    const track = new FakeTextTrack(kind, label, language);
    this.textTracks.push(track);
    return track;
  }

  getBoundingClientRect() {
    return { left: 0, top: 0, right: this.clientWidth, bottom: this.clientHeight, width: this.clientWidth, height: this.clientHeight };
  }
}

class FakeDocument {
  constructor(videos) {
    this.byId = new Map();
    this.videos = videos;
    this.fullscreenElement = null;
    this.documentElement = new FakeElement("html");
    this.documentElement.ownerDocument = this;
    this.listeners = new Map();
  }

  registerElement(element) {
    if (element.id) {
      this.byId.set(element.id, element);
    }
    element.ownerDocument = this;
  }

  unregisterElement(element) {
    if (element.id && this.byId.get(element.id) === element) {
      this.byId.delete(element.id);
    }
  }

  createElement(tagName) {
    const element = new FakeElement(tagName);
    element.ownerDocument = this;
    return element;
  }

  getElementById(id) {
    return this.byId.get(id) || null;
  }

  querySelectorAll(selector) {
    if (selector === "video, audio") {
      return this.videos;
    }
    return [];
  }

  addEventListener(type, listener) {
    if (!this.listeners.has(type)) {
      this.listeners.set(type, new Set());
    }
    this.listeners.get(type).add(listener);
  }

  removeEventListener(type, listener) {
    this.listeners.get(type)?.delete(listener);
  }

  dispatchEvent(event) {
    const listeners = [...(this.listeners.get(event.type) || [])];
    for (const listener of listeners) {
      listener(event);
    }
    return true;
  }
}

class FakeEvent {
  constructor(type) {
    this.type = type;
  }
}

function createHarness({ settings = {}, videos = [new FakeMedia()], legacyOverlayText = "", existingCleanup = false, source = overlaySource } = {}) {
  const intervals = new Map();
  const timeouts = new Map();
  let nextTimer = 1;
  let now = 1000;
  let messageListener = null;
  const messageListeners = [];
  let storageListener = null;
  let cleanupCalled = false;
  const document = new FakeDocument(videos);
  videos.forEach(video => {
    video.ownerDocument = document;
  });
  if (legacyOverlayText) {
    const staleOverlay = new FakeElement("div");
    staleOverlay.id = LEGACY_OVERLAY_ID;
    staleOverlay.textContent = legacyOverlayText;
    document.documentElement.appendChild(staleOverlay);
  }
  const window = {
    innerWidth: 1280,
    innerHeight: 720,
    document,
    Event: FakeEvent,
    getComputedStyle: element => ({
      display: element?.display || "block",
      visibility: element?.visibility || "visible",
      opacity: element?.opacity || "1"
    }),
    addEventListener: () => {},
    removeEventListener: () => {},
    setInterval(fn, delay) {
      const id = nextTimer++;
      intervals.set(id, { fn, delay });
      return id;
    },
    clearInterval(id) {
      intervals.delete(id);
    },
    setTimeout(fn, delay) {
      const id = nextTimer++;
      timeouts.set(id, { fn, delay });
      return id;
    },
    clearTimeout(id) {
      timeouts.delete(id);
    }
  };
  window.VTTCue = FakeVTTCue;
  window.TextTrackCue = FakeVTTCue;
  window.window = window;
  if (existingCleanup) {
    window.__fuguangSubtitleOverlayCleanup = () => {
      cleanupCalled = true;
    };
  }

  const chrome = {
    runtime: {
      onMessage: {
        addListener(listener) {
          messageListeners.push(listener);
          messageListener = listener;
        },
        removeListener() {}
      }
    },
    storage: {
      sync: {
        get: async defaults => ({ ...defaults, ...settings }),
        set: async () => {}
      },
      onChanged: {
        addListener(listener) {
          storageListener = listener;
        },
        removeListener() {}
      }
    }
  };

  const context = vm.createContext({
    chrome,
    console,
    document,
    window,
    Event: FakeEvent,
    VTTCue: FakeVTTCue,
    TextTrackCue: FakeVTTCue,
    performance: { now: () => now },
    Map,
    Set,
    JSON,
    Math,
    Number,
    String,
    Boolean,
    Promise
  });

  assert.equal(source.includes("FUGUANG_SET_CAPTION"), false);
  assert.equal(source.includes("FUGUANG_CLEAR_CAPTION"), false);
  assert.equal(source.includes("realtime"), false);
  vm.runInContext(source, context, { filename: "subtitle-overlay.js" });

  return {
    context,
    videos,
    intervals,
    timeouts,
    messageListeners,
    ready: async () => {
      await Promise.resolve();
      await Promise.resolve();
    },
    send: message => new Promise(resolve => {
      messageListener(message, {}, resolve);
    }),
    sendWith: (listener, message) => new Promise(resolve => {
      listener(message, {}, resolve);
    }),
    reload: () => {
      vm.runInContext(source, context, { filename: "subtitle-overlay.js" });
    },
    emitStorage: changes => storageListener(changes, "sync"),
    runIntervals: () => [...intervals.values()].forEach(timer => timer.fn()),
    advanceTime: milliseconds => {
      now += Number(milliseconds) || 0;
    },
    cleanupCalled: () => cleanupCalled,
    overlayText: () => document.getElementById(OVERLAY_ID)
      ?.querySelector("[data-fuguang-caption-text]")
      ?.textContent || "",
    overlayTextWrites: () => document.getElementById(OVERLAY_ID)
      ?.querySelector("[data-fuguang-caption-text]")
      ?.textContentWrites || 0,
    overlayHidden: () => document.getElementById(OVERLAY_ID)?.hidden,
    overlay: () => document.getElementById(OVERLAY_ID),
    clearOverlayOnly: () => {
      const overlay = document.getElementById(OVERLAY_ID);
      overlay.hidden = true;
      const textNode = overlay.querySelector("[data-fuguang-caption-text]");
      if (textNode) {
        textNode.textContent = "";
      }
    }
  };
}

export { createHarness, FakeElement, FakeMedia, LEGACY_OVERLAY_ID };
