"use strict";
const templates = require("./_test-review-templates");
const TEST_HOST = "sonarapack-test.netlify.app";
const API = "https://sonara-pack-beta-1.onrender.com";
const END = Date.parse("2026-12-25T12:00:00+01:00");
const esc = v => String(v ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const usage = ["Cinématique & Émotion","Vlog & Lifestyle","Documentaire & Suspense","Urbain & Énergie","Podcast & Chill","Gaming & Tech","Intro & Transition"];
const formats = ["Tous les usages","Vidéos YouTube","TikTok, Reels, Shorts","Vidéos longues","Chaînes TV & émissions","Films & productions"];
const style = "#sonara-review-static{box-sizing:border-box;width:min(100%,1080px);margin:0 auto;padding:24px;color:#e8f0ff;background:#0b1528;font:16px/1.65 system-ui,sans-serif;overflow-wrap:anywhere;position:relative;text-align:left}#sonara-review-static h1,#sonara-review-static h2,#sonara-review-static h3{margin:1em 0 .4em;color:#f5f8ff}#sonara-review-static a{color:#8edbff;text-decoration:underline}#sonara-review-static nav{display:flex;flex-wrap:wrap;gap:12px;padding:12px;background:#172945;border-radius:12px}#sonara-review-static section{padding:10px 0 18px;border-bottom:1px solid #334867}#sonara-review-static article{padding:12px 18px;margin:12px 0;background:#172945;border-radius:12px}#sonara-review-static ul,#sonara-review-static ol{margin:8px 0;padding-left:28px;display:block}#sonara-review-static li{display:list-item;padding:2px}html.sonara-review-js #sonara-review-static{display:none!important}html:not(.sonara-review-js) body.sonara-review-static-host > :not(#sonara-review-static){display:none!important}html:not(.sonara-review-js) body.sonara-review-static-host{display:block!important;overflow:auto!important;background:#0b1528!important}";
const list = values => "<ul>"+values.map(x=>"<li>"+esc(x)+"</li>").join("")+"</ul>";
const anchor = id => "review-pack-"+encodeURIComponent(String(id));
function catalogueCards(packs) {
  return packs.map(p=>'<article><h3><a href="#'+esc(anchor(p.id))+'">'+esc(p.title)+'</a></h3><p>Artiste : '+esc(p.artist)+' · '+p.tracks.length+' track(s)</p><p>'+esc(p.category||p.categories.join(", ")||"Style non renseigné")+'</p></article>').join("");
}
function packDetails(packs) {
  return packs.map(p=>'<article id="'+esc(anchor(p.id))+'"><h3>'+esc(p.title)+'</h3><p>Artiste : '+esc(p.artist)+'</p><p>Style : '+esc(p.category||p.categories.join(", ")||"Non renseigné")+'</p><p>Situation / Usage vidéo : '+esc(({cinematic_emotion:usage[0],vlog_lifestyle:usage[1],documentary_suspense:usage[2],urban_energy:usage[3],podcast_chill:usage[4],gaming_tech:usage[5],intro_transition:usage[6]})[p.creator_usage]||"Tous les usages")+'</p>'+(p.description?'<p>'+esc(p.description)+'</p>':'')+'<p>'+p.tracks.length+' track(s) · Prix indicatif : '+esc(p.price||"Non renseigné")+' · Pré-V1 gratuite</p><h4>Tracks</h4>'+list(p.tracks.map(t=>t.title))+'<h4>Licence</h4><p>'+esc(p.license?.name||"Licence Sonara Pack")+' · '+esc(p.license?.duration||"Conditions affichées sur le pack")+'</p><p>Préécoute : extraits uniquement. Téléchargement et acquisition désactivés pour la visite publique TEST.</p><p><a href="/app/pages/catalog/pack.html?id='+encodeURIComponent(p.id)+'">Ouvrir la vraie page du pack</a></p></article>').join("");
}
function sanitizeCatalogue(data) {
  if(data?.environment!=="test"||!Array.isArray(data.packs))throw Error("Catalogue TEST indisponible");
  return data.packs.filter(p=>p&&p.id&&p.contentType==="audio").map(p=>({
    id:String(p.id), title:String(p.title||"Pack Sonara"),artist:String(p.artist||"Artiste Sonara"),category:String(p.category||""),
    categories:Array.isArray(p.categories)?p.categories.map(String):[],creator_usage:String(p.creator_usage||""), description:String(p.description||""),
    price:String(p.price||""),license:p.license?{name:String(p.license.name||""),duration:String(p.license.duration||"")}:null,
    tracks:Array.isArray(p.tracks)?p.tracks.map(t=>({title:String(t?.title||"Track")})):[]
  }));
}
function staticSection(packs,error=false) {
  const available=error?'<p>Catalogue public TEST momentanément indisponible.</p>':packs.length?catalogueCards(packs):'<p>Aucun pack publié dans TEST pour le moment.</p>';
  return '<main id="sonara-review-static"><header><p>Sonara Pack · Version PRE V1.50.31 · Environnement TEST</p><h1>Sonara Pack — Musique sous licence pour créateurs</h1><p>Découvrez les artistes et leurs packs pour les vidéos, films, jeux et projets créatifs. La Pré-V1 est gratuite durant la phase de lancement.</p><nav aria-label="Navigation principale"><a href="#review-home">Accueil</a><a href="#review-explorer">Explorer</a><a href="#review-packs">Détail d’un pack</a><a href="#review-notice">Notice</a><a href="#review-library">Bibliothèque / Téléchargement</a><a href="#review-artist">Créer / Espace artiste</a></nav></header>'+
  '<section id="review-home"><h2>Accueil</h2><p>Explorer les packs · Nouveautés · À découvrir · Top Tracks · Single · Piano du moment</p><h3>Catalogue public TEST ('+packs.length+' pack(s))</h3>'+available+'</section>'+
  '<section id="review-explorer"><h2>Explorer · Version bêta</h2><p>Choisis ce que tu crées, puis trouve le bon style musical. Les nouveaux packs s’ajoutent après validation, selon l’usage choisi par l’artiste.</p><h3>Choisis ce que tu crées</h3>'+list(formats)+'<h3>Situations et usages vidéo</h3>'+list(usage)+'<p>Les packs classés apparaissent dans la catégorie correspondante. Un pack sans situation renseignée reste accessible dans le catalogue général.</p><p><a href="/home.html?vue=explorer">Ouvrir Explorer</a></p></section>'+
  '<section id="review-packs"><h2>Détail des packs</h2>'+(error?'<p>Le catalogue est indisponible.</p>':packDetails(packs)||'<p>Aucun pack à détailler.</p>')+'</section>'+
  '<section id="review-notice"><h2>Notice · PRE-V1 Sonara Pack</h2><p>Bienvenue dans la Pre-V1 de Sonara Pack.</p><p>Découvrez dès maintenant les artistes et leurs packs gratuitement pendant cette phase de lancement.</p><p>La V1 introduira ensuite le lancement commercial de la plateforme.</p><p>TEST : visite en lecture seule jusqu’au 25 décembre 2026 à 12 h (heure de Paris). Aucun compte réel, paiement, publication ou téléchargement durant cette visite. MAIN n’est pas concerné.</p></section>'+
  '<section id="review-library"><h2>Bibliothèque · Mes téléchargements</h2><p>Vos packs achetés apparaîtront ici. Aucun pack téléchargé pour le visiteur temporaire TEST.</p><h3>Téléchargement</h3><p>Le parcours de téléchargement permet normalement d’obtenir les morceaux acquis selon les conditions de licence. En TEST sans authentification, tout téléchargement est désactivé : aucun lien de fichier intégral ni accès à la bibliothèque privée.</p><p><a href="/app/pages/catalog/library.html">Ouvrir la Bibliothèque</a></p></section>'+
  '<section id="review-artist"><h2>Tableau de bord artiste</h2><p>Packs créés · Revenus · Créer un pack · Mes packs · Missions · Mes contestations.</p><h3>Créer un pack</h3><p>Paramètres du pack : nom, style musical, situation/usage vidéo, pochette. Ajouter des tracks, contrôler les extraits, définir le prix et les droits, choisir la licence et soumettre pour validation. La publication réelle est bloquée pendant la visite.</p><p><a href="/app/pages/creator/dashboard.html?review=artist">Ouvrir l’espace artiste</a> · <a href="/app/pages/creator/packs/create-pack.html">Ouvrir Créer un pack</a></p></section>'+
  '<footer><p><a href="/home.html?review=creator">Ouvrir l’interface dynamique créateur</a> · <a href="/catalog">Catalogue public</a> · <a href="/licensing">Licences</a></p></footer></main>';
}
function active(event,now=Date.now()) {
  const h=event?.headers||{};
  const host=String(h["x-forwarded-host"]||h.host||h.Host||"").split(",")[0].trim().toLowerCase().split(":")[0];
  return host===TEST_HOST && now<END;
}
function render(view,packs,error=false) {
  const content=staticSection(packs,error);
  if(view==="entry") return '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Sonara Pack — Pré-V1 TEST</title><style>body{margin:0;background:#0b1528}'+style+'</style></head><body>'+content+'<script>if(location.pathname==="/"||location.pathname==="/index.html"){location.replace(new URLSearchParams(location.search).get("review")==="artist"?"/app/pages/creator/dashboard.html?review=artist":"/home.html?review=creator");}</script></body></html>';
  const template=templates[view]||templates.entry;
  return template.replace(/<\/head>/i,'<style>'+style+'</style><script>document.documentElement.classList.add("sonara-review-js");</script></head>').replace(/<body([^>]*)>/i,(_match,attrs)=>'<body'+( /\bclass\s*=\s*["']/i.test(attrs)?attrs.replace(/(\bclass\s*=\s*["'])([^"']*)/i,'$1$2 sonara-review-static-host'):attrs+' class="sonara-review-static-host"')+'>'+content);
}
const headers={"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store, max-age=0","X-Robots-Tag":"noindex, nofollow","X-Content-Type-Options":"nosniff"};
async function handlerForView(event,view){
  view=String(view||"entry");
  if(!Object.hasOwn(templates,view))return {statusCode:404,headers,body:"Page non disponible."};
  if(!active(event))return {statusCode:200,headers,body:templates[view]};
  if(event.httpMethod && !["GET","HEAD"].includes(event.httpMethod))return {statusCode:405,headers,body:"Méthode non autorisée."};
  try{
    const response=await fetch(API+"/api/public/catalog/index",{headers:{Accept:"application/json"},signal:AbortSignal.timeout(8000),redirect:"error",cache:"no-store"});
    if(!response.ok)throw Error("Catalogue indisponible");
    const packs=sanitizeCatalogue(await response.json());
    return {statusCode:200,headers,body:render(view,packs)};
  }catch{return {statusCode:503,headers,body:render(view,[],true)};}
};
exports.handlerForView=handlerForView; exports.handler=(event)=>handlerForView(event,"entry"); exports.active=active;
exports.render=render;
exports.sanitizeCatalogue=sanitizeCatalogue;
