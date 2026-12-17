/* Shared presentation for V1 LOCAL audio purchase terms. No extra legal license per track. */
(() => {
  'use strict';
  const labels=Object.freeze({perpetual:'Illimitée', '1_year':'1 an','3_years':'3 ans','5_years':'5 ans','10_years':'10 ans',inherit:'Même durée que le pack'});
  const allowed=Object.keys(labels).filter(k=>k!=='inherit');
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function localMode(state=window.SonaraCommercial?.getState?.()) {return state?.confirmedByApi===true&&state.environment==='local'&&state.mode==='COMMERCIAL';}
  const ruleText='Les vidéos publiées légalement pendant la période autorisée peuvent rester en ligne et monétisées selon la licence. Toute nouvelle utilisation après expiration exige un renouvellement.';
  function term(pack,trackId=null){const terms=pack?.localV1LicenseTerms||{};return trackId&&allowed.includes(terms.tracks?.[trackId])?terms.tracks[trackId]:allowed.includes(terms.pack)?terms.pack:'perpetual';}
  const select=(name,value,inherit=false)=>`<select name="${esc(name)}" style="width:100%;padding:10px;border:1px solid currentColor;border-radius:8px;color:inherit;background:var(--card-bg,#20242b);color-scheme:dark;" data-i18n-whole-text>${(inherit?['inherit',...allowed]:allowed).map(key=>`<option value="${key}" ${key===value?'selected':''}>${labels[key]}</option>`).join('')}</select>`;
  function fields({packTerm='perpetual',tracks=[],saveButton=false}) {
    return `<fieldset class="sonara-license-duration-fields" style="display:grid;gap:14px;min-width:0;border:1px solid rgba(128,128,128,.45);border-radius:12px;padding:16px" data-i18n-whole-text><legend>Durée des droits d’utilisation</legend><p>Une seule licence pour tout le pack. Seule la durée varie selon l’achat.</p><label><span>Achat du pack complet</span>${select('packLicenseTerm',allowed.includes(packTerm)?packTerm:'perpetual')}</label><p>Achat individuel des morceaux</p>${tracks.map((t,i)=>`<label style="display:grid;gap:6px;min-width:0"><span data-user-content>${esc(t.title||`#${i+1}`)}</span>${select(`trackLicenseTerm_${i}`,allowed.includes(t.term)?t.term:'inherit',true)}</label>`).join('')}<small>${ruleText}</small>${saveButton?'<button type="button" class="license-save" data-save-license-duration>Enregistrer les durées</button><p role="status" data-duration-save-status></p>':''}</fieldset>`;
  }
  function read(form,tracks){return {pack:form.elements.packLicenseTerm?.value||'perpetual',tracks:Object.fromEntries(tracks.map((track,i)=>[String(track.id),form.elements[`trackLicenseTerm_${i}`]?.value||'inherit']))};}
  function notice(pack,trackId){const value=term(pack,trackId);return `<p data-i18n-whole-text><strong>Durée des droits d’utilisation</strong> : <strong>${labels[value]}</strong></p><p data-i18n-whole-text>${ruleText}</p>`;}
  function renewal(packId,trackId,state){
    if(!state||!['active','expired','perpetual'].includes(state.status))return '';
    if(state.status==='perpetual')return '<small class="sonara-library-license-status" data-i18n-whole-text>Licence illimitée</small>';
    const date=new Date(state.expiresAt); const locale=window.SonaraI18n?.getLanguage?.()||document.documentElement.lang||'fr';
    const dateStr=Number.isFinite(date.getTime())?new Intl.DateTimeFormat(locale,{dateStyle:'medium',timeStyle:'short'}).format(date):'';
    return `<div class="sonara-library-license-status" style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;max-width:100%;font-size:.85em"><span data-i18n-whole-text>${state.status==='expired'?'Licence expirée':'Licence active'}</span><time datetime="${esc(state.expiresAt)}" data-user-content>${esc(dateStr)}</time></div>`;
  }
  function renewalAction(packId,trackId,state){
    if(state?.status!=='expired')return null;
    const available=state.renewalAvailable===true;
    return {available,label:available?'Renouveler la licence':trackId?'Impossible de renouveler : track indisponible':'Impossible de renouveler : pack indisponible',href:available?`/app/pages/catalog/pack.html?id=${encodeURIComponent(packId)}${trackId?`&trackId=${encodeURIComponent(trackId)}`:''}&renewLicense=1`:null};
  }
  window.SonaraLicenseDuration=Object.freeze({labels,localMode,term,fields,read,notice,renewal,renewalAction,ruleText});
})();
