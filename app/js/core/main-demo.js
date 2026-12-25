/* Démo Pré-V1 : aucune session serveur, aucun compte ni jeton réel.
 * Les vraies pages Sonara Flow sont utilisées en lecture seule. */
(() => {
  const HOSTS = ["sonarapack.com","www.sonarapack.com"];
  const API = "https://sonara-pack-beta.onrender.com";
  const ENTRY = "/app/pages/growth/beta-guest.html#accueil";
  const KEY = "sonaraMainGuestAccepted", ROLE = "sonaraMainGuestRole", DATA = "sonaraMainGuestStorage";
  if(!HOSTS.includes(location.hostname.toLowerCase()))return;
  const real=window.localStorage, tab=window.sessionStorage;
  function exit(){for(const key of [KEY,ROLE,DATA])tab.removeItem(key);}
  const path=location.pathname;
  const supported = path==="/home.html" || /^\/app\/pages\/catalog\/(?:pack|artist|library)\.html$/.test(path) || /^\/app\/pages\/creator\/(?:dashboard|(?:packs\/(?:create-pack|my-pack)|management\/create-pack))\.html$/.test(path);
  const marker = tab.getItem(KEY)==="1";
  // Un vrai compte ne peut jamais être remplacé par le profil de visite.
  if(real.getItem("sonaraSessionToken") || tab.getItem("sonaraSessionToken")){exit();return;}
  if(!supported){if(/^\/app\/pages\/auth\//.test(path))exit();return;}
  const selected = new URLSearchParams(location.search).get("sonara-demo");
  if(!marker){if(selected==="creator"||selected==="artist")location.replace(ENTRY);return;}
  const role=selected==="artist" || (selected!=="creator"&&(/^\/app\/pages\/creator\//.test(path)||tab.getItem(ROLE)==="artist"))?"artist":"creator";
  tab.setItem(ROLE,role);
  const id="sonara-demo-"+role;
  // Stockage virtuel circonscrit à l'onglet : aucun profil, réglage, jeton
  // ou brouillon réel n'est lu, modifié ou effacé par la démo.
  let values=new Map();
  try{const saved=JSON.parse(tab.getItem(DATA)||"[]");if(Array.isArray(saved))values=new Map(saved);}catch{}
  const persist=()=>tab.setItem(DATA,JSON.stringify([...values]));
  const virtual={
    getItem:k=>values.has(String(k))?values.get(String(k)):null,
    setItem:(k,v)=>{values.set(String(k),String(v));persist();},
    removeItem:k=>{values.delete(String(k));persist();},
    clear:()=>{values.clear();persist();},
    key:i=>[...values.keys()][i]??null,
    get length(){return values.size;}
  };
  try{Object.defineProperty(window,"localStorage",{configurable:true,value:virtual});if(window.localStorage!==virtual)throw Error();}
  catch{exit();location.replace("/app/pages/growth/beta-guest.html?static=1#accueil");return;}
  const profile=Object.freeze({id,accountId:id,userId:id,rootUserId:id,role:role==="artist"?"both":"user",status:"approved",artistStatus:"approved",name:role==="artist"?"Artiste démo":"Créateur démo",pseudo:role==="artist"?"Artiste démo":"Créateur démo",mail:id+"@example.invalid",downloadedPacks:[],downloadedTracks:[],downloadedResources:[],mainDemo:true,lastSeenHomeAnnouncement:"PRE_V1_1",lastSeenCreatorAnnouncement:"PRE_V1_1"});
  for(const key of ["sonaraLanguageChoice","sonaraLanguageChoiceV1","sonaraLanguageChoiceV2"])virtual.setItem(key,"1");
  virtual.setItem("sonaraLanguage",real.getItem("sonaraLanguage")||"fr");
  virtual.setItem("sonaraProfile",JSON.stringify(profile));virtual.setItem("sonaraProfileCreated","true");
  window.SonaraMainDemo=Object.freeze({profile,role,exit});
  const realFetch=window.fetch.bind(window);
  void realFetch(API+"/api/commercial-mode",{credentials:"omit",cache:"no-store"}).then(async r=>{if(r.ok){const m=await r.json();if(m.environment!=="main"||m.mode!=="PRE_V1"){exit();location.replace("/app/pages/auth/inscription.html");}}}).catch(()=>{});
  const json=(data,status=200)=>Promise.resolve(new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json"}}));
  const usage={cinematic_emotion:"Cinématique & Émotion",vlog_lifestyle:"Vlog & Lifestyle",documentary_suspense:"Documentaire & Suspense",urban_energy:"Urbain & Énergie",podcast_chill:"Podcast & Chill",gaming_tech:"Gaming & Tech",intro_transition:"Intro & Transition"};
  function previewPath(value,packId,trackId){
    try{const url=new URL(value,API);const expected="/api/media/preview/"+encodeURIComponent(packId)+"/"+encodeURIComponent(trackId);return url.origin===API&&url.pathname===expected&&!url.search&&!url.hash?url.href:"";}catch{return "";}
  }
  let catalogue;
  const publicCatalogue=async()=>{
    if(!catalogue)catalogue=realFetch(API+"/api/public/catalog/index",{credentials:"omit",cache:"no-store"}).then(async response=>{
      if(!response.ok)throw Error("Catalogue indisponible");
      const data=await response.json();if(data.environment!=="main"||!Array.isArray(data.packs))throw Error("Catalogue non public");
      return data.packs.filter(p=>p&&p.id&&p.contentType==="audio").map(p=>({...p,status:"approved",coverPack:p.coverUrl||p.coverPack||"",artistId:"demo-public-artist:"+p.artist,artistProfile:{accountId:"demo-public-artist:"+p.artist,pseudo:p.artist,biography:p.artistBiography,imageProfile:p.artistAvatar},tracks:(Array.isArray(p.tracks)?p.tracks:[]).map(t=>({...t,audioName:previewPath(t.previewAudioUrl||t.audioName,p.id,t.id),previewStart:0,previewAnalysisVersion:1,previewDuration:Math.min(30,Number(t.previewDuration)||30)}))}));
    }).catch(error=>{catalogue=null;throw error;});
    return catalogue;
  };
  window.fetch=async(input,init={})=>{
    const raw=typeof input==="string"||input instanceof URL?input:input?.url;
    const url=new URL(raw,location.href),method=String(init.method||input?.method||"GET").toUpperCase();
    const p=url.pathname,read=["GET","HEAD"].includes(method);
    if(url.origin!==API){if(url.origin===location.origin&&!read)return json({success:false,code:"DEMO_READ_ONLY"},403);return realFetch(input,init);}
    if(!read)return json({success:false,code:"DEMO_READ_ONLY",message:"Compte démo : aucune publication, vente, acquisition ou modification enregistrée. Créez un compte pour continuer."},403);
    if(p==="/api/health")return json({ok:true,environment:"main"});
    if(p==="/api/commercial-mode")return json({environment:"main",mode:"PRE_V1",paymentsActive:false,bankAccessible:false,stripeEnabled:false,checkoutEnabled:false,freeAcquisitionEnabled:false,bankRequiredForPackCreation:false,paymentRequired:false});
    if(p==="/api/v2-mode")return json({environment:"main",enabled:false,phase:"PREPARATION",syncEnabled:false,storeEnabled:false});
    if(p==="/api/profile/"+id)return json(profile);
    if(p==="/api/users/"+id)return json({account:profile});
    if(p==="/api/appeals/decisions/"+id)return json({items:[]});
    if(p==="/api/profile/"+id+"/announcements")return json({lastSeenHomeAnnouncement:"PRE_V1_1",lastSeenCreatorAnnouncement:"PRE_V1_1"});
    if(p==="/api/creator/packs/"+id)return json({packs:[],stats:{packCount:0,revenue:0}});
    if(p==="/api/creator/missions/"+id)return json({missions:[],dynamicEngineEnabled:false});
    if(p==="/api/auto-playlists")return json({playlists:[]});
    if(p==="/api/packs"){
      try{let packs=await publicCatalogue();const requested=url.searchParams.get("packId");if(requested)packs=packs.filter(x=>String(x.id)===requested);if(url.searchParams.get("surface")==="creator_explorer")return json({packs,creatorUsages:usage});return json(packs);}catch{return json([],503);}
    }
    if(/^\/api\/public\/catalog\//.test(p)||p==="/api/public/beta-demo"||/^\/api\/media\/preview\/[^/]+\/[^/]+$/.test(p))return realFetch(url.href,{method,credentials:"omit",cache:"no-store",redirect:"error"});
    return json({success:false,code:"DEMO_READ_ONLY",message:"Cette action nécessite un vrai compte Sonara Pack."},403);
  };
  function decorate(){
    const bar=document.createElement("nav");bar.setAttribute("aria-label","Compte démo");
    bar.style.cssText="position:fixed;bottom:72px;right:10px;z-index:2147483640;padding:8px 10px;background:#172b44;color:white;border:1px solid #6cc9ed;border-radius:12px;display:flex;flex-wrap:wrap;gap:10px;align-items:center;font:12px/1.35 system-ui;max-width:calc(100vw - 20px)";
    const label=document.createElement("span");label.textContent="Compte démo · Aucune vente, publication ni téléchargement";bar.append(label);
    for(const [text,href] of [["Créateur","/home.html?sonara-demo=creator"],["Artiste","/app/pages/creator/dashboard.html?sonara-demo=artist"],["Quitter / s’inscrire","/app/pages/auth/inscription.html"]]){const link=document.createElement("a");link.textContent=text;link.href=href;link.style.color="#93e9ff";if(text.startsWith("Quitter"))link.addEventListener("click",exit);bar.append(link);}
    document.body.append(bar);
    document.addEventListener("click",event=>{
      const control=event.target?.closest?.("button,a");
      if(!control)return;
      const title=String(control.textContent||"").trim().replace(/\s+/g," ");
      const href=String(control.getAttribute("href")||"");
      if(/^\/(?:app\/pages\/catalog\/download\.html|api\/downloads?)(?:[/?#]|$)/i.test(href)||/^(?:Télécharger gratuitement|Télécharger le pack|Télécharger|Publier le pack|Publier|Acheter le pack)$/i.test(title)){
        event.preventDefault();event.stopImmediatePropagation();
        alert("Compte démo : créez un compte Sonara Pack pour télécharger ou publier.");
      }
    },true);
    // Le seul morceau intégral reste celui sélectionné par Founder pour
    // la démo existante ; aucun accès aux téléchargements d'un compte réel.
    if(path==="/app/pages/catalog/library.html"){
      const panel=document.createElement("section");panel.style.cssText="padding:18px;margin:12px;border:1px solid #6cc9ed;border-radius:14px;background:#112236;color:white";
      const heading=document.createElement("h2");heading.textContent="Bibliothèque de démonstration";panel.append(heading);
      const info=document.createElement("p");info.textContent="Le morceau de démo choisi par Sonara est disponible uniquement à l’écoute, sans téléchargement.";panel.append(info);
      (document.querySelector(".scroll-zone")||document.querySelector("main")||document.body).prepend(panel);
      void window.fetch(API+"/api/public/beta-demo",{credentials:"omit",cache:"no-store"}).then(async response=>{
        if(!response.ok)return;const d=await response.json();if(d.enabled===false||!d.demo)return;const demo=d.demo;
        const full=demo.fullPath==="/api/public/beta-demo/listen";
        let src=full?API+demo.fullPath:"";if(!src&&typeof demo.previewPath==="string"&&/^\/api\/media\/preview\/[^/?#]+\/[^/?#]+$/.test(demo.previewPath))src=API+demo.previewPath;
        if(!src)return;const title=document.createElement("p");title.textContent=String(demo.title||"Morceau de démo")+" · "+String(demo.artist||"Sonara");panel.append(title);
        const audio=document.createElement("audio");audio.controls=true;audio.preload="none";audio.setAttribute("controlslist","nodownload");audio.src=src;audio.style.maxWidth="100%";panel.append(audio);
        const pause=()=>audio.pause();document.addEventListener("visibilitychange",()=>{if(document.hidden)pause();});window.addEventListener("pagehide",pause);
      }).catch(()=>{});
    }
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",decorate,{once:true});else decorate();
})();
