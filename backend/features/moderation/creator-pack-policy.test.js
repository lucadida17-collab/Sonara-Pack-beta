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
  let checkups = 0;
  const route = localRoute('app.post("/api/creator/packs/bulk",', 'app.get("/api/packs/pending",', {
    packsPath: "fixtures", readJsonArray: () => [draft], writeJsonArray: () => saved++,
    isPackHiddenByModeration: () => false, creatorPackBelongsTo: () => true,
    commercialPolicy: { canAccessContentType: () => true }, isAudioCreatorCandidate: () => true,
    creatorPackWasPublished: () => false, deleteLocalPackNotifications: () => {},
    createLocalFounderNotification: () => notified++,
    localRightsCheckup: { enqueue: () => checkups++ },
  });
  const body = { accountId:"artist-fixture", action:"publish", packIds:["p1"] };
  assert.equal((await route({ body })).code, 422);
  assert.equal(saved, 0);
  assert.equal(checkups, 0);
  draft.creator_attestation = true;
  assert.equal((await route({ body })).code, 200);
  assert.equal(draft.status, "pending");
  assert.equal(saved, 1);
  assert.ok(notified <= 1);
  assert.equal(checkups, 1);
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


test("global plus optional track purposes yield one category each without mutating tracks",()=>{
  const P=require("./creator-pack-policy");
  const candidate={...pack,tracks:[{id:"t1"},{id:"t2"},{id:"t3"}]};
  const rawTracks=JSON.stringify(candidate.tracks);
  const items=[{trackId:"t1",usage:"gaming_tech"},{trackId:"t2",usage:"gaming_tech"},{trackId:"t3",usage:"urban_energy"}];
  assert.equal(P.setPackSituation(candidate,"cinematic_emotion",true,items),null);
  assert.deepEqual(P.catalogueUsageIds(candidate),["cinematic_emotion","gaming_tech","urban_energy"]);
  assert.deepEqual(P.catalogueTrackUsages(candidate),items);
  assert.equal(JSON.stringify(candidate.tracks),rawTracks);
  for(const invalid of [[{trackId:"foreign",usage:"gaming_tech"}],[{trackId:"t1",usage:"wrong"}],[{trackId:"t1",usage:"gaming_tech"},{trackId:"t1",usage:"urban_energy"}],null]){
    assert.equal(P.setPackSituation(candidate,"podcast_chill",true,invalid).code,"PACK_TRACK_USAGE_INVALID");
    assert.equal(candidate.creator_usage,"cinematic_emotion");
    assert.deepEqual(candidate.creator_track_usages,items);
  }
  assert.equal(P.setPackSituation(candidate,"podcast_chill",true),null);
  assert.equal(candidate.creator_track_usages.length,3);
  assert.equal(P.setPackSituation(candidate,"cinematic_emotion",true,[]),null);
  assert.deepEqual(P.catalogueUsageIds(candidate),["cinematic_emotion"]);
  assert.equal(P.catalogueUsageIds({tracks:candidate.tracks,creator_track_usages:items}).length,0);
});
test("PATCH local records global and track situations atomically, rejects foreign tracks",async()=>{
  const candidate={...pack,id:"p1",tracks:[{id:"t1"},{id:"t2"}]};
  let saves=0;
  const route=localRoute('app.patch("/api/creator/packs/:id/situation",','app.patch("/api/creator/packs/:id/license-duration",',{
    packsPath:"fixture",readJsonArray:()=>[candidate],writeJsonArray:()=>saves++,
    creatorPackBelongsTo:(_pack,id)=>id==="artist",isPackHiddenByModeration:()=>false,isAudioCreatorCandidate:()=>true
  });
  const request={params:{id:"p1"},sonaraIdentity:{accountId:"artist"},body:{accountId:"artist",creator_usage:"cinematic_emotion",creator_attestation:true,creator_track_usages:[{trackId:"t1",usage:"gaming_tech"}]}};
  assert.equal((await route({...request,body:{...request.body,creator_track_usages:[{trackId:"foreign",usage:"gaming_tech"}]}})).code,422);
  assert.equal(saves,0);
  assert.equal((await route({...request,sonaraIdentity:{accountId:"other"}})).code,403);
  const response=await route(request);
  assert.equal(response.code,200);
  assert.deepEqual(JSON.parse(JSON.stringify(response.body.creator_usages)),["cinematic_emotion","gaming_tech"]);
  assert.equal(candidate.tracks[0].creator_usage,undefined);
  assert.equal(saves,1);
});
test("Explorer secondary categories open the whole pack with the matching track id",()=>{
  const fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
  const source=fs.readFileSync(path.resolve(__dirname,"../../../app/js/components/navigation/creator-explorer.js"),"utf8");
  const start=source.indexOf("  const matchesSituation = "),end=source.indexOf("  async function load()",start);
  const helpers=vm.runInNewContext(`(function(){${source.slice(start,end)};return{matchesSituation,explorerPackLink}})()`,{encodeURIComponent});
  const p={id:"p1",creator_usage:"cinematic_emotion",creator_usages:["cinematic_emotion","gaming_tech"],creator_track_usages:[{trackId:"t1",usage:"gaming_tech"},{trackId:"t2",usage:"gaming_tech"}],tracks:[{id:"t1"},{id:"t2"}]};
  assert.equal(helpers.matchesSituation(p,"gaming_tech"),true);
  assert.equal(helpers.matchesSituation(p,"podcast_chill"),false);
  assert.equal(helpers.explorerPackLink(p,"cinematic_emotion"),p);
  assert.equal(helpers.explorerPackLink(p,"gaming_tech").packLink,"/app/pages/catalog/pack.html?id=p1&trackId=t1&situation=gaming_tech");
});


test("Mongo situation route writes validated metadata only, never overwrites tracks",async()=>{
  const fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
  const source=fs.readFileSync(path.resolve(__dirname,"../../../server.js"),"utf8");
  const start=source.indexOf('app.patch("/api/creator/packs/:id/situation"'),end=source.indexOf('app.patch("/api/creator/packs/:id/preview"',start);
  assert.ok(start>=0&&end>start);
  const P=require("./creator-pack-policy"); let route,updates=[];
  const item={...pack,id:"p1",_id:"mongo-id",tracks:[{id:"t1"},{id:"t2"}]};
  vm.runInNewContext(source.slice(start,end),{app:{patch(_route,fn){route=fn;}},packsCollection:{findOne:async()=>item,updateOne:async(filter,update)=>{updates.push({filter,update});return{matchedCount:1};}},creatorPackBelongsTo:(_pack,id)=>id==="artist",isAudioCreatorCandidate:()=>true,creatorPackPolicy:P,Date,String});
  async function invoke(request){ const response={code:200,status(code){this.code=code;return this;},json(body){this.body=body;return this;}}; await route(request,response);return response; }
  const request={params:{id:"p1"},sonaraIdentity:{accountId:"artist"},body:{accountId:"artist",creator_usage:"cinematic_emotion",creator_attestation:true,creator_track_usages:[{trackId:"t1",usage:"gaming_tech"}]}};
  assert.equal((await invoke({...request,sonaraIdentity:{accountId:"intruder"}})).code,403);
  assert.equal((await invoke({...request,body:{...request.body,creator_track_usages:[{trackId:"other",usage:"gaming_tech"}]}})).code,422);
  assert.equal(updates.length,0);
  assert.equal((await invoke(request)).code,200);
  assert.equal(updates.length,1);
  assert.equal(updates[0].update.$set.tracks,undefined);
  assert.equal(updates[0].update.$set.creator_track_usages[0].trackId,"t1");
});

test("Content ID: confirmation stricte et preuve datee par le serveur", () => {
  const {recordContentIdAttestation, CONTENT_ID_ATTESTATION_VERSION} = require("./creator-pack-policy");
  for (const value of [undefined, false, "true", 1]) {
    const candidate = {...pack, content_id_attestation:value, content_id_attestation_record:{accepted:true}};
    assert.equal(recordContentIdAttestation(candidate).code, "PACK_CONTENT_ID_ATTESTATION_REQUIRED");
    assert.equal(candidate.content_id_attestation_record, undefined);
  }
  const candidate = {...pack,content_id_attestation:true,content_id_attestation_record:{acceptedAt:"fake"}};
  const now = new Date("2026-12-23T07:00:00Z");
  assert.equal(recordContentIdAttestation(candidate, now), null);
  assert.deepEqual(candidate.content_id_attestation_record,{accepted:true,version:CONTENT_ID_ATTESTATION_VERSION,acceptedAt:now.toISOString()});
  assert.equal(recordContentIdAttestation({...candidate,tracks:[{rightsInfo:{management:"content_id"}}]}).code,"PACK_CONTENT_ID_CONFLICT");
  assert.equal(isCreatorCataloguePack(pack), true);
});


test("signalement créateur Content ID : ticket et incident Founder sans sanction automatique",async()=>{
  const {prepareCreatorPackReport}=require("./creator-pack-report");
  let saved=null, notification=null, incidentInput=null;
  const published={...pack,id:"p1",artistId:"artist1",tracks:[{id:"track1"}]};
  const route=localRoute('app.post("/api/support/tickets",','app.get("/api/support/tickets/:accountId",',{
    supportTicketsPath:"tickets",packsPath:"packs",crypto,prepareCreatorPackReport,parseReportProof:require("./report-private-proof").parseReportProof,
    readJsonArray:p=>p==="packs"?[published]:[],writeJsonArray:(_p,v)=>saved=v,
    licenseProtection:{createIncident:async input=>{incidentInput=input;return {...input,incidentId:"test-incident",status:"PENDING"};}},
    createLocalFounderNotification:event=>notification=event
  });
  const identity={accountId:"buyer",rootId:"root-buyer",account:{pseudo:"Créateur",role:"user"}};
  const body={accountId:"buyer",category:"creator_pack_report",subject:"Signalement créateur",packId:"p1",trackId:"track1",reportReason:"content_id",externalPlatform:"YouTube",message:"Une revendication automatique est apparue."};
  assert.equal((await route({body})).code,403);
  assert.equal((await route({body:{...body,accountId:"other"},sonaraIdentity:identity})).code,403);
  assert.equal((await route({body:{...body,trackId:"another"},sonaraIdentity:identity})).code,400);
  assert.equal(saved,null);
  assert.equal((await route({body,sonaraIdentity:identity})).code,400);
  assert.equal((await route({body:{...body,evidence:"TEST FICTIF – référence 123"},sonaraIdentity:identity})).code,201);
  assert.equal(incidentInput.incidentType,"CONTENT_ID_CLAIM");
  assert.equal(incidentInput.reporterAccountId,"buyer");
  assert.equal(incidentInput.reportedAccountId,"artist1");
  assert.equal(saved[0].incidentId,"test-incident");
  assert.equal(saved[0].rightsIncident.status,"PENDING");
  assert.equal(saved[0].rootUserId,"root-buyer");
  assert.equal(notification.type,"license_incident");
  assert.equal(published.status,"approved");
});

test("dossier créateur : motifs contrôlés, refus du pack invisible et lien dangereux",()=>{
 const {prepareCreatorPackReport}=require("./creator-pack-report");
 const identity={accountId:"u"};
 const body={accountId:"u",packId:"p",message:"Signalement à vérifier",reportReason:"format"};
 const pack={id:"p",status:"approved",artistId:"a"};
 assert.equal(prepareCreatorPackReport({identity,pack,body}).incident.incidentType,"CREATOR_PACK_POLICY_VIOLATION");
 assert.equal(prepareCreatorPackReport({identity,pack,body:{...body,reportReason:"rights_ai"}}).incident.incidentType,"OTHER_RIGHTS_VIOLATION");
 assert.equal(prepareCreatorPackReport({identity,pack:{...pack,moderationHidden:true},body}).status,404);
 assert.equal(prepareCreatorPackReport({identity,pack,body:{...body,externalUrl:"javascript:alert(1)"}}).status,400);
 assert.equal(prepareCreatorPackReport({identity,pack,body:{...body,reportReason:"content_id"}}).status,400);
});
