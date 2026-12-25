"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const code=fs.readFileSync(path.join(__dirname,"../../../app/js/core/main-demo.js"),"utf8");
const mkStore=(seed={})=>{const values=new Map(Object.entries(seed));return {getItem:k=>values.has(k)?values.get(k):null,setItem:(k,v)=>values.set(k,String(v)),removeItem:k=>values.delete(k),clear:()=>values.clear()}};
const API="https://sonara-pack-beta.onrender.com";
function make({host="sonarapack.com",page="/home.html",query="",accepted=false,account={},token=false}={}){
 const original=mkStore({...account,...(token?{sonaraSessionToken:"existing-user-token"}:{})});
 const session=mkStore(accepted?{sonaraMainGuestAccepted:"1"}:{});
 let redirects=[],requests=[];
 const ctx={URL,URLSearchParams,Response,localStorage:original,sessionStorage:session,location:{hostname:host,pathname:page,search:query,origin:"https://"+host,href:"https://"+host+page+query,replace:u=>redirects.push(u)},document:{readyState:"loading",addEventListener(){}},fetch:async(url,init)=>{requests.push([url,init]);const data=url.includes("commercial-mode")?{environment:"main",mode:"PRE_V1"}:{environment:"main",packs:[{id:"p1",title:"Titre",artist:"Artiste",contentType:"audio",tracks:[{id:"t1",title:"Track",previewAudioUrl:API+"/api/media/preview/p1/t1"}]}]};return new Response(JSON.stringify(data));}};
 ctx.window=ctx;vm.runInNewContext(code,ctx);
 return {ctx,original,session,redirects,requests};
}
test("visite MAIN seulement après la notice et jamais pour les vrais comptes",()=>{
 const normal=make();assert.equal(normal.ctx.SonaraMainDemo,undefined);assert.equal(normal.ctx.localStorage,normal.original);
 const noConsent=make({query:"?sonara-demo=creator"});assert.equal(noConsent.ctx.SonaraMainDemo,undefined);assert.match(noConsent.redirects[0],/beta-guest/);
 const real=make({accepted:true,token:true,account:{sonaraProfile:"vrai"}});assert.equal(real.ctx.SonaraMainDemo,undefined);assert.equal(real.original.getItem("sonaraProfile"),"vrai");assert.equal(real.original.getItem("sonaraSessionToken"),"existing-user-token");
 const testHost=make({host:"sonarapack-test.netlify.app",accepted:true});assert.equal(testHost.ctx.SonaraMainDemo,undefined);
 const founder=make({page:"/founder",accepted:true});assert.equal(founder.ctx.SonaraMainDemo,undefined);
});
test("stockage du visiteur isolé, inscription normale et rôles de la démo",()=>{
 const t=make({accepted:true,account:{sonaraProfile:"vrai-cache",important:"inchangé"},query:"?sonara-demo=artist"});
 assert.equal(t.ctx.SonaraMainDemo.profile.role,"both");assert.notEqual(t.ctx.localStorage,t.original);
 t.ctx.localStorage.clear();t.ctx.localStorage.setItem("sonaraProfile","fictif");
 assert.equal(t.original.getItem("sonaraProfile"),"vrai-cache");assert.equal(t.original.getItem("important"),"inchangé");
 const exit=make({page:"/app/pages/auth/inscription.html",accepted:true});assert.equal(exit.ctx.SonaraMainDemo,undefined);assert.equal(exit.session.getItem("sonaraMainGuestAccepted"),null);
});
test("lecture catalogue public et refus des dossiers privés et de toute écriture",async()=>{
 const t=make({accepted:true});
 const fake=await t.ctx.fetch(API+"/api/profile/sonara-demo-creator");assert.equal((await fake.json()).accountId,"sonara-demo-creator");
 for(const [route,method] of [["/api/profile/reel","GET"],["/api/founder/moderation","GET"],["/api/media/full/secret","GET"],["/api/downloads","GET"],["/api/packs","POST"],["/api/account/checkout","POST"]])assert.equal((await t.ctx.fetch(API+route,{method})).status,403);
 assert.equal(t.requests.length,1); // seul contrôle du mode public, aucune requête privée envoyée
 const packs=await (await t.ctx.fetch(API+"/api/packs")).json();assert.equal(packs[0].title,"Titre");assert.equal(packs[0].tracks[0].audioName,API+"/api/media/preview/p1/t1");
 const explorer=await (await t.ctx.fetch(API+"/api/packs?surface=creator_explorer")).json();assert.equal(explorer.creatorUsages.cinematic_emotion,"Cinématique & Émotion");
 assert(t.requests.every(([,options])=>options.credentials==="omit"));
});
test("HTML initial du compte démo : vrais menus et notice, pas de situation non renseignée",()=>{
 const render=require("../../../netlify/functions/main-demo-html").render;
 const html=render([{id:"p1",title:"Titre <script>",artist:"Artiste",tracks:[{title:"Track"}]}]);
 for(const x of ["Accueil","Explorer","Bibliothèque","Créer","Notice d’avertissement","Tous les usages","Titre &lt;script&gt;","Track"])assert(html.includes(x),x);
 assert(!html.includes("Situation / Usage vidéo : Non renseignée"));
 assert(html.includes('id="beta-welcome-notice"'));assert(html.includes("sonaraMainGuestAccepted"));
});
