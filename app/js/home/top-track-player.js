// Sonara Flow: the pack preview player, driven by the existing Top Tracks audio state.
(function () {
  let root, current;
  const format = seconds => '0:' + String(Math.floor(Math.max(0,seconds))).padStart(2,'0');
  function align() {
    if (!root) return;
    const mini=root.querySelector('.mini-player-mobile');
    const area=document.querySelector('.home-content');
    if (window.innerWidth >= 900 && area) { const rect=area.getBoundingClientRect(); mini.style.left=Math.round(rect.left)+'px'; mini.style.width=Math.round(rect.width)+'px'; }
    else { mini.style.removeProperty('left'); mini.style.removeProperty('width'); }
  }
  function ensure() {
    if (root) return root;
    root=document.createElement('div'); root.className='home-top-player-root';
    root.innerHTML = `
    <div class="mini-player-mobile" aria-label="Lecteur preview Sonara">
      <img class="mini-player-cover" src="" alt="">

      <div class="mini-player-info">
        <h3 class="mini-player-title"></h3>
        <p class="mini-player-artist"></p>

        <div class="mini-player-progress" aria-hidden="true">
          <div class="mini-player-progress-fill"></div>
        </div>
      </div>

      <button class="mini-player-btn" type="button" aria-label="Lecture ou pause">▶</button>
    </div>

    <div class="grand-player" aria-label="Grand lecteur preview Sonara">
      <button class="grand-player-back" type="button" aria-label="Réduire le lecteur">⌄</button>

      <div class="grand-player-shell">
        <img class="grand-player-cover sonara-pack-book-surface sonara-grand-player-book" src="" alt="">

        <div class="position">
          <div class="player-progress-content">
            <div class="player-time-row">
              <span class="current-time">0:00</span>
              <span class="total-time">0:30</span>
            </div>

            <div class="player-progress-bar" role="slider" aria-valuemin="0" aria-valuemax="30" aria-valuenow="0" tabindex="0">
              <div class="player-progress-fill"></div>
              <div class="player-progress-thumb"></div>
            </div>
          </div>

          <div class="grand-player-controls">
            <button class="back" type="button" aria-label="Track précédente">
              <svg class="grand-player-icon" viewBox="0 0 100 100" aria-hidden="true">
                <rect x="24" y="25" width="8" height="50" rx="2"></rect>
                <polygon points="72,25 38,50 72,75"></polygon>
              </svg>
            </button>

            <button class="grand-player-play" type="button" aria-label="Lecture ou pause">
              <svg class="grand-player-icon grand-player-play-icon" viewBox="0 0 100 100" aria-hidden="true">
                <polygon points="38,25 38,75 76,50"></polygon>
              </svg>
            </button>

            <button class="grand-player-next" type="button" aria-label="Track suivante">
              <svg class="grand-player-icon" viewBox="0 0 100 100" aria-hidden="true">
                <polygon points="28,25 62,50 28,75"></polygon>
                <rect x="68" y="25" width="8" height="50" rx="2"></rect>
              </svg>
            </button>
          </div>

          <div class="grand-player-info">
            <h3 class="grand-player-title"></h3>
            <p class="grand-player-artist"></p>
          </div>
        </div>
      </div>
    </div>
`;
    const mini=root.querySelector('.mini-player-mobile'), grand=root.querySelector('.grand-player');
    const toggle=event=>{event.stopPropagation(); if(current) current.button.click();};
    mini.querySelector('.mini-player-btn').addEventListener('click',toggle);
    mini.addEventListener('click',()=> {if(current){grand.classList.add('active');grand.inert=false;}});
    grand.querySelector('.grand-player-back').addEventListener('click',()=>{grand.classList.remove('active');grand.inert=true;});
    grand.querySelector('.grand-player-play').addEventListener('click',toggle);
    grand.querySelector('.back').addEventListener('click',()=>current?.previous?.());
    grand.querySelector('.grand-player-next').addEventListener('click',()=>current?.next?.());
    const slider=grand.querySelector('.player-progress-bar');
    const seek=seconds=>{if(!current?.audio || current.audio.readyState<1)return;current.audio.currentTime=Math.max(0,Math.min(current.limit-.05,seconds));progress(current);};
    slider.addEventListener('click',e=>{if(!current)return;const rect=slider.getBoundingClientRect();seek((e.clientX-rect.left)/rect.width*current.limit);});
    slider.addEventListener('keydown',e=>{if(!current||!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();seek(e.key==='Home'?0:e.key==='End'?current.limit:current.audio.currentTime+(e.key==='ArrowRight'?5:-5));});
    grand.inert=true; mini.inert=true; document.body.appendChild(root); window.addEventListener('resize',align,{passive:true});
    return root;
  }
  function progress(state) {
    if(!root || current!==state)return;const elapsed=Math.max(0,Math.min(state.limit,state.audio.currentTime||0)); const ratio=elapsed/state.limit*100+'%';
    root.querySelector('.mini-player-progress-fill').style.width=ratio;root.querySelector('.player-progress-fill').style.width=ratio;root.querySelector('.player-progress-thumb').style.left=ratio;
    root.querySelector('.current-time').textContent=format(elapsed);root.querySelector('.total-time').textContent=format(state.limit);
    const slider=root.querySelector('.player-progress-bar');slider.setAttribute('aria-valuemax',String(state.limit));slider.setAttribute('aria-valuenow',String(Math.floor(elapsed)));
  }
  function sync(state) {
    if(!state || !state.audio)return;const el=ensure(), mini=el.querySelector('.mini-player-mobile'), grand=el.querySelector('.grand-player');
    if(current!==state){ const cover=state.metadata?.cover||'';const artist=state.metadata?.artist||'Artiste Sonara';
      for(const prefix of ['mini','grand']){const img=el.querySelector('.'+prefix+'-player-cover');if(cover)img.src=cover;else img.removeAttribute('src');el.querySelector('.'+prefix+'-player-title').textContent=state.title;el.querySelector('.'+prefix+'-player-artist').textContent=artist;}
      grand.style.setProperty('--sonara-player-cover-image',cover?'url('+JSON.stringify(cover)+')':'none');
      const image=grand.querySelector('.grand-player-cover');image.dataset.sonaraBookCover=cover;delete image.dataset.sonaraBookReady;window.SonaraBookCover?.render?.(image);
    }
    current=state;mini.classList.add('active');mini.inert=false;document.body.classList.add('home-top-player-active');align();
    const playing=state.status==='playing'||state.status==='loading';mini.querySelector('.mini-player-btn').textContent=playing?'❚❚':'▶';
    const svg=grand.querySelector('.grand-player-play-icon');svg.innerHTML=playing?'<rect x="30" y="25" width="13" height="50" rx="2"></rect><rect x="57" y="25" width="13" height="50" rx="2"></rect>':'<polygon points="38,25 38,75 76,50"></polygon>';
    grand.querySelector('.back').disabled=!state.previous;grand.querySelector('.grand-player-next').disabled=!state.next;progress(state);
  }
  function hide(){current=null;if(!root)return;root.querySelector('.mini-player-mobile').classList.remove('active');root.querySelector('.mini-player-mobile').inert=true;root.querySelector('.grand-player').classList.remove('active');root.querySelector('.grand-player').inert=true;document.body.classList.remove('home-top-player-active');}
  window.SonaraHomeTopTrackPlayer={sync,progress,hide};
})();
