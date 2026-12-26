"use strict";
const fs=require("node:fs");
const path=require("node:path");
const {execFile}=require("node:child_process");
const {promisify}=require("node:util");
const run=promisify(execFile);
const MAX_FILE=20*1024*1024;
const normal=s=>String(s??"").normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
const compact=s=>normal(s).replace(/ /g,"");
function distance(a,b){const x=compact(a),y=compact(b);let row=Array.from({length:y.length+1},(_,i)=>i);for(let i=1;i<=x.length;i++){const n=[i];for(let j=1;j<=y.length;j++)n[j]=Math.min(n[j-1]+1,row[j]+1,row[j-1]+(x[i-1]===y[j-1]?0:1));row=n;}return row[y.length];}
function compare(fields,expected,text){
 const values=expected.map(x=>normal(x)).filter(x=>x.length>=3);
 if(!values.length)return "unknown";
 const n=" "+normal(text)+" ";
 if(fields.length){
   if(fields.some(f=>values.includes(normal(f))))return "match";
   if(fields.some(s=>values.some(v=>compact(v).length>=4&&distance(s,v)<=1)))return "uncertain";
   return "different";
 }
 if(values.some(v=>n.includes(" "+v+" ")))return "match";
 return "unknown";
}
function fieldLines(text,label){const out=[];for(const line of String(text).split(/\r?\n/)){const m=line.match(label);if(m&&normal(m[1]).length>=3)out.push(m[1].slice(0,200));}return out;}
function contentStatus(text){
 const statuses=new Set();
 for(const line of String(text).split(/\r?\n/)){
   const n=normal(line);
   if(!/\b(?:content id|contentid|monetisation automatique|automatic claims?)\b/.test(n))continue;
   if(/\b(?:non desactive|pas desactive|not disabled|not inactive|cannot disable|impossible de desactiver)\b/.test(n)){statuses.add("enabled");continue;}
   if(/\b(?:non active|non inscrit|not enabled|not enrolled|desactive|disabled|inactive|not registered|opted out)\b/.test(n))statuses.add("disabled");
   else if(/\b(?:active|enabled|registered|inscrit|enrolled)\b/.test(n))statuses.add("enabled");
 }
 return statuses.size>1?"mixed":([...statuses][0]||"unknown");
}
function interpretEvidence(text,pack,kind){
 const tracks=Array.isArray(pack.tracks)?pack.tracks:[];
 const titles=tracks.map(t=>t?.title).filter(Boolean);
 const names=[pack.artist,...tracks.map(t=>t?.artist)].flat().filter(x=>typeof x==="string");
 const title=compare(fieldLines(text,/^\s*(?:titre|track(?: title)?|song(?: title)?|title|morceau)\s*[:：-]\s*(.+)$/i),titles.length?titles:[pack.title],text);
 const artist=compare(fieldLines(text,/^\s*(?:artiste|artist|interpr[eè]te)\s*[:：-]\s*(.+)$/i),names,text);
 const status=kind.startsWith("content_id")?contentStatus(text):"not_applicable";
 const explicitAuthorization=kind==="rights_authorization"&&/\b(?:autorise|autorisation|licence|permission|authorized|authorised|license)\b/.test(normal(text));
 const explicitStatus=(pattern)=>String(text).split(/\r?\n/).some(line=>pattern.test(normal(line)));
 const explicitContentIdEnabled=kind.startsWith("content_id")&&explicitStatus(/^(?:content id|contentid) (?:active|actif|enabled|enrolled|inscrit|registered)$/);
 const explicitContentIdDisabled=kind.startsWith("content_id")&&explicitStatus(/^(?:content id|contentid) (?:desactive|inactif|inactive|disabled|not enrolled|non inscrit|not registered|opted out)$/);
 return {title,artist,status,explicitAuthorization,explicitContentIdEnabled,explicitContentIdDisabled,matchedTracks:titles.filter(x=>normal(x).length>=3&&(" "+normal(text)+" ").includes(" "+normal(x)+" ")).length,totalTracks:titles.length};
}
async function extractLocalText(evidenceDir,entry,format){
 const key=String(entry?.storageKey||"");
 if(!key||key!==path.basename(key)||/[\\/:]/.test(key)||key==="."||key==="..")throw new Error("invalid");
 const file=path.resolve(evidenceDir,key),stat=await fs.promises.lstat(file);
 if(!stat.isFile()||stat.isSymbolicLink()||stat.size>MAX_FILE||stat.size!==Number(entry.size))throw new Error("unsupported");
 const real=await fs.promises.realpath(file),root=await fs.promises.realpath(evidenceDir);
 if(path.relative(root,real).startsWith(".."+path.sep)||path.isAbsolute(path.relative(root,real)))throw new Error("invalid");
 if(process.platform!=="win32")throw new Error("local OCR unavailable");
 const {stdout}=await run("powershell.exe",["-NoProfile","-NonInteractive","-File",path.join(__dirname,"local-rights-ocr.ps1"),"-File",real,"-Format",format],{windowsHide:true,timeout:30000,maxBuffer:1024*1024,encoding:"utf8"});
 return JSON.parse(stdout.replace(/^\uFEFF/,""));
}
function searchCatalogue(pack,records=[]){
 const tracks=Array.isArray(pack.tracks)?pack.tracks:[];
 const sources=[];
 for(const other of records){
   if(String(other.id)===String(pack.id)||other.status!=="approved")continue;
   for(const a of tracks)for(const b of (Array.isArray(other.tracks)?other.tracks:[])){
     const sameHash=/^[a-f0-9]{64}$/i.test(String(a.originalFileHash||""))&&String(a.originalFileHash).toLowerCase()===String(b.originalFileHash||"").toLowerCase();
     const sameTitle=normal(a.title).length>=4&&normal(a.title)===normal(b.title);
     if(!sameHash&&!sameTitle)continue;
     const sameArtist=normal(a.artist||pack.artist)===normal(b.artist||other.artist);
     sources.push({type:sameHash?"exact_audio_hash":"title_match",reference:"Catalogue Sonara LOCAL · pack "+String(other.id||"").slice(0,100),detail:sameHash?"Fichier audio identique dans un autre pack ; vérifier les droits et le contexte.":sameArtist?"Même titre et même artiste ; vérifier s’il s’agit d’une republication.":"Même titre, autre artiste ; homonymie possible."});
     if(sources.length>=12)return sources;
   }
 }
 return sources;
}
function makeCheck(id,label,status,detail){return {id,label,status,detail};}
function assessDocuments(pack,observations,technicalReport,sources){
 const checks=[],good=[],risk=[];
 for(const o of observations){
   const ref="Pièce "+String(o.id||"").slice(0,100);
   if(o.state!=="readable"){
     checks.push(makeCheck("proof_unreadable",ref,"review_required","Lecture locale impossible ou texte insuffisant : vérifier la pièce manuellement."));continue;
   }
   const a=o.analysis;
   const details=[a.title==="match"?"Titre retrouvé":a.title==="different"?"Titre indiqué différent":a.title==="uncertain"?"Titre proche, OCR incertain":"Titre non vérifié",a.artist==="match"?"Artiste retrouvé":a.artist==="different"?"Artiste indiqué différent":a.artist==="uncertain"?"Nom proche, OCR incertain":"Artiste non vérifié"];
   if(a.status!=="not_applicable")details.push(a.status==="disabled"?"Mention explicite Content ID désactivé":a.status==="enabled"?"Mention explicite Content ID actif":a.status==="mixed"?"Mentions contradictoires":"Statut Content ID non déterminé");
   else details.push(a.explicitAuthorization?"Mention d’autorisation détectée, portée non certifiée":"Autorisation non déterminée");
   if(a.totalTracks)details.push(a.matchedTracks+"/"+a.totalTracks+" titres retrouvés");
   if(o.pagesRead<o.totalPages)details.push("Lecture partielle du PDF");
   const hasConflict=[a.title,a.artist].includes("different")||["enabled","mixed"].includes(a.status);
   const full=a.title==="match"&&a.artist==="match"&&(a.status==="disabled"||(a.status==="not_applicable"&&a.explicitAuthorization));
   if(hasConflict)risk.push(ref);else if(full)good.push(ref);
   checks.push(makeCheck("proof_text",ref,full&&!hasConflict?"confirmed":"review_required",details.join(" · ")+". Source : fichier justificatif fourni ; émetteur non authentifié."));
 }
 const hashCollision=sources.some(s=>s.type==="exact_audio_hash");
 if(hashCollision)checks.push(makeCheck("catalogue_hash","Recherche dans le catalogue LOCAL","review_required","Un autre pack approuvé contient un fichier identique. Ce n’est pas à lui seul une infraction."));
 if(sources.some(s=>s.type==="title_match"))checks.push(makeCheck("catalogue_title","Correspondances de titres","review_required","Les homonymies ne prouvent pas une violation des droits."));
 const readable=observations.filter(o=>o.state==="readable");
 let score=null;
 if(readable.length){
   // Indicator of documentary consistency, not probability of ownership.
   const average=readable.reduce((total,o)=>{const a=o.analysis;return total+(a.title==="match"?2:0)+(a.artist==="match"?2:0)+(a.status==="disabled"||a.explicitAuthorization?2:0);},0)/readable.length;
   score=Math.min(6,Math.round(average*10)/10);
   if(risk.length||technicalReport.checks.some(c=>c.id==="conflict"))score=Math.min(score,2);
   if(hashCollision)score=Math.min(score,4);
   if(observations.length!==readable.length||readable.some(o=>o.pagesRead<o.totalPages||o.analysis.matchedTracks<o.analysis.totalTracks))score=Math.min(score,4);
 }
 return {checks,score};
}
async function analyzeRights(pack,technicalReport,evidenceDir,{cataloguePath,extract=extractLocalText}={}){
 const entries=Array.isArray(pack.creationEvidence)?pack.creationEvidence:[];
 const observations=[];
 for(const e of technicalReport.evidence.filter(x=>["content_id_studio","content_id_distributor","rights_authorization"].includes(x.kind))){
   const entry=entries.find(x=>String(x.id)===e.id);
   try{
     if(e.status!=="format_confirmed"||!entry)throw new Error("invalid");
     const result=await extract(evidenceDir,entry,e.format);
     const text=String(result?.text||"").slice(0,40000);
     if(normal(text).length<12)throw new Error("unreadable");
     observations.push({id:e.id,kind:e.kind,state:"readable",pagesRead:Number(result.pagesRead)||1,totalPages:Number(result.totalPages)||1,analysis:interpretEvidence(text,pack,e.kind)});
   }catch{observations.push({id:e.id,kind:e.kind,state:"unreadable"});}
 }
 let sources=[],state="not_available";
 try{if(cataloguePath){const raw=await fs.promises.readFile(cataloguePath,"utf8");const records=JSON.parse(raw.replace(/^\uFEFF/,""));if(!Array.isArray(records))throw new Error("invalid");sources=searchCatalogue(pack,records);state="local_catalogue_searched";}}catch{}
 const {checks,score}=assessDocuments(pack,observations,technicalReport,sources);
 return {...technicalReport,version:2,engine:"local_rights_analysis",state:"analysis_complete",generatedAt:new Date().toISOString(),confidenceScore:score,confidenceMeaning:"Indice de cohérence documentaire, pas une probabilité ni une certification de droits.",checks:[...technicalReport.checks,...checks],documentAnalysis:{observations},externalResearch:{state:"not_performed",sources:[]},localResearch:{state,sources},automaticDecision:false,limitations:["Analyse OCR hors ligne : les erreurs de lecture sont possibles.","Confiance indicative plafonnée à 6/10 sans authentification indépendante ; aucun droit n’est certifié.","Recherche dans le catalogue local uniquement, pas de recherche web ni de vérification auprès de Content ID.","Founder reste seul décisionnaire."]};
}
module.exports={interpretEvidence,searchCatalogue,assessDocuments,analyzeRights,extractLocalText};
