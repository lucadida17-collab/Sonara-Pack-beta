"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const root=path.join(__dirname,"../../..");
const auth="/app/pages/auth/inscription.html",demo="/app/pages/growth/beta-guest.html";
const code=fs.readFileSync(path.join(root,"assets/3D/portal-transition.js"),"utf8");
function make(host,page,guest=false){
 const listeners={}, assigned=[];
 const origin="https://"+host;
 const ctx={URL,Promise,location:{hostname:host,pathname:page,origin,href:origin+page,assign:x=>assigned.push(x)},document:{addEventListener:(n,f)=>listeners[n]=f},sessionStorage:{getItem:()=>null,removeItem(){}},matchMedia:()=>({matches:true}),addEventListener(){}};
 ctx.window=ctx;if(guest)ctx.SonaraMainDemo={};
 vm.runInNewContext(code,ctx);
 const click=(url,entrance=false)=>{let blocked=false;const a={href:origin+url,target:"",hasAttribute:()=>false,classList:{contains:()=>entrance}};listeners.click?.({button:0,target:{closest:()=>a},preventDefault(){blocked=true;}});return blocked;};
 return {ctx,click,assigned};
}
test("MAIN: notice first, intentional entry and guest exit only; TEST unaffected",()=>{
 for(const host of ["sonarapack.com","www.sonarapack.com","localhost","127.0.0.1"]){
  const e=make(host,auth);
  assert(e.ctx.SonaraPortal);assert.equal(e.click(demo),false);
  assert.equal(e.click(demo,true),true);assert.equal(e.assigned[0],"https://"+host+demo);
  const g=make(host,"/home.html",true);assert.equal(g.click(auth),true);
  assert.equal(g.click("/app/pages/creator/dashboard.html"),false);
  assert.equal(make(host,"/home.html").click(auth),false);
 }
 assert.equal(make("sonarapack-test.netlify.app",auth).ctx.SonaraPortal,undefined);
});
test("Netlify MAIN page retains real notice and existing read-only demo, loads portal",()=>{
 const html=require("../../../netlify/functions/main-demo-html").render([]);
 assert(html.includes('id="beta-welcome-notice"'));
 assert(html.includes("sonaraMainGuestAccepted"));
 assert(html.includes("/assets/3D/portal-transition.js"));
 assert(html.includes("pre-v1-beta-warning-v3"));
 const style=fs.readFileSync(path.join(root,"app/css/growth/beta-notice.css"),"utf8");
 assert(style.includes("#beta-welcome-notice .beta-welcome"));
});
