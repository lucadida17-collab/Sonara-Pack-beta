"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const code=fs.readFileSync(path.resolve(__dirname,"../../../app/js/catalog/artist.js"),"utf8");
function setup(){
  class FixedDate extends Date { constructor(...args){ super(...(args.length?args:["2026-12-23T12:00:00Z"])); } }
  const flatten=code.slice(code.indexOf("function flattenArtistTracks"),code.indexOf("function resolveDiscoveryPacks"));
  const ranking=code.slice(code.indexOf("function artistTrackScore"),code.indexOf("// Same source"));
  return vm.runInNewContext(flatten+ranking+";({flattenArtistTracks,artistBestTracks})",{Date:FixedDate,artistSafeNumber:(value,fallback)=>Number.isFinite(Number(value))?Number(value):fallback});
}
test("Les 31 tracks sont disponibles, et les 2 sorties recentes restent devant",()=>{
  const {flattenArtistTracks,artistBestTracks}=setup();
  const packs=[
    {publishedAt:"2026-11-22T20:00:00Z",updatedAt:"2026-12-23T09:00:00Z",tracks:Array.from({length:29},(_,i)=>({id:"old-"+i,downloadCount:i+100}))},
    {publishedAt:"2026-12-19T20:00:00Z",tracks:[{id:"eternal"}]},
    {publishedAt:"2026-12-23T09:00:00Z",tracks:[{id:"first-melody"}]}
  ];
  const entries=flattenArtistTracks(packs);
  const items=artistBestTracks(entries);
  assert.equal(items.length,31);
  assert.equal(new Set(items.map(x=>x.track.id)).size,31);
  assert.equal(items[0].track.id,"first-melody");
  assert.equal(items[1].track.id,"eternal");
  assert.equal(items.slice(0,3).length,3);
  assert.ok(items.length>3);
  assert.match(code,/expanded \? featuredTracks : featuredTracks\.slice\(0, 3\)/);
});
test("Sans sortie du mois, toutes les tracks sont conservees",()=>{
  const {flattenArtistTracks,artistBestTracks}=setup();
  const items=artistBestTracks(flattenArtistTracks([{publishedAt:"2026-09-10",tracks:[{id:"a",downloads:1},{id:"b",downloads:8}]}]));
  assert.deepEqual(Array.from(items,x=>x.track.id),["b","a"]);
});
