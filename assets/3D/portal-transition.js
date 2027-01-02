/* Sonara Portal : transition LOCAL et MAIN, authentification inchangée. */
(() => {
  "use strict";
  if(!["localhost","127.0.0.1","sonarapack.com","www.sonarapack.com"].includes(location.hostname))return;
  const KEY="sonara.portal.arrival.v1";
  const AUTH="/app/pages/auth/inscription.html", DEMO="/app/pages/growth/beta-guest.html";
  const targets=new Set([AUTH,DEMO,"/home.html","/app/pages/creator/dashboard.html","/app/pages/catalog/pack.html"]);
  const reduce=()=>matchMedia("(prefers-reduced-motion: reduce)").matches;
  const valid=value=>{try{const u=new URL(value,location.href);return u.origin===location.origin&&targets.has(u.pathname)?u:null;}catch{return null;}};
  let active=false, cleanup=null, arrival=Promise.resolve();
  function makeLayer(host=document.body){
    const layer=document.createElement("div");layer.className="sonara-portal-layer";
    layer.setAttribute("role","status");layer.setAttribute("aria-label","Transition Sonara");
    layer.style.cssText="position:fixed;inset:0;z-index:2147483647;isolation:isolate;overflow:hidden;touch-action:none;";
    const c=document.createElement("canvas");c.setAttribute("aria-hidden","true");c.style.cssText="position:absolute;inset:0;width:100%;height:100%;";
    const button=document.createElement("button");button.type="button";button.textContent="Passer";button.style.cssText="position:absolute;right:20px;bottom:20px;padding:8px 14px;border:1px solid #8277b5;border-radius:20px;color:#ddd;background:#101021cf;font:12px system-ui;cursor:pointer;";
    layer.append(c,button);host.appendChild(layer);
    return {layer,c,button};
  }
  function navigate(url, kind){
    if(active)return;
    const dest=valid(url);
    if(!dest||reduce()||!window.SonaraPortalVisual||document.hidden){location.assign(url);return;}
    active=true;
    let done=false,holder,raf,timer;
    function finish(animate=true){
      if(done)return; done=true;cancelAnimationFrame(raf);clearTimeout(timer);
      if(animate){try{sessionStorage.setItem(KEY,JSON.stringify({target:dest.pathname,at:Date.now()}));}catch{}}
      location.assign(dest.href);
    }
    try{
      const v=window.SonaraPortalVisual,w=innerWidth,h=innerHeight,ratio=Math.min(devicePixelRatio||1,1.35,1450/Math.max(w,h)),image=v.snapshot(w,h);
      holder=makeLayer();const {layer,c,button}=holder;const ctx=c.getContext("2d");
      if(!ctx)throw Error("Canvas");
      c.width=Math.ceil(w*ratio);c.height=Math.ceil(h*ratio);ctx.setTransform(ratio,0,0,ratio,0,0);
      button.addEventListener("click",()=>finish(false));button.focus({preventScroll:true});
      const key=e=>{if(e.key==="Escape"){e.preventDefault();finish(false);}};
      document.addEventListener("keydown",key);
      cleanup=()=>{done=true;cancelAnimationFrame(raf);clearTimeout(timer);document.removeEventListener("keydown",key);layer.remove();active=false;};
      const start=performance.now(), base=Math.min(w,h)*.15;
      function frame(now){
        if(done)return;
        try{
          const t=Math.min(4.85,(now-start)/1000);
          ctx.clearRect(0,0,w,h);
          ctx.fillStyle=`rgba(3,2,10,${v.smooth(t/.65)})`;ctx.fillRect(0,0,w,h);
          const appear=v.smooth(t/.9), zoom=1+1.9*v.smooth((t-.85)/2.9)+5.0*v.smooth((t-3.65)/1.2);
          const rad=base*appear*zoom;

          if(t>.12&&t<4.2)v.fragment(ctx,image,w,h,t);
          if(rad>1)v.ring(ctx,w/2,h/2,rad,t,appear);
          if(t>3.9){ctx.fillStyle="#020107";ctx.beginPath();ctx.arc(w/2,h/2,Math.hypot(w/2,h/2)*1.04*v.smooth((t-3.9)/.95),0,Math.PI*2);ctx.fill();}
          if(t>=4.85){finish();return;}raf=requestAnimationFrame(frame);
        }catch{finish(false);}
      }
      timer=setTimeout(()=>finish(false),5300);raf=requestAnimationFrame(frame);
    }catch{holder?.layer.remove();finish(false);}
  }
  function entry(){
    let data;
    try{data=JSON.parse(sessionStorage.getItem(KEY)||"null");sessionStorage.removeItem(KEY);}catch{}
    if(!data||data.target!==location.pathname||Date.now()-data.at>15000||Date.now()<data.at||reduce())return;
    arrival=new Promise(resolve=>{
      let holder,raf,timer,done=false,notice=null; const blockCancel=e=>e.preventDefault();
      const end=()=>{if(done)return;done=true;cancelAnimationFrame(raf);clearTimeout(timer);holder?.layer.remove();notice?.removeEventListener("cancel",blockCancel);resolve();};
      try{
                // La notice réelle est déjà derrière l'iris : pas de deuxième fondu.
        if(location.pathname===DEMO){
          notice=document.getElementById("beta-welcome-notice");
          if(notice&&!notice.open)notice.showModal();
          notice?.addEventListener("cancel",blockCancel);
        }
        holder=makeLayer(notice||document.body);const {layer,c,button}=holder;button.hidden=true;
        const w=innerWidth,h=innerHeight,ratio=Math.min(devicePixelRatio||1,1.35),ctx=c.getContext("2d");
        c.width=w*ratio;c.height=h*ratio;ctx.scale(ratio,ratio);
        const start=performance.now(), max=Math.hypot(w/2,h/2);
        const frame=now=>{try{
          const p=Math.min(1,(now-start)/1150),r=1+max*1.13*(p*p*(3-2*p));
          // Découpe géométrique nette : pixels opaques ou entièrement révélés.
          ctx.clearRect(0,0,w,h);ctx.fillStyle="#020107";ctx.fillRect(0,0,w,h);
          ctx.globalCompositeOperation="destination-out";
          ctx.fillStyle="#000";ctx.beginPath();ctx.arc(w/2,h/2,r,0,Math.PI*2);ctx.fill();
          ctx.globalCompositeOperation="source-over";ctx.strokeStyle="#b9a2ff";ctx.lineWidth=5;ctx.shadowBlur=22;ctx.shadowColor="#8e60ff";ctx.beginPath();ctx.arc(w/2,h/2,r,0,Math.PI*2);ctx.stroke();ctx.shadowBlur=0;
          if(p>=1)end();else raf=requestAnimationFrame(frame);
        }catch{end();}};
        timer=setTimeout(end,1500);raf=requestAnimationFrame(frame);
      }catch{end();}
    });
  }
  window.SonaraPortal={navigate,afterArrival:()=>arrival};
  window.addEventListener("pageshow",e=>{if(e.persisted)cleanup?.();});
  document.addEventListener("click",e=>{
    if(e.defaultPrevented||e.button!==0||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
    const a=e.target.closest?.("a[href]");if(!a||a.target&&a.target!=="_self"||a.hasAttribute("download"))return;
    const u=valid(a.href);
    if(!u)return;
    const enter=location.pathname===AUTH&&u.pathname===DEMO&&a.classList.contains("beta-access-continue");
    const leave=(location.pathname===DEMO||Boolean(window.SonaraMainDemo))&&u.pathname===AUTH;
    if(enter||leave){e.preventDefault();navigate(u.href,enter?"demo":"return");}
  });
  // Script chargé en defer afin que le corps existe avant le premier affichage.
  entry();
})();
