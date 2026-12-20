const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const { registerBetaDemo } = require("./beta-demo");

test("démo bêta MAIN : écoute dérivée, un seul titre, choix protégé et validation du catalogue", async t => {
  const app = express();
  app.use(express.json());
  const pack = { id:"pack_1797717650119", title:"ETERNAL ( TRAILER VERSION )", artist:"Luca Dida", tracks:[
    { id:"pack_1797717650119-1", title:"ETERNAL (TRAILER VERSION)", audioName:"private/source.mp3" },
    { id:"alternative", title:"Autre morceau", audioName:"private/other.mp3" }
  ] };
  let packs = [pack], current = null, enabled = true;
  registerBetaDemo({
    app, environment:"main", isEnabled:() => enabled, getPacks:async () => packs,
    resolveCover:() => "", store:{ read:async () => current, write:async selection => { current = { selection }; } },
    requireFounderKey(req, res, next) { if (req.get("x-test-founder")) next(); else res.status(401).end(); }
  });
  const server = await new Promise(resolve => { const instance = app.listen(0, "127.0.0.1", () => resolve(instance)); });
  t.after(() => server.close());
  const root = "http://127.0.0.1:" + server.address().port;
  const demo = "/api/public/beta-demo", admin = "/api/founder/beta-demo", listen = demo + "/listen";
  const request = (route, options) => fetch(root + route,options);
  const headers = { "x-test-founder":"1", "x-founder-environment":"main", "content-type":"application/json" };
  const initial = await (await request(demo)).json();
  assert.equal(initial.demo.fullPath,listen);
  assert.match(initial.demo.previewPath, /\/api\/media\/preview/);
  assert.doesNotMatch(JSON.stringify(initial), /private|source\.mp3/);
  const range = await request(listen,{headers:{range:"bytes=0-63"}});
  assert.equal(range.status,206);
  assert.equal(range.headers.get("content-type"),"audio/mpeg");
  assert.equal((await range.arrayBuffer()).byteLength,64);
  assert.equal((await request(admin)).status,401);
  assert.equal((await request(admin,{headers:{...headers,"x-founder-environment":"test"}})).status,409);
  const choices = await (await request(admin,{headers})).json();
  assert.deepEqual(choices.choices[0].tracks.map(track => track.fullDemo),[true,false]);
  const choose = trackId => request(admin,{method:"PATCH",headers,body:JSON.stringify({packId:pack.id,trackId})});
  assert.equal((await choose("non-public")).status,422);
  assert.equal((await choose("alternative")).status,200);
  assert.equal((await (await request(demo)).json()).demo.fullPath,undefined);
  assert.equal((await request(listen)).status,404);
  assert.equal((await choose(pack.tracks[0].id)).status,200);
  packs = [];
  assert.equal((await request(listen)).status,404);
  packs = [pack];
  enabled = false;
  assert.equal((await request(listen)).status,404);
});

test("les nouvelles origines locales ne permettent que la lecture de la démo publique", () => {
  const { allowLocalBetaOrigin } = require("./beta-demo");
  const guest = require("../../../app/js/growth/beta-guest");
  const demo = "/api/public/beta-demo";
  const interfaces = { overlay:[{ family:"IPv4", address:"100.70.196.80" }] };
  assert.equal(guest.guestApi({hostname:"100.70.196.80",protocol:"http:"}).origin,"http://100.70.196.80:3001");
  assert.equal(allowLocalBetaOrigin("GET",demo,"http://100.70.196.80:5500",interfaces),true);
  assert.equal(allowLocalBetaOrigin("HEAD",demo+"/listen","http://localhost:5499",interfaces),true);
  assert.equal(allowLocalBetaOrigin("GET",demo,"http://100.70.196.81:5500",interfaces),false);
  assert.equal(allowLocalBetaOrigin("GET","/api/founder/beta-demo","http://100.70.196.80:5500",interfaces),false);
  assert.equal(allowLocalBetaOrigin("POST",demo,"http://100.70.196.80:5500",interfaces),false);
});
