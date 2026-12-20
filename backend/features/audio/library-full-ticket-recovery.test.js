"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.resolve(__dirname, "../../..");
const LIBRARIES = ["app/js/catalog/library.js", "app/js/user/library/index.js"];

function setupLibrary(relativePath, fetchStub, environment, enabled = true) {
  const docListeners = new Map();
  const windowListeners = new Map();
  class Media {}
  class Audio extends Media {}
  const register = (map, name, fn) => map.set(name, [...(map.get(name) || []), fn]);
  const dispatch = (map, name, event) => { for (const fn of map.get(name) || []) fn(event); };
  const content = fs.readFileSync(path.join(ROOT, relativePath), "utf8");
  const begin = content.indexOf("let libraryAudioInForeground");
  const end = content.indexOf("let packs = [];", begin);
  assert.ok(begin >= 0 && end > begin, "Recovery routines are installed");
  const diagnostics = [];
  const alerts = [];
  const context = {
    fetch: fetchStub,
    API_URL: "https://api.example.test",
    getFilePath: (src) => `https://api.example.test${src}`,
    SONARA_ENV: environment,
    HTMLMediaElement: Media,
    HTMLAudioElement: Audio,
    document: { hidden: false, addEventListener(name, fn) { register(docListeners, name, fn); }, querySelectorAll() { return []; } },
    window: { SonaraCommercial: { getState: () => ({ confirmedByApi: true, environment, libraryContinuityEnabled: enabled }) }, addEventListener(name, fn) { register(windowListeners, name, fn); } },
    console: { warn(...args) { diagnostics.push(args); } },
    alerts,
    WeakMap,
    Error
  };
  vm.createContext(context);
  vm.runInContext(content.slice(begin, end) + "\nreportLibraryAudioError = (...args) => alerts.push(args); this.testRecovery = { recoverLibraryAudioFailure, startLibraryAudio, stopLibraryAudioIntent, activate(audio) { libraryCurrentAudioElement = audio; libraryPlayIntent.set(audio, {}); } };", context);
  const row = { dataset: { packId: "pack_12", trackId: "track_34" }, classList: { toggle() {} }, setAttribute() {} };
  const audio = {
    src: "https://api.example.test/api/media/full/old-ticket",
    currentSrc: "https://api.example.test/api/media/full/old-ticket",
    dataset: {},
    isConnected: true,
    paused: true,
    currentTime: 0,
    error: { code: 4 },
    getAttribute(key) { return key === "src" ? this.src : null; },
    hasAttribute(key) { return key === "src"; },
    pause() { this.paused = true; },
    closest() { return row; },
    loadCount: 0,
    playCount: 0,
    load() { this.loadCount++; },
    play() { this.playCount++; return Promise.resolve(); }
  };
  Object.setPrototypeOf(audio, Media.prototype);
  context.testRecovery.activate(audio);
  return { ...context.testRecovery, audio, diagnostics, alerts, content, fireDocument: (name, event) => dispatch(docListeners, name, event), fireWindow: (name, event) => dispatch(windowListeners, name, event), document: context.document, Media };
}

for (const file of LIBRARIES) {
  test(`${file}: expired full ticket is renewed only as another full ticket`, async () => {
    let rangeChecks = 0;
    let catalogueChecks = 0;
    const library = setupLibrary(file, async (url, opts) => {
      if (url.includes("/api/media/full/")) {
        rangeChecks++;
        assert.equal(opts.headers.Range, "bytes=0-1");
        return { status: 403, body: { async cancel() {} } };
      }
      catalogueChecks++;
      assert.ok(url.includes("packId=pack_12"));
      return {
        ok: true,
        async json() { return [{ id:"pack_12", tracks:[{id:"track_34",audioName:"/api/media/full/new-ticket"}] }]; }
      };
    });
    await library.recoverLibraryAudioFailure(library.audio, { name:"NotSupportedError" });
    assert.equal(rangeChecks, 1);
    assert.equal(catalogueChecks, 1);
    assert.equal(library.audio.src, "https://api.example.test/api/media/full/new-ticket");
    assert.equal(library.audio.loadCount, 0);
    assert.equal(library.audio.playCount, 1);
    assert.equal(library.alerts.length, 0);
  });

  test(`${file}: missing original stays a hard failure, no preview fallback`, async () => {
    let catalogueChecks = 0;
    const library = setupLibrary(file, async (url) => {
      if (url.includes("/api/packs")) catalogueChecks++;
      return { status:404, body:{ async cancel() {} } };
    });
    await library.recoverLibraryAudioFailure(library.audio, { name:"NotSupportedError" });
    assert.equal(catalogueChecks, 0);
    assert.equal(library.audio.src, "https://api.example.test/api/media/full/old-ticket");
    assert.equal(library.alerts.length, 1);
    assert.ok(library.diagnostics.some((args) => args[1]?.httpStatus === 404));
  });

  test(`${file}: never use a preview as an expired full-ticket replacement`, async () => {
    const library = setupLibrary(file, async (url) => {
      if (url.includes("/api/media/full/")) return { status:403, body:{ async cancel() {} } };
      return { ok:true, async json() { return [{ id:"pack_12", tracks:[{id:"track_34",audioName:"/api/media/preview/pack_12/track_34"}] }]; } };
    });
    await library.recoverLibraryAudioFailure(library.audio, new Error("play failed"));
    assert.equal(library.audio.loadCount, 0);
    assert.equal(library.audio.playCount, 0);
    assert.equal(library.alerts.length, 1);
  });

  test(`${file}: both library renderers carry pack ids and error handlers`, () => {
    const library = setupLibrary(file, async () => { throw new Error("unused"); });
    assert.equal((library.content.match(/data-pack-id="\$\{escapeLibraryHtml\((?:packData\.id|track\.packId)\)\}"/g) || []).length, 4);
    assert.equal((library.content.match(/audio\.onerror = \(\) => \{ void recoverLibraryAudioFailure\(audio, audio\.error\); \};/g) || []).length, 2);
  });
}

for (const file of LIBRARIES) {
  test(`${file}: repeated start while pending invokes play only once`, async () => {
    const library = setupLibrary(file, async () => { throw new Error("unused"); });
    let finish;
    library.audio.play = () => { library.audio.playCount++; return new Promise(resolve => { finish = resolve; }); };
    library.startLibraryAudio(library.audio);
    library.startLibraryAudio(library.audio);
    assert.equal(library.audio.playCount, 1);
    finish();
  });
  test(`${file}: cancellation during ticket lookup prevents automatic restart`, async () => {
    let finish;
    const library = setupLibrary(file, async () => new Promise(resolve => { finish = resolve; }));
    const recovery = library.recoverLibraryAudioFailure(library.audio, new Error("expired"));
    library.stopLibraryAudioIntent(library.audio);
    finish({ status:403, body:{ async cancel() {} } });
    await recovery;
    assert.equal(library.audio.playCount, 0);
    assert.equal(library.alerts.length, 0);
  });
  test(`${file}: a network failure after playback does not reset to the beginning`, async () => {
    const library = setupLibrary(file, async () => ({ status:403, body:{ async cancel() {} } }));
    library.audio.currentTime = 2;
    await library.recoverLibraryAudioFailure(library.audio, new Error("expired"));
    assert.equal(library.audio.playCount, 0);
    assert.equal(library.audio.currentTime, 2);
  });
}

for (const file of LIBRARIES) {
  for (const [environment, full, continues, enabled] of [["local", true, true], ["local", false, false], ["main", true, false], ["test", true, true], ["local", true, false, false]]) {
    test(file + ": background " + environment + " / full " + full + " / phase " + enabled, () => {
      const library = setupLibrary(file, async () => { throw new Error("unused"); }, environment, enabled);
      library.audio.paused = false;
      if (full) library.audio.dataset.sonaraFullFallback = library.audio.src;
      library.document.hidden = true;
      library.fireDocument("visibilitychange");
      assert.equal(library.audio.paused, !continues);
      library.fireWindow("pagehide");
      assert.equal(library.audio.paused, true);
    });
  }
  test(file + ": another playing medium takes over in the library", () => {
    const library = setupLibrary(file, async () => { throw new Error("unused"); }, "local");
    library.audio.paused = false;
    library.audio.dataset.sonaraFullFallback = library.audio.src;
    library.fireDocument("play", { target: new library.Media() });
    assert.equal(library.audio.paused, true);
  });
}
