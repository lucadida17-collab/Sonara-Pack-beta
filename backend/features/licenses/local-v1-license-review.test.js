"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const engine = require("./local-v1-license-review");
const license = require("./pack-license");
const { updateLocalV1PaymentReadyOnModeration } = require("../finance/local-v1-checkout");
const { createLicenseProtection } = require("./license-protection");
const { LocalV1EvidenceStore } = require("./local-v1-evidence-store");
const os = require("node:os");
const project = path.resolve(__dirname,"../../..");
const source = fs.readFileSync(path.join(project,"server-local.js"),"utf8");
const valid = () => license.defaultPackLicense();
const policy = {environment:"local",mode:"COMMERCIAL",paymentsActive:true,canAccessContentType:()=>true};
const note = "Clauses lues et vérifiées par la modération.";
function makePack(status="approved", terms="") {return {id:"pack1",artistId:"artist1",title:"Pack test",status,paymentReady:status==="approved",license:{...valid(),id:"pack1:license:v1",customTerms:terms},tracks:[{id:"t1",title:"Track"}]};}
function fixture(t, pack=makePack(), commercialPolicy=policy) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"sonara-review-"));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const service=createLicenseProtection({environment:"local",store:new LocalV1EvidenceStore({dataDir:dir})});
  let records=[structuredClone(pack)], notifications=[], routes={};
  const store={packs:()=>records,notifications:()=>notifications};
  const sandbox={...license,localLicenseReview:engine,commercialPolicy,licenseProtection:service,updateLocalV1PaymentReadyOnModeration,
    humanCreationModeration:require("../moderation/human-creation"),
    console, Date, String, Boolean, Array, JSON, app:{patch:(route,...handlers)=>{routes[route]=handlers.at(-1)},locals:{}},packsPath:"packs",founderNotificationsPath:"notifications",
    requireFounderKey:()=>{},readJsonArray:key=>structuredClone(store[key]()),writeJsonArray:(key,value)=>{if(key==="packs")records=structuredClone(value);else notifications=structuredClone(value)},
    isPackHiddenByModeration:p=>p.moderationHidden===true,creatorPackBelongsTo:(p,id)=>p.artistId===id,createLocalFounderNotification:n=>notifications.push(structuredClone(n)),
    deleteLocalPackNotifications:id=>{notifications=notifications.filter(n=>String(n.entityId)!==String(id))},createModerationDecisionNotice:()=>{},frontUrl:"http://localhost:5500"};
  const cut=(a,b)=>{const start=source.indexOf(a);assert.ok(start>=0);const end=source.indexOf(b,start+a.length);assert.ok(end>start);return source.slice(start,end)};
  vm.createContext(sandbox);
  vm.runInContext(cut('app.patch("/api/creator/packs/:id/license"','\napp.patch(\n  "/api/creator/packs/:id"'),sandbox);
  vm.runInContext(cut('function clearLocalLicenseReviewNotifications(','\nfunction checkServerFiles()'),sandbox);
  vm.runInContext(cut('app.patch(\n  "/api/founder/moderation/:type/:id/status"','\nfunction normalizeLocalModerationOwnerIds'),sandbox);
  function call(route,body,params={id:"pack1"}) {const res={statusCode:200,status(n){this.statusCode=n;return this},json(obj){this.body=structuredClone(obj);return this}};return Promise.resolve(routes[route]({params,body},res)).then(()=>res);}
  const edit=(value,artistId="artist1")=>call("/api/creator/packs/:id/license",{accountId:artistId,license:value});
  const decide=(status,id,reason=note,founder=false,rightsReviewNote)=>call(founder?"/api/founder/moderation/:type/:id/status":"/api/packs/:id/status",{status,licenseReviewId:id,reason,rightsReviewNote},{id:"pack1",type:"packs"});
  return {service,edit,decide,pack:()=>structuredClone(records[0]),notifications:()=>structuredClone(notifications)};
}
test("standard Sonara valide; contrôle réservé à LOCAL V1",()=>{assert.equal(engine.assessLicense(valid()).valid,true);assert.equal(engine.assessLicense(valid()).requiresLicenseReview,false);assert.equal(engine.enabled(policy),true);for(const environment of ["main","test"])assert.equal(engine.enabled({...policy,environment}),false);assert.equal(engine.enabled({...policy,mode:"PRE_V1"}),false)});
test("contradictions structurées : commercial désactivé + publicité, monétisation ou travail client",()=>{for(const key of ["advertising","monetization","clientWork"]){const l=valid();Object.assign(l.permissions,{commercialProjects:false,advertising:false,monetization:false,clientWork:false,[key]:true});const a=engine.assessLicense(l);assert.equal(a.valid,false);assert.ok(a.issues.some(x=>x.fields?.includes(key)))}});
test("commercial non monétisé licite; publicité sans monétisation déclenche une revue",()=>{const l=valid();l.permissions.monetization=false;l.permissions.advertising=false;assert.equal(engine.assessLicense(l).valid,true);assert.equal(engine.assessLicense(l).requiresLicenseReview,false);l.permissions.advertising=true;assert.equal(engine.assessLicense(l).valid,true);assert.equal(engine.assessLicense(l).requiresLicenseReview,true)});
test("clause identique en permission et restriction (casse/espaces) bloquée",()=>{const l={...valid(),customPermissions:["Usage publicitaire"],customRestrictions:["  USAGE   publicitaire  "]};assert.equal(engine.assessLicense(l).valid,false);assert.equal(engine.assessLicense(l).issues[0].code,"DUPLICATE_CUSTOM_CLAUSE")});
test("tout texte libre non vide demande une revue, sans prétendre comprendre la sémantique",()=>{for(const [k,v] of [["customTerms","Pas de politique"],["customPermissions",["usage additionnel"]],["customRestrictions",["usage interdit"]]])assert.equal(engine.assessLicense({...valid(),[k]:v}).requiresLicenseReview,true);assert.equal(engine.assessLicense({...valid(),customTerms:"  "}).requiresLicenseReview,false)});
test("rejet des types invalides avant normalisation",()=>{for(const value of [[],{...valid(),permissions:{commercialProjects:"false"}},{...valid(),customTerms:{x:1}},{...valid(),customPermissions:[true]},{...valid(),creditRequired:"false"}])assert.equal(engine.assessLicense(value).valid,false)});
test("ancienne licence active conservée : refus 422, demande, remplacement de demande et rejet sans suspension",async t=>{const f=fixture(t);await f.service.init();const bad=valid();bad.permissions.commercialProjects=false;assert.equal((await f.edit(bad)).statusCode,422);assert.equal(f.pack().license.version,1);const p=await f.edit({...valid(),customTerms:"Clause A"});assert.equal(p.statusCode,200);assert.equal(p.body.moderationRequired,true);assert.equal(f.pack().status,"approved");assert.equal(f.pack().license.customTerms,"");const old=f.pack().localV1LicenseReview.id;assert.equal((await f.edit({...valid(),customTerms:"Clause A"})).body.changed,false);assert.equal(f.pack().localV1LicenseReview.id,old);await f.edit({...valid(),customTerms:"Clause B"});const next=f.pack().localV1LicenseReview.id;assert.notEqual(next,old);assert.equal((await f.decide("approved",old)).body.code,"LICENSE_REVIEW_STALE");assert.equal((await f.decide("approved",undefined)).body.code,"LICENSE_REVIEW_REQUIRED");assert.equal((await f.decide("approved",next,"court")).body.code,"LICENSE_REVIEW_NOTE_REQUIRED");assert.equal((await f.decide("rejected",next)).body.licenseReviewOnly,true);assert.equal(f.pack().license.version,1);assert.equal(f.pack().status,"approved");assert.equal(f.pack().localV1LicenseReview,undefined);assert.equal(f.pack().localV1LicenseReviewDecision.status,"rejected");assert.equal(f.notifications().length,0)});
test("approbation exacte via Founder, historique d'achat et jetons préservés",async t=>{const f=fixture(t);await f.service.init();const first=await f.service.recordAcceptance({accountId:"buyer",pack:f.pack(),trackId:"t1"});await f.edit({...valid(),customTerms:"Clause à valider"});const id=f.pack().localV1LicenseReview.id;const r=await f.decide("approved",id,note,true);assert.equal(r.body.licenseReviewOnly,true);assert.equal(f.pack().license.version,2);assert.equal(f.pack().license.customTerms,"Clause à valider");assert.equal(f.pack().licenseHistory[0].version,1);assert.equal(f.pack().status,"approved");const old=await f.service.prepareDownload({accountId:"buyer",pack:f.pack(),trackId:"t1",acceptanceId:first.acceptanceId});assert.equal(old.receipt.packLicenseVersion,1);assert.equal((await f.service.consumeDownloadToken(old.token)).ok,true);const newer=await f.service.recordAcceptance({accountId:"newbuyer",pack:f.pack(),trackId:"t1"});assert.equal(newer.packLicenseVersion,2);assert.ok((await f.service.recordsByType("AUDIT_EVENT")).some(x=>x.eventType==="LICENSE_REVIEW_APPROVED"&&x.reviewId===id));assert.equal((await f.decide("approved",id)).body.code,"LICENSE_REVIEW_STALE")});
test("nouvelle publication personnalisée : les deux routes Founder exigent l'identifiant et la note",async t=>{const f=fixture(t,makePack("pending","Clause initiale"));await f.service.init();const id=engine.reviewForPack(f.pack()).id;assert.equal((await f.decide("approved",null)).body.code,"LICENSE_REVIEW_REQUIRED");assert.equal((await f.decide("approved",null,note,true)).body.code,"LICENSE_REVIEW_REQUIRED");assert.equal((await f.decide("approved",id,"court")).body.code,"LICENSE_REVIEW_NOTE_REQUIRED");const r=await f.decide("approved",id);assert.equal(r.statusCode,200);assert.equal(f.pack().status,"approved");assert.equal(f.pack().localV1LicenseReviewDecision.status,"approved");assert.equal(f.pack().requiresLicenseReview,false)});
test("une licence refusée ou en brouillon ne peut pas être publiée directement sans revue",()=>{for(const status of ["draft","rejected"])assert.equal(engine.decisionCheck(makePack(status,"Clause personnalisée"),{},"approved").code,"LICENSE_REVIEW_REQUIRED")});
test("annulation d'une proposition et contrôle du propriétaire",async t=>{const f=fixture(t);await f.service.init();assert.equal((await f.edit({...valid(),customTerms:"Intrus"},"stranger")).statusCode,403);await f.edit({...valid(),customTerms:"Clause"});const id=f.pack().localV1LicenseReview.id;await f.edit(valid());assert.equal(f.pack().localV1LicenseReview,undefined);assert.equal(f.pack().license.version,1);assert.equal((await f.decide("approved",id)).body.code,"LICENSE_REVIEW_STALE")});
test("la copie publique ne révèle ni la proposition ni les notes internes",()=>{const p=makePack();p.localV1LicenseReview=engine.makeReview({...valid(),customTerms:"private draft"},"update");p.localV1LicenseReviewDecision={reason:"private note"};p.requiresLicenseReview=true;const clean=engine.stripReview(p);assert.equal(JSON.stringify(clean).includes("private"),false);assert.equal(clean.license.customTerms,"");assert.match(source,/publicPackWithoutPrivateEvidence\(localLicenseReview\.stripReview\(pack\)\)/)});
test("Pre-V1 LOCAL conserve l'ancien comportement",async t=>{const f=fixture(t,makePack(),{...policy,mode:"PRE_V1",paymentsActive:false});await f.service.init();const r=await f.edit({...valid(),customTerms:"Ancien mode"});assert.equal(r.body.moderationRequired,false);assert.equal(f.pack().license.customTerms,"Ancien mode");assert.equal(f.pack().localV1LicenseReview,undefined)});
test("le contrôle de création précède la normalisation; les champs de modération soumis sont supprimés",()=>{assert.match(source,/assessLicense\(pack\.license\)[\s\S]{0,500}pack\.license = normalizePackLicense\(pack\.license\)/);assert.match(source,/delete pack\.localV1LicenseReview;/);assert.match(source,/newPack\.localV1LicenseReview = localLicenseReview\.makeReview\(newPack\.license, "publication"\)/)});

test("la file de modération humaine existante reçoit les propositions seulement avec le crochet LOCAL",async t=>{
  const {registerHumanCreationReviewRoutes}=require("../moderation/human-review-routes");
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"sonara-review-queue-"));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file=path.join(dir,"packs.json");const pack=makePack();pack.humanModeration={state:"approved"};pack.localV1LicenseReview=engine.makeReview({...valid(),customTerms:"Proposition"},"update");fs.writeFileSync(file,JSON.stringify([pack]));
  const old=process.env.FOUNDER_ACCESS_KEY;process.env.FOUNDER_ACCESS_KEY="test-review-key-only";t.after(()=>{if(old===undefined)delete process.env.FOUNDER_ACCESS_KEY;else process.env.FOUNDER_ACCESS_KEY=old});
  function api(callback){const routes={};const app={get:(p,...h)=>routes[p]=h,patch:(p,...h)=>routes[p]=h,post:(p,...h)=>routes[p]=h};registerHumanCreationReviewRoutes({app,packsPath:file,environment:callback?"local":"test",...(callback?{licenseReviewForPack:callback}:{})});return routes;}
  async function run(routes,key,provided="test-review-key-only",body={}){const req={get:()=>provided,body,params:{packId:"pack1"}},res={statusCode:200,status(n){this.statusCode=n;return this},json(obj){this.body=obj;return this}};await routes[key][0](req,res,()=>routes[key][1](req,res));return res;}
  const endpoint="/api/moderation/human-creation/packs";const local=api(engine.reviewForPack);assert.equal((await run(local,endpoint,"wrong")).statusCode,401);const queue=await run(local,endpoint);assert.equal(queue.body.items[0].licenseReview.license.customTerms,"Proposition");assert.equal((await run(api(null),endpoint)).body.items.length,0);
  const bypass=await run(local,"/api/moderation/human-creation/packs/:packId/review","test-review-key-only",{state:"approved",note});assert.equal(bypass.statusCode,409);assert.equal(bypass.body.code,"LICENSE_REVIEW_REQUIRED");
});


test("publication personnalisée avec droits tiers : les deux décisions sont obligatoires et conservées",async t=>{
  const pack=makePack("pending","Clause spéciale");
  pack.tracks[0].rightsInfo={status:"third_party",management:"content_id"};
  const f=fixture(t,pack);await f.service.init();const id=engine.reviewForPack(f.pack()).id;
  for(const founder of [true,false]) {
    const denied=await f.decide("approved",id,note,founder);
    assert.equal(denied.statusCode,409);assert.equal(denied.body.code,"RIGHTS_REVIEW_NOTE_REQUIRED");assert.equal(f.pack().status,"pending");
  }
  const rights="Contrat de droits tiers vérifié par la modération.";
  assert.equal((await f.decide("approved",id,note,true,rights)).statusCode,200);
  assert.equal(f.pack().status,"approved");assert.equal(f.pack().humanModeration.internalNote,rights);
  assert.equal(f.pack().humanModeration.history.at(-1).state,"approved");
  assert.equal(f.pack().localV1LicenseReviewDecision.reason,note);
});

test("les deux routes Founder exigent une revue humaine pour les droits tiers, même avec la licence standard", async t => {
  for (const founder of [true, false]) {
    const pack = makePack("pending");
    pack.tracks[0].rightsInfo = {status:"third_party", management:"content_id"};
    const missing = fixture(t, pack);
    const denied = await missing.decide("approved", undefined, note, founder, note);
    assert.equal(denied.statusCode, 409);
    assert.equal(denied.body.code, "RIGHTS_REVIEW_REQUIRED");
    assert.equal(missing.pack().status, "pending");

    pack.humanModeration = {state:"approved", internalNote:"Court"};
    const incomplete = fixture(t, pack);
    assert.equal((await incomplete.decide("approved", undefined, note, founder)).body.code, "RIGHTS_REVIEW_REQUIRED");

    pack.humanModeration.internalNote = note;
    const reviewed = fixture(t, pack);
    await reviewed.service.init();
    assert.equal((await reviewed.decide("approved", undefined, note, founder)).statusCode, 200);
    assert.equal(reviewed.pack().status, "approved");

    const standard = fixture(t, makePack("pending"));
    await standard.service.init();
    assert.equal((await standard.decide("approved", undefined, note, founder)).statusCode, 200);
  }
});
