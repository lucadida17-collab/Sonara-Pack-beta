const REASONS = Object.freeze({
  content_id: ["Revendication Content ID ou automatique","CONTENT_ID_CLAIM"],
  rights_ai: ["Droits ou musique générée par IA","OTHER_RIGHTS_VIOLATION"],
  format: ["Format Type Beat ou tag vocal","CREATOR_PACK_POLICY_VIOLATION"]
});
function prepareCreatorPackReport({identity,pack,body={}}) {
  const clean=(value,max=180)=>String(value??"").trim().slice(0,max);
  const fail=(status,message)=>({ok:false,status,message});
  if (!identity?.accountId || String(body.accountId)!==String(identity.accountId)) return fail(403,"Compte déclarant invalide.");
  if (!pack || pack.status!=="approved" || pack.moderationHidden===true || pack.rejectionForfeitedAt || String(pack.id)!==String(body.packId)) return fail(404,"Pack publié introuvable.");
  const cause=clean(body.reportReason,40);
  if(!Object.hasOwn(REASONS,cause)) return fail(400,"Choisis un motif de signalement.");
  const trackId=clean(body.trackId);
  if(trackId && !pack.tracks?.some(track=>String(track.id)===trackId)) return fail(400,"Track inconnue dans ce pack.");
  const message=clean(body.message,1000),platform=clean(body.externalPlatform,120),url=clean(body.externalUrl,1200);
  if(message.length<10) return fail(400,"Décris le problème (au moins 10 caractères).");
  if(cause==="content_id"&&!platform) return fail(400,"Indique la plateforme de la revendication.");
  if(url&&!/^https?:\/\//i.test(url)) return fail(400,"Indique une URL http ou https valide.");
  const artistId=clean(pack.accountId||pack.artistAccountId||pack.artistId);
  return {ok:true,label:REASONS[cause][0],incident:{incidentType:REASONS[cause][1],reporterAccountId:identity.accountId,reporterUserId:identity.rootId||null,
    reportedAccountId:artistId||null,artistId:artistId||null,packId:String(pack.id),trackId:trackId||null,
    externalPlatform:platform,externalUrl:url,reason:message,evidence:clean(body.evidence,1200)}};
}
module.exports={prepareCreatorPackReport,REASONS};
