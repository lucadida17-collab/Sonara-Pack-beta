"use strict";
// Commercial duration is an acquisition term, not a second legal license.
// This module is used only by server-local.js in commercial audio mode.
const crypto = require('node:crypto');
const TERMS = Object.freeze(['perpetual','1_year','3_years','5_years','10_years']);
const YEARS = Object.freeze({'1_year':1,'3_years':3,'5_years':5,'10_years':10});
const RULE = 'published_within_term_survives_expiry_v1';
const TERM_SOURCE = 'stripe_checkout_local_v1_term';
const str = x => String(x ?? '');
const fail = (code,message) => Object.assign(new Error(message), {code});
const enabled = (policy,pack) => policy?.environment === 'local' && policy?.mode === 'COMMERCIAL' && ['', 'audio'].includes(str(pack?.contentType || 'audio').toLowerCase());
function normalizeTerms(value, tracks = []) {
  if (value === undefined || value === null) return {pack:'perpetual',tracks:{}};
  if (typeof value !== 'object' || Array.isArray(value) || !TERMS.includes(value.pack) || !value.tracks || typeof value.tracks !== 'object' || Array.isArray(value.tracks)) throw fail('LICENSE_DURATION_INVALID','Durée de licence invalide.');
  const ids = new Set(tracks.map(t=>str(t.id)));
  const entries = [];
  for (const [id,term] of Object.entries(value.tracks)) {
    if (!ids.has(id) || ![...TERMS,'inherit'].includes(term)) throw fail('LICENSE_DURATION_INVALID','Durée de morceau invalide.');
    if (term !== 'inherit') entries.push([id,term]);
  }
  return {pack:value.pack,tracks:Object.fromEntries(entries)};
}
function offer(pack,trackId=null) {
  const policy=normalizeTerms(pack.localV1LicenseTerms,pack.tracks||[]);
  const track=str(trackId);
  if(track && !(pack.tracks||[]).some(t=>str(t.id)===track)) throw fail('LICENSE_DURATION_INVALID','Morceau introuvable.');
  return {term:track && Object.hasOwn(policy.tracks,track)?policy.tracks[track]:policy.pack,rule:RULE,trackIds:track?[track]:(pack.tracks||[]).map(t=>str(t.id))};
}
function expiry(paidAt,term) {
  if(!TERMS.includes(term)) throw fail('LICENSE_DURATION_INVALID','Durée de licence invalide.');
  const start=new Date(paidAt);
  if(!Number.isFinite(start.getTime())) throw fail('LICENSE_PAID_DATE_INVALID','Date de paiement invalide.');
  if(term==='perpetual')return null;
  const month=start.getUTCMonth(), day=start.getUTCDate();
  const end=new Date(start); end.setUTCDate(1); end.setUTCFullYear(end.getUTCFullYear()+YEARS[term]); end.setUTCMonth(month);
  const last=new Date(end);last.setUTCMonth(month+1,0);end.setUTCDate(Math.min(day,last.getUTCDate()));
  return end.toISOString();
}
const owns = (account,packId,trackId) => trackId ? (account.downloadedTracks||[]).some(x=>str(x)===str(trackId)) : (account.downloadedPacks||[]).some(x=>str(x)===str(packId));
function status(rows,account,packId,trackId=null,now=Date.now(),simulatedIds=null) {
  const relevant=rows.filter(r=>r.recordType==='LICENSE_PAID_GRANT'&&str(r.accountId)===str(account.accountId||account.id)&&str(r.packId)===str(packId));
  const exact=relevant.filter(r=>str(r.trackId)===str(trackId));
  const packRows=relevant.filter(r=>!r.trackId);
  // Previously-owned content without a recorded grant predates timed licenses; never invent an expiry.
  const legacy=(owns(account,packId,trackId)&&(!exact.length||exact.some(r=>r.priorLegacyOwnership))) || (trackId&&owns(account,packId,null)&&(!packRows.length||packRows.some(r=>r.priorLegacyOwnership)));
  if(legacy)return {status:'perpetual',expiresAt:null,legacy:true};
  const covering=trackId?[...exact,...packRows.filter(r=>Array.isArray(r.trackIds)&&r.trackIds.includes(str(trackId)))]:exact;
  const perpetual=covering.find(r=>r.term==='perpetual');
  if(perpetual)return {status:'perpetual',expiresAt:null,grant:perpetual};
  const finite=covering.filter(r=>Number.isFinite(Date.parse(r.expiresAt))).sort((a,b)=>Date.parse(b.expiresAt)-Date.parse(a.expiresAt));
  const active=finite.find(r=>Date.parse(r.expiresAt)>Number(now)&&!simulatedIds?.has(r.id));
  if(active)return {status:'active',expiresAt:active.expiresAt,grant:active};
  const latest=finite[0];
  if(!latest)return {status:'not_owned',expiresAt:null};
  const simulated=Date.parse(latest.expiresAt)>Number(now)&&simulatedIds?.has(latest.id);
  return {status:'expired',expiresAt:latest.expiresAt,grant:latest,...(simulated?{simulatedExpiration:true}:{})};
}
function renewalAvailability(pack,trackId,policy){
  const {checkLocalV1SaleEligibility}=require('../finance/local-v1-checkout');
  if(!pack||!checkLocalV1SaleEligibility(pack,policy).ok)return false;
  const item=trackId?(pack.tracks||[]).find(t=>str(t.id)===str(trackId)):pack;
  if(!item||['deleted','archived','isArchived','moderationHidden','salePaused','salesDisabled','paymentBlocked'].some(k=>item[k]===true)||['deleted','archived','moderation_hidden','rejected','suspended'].includes(str(item.status).toLowerCase()))return false;
  const price=Number(str(item.price||item.packPrice||item.totalPrice).replace('€','').replace(',','.').trim());
  return Number.isFinite(price)&&price>0;
}
function createService(store,{simulateExpiration=false,simulateUnavailableTracks=false}={}){
  const rows=()=>store.readLocal();
  // In-memory snapshot only: never rewrite the signed grants or the system clock.
  let simulatedIds=null, unavailableScopes=new Set();
  const scopeKey=(accountId,packId,trackId)=>JSON.stringify([str(accountId),str(packId),str(trackId)]);
  function startExpirationSimulation(){
    if(!simulateExpiration&&!simulateUnavailableTracks)return 0;
    if(simulatedIds)return simulatedIds.size;
    const eligible=rows().filter(r=>r.recordType==='LICENSE_PAID_GRANT'&&r.environment==='local'&&r.term!=='perpetual'&&Number.isFinite(Date.parse(r.expiresAt)));
    if(simulateUnavailableTracks)unavailableScopes=new Set(eligible.filter(r=>r.trackId).map(r=>scopeKey(r.accountId,r.packId,r.trackId)));
    simulatedIds=new Set(eligible.filter(r=>simulateExpiration||(simulateUnavailableTracks&&r.trackId)).map(r=>r.id));
    return simulatedIds.size;
  }
  const effectiveStatus=(records,account,packId,trackId,now)=>status(records,account,packId,trackId,now,simulatedIds);
  function isSimulatedUnavailableTrack(account,packId,trackId,state){
    return Boolean(trackId&&unavailableScopes.has(scopeKey(account.accountId||account.id,packId,trackId))&&
      (state??effectiveStatus(rows(),account,packId,trackId,Date.now()).status)==='expired');
  }
  function recordOffer(acceptance,terms){
    if(!acceptance?.acceptanceId||!TERMS.includes(terms?.term)||terms.rule!==RULE)throw fail('LICENSE_DURATION_INVALID','Offre de licence invalide.');
    const snapshot=rows().find(r=>r.recordType==='LICENSE_SNAPSHOT'&&r.id===acceptance.licenseSnapshotId);
    if(!snapshot||snapshot.licenseHash!==acceptance.licenseHash)throw fail('LICENSE_DURATION_INVALID','Instantané juridique introuvable.');
    const effectiveLicenseText=snapshot.licenseText.replace(/^duration=.*$/m,`duration=${terms.term}`)+`\ndurationRule=${RULE}\ncoveredTrackIds=${JSON.stringify(terms.trackIds)}`;
    const effectiveLicenseHash=crypto.createHash('sha256').update(effectiveLicenseText).digest('hex');
    return store.insert({effectiveLicenseText,effectiveLicenseHash,id:`term_offer:${acceptance.acceptanceId}`,uniqueKey:`term_offer:${acceptance.acceptanceId}`,recordType:'LICENSE_TERM_OFFER',acceptanceId:acceptance.acceptanceId,accountId:acceptance.accountId,packId:acceptance.packId,trackId:acceptance.trackId||null,licenseHash:acceptance.licenseHash,licenseSnapshotId:acceptance.licenseSnapshotId,packLicenseVersion:acceptance.packLicenseVersion,...terms,createdAt:acceptance.acceptedAt});
  }
  function grant({session,account,paidAt}){
    const m=session.metadata||{};
    if(session.payment_status!=='paid'||session.livemode!==false||m.sonaraEnvironment!=='LOCAL'||!session.id)throw fail('LICENSE_PAYMENT_INVALID','Paiement LOCAL TEST non confirmé.');
    return store.transaction('INSERT',records=>{
      const existing=records.find(r=>r.recordType==='LICENSE_PAID_GRANT'&&r.sessionId===session.id);
      if(existing){
        if(str(existing.accountId)!==str(account.accountId||account.id)||str(existing.packId)!==str(m.packId)||str(existing.trackId)!==str(m.trackId)||existing.term!==m.sonaraLicenseTerm||existing.acceptanceId!==m.licenseAcceptanceId||m.resourceId)throw fail('LICENSE_PAYMENT_INVALID','Rejeu de paiement incohérent.');
        return existing;
      }
      const source=records.find(r=>r.recordType==='LICENSE_TERM_OFFER'&&r.acceptanceId===m.licenseAcceptanceId);
      if(!source||source.term!==m.sonaraLicenseTerm||str(source.accountId)!==str(account.accountId||account.id)||str(source.packId)!==str(m.packId)||str(source.trackId)!==str(m.trackId)||m.resourceId)throw fail('LICENSE_PAYMENT_INVALID','Offre historique de licence introuvable ou incohérente.');
      const reservation=records.find(r=>r.recordType==='LICENSE_CHECKOUT_RESERVATION'&&r.id===m.sonaraTermReservationId);
      const linked=records.find(r=>r.recordType==='LICENSE_CHECKOUT_LINK'&&r.reservationId===reservation?.id);
      if(!reservation||reservation.acceptanceId!==source.acceptanceId||reservation.accountId!==source.accountId||reservation.packId!==source.packId||str(reservation.trackId)!==str(source.trackId)||reservation.term!==source.term||(linked&&linked.sessionId!==session.id))throw fail('LICENSE_PAYMENT_INVALID','Réservation de paiement incohérente.');
      const exact=records.filter(r=>r.recordType==='LICENSE_PAID_GRANT'&&r.accountId===source.accountId&&r.packId===source.packId&&str(r.trackId)===str(source.trackId));
      const row={...source,id:`term_grant:${session.id}`,uniqueKey:`term_grant:${session.id}`,recordType:'LICENSE_PAID_GRANT',environment:'local',offerId:source.id,sessionId:session.id,paidAt,expiresAt:expiry(paidAt,source.term),createdAt:paidAt,priorLegacyOwnership:owns(account,source.packId,source.trackId)&&(!exact.length||exact.some(r=>r.priorLegacyOwnership))};
      records.push(row);return row;
    });
  }
  const pendingFrom = (records,accountId,packId) => records.filter(r=>r.recordType==='LICENSE_CHECKOUT_RESERVATION' && r.accountId===str(accountId) && r.packId===str(packId) && !records.some(e=>e.recordType==='LICENSE_CHECKOUT_CLOSED'&&e.reservationId===r.id)).map(r=>({...r,sessionId:records.find(e=>e.recordType==='LICENSE_CHECKOUT_LINK'&&e.reservationId===r.id)?.sessionId||null}));
  function reserve(accountId,packId,trackId,term,acceptanceId,account,allowRepeat=false){
    return store.transaction('INSERT',records=>{
      if(pendingFrom(records,accountId,packId).length)throw fail('LICENSE_CHECKOUT_PENDING','Un paiement est déjà en cours pour ce pack.');
      if(account&&!allowRepeat&&['active','perpetual'].includes(effectiveStatus(records,account,packId,trackId).status))throw fail('ALREADY_OWNED','Vous possédez déjà une licence active.');
      const row={acceptanceId,recordType:'LICENSE_CHECKOUT_RESERVATION',id:`duration_checkout_${crypto.randomUUID()}`,environment:'local',accountId:str(accountId),packId:str(packId),trackId:trackId||null,term,createdAt:new Date().toISOString()};records.push(row);return row;
    });
  }
  function close(reservationId,reason){return store.insert({id:`duration_closed:${reservationId}`,uniqueKey:`duration_closed:${reservationId}`,recordType:'LICENSE_CHECKOUT_CLOSED',reservationId,reason,createdAt:new Date().toISOString()});}
  function link(reservationId,sessionId){return store.insert({id:`duration_link:${reservationId}`,uniqueKey:`duration_link:${reservationId}`,recordType:'LICENSE_CHECKOUT_LINK',reservationId,sessionId,createdAt:new Date().toISOString()});}
  function legacyAcceptance(accountId,packId,trackId){
    const records=rows(), offered=new Set(records.filter(r=>r.recordType==='LICENSE_TERM_OFFER').map(r=>r.acceptanceId));
    const list=records.filter(r=>r.recordType==='LICENSE_ACCEPTANCE'&&r.accountId===str(accountId)&&r.packId===str(packId)&&!r.resourceId&&r.source!==TERM_SOURCE&&!offered.has(r.acceptanceId)).sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt));
    return list.find(r=>str(r.trackId)===str(trackId))|| (trackId?list.find(r=>!r.trackId):null)||null;
  }
  return {recordOffer,grant,reserve,close,link,legacyAcceptance,startExpirationSimulation,isSimulatedUnavailableTrack,pending:(accountId,packId)=>pendingFrom(rows(),accountId,packId),status:(account,packId,trackId,now)=>effectiveStatus(rows(),account,packId,trackId,now),actualStatus:(account,packId,trackId,now)=>status(rows(),account,packId,trackId,now),getGrantForAcceptance:(accountId,acceptanceId)=>rows().find(r=>r.recordType==='LICENSE_PAID_GRANT'&&r.accountId===str(accountId)&&r.acceptanceId===str(acceptanceId))||null,isTimedAcceptance:(acceptanceId)=>rows().some(r=>r.recordType==='LICENSE_TERM_OFFER'&&r.acceptanceId===str(acceptanceId)||r.recordType==='LICENSE_ACCEPTANCE'&&r.acceptanceId===str(acceptanceId)&&r.source===TERM_SOURCE),getOffer:(acceptanceId)=>rows().find(r=>r.recordType==='LICENSE_TERM_OFFER'&&r.acceptanceId===str(acceptanceId))||null, statuses(account,packs,now=Date.now(),policy=null){
    const records=rows(), result=[], seen=new Set(), byPack=new Map(packs.map(p=>[str(p.id),p]));
    function add(packId,trackId){
      const key=JSON.stringify([packId,trackId]);if(seen.has(key))return;seen.add(key);
      const {grant,...s}=effectiveStatus(records,account,packId,trackId,now);
      if(s.status==='not_owned')return;
      const pack=byPack.get(packId),track=trackId?(pack?.tracks||[]).find(t=>str(t.id)===trackId):null;
      const listed=!!pack&&str(pack.status).toLowerCase()==='approved'&&!pack.moderationHidden&&(!trackId||!!track);
      const receipt=records.find(r=>r.recordType==='LICENSE_RECEIPT'&&str(r.accountId)===str(account.accountId||account.id)&&str(r.packId)===packId&&str(r.trackId)===str(trackId));
      const rights=records.find(r=>r.recordType==='RIGHTS_DECLARATION'&&str(r.packId)===packId);
      const title=trackId?(track?.title||receipt?.trackTitleSnapshot||rights?.trackDeclarations?.find(t=>str(t.trackId)===trackId)?.title||''):(pack?.title||receipt?.packTitleSnapshot||rights?.packTitleSnapshot||'');
      result.push({packId,trackId,...s,...(policy?{renewalAvailable:!isSimulatedUnavailableTrack(account,packId,trackId,s.status)&&renewalAvailability(pack,trackId,policy),catalogueAvailable:listed,title:str(title).slice(0,240)}:{})});
    }
    for(const pack of packs){
      const packId=str(pack.id);
      if(owns(account,packId,null))add(packId,null);
      for(const track of pack.tracks||[])if(owns(account,packId,track.id))add(packId,str(track.id));
    }
    // Paid grants remain visible to their own account even if the catalogue item was removed.
    if(policy)for(const grant of records)if(grant.recordType==='LICENSE_PAID_GRANT'&&str(grant.accountId)===str(account.accountId||account.id))add(str(grant.packId),grant.trackId?str(grant.trackId):null);
    return result;
  }};
}
module.exports={TERMS,RULE,TERM_SOURCE,enabled,normalizeTerms,offer,expiry,status,createService,renewalAvailability};
