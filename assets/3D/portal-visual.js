/* Portail Sonara - reproduction web du disque Blender, sans bibliotheque. */
(() => {
  "use strict";
  const TAU = Math.PI * 2, clamp = x => Math.max(0, Math.min(1,x));
  const smooth = x => { x = clamp(x); return x*x*(3-2*x); };
  function canvas(w,h) { const c=document.createElement("canvas"); c.width=w; c.height=h; return c; }
  let disk;
  function texture() {
    if(disk) return disk;
    disk=canvas(1024,1024); const c=disk.getContext("2d");
    c.translate(512,512);
    for(let i=0;i<380;i++){
      const k=i/379, r=174+305*k;
      const a=(1-k)**1.8;
      c.strokeStyle=`rgba(${Math.round(94+142*a)},${Math.round(47+145*a)},255,${.04+.20*a})`;
      c.lineWidth=1.5+2*a; c.beginPath(); c.arc(0,0,r,0,TAU); c.stroke();
    }
    for(let i=0;i<720;i++){
      const a=i*2.399963, r=177+299*((Math.sin(i*133.2)*.5+.5)**1.7);
      const len=.13+.63*(.5+.5*Math.sin(i*3.92));
      c.lineWidth=.6+2.6*(1-(r-177)/299);
      c.strokeStyle=i%4===0?"rgba(199,226,255,.55)":i%3===0?"rgba(112,114,255,.37)":"rgba(161,88,255,.28)";
      c.beginPath();
      for(let j=0;j<=12;j++){const f=j/12,t=a+f*len,rr=r+12*f; const x=Math.cos(t)*rr,y=Math.sin(t)*rr; j?c.lineTo(x,y):c.moveTo(x,y);}
      c.stroke();
    }
    return disk;
  }
  function ring(c,x,y,r,t,alpha) {
    c.save(); c.translate(x,y); c.globalAlpha=alpha;
    const g=c.createRadialGradient(0,0,r*.56,0,0,r*2.65);
    g.addColorStop(0,"rgba(83,40,170,0)");g.addColorStop(.24,"rgba(121,48,236,.17)");g.addColorStop(.5,"rgba(68,53,172,.08)");g.addColorStop(1,"rgba(30,20,90,0)");
    c.fillStyle=g;c.fillRect(-r*2.7,-r*2.7,r*5.4,r*5.4);
    c.rotate(-.16);
    c.save();c.scale(1,.32);c.rotate(t*.42);c.drawImage(texture(),-r*2.65,-r*2.65,r*5.3,r*5.3);c.restore();
    // Luminous gravitational lens visible above and below the horizon.
    for(let j=0;j<20;j++){
      const q=j/19;c.strokeStyle=`rgba(${135+Math.round(95*(1-q))},${92+Math.round(136*(1-q))},255,${.18*(1-q)})`;
      c.lineWidth=Math.max(.6,r*(.008+.025*q)); c.beginPath();c.ellipse(0,0,r*(1.015+.25*q),r*(1.02+.32*q),0,3.24,6.18);c.stroke();
      c.beginPath();c.ellipse(0,0,r*(1.015+.25*q),r*(.72+.2*q),0,.19,2.95);c.stroke();
    }
    c.fillStyle="#020107";c.beginPath();c.arc(0,0,r,0,TAU);c.fill();
    c.strokeStyle="rgba(209,194,255,.90)";c.lineWidth=Math.max(1,r*.014);c.stroke();
    c.save();c.beginPath();c.arc(0,0,r,0,TAU);c.clip();c.beginPath();c.rect(-r*3,0,r*6,r*3);c.clip();c.scale(1,.32);c.rotate(t*.42);c.drawImage(texture(),-r*2.65,-r*2.65,r*5.3,r*5.3);c.restore();
    c.restore();
  }
  function snapshot(w,h) {
    // Render only visible interface geometry, never input values or user files.
    const s=canvas(w,h), c=s.getContext("2d");
    c.fillStyle=getComputedStyle(document.body).backgroundColor||"#080910";c.fillRect(0,0,w,h);
    const nodes=document.body.querySelectorAll("section,aside,header,nav,article,button,a,h1,h2,h3,p,label,input,textarea,select,img,span");
    for(const el of Array.from(nodes).slice(0,900)){
      if(el.closest("dialog:not([open]),[hidden],.sonara-portal-layer"))continue;
      const r=el.getBoundingClientRect(), st=getComputedStyle(el);
      if(r.width<2||r.height<2||r.bottom<0||r.top>h||r.right<0||r.left>w||st.visibility==="hidden"||st.display==="none")continue;
      c.save();c.beginPath();c.rect(r.x,r.y,r.width,r.height);c.clip();
      const bg=st.backgroundColor;
      if(bg!=="rgba(0, 0, 0, 0)"&&bg!=="transparent"){c.fillStyle=bg;c.beginPath();c.roundRect(r.x,r.y,r.width,r.height,Math.min(parseFloat(st.borderTopLeftRadius)||0,r.width/2,r.height/2));c.fill();}
      if(parseFloat(st.borderTopWidth)>0){c.strokeStyle=st.borderTopColor;c.lineWidth=1;c.beginPath();c.roundRect(r.x+.5,r.y+.5,r.width-1,r.height-1,Math.min(parseFloat(st.borderTopLeftRadius)||0,(r.width-1)/2,(r.height-1)/2));c.stroke();}
      if(el.tagName==="IMG"){
        try {if(el.complete&&el.naturalWidth&&new URL(el.currentSrc,location.href).hostname===location.hostname)c.drawImage(el,r.x,r.y,r.width,r.height);}catch{}
      } else if(!el.matches("input,textarea,select") && !el.closest("form,.form-page,.login-page")) {
        const txt=Array.from(el.childNodes).filter(n=>n.nodeType===3).map(n=>n.textContent).join(" ").trim();
        if(txt){c.font=st.fontWeight+" "+st.fontSize+" "+st.fontFamily;c.fillStyle=st.color;c.textBaseline="middle";
          const centered=st.textAlign==="center"||el.matches("button,a");
          c.textAlign=centered?"center":"left";c.fillText(txt,centered?r.x+r.width/2:r.x+3,r.y+Math.min(r.height/2,parseFloat(st.lineHeight)||22),Math.max(1,r.width-6));}
      }
      c.restore();
    }
    return s;
  }
  function fragment(c,s,w,h,t) {
    const p=smooth((t-.52)/3.4), grid=w<650?15:23, rows=17, tw=w/grid, th=h/rows;
    const cx=w/2,cy=h/2;
    for(let iy=0;iy<rows;iy++)for(let ix=0;ix<grid;ix++){
      const n=iy*grid+ix,x=(ix+.5)*tw,y=(iy+.5)*th, dx=x-cx,dy=y-cy;
      const a=Math.atan2(dy,dx),r=Math.hypot(dx,dy),u=smooth(clamp(p*1.21-.21*(.5+.5*Math.sin(n*2.41))));
      if(u>.985)continue;
      const q=a+u*(2.2+1.6*u), rad=r*(1-u)**1.22;
      const xx=cx+Math.cos(q)*rad,yy=cy+Math.sin(q)*rad;
      c.save();c.translate(xx,yy);c.rotate(u*(q+Math.PI/2));c.globalAlpha=(1-u)**.68;
      const long=tw*(1+3.1*Math.sin(Math.PI*u))*(1-u)**.45,thin=th*(1-u)**1.9;
      c.drawImage(s,ix*tw,iy*th,tw,th,-long/2,-thin/2,long+.5,thin+.5);c.restore();
    }
  }
  window.SonaraPortalVisual={ring,snapshot,fragment,smooth,clamp};
})();
