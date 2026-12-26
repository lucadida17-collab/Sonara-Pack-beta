"use strict";
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
const {execFile}=require("node:child_process"),{promisify}=require("node:util");
const run=promisify(execFile);
const {buildLocalRightsCheckup}=require("./local-rights-checkup");
const {analyzeRights,searchCatalogue}=require("./local-rights-analysis");
const {searchPublicMetadata}=require("./rights-public-research");
const LIMIT=20*1024*1024,DOC=new Set(["rights_authorization","content_id_studio","content_id_distributor"]);
const cleanKey=k=>typeof k==="string"&&/^moderation\/evidence\/[a-zA-Z0-9._-]{1,160}$/.test(k)&&!k.includes("..");
const pending={engine:"local_rights_analysis",state:"analysis_pending",technicalScore:null,confidenceScore:null,automaticDecision:false,checks:[],limitations:["Lecture et recherche en cours sur le serveur Sonara."]};
function key(pack){return crypto.createHash("sha256").update(JSON.stringify(["rights-server-v4",pack.id,pack.title,pack.artist,pack.submittedAt,pack.updatedAt,pack.contentType,pack.rightsDeclarationAccepted,pack.creationProcess?.humanCreationConfirmed,pack.creationProcess?.publicMetadataResearchConsent,pack.creationProcess?.distributionStatus,pack.content_id_attestation,(Array.isArray(pack.tracks)?pack.tracks:[]).map(t=>[t?.title,t?.artist,t?.originalFileHash,t?.rightsInfo]),(Array.isArray(pack.creationEvidence)?pack.creationEvidence:[]).map(e=>[e?.id,e?.kind,e?.storageKey,e?.size])])).digest("hex");}
async function portableExtract(dir,entry,format){
 const filename=path.resolve(dir,entry.storageKey);
 const {stdout}=await run(process.execPath,["--max-old-space-size=192",path.join(__dirname,"rights-ocr-worker.js"),filename,format],{timeout:45000,maxBuffer:512*1024,windowsHide:true});
 return JSON.parse(stdout.trim().split(/\r?\n/).at(-1));
}
function createProductionRightsService({readEvidence,findCatalogue,publicSearch=searchPublicMetadata,extract=portableExtract,saveReport,loadReport,scope="MAIN"}){
 const cache=new Map(),queue=[];let running=false;
 async function analyze(pack){
  const dir=await fs.promises.mkdtemp(path.join(os.tmpdir(),"sonara-private-proof-"));
  try{
   const undistributed=pack.creationProcess?.distributionStatus==="never_distributed";
   const metadata=(Array.isArray(pack.creationEvidence)?pack.creationEvidence:[]).filter(e=>e&&DOC.has(e.kind)&&(!undistributed||e.kind==="rights_authorization")).slice(0,8);
   const staged=[];let n=0;
   for(const e of metadata){
    const filename="proof-"+(++n);
    const item={id:e.id,kind:e.kind,originalName:e.originalName,size:e.size,storageKey:filename};
    staged.push(item);
    if(!cleanKey(e.storageKey)||Number(e.size)<1||Number(e.size)>LIMIT)continue;
    try{const bytes=await readEvidence(e.storageKey,Number(e.size),LIMIT);if(!Buffer.isBuffer(bytes)||bytes.length!==Number(e.size)||bytes.length>LIMIT)continue;await fs.promises.writeFile(path.join(dir,filename),bytes,{flag:"wx",mode:0o600});}catch{}
   }
   const snapshot={...pack,creationEvidence:staged};
   const technical=buildLocalRightsCheckup(snapshot,dir);
   const report=await analyzeRights(snapshot,technical,dir,{extract});
   // The catalogue query reads only matching approved titles, artist credits and hashes.
   try{
    const records=await findCatalogue(pack);
    const sources=searchCatalogue(pack,records).map(s=>({...s,reference:s.reference.replace("Catalogue Sonara LOCAL","Catalogue Sonara "+scope)}));
    report.localResearch={state:"server_catalogue_searched",scope,sources};
    if(sources.some(s=>s.type==="exact_audio_hash")&&Number.isFinite(report.confidenceScore))report.confidenceScore=Math.min(4,report.confidenceScore);
   }catch{report.localResearch={state:"not_available",scope,sources:[]};}
   // Opt-in is stored in the normalized private creation declaration. Never send proofs,
   // raw OCR, hashes, account identifiers, emails, unpublished titles without consent.
   report.externalResearch=await publicSearch(pack).catch(()=>({state:"unavailable",sources:[]}));
   report.limitations=[undistributed?"Musique déclarée inédite : aucun justificatif Content ID n’est lu ; décision sur les déclarations, les fichiers et le catalogue.":"Lecture OCR et analyse documentaire réalisées sur le serveur Sonara, sans service IA externe.","Seules les pièces documentaires de 20 Mo maximum (3 pages PDF) sont analysées ; les fichiers créatifs ne sont pas interprétés.","L’indice est plafonné à 6/10 sans preuve indépendante authentifiée. Les correspondances de catalogue ne prouvent ni ne réfutent la titularité.","La recherche publique de métadonnées est facultative ; aucune preuve, audio ni donnée personnelle privée ne sort du serveur.","La décision automatique n’est possible que si les critères renforcés sont remplis ; sinon Founder examine."];
   return report;
  }finally{await fs.promises.rm(dir,{recursive:true,force:true});}
 }
 async function drain(){if(running)return;running=true;try{while(queue.length){const {id,pack}=queue.shift();try{const stored=loadReport?await loadReport(id):null;const result=stored?.engine==="local_rights_analysis"&&stored?.state==="analysis_complete"?stored:await analyze(pack);cache.set(id,result);if(!stored&&saveReport)await saveReport(id,result).catch(()=>{});}catch{cache.set(id,{...pending,state:"error",limitations:["Analyse indisponible. Contrôle humain requis."]});}}}finally{running=false;}}
 function get(pack){const id=key(pack);if(cache.has(id))return cache.get(id);if(queue.length>=32)return {...pending,state:"queue_full"};if(cache.size>=128){const done=[...cache.entries()].find(([,v])=>v.state!=="analysis_pending");if(done)cache.delete(done[0]);else return {...pending,state:"queue_full"};}cache.set(id,pending);queue.push({id,pack:JSON.parse(JSON.stringify(pack))});setImmediate(()=>void drain());return pending;}
 return {get,enqueue:pack=>{try{get(pack);}catch{}},analyze};
}
module.exports={createProductionRightsService,portableExtract,cleanKey};
