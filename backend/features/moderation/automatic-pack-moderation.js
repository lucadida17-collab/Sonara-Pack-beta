"use strict";
const crypto = require("node:crypto");
const {publicationIssue, CREATOR}=require("./creator-pack-policy");
const {normalizeTrackRights}=require("../licenses/license-protection");
const VERSION=1;
const CONTENT_PROOFS=new Set(["content_id_studio","content_id_distributor"]);
const key=x=>String(x??"").normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
const review=(code,reason)=>({outcome:"review",code,reason});
const reject=(code,reason)=>({outcome:"rejected",code,reason:reason+" Corrige le dossier ou conteste la décision."});
function decideUndistributedPack(pack,report,accountNames,tracks){
  // No distribution proof is expected for previously undistributed music.
  // This is a platform admission decision based on declarations, not proof of copyright.
  const issue=publicationIssue(pack);
  if(issue)return reject(issue.code,issue.message);
  if(pack.contentType!=="audio"||!tracks.length||tracks.length>20)return reject("UNDISTRIBUTED_FORMAT","Format ou nombre de pistes incompatible.");
  if(pack.rightsDeclarationAccepted!==true||pack.creationProcess?.humanCreationConfirmed!==true||pack.content_id_attestation!==true)
    return reject("UNDISTRIBUTED_DECLARATION","Une déclaration obligatoire est absente.");
  if(!pack.rightsDeclaration?.rightsDeclarationId||pack.content_id_attestation_record?.accepted!==true)
    return review("UNDISTRIBUTED_ARCHIVE","Archivage des déclarations à vérifier.");
  if(tracks.some(t=>["content_id","distributor"].includes(t?.rightsInfo?.management)))
    return reject("UNDISTRIBUTED_MANAGEMENT","Une piste est déclarée sous gestion externe, en contradiction avec la déclaration de non-distribution.");
  if(!report||report.engine!=="local_rights_analysis"||report.state!=="analysis_complete"||!Array.isArray(report.checks))
    return review("UNAVAILABLE","Analyse indisponible : contrôle Founder.");
  const rights=tracks.map(t=>normalizeTrackRights(t.rightsInfo));
  if(rights.some(r=>!r.valid||!r.value||r.value.status!=="controlled"||r.value.management!=="none"))
    return review("UNDISTRIBUTED_RIGHTS","Droits de tiers ou déclaration de gestion à vérifier.");
  const names=accountNames.map(key).filter(Boolean);
  if(!names.includes(key(pack.artist))||tracks.some(t=>key(t.artist||pack.artist)!==key(pack.artist)))
    return review("ARTIST","Identité artistique ou crédits à vérifier.");
  if(pack.creationProcess?.aiAssistanceUsed!==false)
    return review("UNDISTRIBUTED_AI_ASSISTANCE","Une aide IA a été déclarée : nature de l'aide à vérifier.");
  if(tracks.some(t=>!(/^[0-9a-f]{64}$/i.test(String(t.originalFileHash||"")))||t.audioVersion!==1||!t.audioName||!t.downloadZip)||!pack.downloadZip||!pack.coverPack)
    return review("FILES","Intégrité ou version des fichiers à contrôler.");
  if(new Set(tracks.map(t=>key(t.title))).size!==tracks.length||tracks.some(t=>key(t.title).length<3))
    return reject("UNDISTRIBUTED_TITLES","Titres de pistes incomplets ou en double.");
  const mandatory=["rights_declaration","human_declaration","content_id_declaration"];
  if(!mandatory.every(id=>report.checks.some(c=>c.id===id&&c.status==="confirmed")))
    return review("UNDISTRIBUTED_CHECKS","Contrôle des déclarations incomplet.");
  if(report.localResearch?.state!=="server_catalogue_searched"||!Array.isArray(report.localResearch.sources))
    return review("CATALOGUE","Recherche interne indisponible.");
  if(report.localResearch.sources.some(s=>s.type==="exact_audio_hash"))
    return review("UNDISTRIBUTED_DUPLICATE","Fichier audio identique à un autre pack : contrôle Founder, sans présumer une infraction.");
  return {outcome:"approved",code:"UNDISTRIBUTED_DECLARATION_OK",reason:"Musique déclarée jamais distribuée : déclarations, fichiers et catalogue cohérents. Acceptation automatique sans justificatif Content ID ; droits déclarés par l’artiste, non certifiés indépendamment."};
}
function decideAutomaticPack(pack,report,accountNames=[]){
  const tracks=Array.isArray(pack?.tracks)?pack.tracks:[];
  if(pack?.status!=="pending"||pack.moderationHidden===true||pack.rejectionForfeitedAt||pack.wasPublished||pack.publishedAt||pack.submissionType!=="publish"||pack.automaticModeration?.submittedAt!==pack.submittedAt||pack.moderatedAt||pack.humanModeration?.state!=="pending")
    return review("NOT_FRESH","Republication, modification ou dossier déjà examiné : contrôle Founder.");
  if(pack.creationProcess?.distributionStatus==="never_distributed")return decideUndistributedPack(pack,report,accountNames,tracks);
  if(pack.contentType!=="audio"||pack.pack_destination!==CREATOR||publicationIssue(pack)||!tracks.length||tracks.length>20)
    return review("FORMAT","Format ou règles du catalogue à contrôler.");
  if(!pack.rightsDeclaration?.rightsDeclarationId||pack.rightsDeclarationAccepted!==true||pack.creationProcess?.humanCreationConfirmed!==true||pack.content_id_attestation!==true||pack.content_id_attestation_record?.accepted!==true)
    return review("DECLARATION","Déclarations de droits incomplètes ou non archivées.");
  if(!report||report.engine!=="local_rights_analysis"||report.state!=="analysis_complete"||!Array.isArray(report.checks))
    return review("UNAVAILABLE","Analyse indisponible ou incomplète.");
  if(tracks.some(t=>t?.rightsInfo?.management==="content_id"))return {outcome:"rejected",code:"DECLARED_CONTENT_ID",reason:"La déclaration d’une track indique une gestion Content ID, incompatible avec les règles Sonara. Corrige-la ou conteste la décision."};
  const observations=report.documentAnalysis?.observations;
  const expected=(Array.isArray(pack.creationEvidence)?pack.creationEvidence:[]).filter(e=>CONTENT_PROOFS.has(e.kind)||e.kind==="rights_authorization");
  if(!Array.isArray(observations)||!expected.length||observations.length!==expected.length||observations.some(o=>o.state!=="readable"||!expected.some(e=>String(e.id)===String(o.id)&&e.kind===o.kind)||!Number.isInteger(o.pagesRead)||o.pagesRead<1||o.pagesRead!==o.totalPages))
    return review("DOCUMENT","Justificatifs manquants, ambigus ou lecture partielle.");
  const content=observations.filter(o=>CONTENT_PROOFS.has(o.kind));
  const identity=content.length>0&&content.every(o=>o.analysis?.title==="match"&&o.analysis?.artist==="match"&&o.analysis?.totalTracks===tracks.length&&o.analysis?.matchedTracks===tracks.length);
  if(identity&&content.every(o=>o.analysis?.status==="enabled"&&o.analysis?.explicitContentIdEnabled===true))
    return {outcome:"rejected",code:"DOCUMENT_CONTENT_ID_ENABLED",reason:"Le justificatif fourni indique explicitement Content ID actif pour les titres déclarés. Désactive cette gestion et fournis une preuve corrigée, ou conteste la décision."};
  const names=accountNames.map(key).filter(Boolean);
  if(!names.includes(key(pack.artist))||tracks.some(t=>key(t.artist||pack.artist)!==key(pack.artist)))return review("ARTIST","Identité artistique ou crédits à vérifier.");
  if(pack.creationProcess?.aiAssistanceUsed!==false||tracks.some(t=>{const r=normalizeTrackRights(t.rightsInfo);return !r.valid||!r.value||r.value.status!=="controlled"||r.value.management!=="none"||!t.originalFileHash||!(/^[0-9a-f]{64}$/i.test(t.originalFileHash))||t.audioVersion!==1||!t.audioName||!t.downloadZip;}))
    return review("RIGHTS","Droits tiers, gestion externe, aide IA ou données de fichier à examiner.");
  if(new Set(tracks.map(t=>key(t.title))).size!==tracks.length||tracks.some(t=>key(t.title).length<3)||!pack.downloadZip||!pack.coverPack)
    return review("FILES","Titres ou fichiers du pack à vérifier.");
  if(!identity||expected.some(e=>e.kind==="rights_authorization")||content.some(o=>o.analysis?.status!=="disabled"||o.analysis?.explicitContentIdDisabled!==true)||report.technicalScore!==10||report.confidenceScore!==6||report.checks.some(c=>c.status!=="confirmed"))
    return review("COHERENCE","La concordance documentaire complète n’est pas établie.");
  if(report.localResearch?.state!=="server_catalogue_searched"||!Array.isArray(report.localResearch.sources)||report.localResearch.sources.length)
    return review("CATALOGUE","Recherche interne indisponible ou correspondance à vérifier.");
  const external=report.externalResearch;
  if(!external||!Array.isArray(external.sources)||external.sources.length||!(external.state==="not_authorized"||(external.state==="searched"&&external.checkedTracks===tracks.length)))
    return review("PUBLIC_RESEARCH","Recherche publique incomplète ou correspondance : Founder doit examiner.");
  return {outcome:"approved",code:"DOCUMENTARY_COHERENCE",reason:"Déclarations, fichiers, justificatif et catalogue concordants. Acceptation documentaire automatique ; les droits ne sont pas certifiés indépendamment."};
}
function newAutomaticSubmission(submittedAt,now=new Date()){
  return {version:VERSION,id:crypto.randomUUID(),state:"queued",submittedAt,queuedAt:now.toISOString()};
}
function snapshotFilter(pack){
  return {_id:pack._id,status:"pending",submittedAt:pack.submittedAt,updatedAt:pack.updatedAt===undefined?{$exists:false}:pack.updatedAt,moderatedAt:pack.moderatedAt===undefined?{$exists:false}:pack.moderatedAt,moderationHidden:{$ne:true},rejectionForfeitedAt:{$exists:false},"humanModeration.state":"pending","automaticModeration.id":pack.automaticModeration.id,"automaticModeration.state":"queued"};
}
function decisionPatch(pack,decision,now=new Date()){
  const at=now.toISOString(); const auto={...pack.automaticModeration,state:decision.outcome,code:decision.code,reason:decision.reason,decidedAt:at};
  if(decision.outcome==="review")return {$set:{automaticModeration:auto}};
  if(!["approved","rejected"].includes(decision.outcome))throw Error("Unknown decision");
  const fields={automaticModeration:{...auto,effectsPending:true},status:decision.outcome,moderatedAt:at,updatedAt:at,moderatedBy:"sonara_auto"};
  if(decision.outcome==="approved")return {$set:{...fields,wasPublished:true,publishedAt:at},$unset:{rejectionReason:"",rejectedAt:""}};
  return {$set:{...fields,rejectionReason:decision.reason,rejectedAt:at}};
}
module.exports={VERSION,decideAutomaticPack,newAutomaticSubmission,snapshotFilter,decisionPatch,review};
