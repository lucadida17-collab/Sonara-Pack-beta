"use strict";
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const DOCUMENTARY = new Set(["rights_authorization", "content_id_studio", "content_id_distributor"]);
const MAX = 100 * 1024 * 1024;
function signature(bytes) {
  if (bytes.subarray(0,5).toString() === "%PDF-") return "pdf";
  if (bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return "png";
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "jpeg";
  if (bytes.subarray(0,4).toString() === "RIFF" && bytes.subarray(8,12).toString() === "WEBP") return "webp";
  return "";
}
function inspectEvidence(dir, entry) {
  const key = String(entry?.storageKey || "");
  const kind = String(entry?.kind || "");
  const id = String(entry?.id || "").slice(0,100);
  const base = {id,kind};
  if (!key || key !== path.basename(key) || key === "." || key === ".." || /[\\/:]/.test(key)) return {...base,status:"missing"};
  const root = path.resolve(dir), file = path.resolve(root,key);
  let fd;
  try {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size < 1 || stat.size > MAX || Number(entry.size) !== stat.size) return {...base,status:"invalid"};
    if (!DOCUMENTARY.has(kind)) return {...base,status:"present",format:"non analysé"};
    fd = fs.openSync(file,"r");
    const bytes=Buffer.alloc(12); fs.readSync(fd,bytes,0,bytes.length,0);
    const format=signature(bytes);
    const expected=String(entry.originalName || "").split(".").pop().toLowerCase().replace(/^jpg$/,"jpeg");
    return {...base,status:format && expected===format ? "format_confirmed" : "invalid",format:format || "inconnu"};
  } catch { return {...base,status:"missing"}; }
  finally { if(fd!==undefined) fs.closeSync(fd); }
}
function buildLocalRightsCheckup(pack = {}, evidenceDir) {
  const audio=String(pack.contentType||"audio").toLowerCase()==="audio";
  const tracks=Array.isArray(pack.tracks)?pack.tracks:[];
  const evidence=(Array.isArray(pack.creationEvidence)?pack.creationEvidence:[]).slice(0,8).map(e=>inspectEvidence(evidenceDir,e));
  const validKind=kind=>evidence.some(e=>e.kind===kind && e.status==="format_confirmed");
  const thirdParty=tracks.filter(t=>t?.rightsInfo?.status==="third_party");
  const conflicts=tracks.some(t=>t?.rightsInfo?.management==="content_id");
  const checks=[];
  const add=(id,label,ok,detail)=>checks.push({id,label,status:ok?"confirmed":"review_required",detail});
  add("rights_declaration","Déclaration de droits",pack.rightsDeclarationAccepted===true,"Déclaration de l’artiste, pas une preuve de titularité.");
  add("human_declaration","Déclaration de création humaine",pack.creationProcess?.humanCreationConfirmed===true,"Déclaratif : aucune détection audio ou conclusion automatique.");
  if(audio){
    add("content_id_declaration","Engagement Content ID",pack.content_id_attestation===true && !conflicts,"Vérifie la cohérence de la déclaration, pas l’inscription réelle.");
    const studio=validKind("content_id_studio"),distributor=validKind("content_id_distributor");
    const distribution=pack.creationProcess?.distributionStatus;
    const noProof=distribution==="never_distributed"&&pack.content_id_attestation===true&&!conflicts&&!tracks.some(t=>t?.rightsInfo?.management==="distributor")&&!evidence.some(e=>["content_id_studio","content_id_distributor"].includes(e.kind));
    if(noProof) checks.push({id:"content_id_evidence",label:"Justificatif Content ID",status:"not_applicable",detail:"Tracks déclarées jamais distribuées : aucun justificatif obligatoire ; absence de preuve indépendante, examen humain si nécessaire."});
    else add("content_id_evidence","Justificatif Content ID",distribution==="distributed" ? distributor&&!studio : distribution==="never_distributed" ? studio&&!distributor : studio!==distributor,"Contrôle de présence, taille et signature PDF/image uniquement.");
  }
  if(thirdParty.length) add("third_party","Autorisation des droits tiers",validKind("rights_authorization") && thirdParty.every(t=>t.rightsInfo.permissionsConfirmed===true),"L’autorisation et son étendue doivent être vérifiées par un humain.");
  if(!evidence.length&&audio&&pack.creationProcess?.distributionStatus==="never_distributed"&&!thirdParty.length&&pack.content_id_attestation===true)checks.push({id:"files",label:"Intégrité de base des pièces",status:"not_applicable",detail:"Aucune pièce obligatoire pour ce dossier déclaré inédit."});
  else add("files","Intégrité de base des pièces",evidence.length>0&&evidence.every(e=>["format_confirmed","present"].includes(e.status)),"Les fichiers existent et leur taille correspond ; aucun contenu n’est certifié.");
  if(conflicts) checks.push({id:"conflict",label:"Contradiction Content ID",status:"review_required",detail:"Une piste est déclarée sous gestion Content ID."});
  return {version:1,engine:"local_technical",state:"technical_complete",generatedAt:new Date().toISOString(),technicalScore:Math.round(10*checks.filter(c=>c.status==="confirmed").length/checks.filter(c=>c.status!=="not_applicable").length*10)/10,confidenceScore:null,checks,evidence,externalResearch:{state:"not_performed",sources:[]},automaticDecision:false,limitations:["Le score technique mesure uniquement les éléments contrôlés, pas la fiabilité des droits.","Lecture du contenu, authenticité et recherche de correspondances non réalisées. Le moteur IA local reste à connecter.","La décision appartient à Founder."]};
}
function createLocalRightsCheckup(evidenceDir,options={}) {
  const reports=new Map(),queue=[];
  const analyze=options.analysisEnabled ? (options.analyze||require("./local-rights-analysis").analyzeRights) : null;
  let running=false;
  function key(pack) {
    return crypto.createHash("sha256").update(JSON.stringify([pack.id,pack.title,pack.artist,pack.submittedAt,pack.updatedAt,pack.contentType,pack.rightsDeclarationAccepted,pack.creationProcess?.humanCreationConfirmed,pack.creationProcess?.distributionStatus,pack.content_id_attestation,(Array.isArray(pack.tracks)?pack.tracks:[]).map(t=>[t?.title,t?.artist,t?.originalFileHash,t?.rightsInfo]),(Array.isArray(pack.creationEvidence)?pack.creationEvidence:[]).map(e=>[e?.id,e?.kind,e?.storageKey,e?.size,e?.originalName])])).digest("hex");
  }
  function run(pack) {
    try {return buildLocalRightsCheckup(pack,evidenceDir);} catch {return {version:1,engine:"local_technical",state:"error",confidenceScore:null,automaticDecision:false,checks:[],evidence:[],externalResearch:{state:"not_performed",sources:[]},limitations:["Contrôle indisponible. Examiner le dossier manuellement."]};}
  }
  async function drain(){
    if(running)return;
    running=true;
    try{
      while(queue.length){
        const {k,pack,technical}=queue.shift();
        if(!reports.has(k))continue;
        try{reports.set(k,await analyze(pack,technical,evidenceDir,options));}
        catch{reports.set(k,{...technical,engine:"local_rights_analysis",state:"error",confidenceScore:null,limitations:["Analyse indisponible. Contrôle documentaire manuel requis."]});}
      }
    }finally{running=false;}
  }
  function get(pack) {
    const k=key(pack);
    if(!reports.has(k)){
      if(reports.size>=250)reports.delete(reports.keys().next().value);
      const technical=run(pack);
      if(analyze&&technical.state==="technical_complete"){
        if(queue.length>=32)return {...technical,engine:"local_rights_analysis",state:"queue_full",limitations:["Analyse en attente de capacité ; actualiser le dossier ultérieurement."]};
        reports.set(k,{...technical,engine:"local_rights_analysis",state:"analysis_pending",limitations:["Lecture et recherche dans le catalogue local en cours."]});
        queue.push({k,pack:JSON.parse(JSON.stringify(pack)),technical});setImmediate(()=>void drain());
      }else reports.set(k,technical);
    }
    return reports.get(k);
  }
  function enqueue(pack) {setImmediate(()=>{try{get(pack);}catch{/* Ne bloque jamais une soumission. */}});}
  return {get,enqueue};
}

module.exports={buildLocalRightsCheckup,createLocalRightsCheckup};
