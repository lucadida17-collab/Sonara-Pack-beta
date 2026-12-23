"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const code = fs.readFileSync(path.resolve(__dirname, "../../../app/js/home/home.js"), "utf8");
const start = code.indexOf("function syncHomeQuickPreviewButton(");
const end = code.indexOf("function showHomeAudioError(", start);
assert.ok(start > 0 && end > start);

function setup() {
  const sources = [], errors = [];
  class Audio {
    constructor(src) { this.src = src; this.currentTime = 0; this.paused = true; this.events = {}; this.plays = []; sources.push(this); }
    addEventListener(name, fn) { this.events[name] = fn; }
    emit(name) { this.events[name]?.(); }
    pause() { this.paused = true; }
    removeAttribute() { this.src = ""; this.emit("error"); }
    load() { this.currentTime = 0; }
    play() { this.paused = false; return new Promise((resolve, reject) => this.plays.push({ resolve, reject })); }
  }
  function btn() { const classes = new Set(), attrs = {}; return { classes, attrs, innerHTML: "", timer: { textContent: "" },
    classList: { toggle(name, value) { value ? classes.add(name) : classes.delete(name); } },
    setAttribute(k,v) { attrs[k]=v; }, querySelector() { return this.timer; }
  }; }
  const context = { Audio, document: { hidden: false }, homeQuickPreview: null, window: { lucide: { createIcons() {} } }, showHomeAudioError(e) { errors.push(e); } };
  const controller = vm.runInNewContext(`(function(){ ${code.slice(start,end)}; return { toggleHomeQuickPreview, stopHomeQuickPreview, state:()=>homeQuickPreview }; })()`, context);
  return { ...controller, errors, sources, btn };
}
const turn = () => new Promise(resolve => setImmediate(resolve));
test("Top Track: pause preserves position, resume uses the same audio", async () => {
  const h=setup(), a=h.btn();
  h.toggleHomeQuickPreview(a,"A","/api/media/preview/p/a",30);
  const audio=h.sources[0];
  audio.emit("playing"); audio.plays[0].resolve(); audio.currentTime=12; audio.emit("timeupdate");
  assert.equal(a.timer.textContent,"18");
  h.toggleHomeQuickPreview(a,"A","/api/media/preview/p/a",30);
  assert.equal(audio.paused,true); assert.equal(audio.currentTime,12); assert.match(a.innerHTML,/data-lucide="play"/); assert.equal(a.attrs["aria-pressed"],"false");
  h.toggleHomeQuickPreview(a,"A","/api/media/preview/p/a",30);
  assert.equal(h.sources.length,1); assert.equal(audio.currentTime,12); assert.match(a.innerHTML,/data-lucide="pause"/); assert.equal(a.attrs["aria-pressed"],"true");
  audio.plays[1].resolve(); await turn(); assert.equal(h.errors.length,0);
});
test("three quick track changes reset previous icons and ignore stale media errors", async () => {
  const h=setup(), a=h.btn(), b=h.btn(), c=h.btn();
  h.toggleHomeQuickPreview(a,"A","/api/media/preview/p/a",30);
  h.toggleHomeQuickPreview(b,"B","/api/media/preview/p/b",30);
  h.toggleHomeQuickPreview(c,"C","/api/media/preview/p/c",30);
  h.sources[0].plays[0].reject(new Error("delayed failure"));
  h.sources[1].emit("error");
  h.sources[1].plays[0].reject(new Error("delayed failure"));
  h.sources[2].plays[0].resolve(); await turn();
  for (const old of [a,b]) { assert.equal(old.classes.has("is-playing"),false); assert.equal(old.attrs["aria-pressed"],"false"); assert.match(old.innerHTML,/data-lucide="play"/); }
  assert.equal(c.classes.has("is-playing"),true); assert.equal(h.sources[0].paused,true); assert.equal(h.sources[1].paused,true); assert.equal(h.errors.length,0);
  h.sources[2].currentTime=30; h.sources[2].emit("timeupdate");
  assert.equal(h.state(),null); assert.match(c.innerHTML,/data-lucide="play"/); assert.match(c.innerHTML,/>30</);
});
test("a real error on the active track resets immediately and only alerts once", async () => {
  const h=setup(), a=h.btn();
  h.toggleHomeQuickPreview(a,"A","/api/media/preview/p/a",30);
  h.sources[0].emit("error"); h.sources[0].plays[0].reject(new Error("decode"));
  await turn();
  assert.equal(h.errors.length,1); assert.equal(h.state(),null); assert.match(a.innerHTML,/data-lucide="play"/);
});
test("Top Track uses only processed previews, never an audio master or full ticket", () => {
  const click=code.slice(code.indexOf('  previewButton.addEventListener("click", event => {'),code.indexOf('  const action = document.createElement("button");',code.indexOf('  previewButton.addEventListener("click", event => {')));
  assert.match(click,/api\/media\/preview\//); assert.doesNotMatch(click,/audioName|\/api\/media\/full|uploads/);
  assert.match(code,/pagehide", stopHomeQuickPreview/);
});

test("when an excerpt finishes the next track starts once, like a Sonara pack", () => {
  const h=setup(), a=h.btn(), b=h.btn(); let advances=0;
  h.toggleHomeQuickPreview(a,"A","/api/media/preview/p/a",30,()=>{ advances++; h.toggleHomeQuickPreview(b,"B","/api/media/preview/p/b",30); });
  h.sources[0].currentTime=30; h.sources[0].emit("timeupdate"); h.sources[0].emit("ended");
  assert.equal(advances,1); assert.equal(h.state().button,b); assert.match(a.innerHTML,/data-lucide="play"/);
});
test("cover-based Sonara Flow exposes the click target and row state", () => {
  assert.match(code,/cover\.append\(previewButton\)/); assert.match(code,/card\.append\(number, cover, copy, action\)/);
  assert.match(code,/closest\?\.\("\.home-track-card"\)/);
});
test("Top Tracks: exactly four groups of three, preserving ordering and partial groups", () => {
  const start = code.indexOf("function renderSectionCards(");
  const end = code.indexOf("function escapeHomeHtml(", start);
  const make = () => ({children:[], appendChild(child) { this.children.push(child); }, get lastElementChild() { return this.children.at(-1); }});
  const render = vm.runInNewContext(code.slice(start,end) + ";renderSectionCards", {
    HOME_RAIL_ITEM_LIMIT:12, document:{createElement:make}, createQuickTrackCard:(track,index)=>({track,index})
  });
  const rail = make();
  render(rail,{kind:"tracks",items:Array.from({length:15},(_,i)=>i)});
  assert.equal(rail.children.length,4);
  assert.deepEqual(rail.children.map(group=>group.children.length),[3,3,3,3]);
  assert.deepEqual(rail.children.flatMap(group=>group.children.map(c=>c.track)),Array.from({length:12},(_,i)=>i));
  const short = make();
  render(short,{kind:"tracks",items:[1,2,3,4,5]});
  assert.deepEqual(short.children.map(group=>group.children.length),[3,2]);
  assert.match(code,/rail.querySelectorAll\("\.home-track-card"\)/);
});
