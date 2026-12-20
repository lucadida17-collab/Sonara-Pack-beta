/* Local pilot: keep the original Library document (and its authorized media)
 * alive while navigating the signed-in Sonara pages in the same tab. */
(function () {
  'use strict';
  const LIBRARIES = new Set(['/app/pages/catalog/library.html', '/app/pages/user/library/index.html', '/library']);
  const BUTTONS = {
    home: '/home.html',
    profile: '/app/pages/account/profile.html',
    create: '/app/pages/creator/dashboard.html',
  };
  const NAV_PATH = /^\/app\/pages\/(?:catalog|user|account|creator)\//;
  const UNSAFE_PATH = /(?:^|\/)(?:auth|login|inscription|checkout|payment|download|founder|sanction|logout)(?:[/. -]|$)/i;
  const QUIET_PATH = /(?:^|\/)(?:account|profile|profile-creator|settings|settings-creator|reglement|creator-rules|legal)(?:[/.]|$)/i;
  function route(raw, base) {
    try {
      const url = new URL(raw, base);
      if (url.origin !== new URL(base).origin || url.username || url.password) return null;
      const path = decodeURIComponent(url.pathname);
      if (/[\\%]/.test(path) || UNSAFE_PATH.test(path)) return null;
      if (!LIBRARIES.has(path) && !['/home.html','/home','/legal.html'].includes(path) &&
          !(NAV_PATH.test(path) && path.endsWith('.html'))) return null;
      return {url, library:LIBRARIES.has(path), quiet:QUIET_PATH.test(path)};
    } catch { return null; }
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { route };
    return;
  }
  if (typeof SONARA_ENV === 'undefined' || !['local', 'test'].includes(SONARA_ENV) || window !== window.top || window.sonaraMountLibraryContinuity) return;
  const SAVED = 'sonara.library.resume.local.v1';
  function identity(raw) {
    try {
      const p = JSON.parse(raw);
      const id = p?.accountId || p?.id || p?.userId;
      return id ? JSON.stringify([String(id), p.activeRole || p.role || '']) : '';
    } catch { return ''; }
  }
  window.sonaraLibraryResume = {
    read() {
      try {
        const nav = performance.getEntriesByType('navigation')[0];
        const state = JSON.parse(sessionStorage.getItem(SAVED));
        sessionStorage.removeItem(SAVED);
        if (nav?.type !== 'reload' || !state || !state.account ||
            state.account !== identity(localStorage.getItem('sonaraProfile')) ||
            !state.pack || !state.track || !(state.time >= 0) ||
            Date.now() - state.saved > 120000) return null;
        return state;
      } catch { return null; }
    }
  };
  let mountRequested = false;
  window.sonaraMountLibraryContinuity = (options = {}) => {
    if (mountRequested || !window.SonaraCommercial?.ready) return;
    mountRequested = true;
    void window.SonaraCommercial.ready().then(state => {
      if (state.confirmedByApi && state.libraryContinuityEnabled === true && state.environment === SONARA_ENV) mount(options);
    });
  };
  const mount = ({ current = () => null, pause = () => {}, eligible = () => false, refresh, standalone = false }) => {
    let shell, frame, controls, source, requested, overflow, previousFocus, toolbar, mounted = [];
    const boundDocs = new WeakSet();
    function createRefreshButton(action) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'sonara-refresh-btn';
      button.setAttribute('aria-label','Actualiser');
      button.title = 'Actualiser';
      button.innerHTML = '<svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 1 0-2 6M20 4v7h-7"/></svg>';
      const status = document.createElement('span');
      status.className = 'sonara-refresh-status';
      status.setAttribute('role','status');
      const bar = document.createElement('div');
      bar.className = 'sonara-refresh-bar';
      bar.append(status, button);
      button.addEventListener('click', async () => {
        button.disabled = true;
        status.textContent = 'Actualisation…';
        try { await action(); status.textContent = ''; }
        catch { status.textContent = 'Actualisation indisponible'; }
        finally { button.disabled = false; }
      });
      return bar;
    }
    function placeRefresh(doc, control) {
      const header = doc.querySelector('.header');
      if (!header) return;
      const mount = () => {
        const heading = header.querySelector('.dynamic-header');
        const avatar = heading?.querySelector('.dynamic-header-avatar');
        if (!heading || !avatar) return false;
        heading.append(control);
        heading.classList.add('sonara-refresh-anchor');
        // Align with the existing avatar without adding any row to the page grid.
        const position = () => {
          if (!control.isConnected || control.ownerDocument !== doc || !heading.contains(control)) {
            sizes.disconnect();
            if (!heading.querySelector('.sonara-refresh-bar')) heading.classList.remove('sonara-refresh-anchor');
            return;
          }
          const h = heading.getBoundingClientRect();
          const a = avatar.getBoundingClientRect();
          if (!h.width || !a.width) return;
          control.style.left = Math.max(0, a.left + a.width / 2 - h.left - control.offsetWidth / 2) + 'px';
          const outer = header.getBoundingClientRect();
          const below = header.nextElementSibling?.getBoundingClientRect();
          const gap = Math.max(0, below ? below.top - outer.bottom : 0);
          const height = control.offsetHeight;
          const inset = parseFloat(heading.style.getPropertyValue('--sonara-refresh-room')) || 0;
          const parentTop = header.parentElement?.getBoundingClientRect().top ?? outer.top;
          const available = Math.max(0, h.top - Math.max(parentTop, -doc.defaultView.scrollY) - inset);
          // Reserve only the space missing above the header, never a separate row.
          const room = Math.max(0, Math.ceil(height + gap + 10 - available));
          heading.style.setProperty('--sonara-refresh-room', room + 'px');
          control.style.top = -(height + gap + heading.clientTop) + 'px';
        };
        const sizes = new ResizeObserver(position);
        sizes.observe(heading);
        sizes.observe(avatar);
        if (header.nextElementSibling) sizes.observe(header.nextElementSibling);
        position();
        return true;
      };
      if (mount()) return;
      const watcher = new MutationObserver(() => { if (mount()) watcher.disconnect(); });
      watcher.observe(header,{childList:true,subtree:true});
    }
    const here = route(location.href, location.href);
    if (refresh || (standalone && here && !here.library)) {
      placeRefresh(document, createRefreshButton(refresh || (() => open(here, null))));
    }
    function close() {
      if (!shell) return;
      for (const [node, placeholder] of mounted) placeholder.replaceWith(node);
      mounted = [];
      shell.remove();
      document.body.style.overflow = overflow;
      previousFocus?.focus?.({preventScroll:true});
      shell = frame = controls = source = requested = previousFocus = null;
    }
    function leave(url) {
      if (source) pause(source);
      close();
      if (url) location.assign(url.href);
    }
    function open(destination, audio) {
      previousFocus = document.activeElement;
      overflow = document.body.style.overflow;
      source = audio;
      requested = destination.url;
      shell = document.createElement('section');
      shell.className = 'sonara-continuity';
      shell.setAttribute('aria-label', 'Navigation Sonara');
      frame = document.createElement('iframe');
      frame.title = 'Sonara Pack';
      // Auth and CSP of the framed page remain in effect. No top navigation permission.
      frame.setAttribute('sandbox','allow-same-origin allow-scripts allow-forms allow-popups allow-downloads');
      controls = document.createElement('div');
      controls.className = 'sonara-continuity-controls';
      controls.hidden = destination.quiet;
      // Move the real nodes, not a visual imitation or a second media element.
      for (const node of document.querySelectorAll(".mini-player-mobile.active, .grand-player[data-sonara-current]")) {
        const placeholder = document.createComment("Sonara Library player");
        node.before(placeholder);
        mounted.push([node, placeholder]);
        controls.append(node);
      }
      toolbar = createRefreshButton(() => new Promise((resolve, reject) => {
        const child = frame;
        if (!child) { reject(); return; }
        const loaded = () => { clearTimeout(timer); resolve(); };
        const timer = setTimeout(() => { child.removeEventListener('load', loaded); reject(); }, 12000);
        child.addEventListener('load', loaded, {once:true});
        try { child.contentWindow.location.reload(); }
        catch (error) { clearTimeout(timer); child.removeEventListener('load', loaded); reject(error); }
      }));
      shell.append(frame, controls);
      frame.addEventListener('load', onPage);
      frame.src = destination.url.href;
      document.body.style.overflow = 'hidden';
      document.body.append(shell);
    }
    function onPage() {
      if (!frame) return;
      let inner, url;
      try {
        url = new URL(frame.contentWindow.location.href);
        if (url.href === 'about:blank') {
          if (!frame.contentDocument) leave(requested);
          return;
        }
        inner = frame.contentDocument;
      } catch {
        leave(requested);
        return;
      }
      const target = route(url.href, location.href);
      if (!target || !inner) { leave(url.origin === location.origin ? url : null); return; }
      if (target.library) { if (standalone) leave(url); else close(); return; }
      requested = target.url;
      controls.hidden = target.quiet;
      if (target.quiet) controls.querySelector(".grand-player")?.classList.remove("active");
      if (boundDocs.has(inner)) return;
      boundDocs.add(inner);
      if (inner.head) {
        const style = inner.createElement('link');
        style.rel = 'stylesheet';
        style.href = '/app/css/catalog/library-continuity.css?v=14';
        inner.head.append(style);
        placeRefresh(inner, toolbar);
      }
      inner.addEventListener('play', (event) => {
        if (event.target instanceof inner.defaultView.HTMLMediaElement && source && !source.paused) pause(source);
      }, true);
      // Some old pages play previews via a detached new Audio(), which cannot bubble.
      const prototype = inner.defaultView.HTMLMediaElement.prototype;
      const nativePlay = prototype.play;
      prototype.play = function (...args) {
        const result = nativePlay.apply(this, args);
        const activeSource = source;
        Promise.resolve(result).then(() => {
          if (inner === frame?.contentDocument && activeSource && activeSource === source && !source.paused && !this.paused) pause(source);
        }, () => {});
        return result;
      };
      inner.addEventListener('click', (event) => {
        const anchor = event.target.closest?.('a[href]');
        if (!anchor || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || anchor.download || (anchor.target && anchor.target !== '_self')) return;
        const to = route(anchor.href, url.href);
        if (to?.library) { event.preventDefault(); event.stopImmediatePropagation(); if (standalone) leave(to.url); else close(); }
        else if (!to && /^https?:/.test(anchor.protocol)) { event.preventDefault(); event.stopImmediatePropagation(); leave(new URL(anchor.href)); }
      }, true);
    }
    document.addEventListener('click', (event) => {
      if (shell || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const audio = current();
      if (!audio || !eligible(audio) || audio.paused) return;
      const node = event.target.closest?.('[data-library-nav],#dynamicHeaderProfile,a[href]');
      if (!node || node.download || (node.target && node.target !== '_self')) return;
      const path = node.id === 'dynamicHeaderProfile' ? BUTTONS.profile : BUTTONS[node.dataset.libraryNav] || node.href;
      if (!path) return;
      const destination = route(path, location.href);
      if (!destination || destination.library || destination.url.pathname === location.pathname) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      open(destination, audio);
    }, true);
    window.sonaraLibraryResume.open = (raw) => {
      const destination = route(raw, location.href);
      const audio = current();
      if (destination && !destination.library && audio?.dataset.sonaraFullFallback && !shell) open(destination, audio);
    };
    window.addEventListener('pagehide', () => {
      try {
        sessionStorage.removeItem(SAVED);
        const audio = current();
        const account = identity(localStorage.getItem('sonaraProfile'));
        const row = audio?.closest('.track-row, .track-row-mobile');
        if (!account || !audio?.dataset.sonaraFullFallback || !row?.dataset.packId || !row.dataset.trackId || audio.ended) return;
        sessionStorage.setItem(SAVED, JSON.stringify({
          account, pack:row.dataset.packId, track:row.dataset.trackId,
          time:audio.currentTime, playing:!audio.paused && eligible(audio), saved:Date.now(),
          destination:requested?.href || null
        }));
      } catch {}
    }, {capture:true});
    window.addEventListener('storage', (event) => {
      if (!source) return;
      if (event.key === null || (event.key === "sonaraSessionToken" && event.oldValue && !event.newValue)) {
        leave(new URL(location.href));
        return;
      }
      if (event.key !== "sonaraProfile" || event.newValue === event.oldValue) return;
      if (identity(event.oldValue) !== identity(event.newValue)) leave(new URL(location.href));
    });
  };
}());
