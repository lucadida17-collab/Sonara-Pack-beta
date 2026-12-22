"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { USAGES, publicationIssue, isCreatorCataloguePack } = require("./creator-pack-policy");
const pack = { title:"Beat hip-hop pour vidéo", creator_usage:"urban_energy", creator_attestation:true, pack_destination:"creator_pack", status:"approved" };
test("accepts all seven usages and ordinary credit / creator beats", () => {
  assert.equal(Object.keys(USAGES).length, 7);
  for (const creator_usage of Object.keys(USAGES))
    assert.equal(publicationIssue({ ...pack, creator_usage, description:"Prod by Luca" }), null);
});
test("blocks targeted expressions in title and description", () => {
  for (const title of ["Pop TYPE-BEAT", "Instru Ráp", "Lease Beat"])
    assert.equal(publicationIssue({ ...pack, title }).code, "PACK_TYPE_BEAT");
  assert.equal(publicationIssue({ ...pack, description:"free for profit" }).code, "PACK_TYPE_BEAT");
});
test("fails closed in creator feed without withdrawing historical access", () => {
  assert.equal(isCreatorCataloguePack(pack), true);
  for (const changes of [{creator_attestation:"true"}, {creator_usage:"__proto__"}, {pack_destination:"artist_beat"}, {pack_destination:undefined}, {status:"pending"}])
    assert.equal(isCreatorCataloguePack({ ...pack, ...changes }), false);
  assert.equal(publicationIssue({ ...pack, creator_attestation:undefined }, {requireAttestation:false}), null);
});


const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const crypto = require("node:crypto");
const creatorPolicy = require("./creator-pack-policy");
const serverSource = fs.readFileSync(path.join(__dirname, "../../../server-local.js"), "utf8");

function localRoute(first, next, vars) {
  const start = serverSource.indexOf(first);
  const end = serverSource.indexOf(next, start + first.length);
  assert.ok(start >= 0 && end > start);
  let fn;
  vm.runInNewContext(serverSource.slice(start, end), {
    app: { get: (_url, cb) => { fn = cb; }, post: (_url, cb) => { fn = cb; }, patch: (_url, cb) => { fn = cb; } },
    creatorPackPolicy: creatorPolicy,
    console,
    ...vars,
  });
  return async request => {
    const reply = { code: 200, status(code) { this.code = code; return this; }, json(value) { this.body = value; return this; } };
    await fn(request, reply);
    return reply;
  };
}

test("Accueil strict sépare destination et validation sans retirer les accès historiques", async () => {
  const route = localRoute('app.get("/api/packs",', 'app.get("/api/packs/:id/resources', {
    packsPath: "fixtures", readJsonArray: () => [pack, { ...pack, creator_usage: null }, { ...pack, pack_destination: "artist_beat" }],
    buildLocalPublicCatalogueContext: () => ({}), isPackHiddenByModeration: () => false,
    commercialPolicy: { paymentsActive: false }, enrichLocalPublicCataloguePack: p => p,
    mediaSafety: { catalogue: async (_req, packs) => packs }, creatorCatalogueFilter: () => true,
  });
  assert.equal((await route({ query:{ surface:"creator_home" } })).body.packs.length, 1);
  assert.equal((await route({ query:{ surface:"creator_explorer" } })).body.packs.length, 1);
  assert.equal(isCreatorCataloguePack({ ...pack, contentType:"midi" }), false);
  assert.equal((await route({ query:{} })).body.length, 3);
});

test("republication refusée sans attestation et acceptée avec les métadonnées", async () => {
  const draft = { ...pack, id: "p1", status: "draft", creator_attestation: false };
  let saved = 0;
  let notified = 0;
  const route = localRoute('app.post("/api/creator/packs/bulk",', 'app.get("/api/packs/pending",', {
    packsPath: "fixtures", readJsonArray: () => [draft], writeJsonArray: () => saved++,
    isPackHiddenByModeration: () => false, creatorPackBelongsTo: () => true,
    commercialPolicy: { canAccessContentType: () => true }, isAudioCreatorCandidate: () => true,
    creatorPackWasPublished: () => false, deleteLocalPackNotifications: () => {},
    createLocalFounderNotification: () => notified++,
  });
  const body = { accountId:"artist-fixture", action:"publish", packIds:["p1"] };
  assert.equal((await route({ body })).code, 422);
  assert.equal(saved, 0);
  draft.creator_attestation = true;
  assert.equal((await route({ body })).code, 200);
  assert.equal(draft.status, "pending");
  assert.equal(saved, 1);
  assert.ok(notified <= 1);
});

test("le signalement de format est un ticket support relié au pack, pas un litige de droits", async () => {
  let payload;
  let notification;
  const route = localRoute('app.post("/api/support/tickets",', 'app.get("/api/support/tickets/:accountId",', {
    supportTicketsPath: "tickets", packsPath: "packs", crypto,
    readJsonArray: p => p === "packs" ? [{ ...pack, id:"demo-pack" }] : [],
    writeJsonArray: (_p,value) => { payload=value; },
    createLocalFounderNotification: event => { notification=event; },
  });
  const body = { accountId:"test-fixture", category:"creator_pack_format", packId:"demo-pack", subject:"Format audio", message:"Tag audible" };
  assert.equal((await route({ body:{ ...body, packId:"absent" }, sonaraIdentity:{accountId:"test-fixture"} })).code, 400);
  assert.equal(payload, undefined);
  assert.equal((await route({ body, sonaraIdentity:{accountId:"test-fixture"} })).code, 201);
  assert.equal(payload[0].incidentId, null);
  assert.equal(payload[0].packId, "demo-pack");
  assert.equal(payload[0].reportReason, creatorPolicy.REPORT_LABEL);
  assert.equal(notification.type, "support");
});



test("une seule situation globale malgré des métadonnées historiques par track",()=>{
  const P=require("./creator-pack-policy");
  const pack={title:"Eternal",creator_usage:"cinematic_emotion",creator_attestation:true,pack_destination:P.CREATOR,status:"approved",tracks:[{id:"1",creator_usage:"gaming_tech"},{id:"2",creator_usage:"podcast_chill"}]};
  const tracks=JSON.stringify(pack.tracks);
  assert.deepEqual(P.catalogueUsageIds(pack),["cinematic_emotion"]);
  assert.equal(P.setPackSituation(pack,"gaming_tech",true),null);
  assert.deepEqual(P.catalogueUsageIds(pack),["gaming_tech"]);
  assert.equal(JSON.stringify(pack.tracks),tracks);
  assert.equal(P.setPackSituation(pack,"wrong",true).code,"PACK_CREATOR_USAGE_INVALID");
  assert.equal(P.setPackSituation(pack,"podcast_chill",false).code,"PACK_CREATOR_ATTESTATION_REQUIRED");
  assert.deepEqual(P.catalogueUsageIds(pack),["gaming_tech"]);
  assert.deepEqual(P.catalogueUsageIds({tracks:pack.tracks}),[]);
  assert.equal(P.setPackSituation({...pack,pack_destination:P.ARTIST_BEAT},"gaming_tech",true).code,"PACK_DESTINATION_UNAVAILABLE");
});

test("PATCH local classe exclusivement le pack et refuse les anciens clients par track",async()=>{
  const candidate={...pack,id:"p1",tracks:[{id:"t1",creator_usage:"podcast_chill"},{id:"t2"}]};
  let saves=0;
  const route=localRoute('app.patch("/api/creator/packs/:id/situation",','app.patch("/api/creator/packs/:id/license-duration",',{
    packsPath:"fixture",readJsonArray:()=>[candidate],writeJsonArray:()=>saves++,
    creatorPackBelongsTo:(_pack,id)=>id==="artist",isPackHiddenByModeration:()=>false,isAudioCreatorCandidate:()=>true
  });
  const request={params:{id:"p1"},sonaraIdentity:{accountId:"artist"},body:{accountId:"artist",creator_usage:"gaming_tech",creator_attestation:true}};
  assert.equal((await route({...request,sonaraIdentity:{accountId:"other"}})).code,403);
  assert.equal((await route({...request,body:{...request.body,trackId:"t1"}})).code,422);
  assert.equal(saves,0);
  assert.equal((await route(request)).body.creator_usage,"gaming_tech");
  assert.equal(candidate.creator_usage,"gaming_tech");
  assert.equal(candidate.tracks[0].creator_usage,"podcast_chill");
  assert.equal(saves,1);
});
