(() => {
"use strict";
// Réutilise l’attribution publique existante, uniquement sur Sonara Pack MAIN.
if (['sonarapack.com', 'www.sonarapack.com'].includes(location.hostname)) {
  window.SONARA_PUBLIC_API_URL = 'https://sonara-pack-beta.onrender.com';
  window.SONARA_PUBLIC_ORIGIN = 'https://sonarapack.com';
}
const compact = matchMedia('(max-width: 899px)');
for (const card of document.querySelectorAll('[data-flow]')) {
  const cover = card.querySelector('[data-sonara-stats-cover-surface]');
  const mobile = card.querySelector('.sonara-stats-cover-panel');
  const desktop = card.querySelector('.sonara-stats-hero-panel');
  const toggle = card.querySelector('button');
  let open = false, drag = null;
  function show(next) {
    open = next;
    card.classList.toggle('is-open',open);
    cover.style.setProperty('--sonara-swipe-progress', open ? '1' : '0');
    mobile.setAttribute('aria-hidden',String(!open || !compact.matches));
    desktop.hidden = !open || compact.matches;
    toggle.setAttribute('aria-expanded',String(open));
    toggle.textContent = open ? 'Revenir à la pochette' : 'Exemple de montage';
  }
  card.classList.add('is-ready');
  show(false);
  toggle.addEventListener('click',()=>show(!open));
  compact.addEventListener('change',()=>show(open));
  cover.addEventListener('pointerdown', e=>{
    if (!compact.matches || !e.isPrimary || e.button !== 0) return;
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,t:e.timeStamp,axis:null,initial:open?1:0};
  });
  cover.addEventListener('pointermove',e=>{
    if (!drag || drag.id!==e.pointerId) return;
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
    if (!drag.axis && Math.max(Math.abs(dx),Math.abs(dy))>=9) {
      drag.axis = Math.abs(dx)>Math.abs(dy)*1.2 ? 'x' : 'y';
      if(drag.axis==='x'){cover.setPointerCapture(e.pointerId);card.classList.add('is-dragging');}
    }
    if(drag.axis!=='x') return;
    drag.progress=Math.max(0,Math.min(1,drag.initial-dx/Math.max(165,cover.clientWidth*.78)));
    cover.style.setProperty('--sonara-swipe-progress',String(drag.progress));
  });
  function finish(e,cancel=false) {
    if(!drag || drag.id!==e.pointerId) return;
    const d=drag;drag=null;card.classList.remove('is-dragging');
    if(d.axis!=='x') return;
    const dx=e.clientX-d.x, dt=Math.max(1,e.timeStamp-d.t);
    const quick=Math.abs(dx)>28 && Math.abs(dx/dt)>.48;
    show(cancel ? Boolean(d.initial) : quick ? dx<0 : d.progress>=.48);
  }
  cover.addEventListener('pointerup',e=>finish(e));
  cover.addEventListener('pointercancel',e=>finish(e,true));
  cover.addEventListener('lostpointercapture',e=>finish(e,true));
}
})();
