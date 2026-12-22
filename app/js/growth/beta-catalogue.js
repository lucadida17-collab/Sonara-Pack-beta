(() => {
  "use strict";
  const usages = [
    ["cinematic_emotion","Cinématique & Émotion","cinema"],
    ["vlog_lifestyle","Vlog & Lifestyle","vlog"],
    ["documentary_suspense","Documentaire & Suspense","documentary"],
    ["urban_energy","Urbain & Énergie","urban"],
    ["podcast_chill","Podcast & Chill","podcast"],
    ["gaming_tech","Gaming & Tech","gaming"],
    ["intro_transition","Intro & Transition","intro"]
  ];
  const formats = [
    ["all","Tous les usages",usages.map(x=>x[0])],
    ["youtube","Vidéos YouTube",["vlog_lifestyle","cinematic_emotion","documentary_suspense","gaming_tech","intro_transition","urban_energy"]],
    ["formats_courts","TikTok, Reels, Shorts",["urban_energy","intro_transition","vlog_lifestyle"]],
    ["videos_longues","Vidéos longues",["vlog_lifestyle","documentary_suspense","cinematic_emotion","podcast_chill","intro_transition"]],
    ["television","Chaînes TV & émissions",["documentary_suspense","intro_transition","cinematic_emotion","podcast_chill"]],
    ["films","Films & productions",["cinematic_emotion","documentary_suspense","intro_transition"]]
  ];
  function safePreview(origin,pack,track){
    if (!pack || !track || !pack.id || !track.id || !track.previewAudioUrl) return "";
    const expected="/api/media/preview/"+encodeURIComponent(pack.id)+"/"+encodeURIComponent(track.id);
    try {
      const probe=new URL(track.previewAudioUrl,origin);
      return probe.origin===origin && probe.pathname===expected && !probe.search && !probe.hash ? probe.href : "";
    } catch { return ""; }
  }
  if (typeof module!=="undefined" && module.exports) { module.exports={formats,usages,safePreview}; return; }
  const guest=window.SonaraBetaGuest;
  if (!guest) return;
  const {origin}=guest.guestApi(location);
  const el=(name,cls,value)=>{const n=document.createElement(name);if(cls)n.className=cls;if(value!=null)n.textContent=value;return n;};
  const action=(caption,fn,cls="beta-action")=>{const b=el("button",cls,caption);b.type="button";b.addEventListener("click",fn);return b;};
  const home=document.getElementById("beta-catalogue");
  const explorer=document.getElementById("beta-explorer");
  const detail=document.getElementById("beta-pack-detail");
  if (!home || !explorer || !detail) return;
  const status=document.getElementById("beta-catalog-status");
  let catalogue=[],classification=new Map(),matchedTracks=new Map();
  function signup(pack){
    const a=el("a","beta-action","Créer un compte pour télécharger");
    const returnTo="/app/pages/catalog/pack.html?id="+encodeURIComponent(pack.id);
    a.href="/app/pages/auth/inscription.html?returnTo="+encodeURIComponent(returnTo);
    return a;
  }
  function card(pack,usage=null){
    const article=el("article","beta-card beta-catalog-pack");
    const cover=el("img","beta-cover");
    cover.alt="Pochette de "+pack.title;
    cover.loading="lazy";
    try {
      const u=new URL(pack.coverUrl,origin);
      if (u.origin===origin && /^\/(?:api\/media\/|uploads\/)/.test(u.pathname) && !u.username && !u.password){cover.src=u.href;cover.dataset.sonaraBookCover=u.href;article.append(cover);}
    } catch {}
    article.append(el("h3","",pack.title),el("p","",pack.artist));
    const tracks=Array.isArray(pack.tracks)?pack.tracks:[];
    article.append(el("p","",tracks.length+" titre"+(tracks.length===1?"":"s")),action("Découvrir le pack",()=>openPack(pack,usage)));
    return article;
  }
  function openPack(pack,usage=null){
    detail.replaceChildren();
    const back=action("Retour à la sélection",()=>{detail.hidden=true; detail.querySelectorAll("audio").forEach(a=>a.pause());},"creator-explorer-back");
    detail.append(back,el("h2","",pack.title),el("p","",pack.artist));
    const matches=new Set((matchedTracks.get(pack.id)||[]).filter(item=>item.usage===usage).map(item=>item.trackId));
    const relevant=[...(pack.tracks||[])].sort((a,b)=>Number(matches.has(String(b.id)))-Number(matches.has(String(a.id))));
    for (const track of relevant){
      const section=el("article","beta-card");
      section.append(el("h3","",track.title));
      if(matches.has(String(track.id)))section.append(el("p","creator-explorer-badge","Adaptée à cette situation"));
      const src=safePreview(origin,pack,track);
      if(src){const audio=el("audio");audio.controls=true;audio.preload="none";audio.setAttribute("controlslist","nodownload");audio.setAttribute("aria-label","Extrait 30 secondes : "+track.title);audio.src=src;section.append(audio);}
      else section.append(el("p","","Extrait indisponible."));
      detail.append(section);
    }
    detail.append(signup(pack));
    detail.hidden=false;
    detail.scrollIntoView({block:"start",behavior:"smooth"});
  }
  function renderCards(root,packs,usage=null){
    root.replaceChildren();
    if(!packs.length){root.append(el("p","creator-explorer-status","Pas encore de pack pour cette sélection. D’autres arriveront après validation."));return;}
    root.append(...packs.map(pack=>card(pack,usage)));
  }
  function renderExplorer(format=null,usage=null){
    explorer.replaceChildren();
    if(format===null){
      const grid=el("div","creator-explorer-filters");
      for(const f of formats){grid.append(action(f[1],()=>renderExplorer(f),"creator-explorer-format format-"+f[0]));}
      explorer.append(grid);return;
    }
    explorer.append(action(usage?"Retour aux catégories":"Retour aux formats",()=>renderExplorer(usage?format:null),"creator-explorer-back"));
    if(usage){
      explorer.append(el("h2","","Packs disponibles · "+usage[1]));
      const results=el("div","beta-grid");renderCards(results,catalogue.filter(p=>(classification.get(p.id)||[]).includes(usage[0])),usage[0]);explorer.append(results);return;
    }
    const grid=el("div","creator-explorer-grid");
    for(const id of format[2]){
      const u=usages.find(v=>v[0]===id); if(!u)continue;
      const b=action("",()=>renderExplorer(format,u),"creator-explorer-card tone-"+u[2]);
      const picture=el("img","creator-explorer-category-art");picture.src="/assets/image/explorer/"+u[2]+".jpg";picture.alt="";
      b.append(picture,el("strong","",u[1]),el("small","",catalogue.filter(p=>(classification.get(p.id)||[]).includes(id)).length+" pack(s)"));grid.append(b);
    }
    explorer.append(el("h2","",format[1]),grid);
  }
  async function load(){
    const res=await fetch(origin+"/api/public/catalog/index",{credentials:"omit",cache:"no-store"});
    if(!res.ok)throw Error();
    const data=await res.json();
    catalogue=Array.isArray(data.packs)?data.packs.filter(p=>p && typeof p.id==="string" && Array.isArray(p.tracks)):[];
    try{
      const discovery=await fetch(origin+"/api/packs?surface=creator_explorer",{credentials:"omit",cache:"no-store"});
      if(discovery.ok){const data=await discovery.json();classification=new Map((data.packs||[]).filter(p=>usages.some(u=>u[0]===p.creator_usage)).map(p=>[p.id,[...new Set([p.creator_usage,...(Array.isArray(p.creator_usages)?p.creator_usages:[])])]]));matchedTracks=new Map((data.packs||[]).map(p=>[p.id,Array.isArray(p.creator_track_usages)?p.creator_track_usages:[]]));}
    }catch{}
    status.textContent=catalogue.length?"":"Aucun pack disponible pour le moment.";
    renderCards(home,catalogue);
    renderExplorer();
    document.getElementById("beta-artist-catalogue").replaceChildren(...Array.from(new Set(catalogue.map(p=>p.artist).filter(Boolean))).map(artist=>action(artist,()=>{
      const list=document.getElementById("beta-artist-packs");renderCards(list,catalogue.filter(p=>p.artist===artist));
    })));
  }
  window.addEventListener("hashchange",()=>{detail.hidden=true;detail.querySelectorAll("audio").forEach(a=>a.pause());});
  load().catch(()=>{status.textContent="Catalogue momentanément indisponible.";explorer.replaceChildren(el("p","","Catalogue momentanément indisponible."));});
})();