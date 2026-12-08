"use strict";
const http = require("node:http");
const assert = require("node:assert/strict");
const { randomBytes, createHash } = require("node:crypto");
const { once } = require("node:events");
const { registerFounderReader } = require("./backend/features/growth/founder-reader");

const seed = randomBytes(32).toString("hex");
const headers = {authorization: "Bearer " + seed};
const routes = new Map(), app = {get:(p,h) => routes.set("GET "+p,h),post:(p,h) => routes.set("POST "+p,h)};
const date = "2026-12-07T08:18:00.000Z";
const stats = {
  environment:"main", timeZone:"Europe/Paris", generatedAt:date, trackedAccounts:15,
  points:Array.from({length:14},(_,i)=>({date:"2026-12-"+String(i+1).padStart(2,"0"),newUsers:1,newArtists:1,returningUsers:5,returningArtists:2,revenueCents:10000,email:"private@example.invalid"})),
  downloads:{packs:5,tracks:15,uniqueAccounts:4,internal:"private"}, accounts:["private"]
};
const seo = {environment:"main", summary:{indexed:10,total:12}, lastInspectionAt:date,
  performance:{clicks:20,impressions:800,fetchedAt:date,startDate:"2026-11-09",endDate:"2026-12-06",token:"private"}};
let calls=0;
assert.equal(registerFounderReader({app, environment:"test",token:seed}), false);
assert.equal(registerFounderReader({app, environment:"main",token:"invalid"}), false);
assert.equal(routes.size,0);
assert.equal(registerFounderReader({app, environment:"main",token:seed,loadStats:async()=>{calls++;return stats;},loadSeo:async()=>seo}),true);
const server = http.createServer((request,response)=>{
  const send=(content, type)=>{if(type)response.setHeader("Content-Type",type);response.end(content);};
  const res = {
    set:(k,v)=>response.setHeader(k,v), removeHeader:k=>response.removeHeader(k),
    type:()=>({send:html=>send(html,"text/html; charset=utf-8")}),
    json:value=>send(JSON.stringify(value),"application/json"),
    status:n=>{response.statusCode=n;return res;},sendStatus:n=>{response.statusCode=n;response.end();}
  };
  const path = new URL(request.url,"http://127.0.0.1").pathname;
  const handler = routes.get(request.method+" "+path);
  if (!handler) return res.sendStatus(404);
  void handler({get:k=>request.headers[k]},res);
});
async function run(){
  server.listen(0,"127.0.0.1");await once(server,"listening");
  const base="http://127.0.0.1:"+server.address().port;
  const api=base+"/api/founder-reader/v1/overview";
  try{
    const page=await fetch(base+"/founder-reader");
    assert.equal(page.status,200);
    const html=await page.text();
    const inline=html.match(/<script>([\s\S]*?)<\/script>/)[1];
    const hash=createHash("sha256").update(inline).digest("base64");
    assert.ok(page.headers.get("content-security-policy").includes(hash));
    assert.ok(!html.includes(seed));
    assert.equal((await fetch(api)).status,401);
    assert.equal((await fetch(api,{headers:{authorization:"Bearer "+randomBytes(32).toString("hex")}})).status,401);
    assert.equal(calls,0);
    const [a,b]=await Promise.all([fetch(api,{headers}),fetch(api,{headers})]);
    assert.equal(a.status,200);assert.equal(b.status,200);assert.equal(calls,1);
    assert.equal(a.headers.get("cache-control"),"private, no-store");
    const view=await a.json();
    assert.equal(view.stats.days.length,14);
    assert.equal(view.stats.days[0].returningArtists,2);
    assert.equal(view.seo.pages.indexed,10);
    assert.equal(view.seo.searchConsole.clicks,20);
    const returned=JSON.stringify(view);
    assert.doesNotMatch(returned,/revenue|email|private|internal|token/i);
    assert.equal((await fetch(api,{method:"POST",headers})).status,404);
    const login = base + "/api/founder-reader/v1/session";
    assert.equal((await fetch(login,{method:"POST"})).status,401);
    assert.equal((await fetch(login,{method:"POST",headers:{...headers,"sec-fetch-site":"cross-site"}})).status,403);
    const auth = await fetch(login,{method:"POST",headers});
    assert.equal(auth.status,204);
    const cookie = auth.headers.get("set-cookie");
    assert.match(cookie,/Max-Age=31536000; Secure; HttpOnly; SameSite=Strict$/);
    assert.ok(!cookie.includes(seed));
    const pair = cookie.split(";")[0];
    assert.equal((await fetch(api,{headers:{cookie:pair}})).status,200);
    assert.equal((await fetch(api,{headers:{cookie:pair.slice(0,-1)+(pair.endsWith("a")?"b":"a")}})).status,401);
    const now = Date.now;
    try {
      Date.now = () => now() + 364*24*60*60*1000;
      assert.equal((await fetch(api,{headers:{cookie:pair}})).status,200);
      Date.now = () => now() + 366*24*60*60*1000;
      assert.equal((await fetch(api,{headers:{cookie:pair}})).status,401);
    } finally { Date.now = now; }
    registerFounderReader({app, environment:"main",token:randomBytes(32).toString("hex"),loadStats:async()=>stats,loadSeo:async()=>seo});
    assert.equal((await fetch(api,{headers:{cookie:pair}})).status,401);
    assert.equal((await fetch(api,{headers})).status,401);
    console.log("OK : MAIN agrégé, SEO, session autorisée 365 j, cookie altéré/expiré/refusé après rotation, aucune écriture des données.");
  }finally{server.close();}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
