"use strict";
function locked(pack){return ["suspended","banned"].includes(pack?.packRightsModeration?.state);}
function decide(pack, incident, action, reason, now = new Date().toISOString()){
  if(!pack || !incident || String(pack.id)!==String(incident.packId)||incident.status!=="CONFIRMED")throw Error("Un signalement confirmé sur ce pack est obligatoire.");
  reason=String(reason||"").trim();
  if(reason.length<10||reason.length>1000)throw Error("Motive la décision (10 à 1000 caractères).");
  const owner=String(incident.reportedAccountId||incident.artistId||"");
  if(owner && ![pack.artistId,pack.accountId,pack.artistAccountId].filter(Boolean).map(String).includes(owner))throw Error("Le propriétaire du pack ne correspond plus au dossier.");
  const old=pack.packRightsModeration;
  if(pack.moderationHidden===true)throw Error("Ce pack est déjà masqué par une sanction de compte.");
  if(locked(pack)&&old.incidentId!==incident.incidentId)throw Error("Ce pack relève déjà d’un autre dossier de modération.");
  if(action==="keep"){
    if(locked(pack))throw Error("Lève d’abord la restriction existante.");
    return {...pack,packRightsModeration:{state:"kept",incidentId:incident.incidentId,reason,decidedAt:now}};
  }
  if(action==="restore"){
    if(old?.state!=="suspended"||old.incidentId!==incident.incidentId)throw Error("Seule une suspension de ce dossier peut être levée ici.");
    return {...pack,status:old.previousStatus||"approved",packRightsModeration:{...old,state:"restored",restoreReason:reason,restoredAt:now},updatedAt:now};
  }
  if(!["suspend","ban"].includes(action))throw Error("Décision invalide.");
  if(old?.state==="banned")throw Error("Ce pack a déjà été interdit définitivement.");
  if(!locked(pack)&&pack.status!=="approved")throw Error("Le pack n’est plus publié.");
  return {...pack,status:"rejected",canResubmit:false,rejectionReason:reason,moderatedAt:now,updatedAt:now,packRightsModeration:{state:action==="ban"?"banned":"suspended",incidentId:incident.incidentId,reason,previousStatus:old?.state==="suspended"?old.previousStatus:pack.status,decidedAt:now}};
}
module.exports={locked,decide};
