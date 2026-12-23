"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const code = fs.readFileSync(path.resolve(__dirname, "../../../app/js/home/home.js"), "utf8");
const start = code.indexOf("const HOME_RECENT_WINDOW_MS");
const end = code.indexOf("/*", code.indexOf("function createHomeRecentSection", start));
function setup(now, baseline) {
  class FixedDate extends Date { static now() { return Date.parse(now); } }
  return vm.runInNewContext(code.slice(start, end) + ";({getHomeContentTimestamp,createHomeRecentSection})", {
    Date: FixedDate,
    getStoredHomeProfile: () => ({accountId:"test"}),
    window: {location:{origin:"http://localhost"}},
    sessionStorage:{getItem:()=>baseline}
  });
}
const now = "2026-12-23T12:00:00Z";
const emotional = {title:"Emotional",publishedAt:"2026-11-22T20:17:51.596Z",createdAt:"2026-11-22T18:04:16.164Z",updatedAt:"2026-12-23T09:31:29.118Z",moderatedAt:"2026-11-28T18:21:04.652Z",tracks:[{updatedAt:now,addedAt:now}]};
const first = {title:"First Melody",publishedAt:"2026-12-23T09:29:26.375Z"};
const eternal = {title:"Eternal",publishedAt:"2026-12-19T22:02:22.773Z",updatedAt:"2026-12-22T15:46:08.922Z"};
test("Nouveautes : la premiere publication decide du classement et du badge",()=>{
  const home=setup(now,"2026-12-19T00:00:00Z");
  const section=home.createHomeRecentSection([emotional,eternal,first]);
  assert.deepEqual(Array.from(section.items,p=>p.title),["First Melody","Eternal"]);
  assert.equal(section.items[0].__sonaraNewSinceVisit,true);
  assert.equal(home.getHomeContentTimestamp(emotional),Date.parse(emotional.publishedAt));
});
test("Une retouche ne change pas la place d'un pack encore recent",()=>{
  const home=setup("2026-12-20T12:00:00Z","2026-12-15T12:00:00Z");
  const section=home.createHomeRecentSection([emotional,eternal]);
  assert.deepEqual(Array.from(section.items,p=>p.title),["Eternal","Emotional"]);
  assert.equal(section.items[1].__sonaraNewSinceVisit,false);
});
test("Les anciens packs sans date de publication ignorent les dates de modification",()=>{
  const home=setup(now,"");
  assert.equal(home.getHomeContentTimestamp({publishedAt:"invalid",createdAt:emotional.createdAt,updatedAt:now,moderatedAt:now}),Date.parse(emotional.createdAt));
  assert.equal(home.getHomeContentTimestamp({updatedAt:now,tracks:[{createdAt:now}]}),0);
});
