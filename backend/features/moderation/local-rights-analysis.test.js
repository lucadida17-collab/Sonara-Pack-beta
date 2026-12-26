"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {interpretEvidence,searchCatalogue,analyzeRights}=require("./local-rights-analysis");
const {createLocalRightsCheckup,buildLocalRightsCheckup}=require("./local-rights-checkup");
const pack={id:"test-1",artist:"Artiste Démo",title:"Aube",contentType:"audio",rightsDeclarationAccepted:true,creationProcess:{humanCreationConfirmed:true},content_id_attestation:true,tracks:[{title:"Aube-17",artist:"Artiste Démo",rightsInfo:{status:"controlled",management:"none"},originalFileHash:"a".repeat(64)}]};
function fixture(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),"sonara-local-analysis-")); t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const bytes=Buffer.from("%PDF-1.7\nFiction");fs.writeFileSync(path.join(dir,"proof.pdf"),bytes);const p=JSON.parse(JSON.stringify(pack));p.creationEvidence=[{id:"synthetic",kind:"content_id_studio",originalName:"proof.pdf",storageKey:"proof.pdf",size:bytes.length}];return {dir,p};}
const text="Titre : Aube-17\nArtiste : Artiste Démo\nContent ID : désactivé";
test("distingue preuve cohérente, erreur OCR plausible et titre différent",()=>{
 assert.equal(interpretEvidence(text,pack,"content_id_studio").title,"match");
 assert.equal(interpretEvidence(text.replace("Aube-17","Aubel 7"),pack,"content_id_studio").title,"uncertain");
 assert.equal(interpretEvidence(text.replace("Aube-17","Horizon bleu"),pack,"content_id_studio").title,"different");
});
test("ne confond pas désactivé et activé; les mentions contradictoires sont signalées",()=>{
 assert.equal(interpretEvidence(text,pack,"content_id_studio").status,"disabled");
 assert.equal(interpretEvidence(text.replace("désactivé","activé"),pack,"content_id_studio").status,"enabled");
 assert.equal(interpretEvidence(text+"\nContent ID : enabled",pack,"content_id_studio").status,"mixed");
 assert.equal(interpretEvidence("Content ID",pack,"content_id_studio").status,"unknown");
});
test("recherche uniquement dans les autres packs approuvés",()=>{
 const clone=id=>({...pack,id,status:"approved"});
 const records=[clone(pack.id),clone("other"),{...clone("pending"),status:"pending"}];
 const found=searchCatalogue(pack,records);assert.equal(found.length,1);assert.equal(found[0].type,"exact_audio_hash");assert.match(found[0].reference,/other/);
});
test("rapport plafonné sans authentification de la preuve et source locale citée",async t=>{
 const{dir,p}=fixture(t), cataloguePath=path.join(dir,"catalogue.json");fs.writeFileSync(cataloguePath,JSON.stringify([{...pack,id:"another",status:"approved"}]));
 const r=await analyzeRights(p,buildLocalRightsCheckup(p,dir),dir,{cataloguePath,extract:async()=>({text,pagesRead:1,totalPages:1})});
 assert.equal(r.state,"analysis_complete");assert.equal(r.confidenceScore,4);assert.equal(r.automaticDecision,false);assert.equal(r.localResearch.state,"local_catalogue_searched");assert.equal(r.externalResearch.state,"not_performed");assert(!JSON.stringify(r).includes("storageKey"));
});
test("cohérent 6/10, contradictoire au plus 2, illisible non évalué",async t=>{
 const{dir,p}=fixture(t),technical=buildLocalRightsCheckup(p,dir);
 const evaluate=value=>analyzeRights(p,technical,dir,{extract:async()=>({text:value})});
 assert.equal((await evaluate(text)).confidenceScore,6);
 assert((await evaluate(text.replace("désactivé","activé"))).confidenceScore<=2);
 assert.equal((await evaluate("")).confidenceScore,null);
});
test("file asynchrone: contrôle immédiat puis résultat sans sanction",async t=>{
 const{dir,p}=fixture(t);
 const service=createLocalRightsCheckup(dir,{analysisEnabled:true,extract:async()=>({text})});
 assert.equal(service.get(p).state,"analysis_pending");
 await new Promise(resolve=>setTimeout(resolve,30));
 const report=service.get(p);assert.equal(report.state,"analysis_complete");assert.equal(report.confidenceScore,6);assert.equal(report.automaticDecision,false);
});
