const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { registerFounderSheetFeed } = require("./backend/features/growth/founder-sheet-feed");
const { dayKey, buildPlatformGrowth } = require("./backend/features/growth/platform-growth");
const token = "ab".repeat(32);
const TZ = "Europe/Paris";
const earlier = new Date(Date.now() - 3 * 86400000).toISOString();
const day = dayKey(earlier, TZ);
const email = "not-for-export@example.test";
const mockPacks = [
  { id: "one", status: "approved", publishedAt: earlier, artistId: "artist" },
  { id: "one", status: "approved", publishedAt: earlier, artistId: "artist" },
  { id: "two", status: "approved", publishedAt: earlier, artistId: "staff" },
  { id: "three", status: "pending", publishedAt: earlier, artistId: "artist" }
];
let payload;

test("Export MAIN limité aux chiffres et aux jours clos", async () => {
  let handler;
  const app = {get(path, h) { handler = h; assert.equal(path, "/api/founder-monitoring/daily-totals"); }};
  const getAccounts = async () => [{accountId:"artist",role:"artist",createdAt: earlier,email}];
  const args = {app, timeZone:TZ, internalIds:new Set(["staff"]), getPacks:async()=>mockPacks,
    buildStats:(now,packs)=>buildPlatformGrowth({environment:"main",getAccounts,getPacks:async()=>packs,now,timeZone:TZ}),dayKey};
  registerFounderSheetFeed({...args,environment:"test",token});
  registerFounderSheetFeed({...args,environment:"main",token:""});
  assert.equal(handler, undefined);
  registerFounderSheetFeed({...args,environment:"main",token});
  const call = async (value) => {
    let response, code = 200;
    const headers = {};
    const res = { set:(k,v)=>{headers[k]=v;}, json:v=>{response=v;}, sendStatus:c=>{code=c;},
      status(c){ code=c; return this; } };
    await handler({get:()=>value}, res);
    return {response,code,headers};
  };
  assert.equal((await call("")).code, 401);
  assert.equal((await call("Bearer " + "ba".repeat(32))).code, 401);
  const out = await call("Bearer " + token);
  assert.equal(out.code, 200);
  assert.equal(out.headers["Cache-Control"],"private, no-store");
  payload = out.response;
  assert.equal(payload.days.length,13);
  assert.ok(payload.days.every(r=>r.date < dayKey(new Date(),TZ)));
  assert.deepEqual(payload.days.find(r=>r.date===day),{date:day,newUsers:1,newArtists:1,returningUsers:0,publishedPacks:1});
  assert.ok(!JSON.stringify(payload).includes(email));
});

test("Synchronisation répétable, pas d’écrasement quand la source échoue", () => {
  let responseStatus = 200, written = [], status = "";
  const header = ["Date", "Nouveaux comptes", "Nouveaux artistes", "Comptes revenus", "Packs publiés"];
  const fakeSheet = {
    getLastRow:()=>8+written.length,
    getRange:(row, col, n, width)=> row==="B5" ? {setValue:v=>status=v} : {
      getDisplayValues:()=>[header], getValues:()=>written,
      setNumberFormat:()=>{}, setValues:v=>{written=v;}
    }
  };
  const globals = {
    LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock:()=>{}})},
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>({
      FOUNDER_STATS_URL:"https://example.test/api/founder-monitoring/daily-totals",
      FOUNDER_STATS_SHEET_READ_TOKEN:token, FOUNDER_SPREADSHEET_ID:"x".repeat(32)
    })[k]})},
    UrlFetchApp:{fetch:()=>({getResponseCode:()=>responseStatus,getContentText:()=>JSON.stringify(payload)})},
    Utilities:{formatDate:d=>dayKey(d,TZ)},
    SpreadsheetApp:{openById:()=>({getSheetByName:()=>fakeSheet}),flush:()=>{}}
  };
  const ctx=vm.createContext(globals);
  vm.runInContext(fs.readFileSync(__dirname+"/Founder-Statistiques.gs","utf8"),ctx);
  ctx.synchroniserFounder(); ctx.synchroniserFounder();
  assert.equal(written.length,13);
  const before=JSON.stringify(written);
  responseStatus=503;
  assert.throws(()=>ctx.synchroniserFounder(),/503/);
  assert.equal(JSON.stringify(written),before);
  assert.match(status,/Dernière synchronisation/);
});
