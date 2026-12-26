"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),path=require("node:path"),fs=require("node:fs");
const {createProductionRightsService,cleanKey}=require("./rights-production-service");
const {searchPublicMetadata}=require("./rights-public-research");
const proof=Buffer.from("%PDF-1.7\nsynthetic file");
const pack={id:"test-1",artist:"Artiste Démo",title:"Aube",contentType:"audio",rightsDeclarationAccepted:true,creationProcess:{humanCreationConfirmed:true},content_id_attestation:true,tracks:[{title:"Horizon Bleu",artist:"Artiste Démo",rightsInfo:{status:"controlled",management:"none"}}],creationEvidence:[{id:"synthetic",kind:"content_id_studio",originalName:"proof.pdf",storageKey:"moderation/evidence/test.pdf",size:proof.length}]};
const text="Titre : Horizon Bleu\nArtiste : Artiste Démo\nContent ID : désactivé";
test("MAIN only reads documentary R2 prefix and reports private source",async()=>{
 const reads=[];let storedDir;
 const service=createProductionRightsService({readEvidence:async(k,n,limit)=>{reads.push([k,n,limit]);return proof;},findCatalogue:async()=>[],extract:async(dir)=>{storedDir=dir;return{text,pagesRead:1,totalPages:1};},publicSearch:async()=>({state:"not_authorized",sources:[]})});
 const result=await service.analyze(pack);
 assert.equal(result.confidenceScore,6);assert.equal(result.localResearch.scope,"MAIN");
 assert.equal(result.automaticDecision,false);assert.equal(reads.length,1);assert.equal(fs.existsSync(storedDir),false);
 assert(!JSON.stringify(result).includes("moderation/evidence")&&!JSON.stringify(result).includes("storageKey"));
});
test("no path traversal or arbitrary R2 key, no score on missing or unreadable proof",async()=>{
 let reads=0;
 const service=createProductionRightsService({readEvidence:async()=>{reads++;return proof;},findCatalogue:async()=>[],extract:async()=>({text}),publicSearch:async()=>({state:"not_authorized",sources:[]})});
 for(const k of ["packs/audio/private.mp3","moderation/evidence/../x","https://example.com","moderation/evidence/a/b.pdf"]){assert.equal(cleanKey(k),false);const bad={...pack,creationEvidence:[{...pack.creationEvidence[0],storageKey:k}]};assert.equal((await service.analyze(bad)).confidenceScore,null);}
 assert.equal(reads,0);
});
test("public research opt-in: no request without consent, only title and stage artist after consent",async()=>{
 let called=0;
 const fetcher=async(url,options)=>{called++;assert(new URL(url).hostname==="musicbrainz.org");assert(!url.includes("synthetic")&&!url.includes("evidence")&&!url.includes("test-1"));assert.match(new URL(url).searchParams.get("query"),/Horizon Bleu/);assert.equal(options.redirect,"error");return{ok:true,json:async()=>({recordings:[{id:"12345678-1234-1234-1234-123456789012",title:"Horizon Bleu","artist-credit":[{name:"Artiste Démo"}]}]})};};
 const no=await searchPublicMetadata(pack,{fetcher,delay:async()=>{}});assert.equal(no.state,"not_authorized");assert.equal(called,0);
 const yes=await searchPublicMetadata({...pack,creationProcess:{...pack.creationProcess,publicMetadataResearchConsent:true}},{fetcher,delay:async()=>{}});assert.equal(called,1);assert.equal(yes.state,"searched");assert.equal(yes.sources.length,1);assert.match(yes.sources[0].url,/^https:\/\/musicbrainz.org\//);
});
test("queue returns pending immediately and provides report, no sanction",async()=>{
 const service=createProductionRightsService({readEvidence:async()=>proof,findCatalogue:async()=>[],extract:async()=>({text}),publicSearch:async()=>({state:"not_authorized",sources:[]})});
 assert.equal(service.get(pack).state,"analysis_pending");
 for(let i=0;i<30&&service.get(pack).state==="analysis_pending";i++)await new Promise(r=>setTimeout(r,20));
 assert.equal(service.get(pack).confidenceScore,6);
 assert.equal(service.get(pack).automaticDecision,false);
});
test("report is restricted to Founder route and private collection",()=>{
 const source=fs.readFileSync(path.resolve(__dirname,"../../../server.js"),"utf8");
 assert.match(source,/db\.collection\("moderation_rights_reports"\)/);
 assert.match(source,/"\/api\/founder\/moderation\/packs",\s*requireFounderKey,/);
 assert.equal((source.match(/const report=mainRightsAnalysis\.get\(pack\)/g)||[]).length,2);
 assert.match(source,/mainRightsAnalysis\.enqueue\(storedPack\)/);
});

test("inédit : aucune lecture du justificatif Content ID facultatif",async()=>{let reads=0,extracts=0;const p={...pack,creationProcess:{humanCreationConfirmed:true,distributionStatus:"never_distributed"}};const service=createProductionRightsService({readEvidence:async()=>{reads++;return proof;},findCatalogue:async()=>[],extract:async()=>{extracts++;return{text,pagesRead:1,totalPages:1};},publicSearch:async()=>({state:"not_authorized",sources:[]})});const result=await service.analyze(p);assert.equal(reads,0);assert.equal(extracts,0);assert.equal(result.confidenceScore,null);assert.equal(result.technicalScore,10);assert.equal(result.documentAnalysis.observations.length,0);});
