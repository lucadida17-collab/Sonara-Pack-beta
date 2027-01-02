(() => {
  "use strict";
  function guestApi(location) {
    const host = location.hostname.toLowerCase();
    const local = ["localhost","127.0.0.1"].includes(host) || /^(192\.168\.|10\.|172\.(?:1[6-9]|2\d|3[01])\.|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(host);
    const origin = local ? location.protocol + "//" + host + ":3001"
      : /sonarapack-test|sonara-pack-beta-1/.test(host) ? "https://sonara-pack-beta-1.onrender.com"
      : "https://sonara-pack-beta.onrender.com";
    return { local, origin };
  }

  function betaPreviewUrl(path, origin) {
    if (typeof path !== "string" || !/^\/api\/media\/preview\/[^/?#]+\/[^/?#]+$/.test(path)) return "";
    const url = new URL(path, origin);
    return url.origin === origin && url.pathname === path ? url.href : "";
  }

  async function loadDemo() {
    const { local, origin } = guestApi(window.location);
    const cards = [byId("beta-demo")];
    const notes = [...document.querySelectorAll("[data-beta-demo-status]")];
    const message = value => notes.forEach(note => { note.textContent = value; note.hidden = !value; });
    const mount = (demo, audioUrl, fullUrl = "", previewFallback = false) => {
      for (const card of cards) {
        if (previewFallback && card.id === "beta-demo") continue;
        const full = card.id === "beta-demo" && Boolean(fullUrl);
        card.querySelector("h3").textContent = demo.title;
        card.querySelector("[data-beta-credit]").textContent = demo.artist + (full ? " · Morceau intégral « " : " · Extrait « ") + demo.trackTitle + " »";
        const image = card.querySelector("img");
        image.alt = "Pochette du pack " + demo.title;
        try {
          const cover = new URL(demo.coverUrl, origin);
          if (!demo.coverUrl || (cover.protocol !== "https:" && !(local && cover.protocol === "http:")) || cover.username || cover.password) throw Error();
          // Cover assets relative to the application stay on the front-end origin.
          image.src = demo.coverUrl.startsWith("/app/") || demo.coverUrl.startsWith("/assets/") ? demo.coverUrl : cover.href;
          image.hidden = false;
        } catch { image.hidden = true; }
        const player = card.querySelector("audio");
        player.setAttribute("aria-label", (full ? "Écouter le morceau en entier : " : "Écouter l’extrait : ") + demo.trackTitle);
        player.src = full ? fullUrl : audioUrl;
        card.hidden = false;
      }
      message(previewFallback ? "La Bibliothèque de démonstration est temporairement indisponible." : "");
      const note = byId("beta-library-listening-note");
      note.textContent = fullUrl
        ? "L’écoute intégrale se met en pause si vous quittez la Bibliothèque, changez d’onglet ou verrouillez l’écran."
        : previewFallback
          ? "L’écoute intégrale ne peut pas se charger. Réessayez depuis la page de découverte locale."
          : "Pour ce pack de démo, seul l’extrait est disponible.";
      note.hidden = false;
    };
    try {
      const result = await fetch(origin + "/api/public/beta-demo", {
        credentials:"omit", cache:"no-store", signal:AbortSignal.timeout(6000)
      });
      if (!result.ok) throw Error();
      const { demo, enabled } = await result.json();
      if (enabled === false) {
        window.location.replace("/app/pages/auth/inscription.html");
        return;
      }
      const audioUrl = betaPreviewUrl(demo?.previewPath, origin);
      const fullUrl = demo?.fullPath === "/api/public/beta-demo/listen" ? origin + demo.fullPath : "";
      if (audioUrl) mount(demo, audioUrl, fullUrl);
      else message("Aucun extrait de démo n’est disponible pour le moment.");
    } catch {
      if (local) {
        mount({
          title:"Eternal", artist:"Luca Dida", trackTitle:"E.T.E.R.N.A.L",
          coverUrl:"/app/media/beta/eternal-cover.png"
        }, "/app/media/beta/eternal-preview.mp3", "", true);
      } else {
        message("L’extrait de démo est temporairement indisponible.");
      }
    }
  }

  function activeView(fragment) {
    const view = fragment.slice(1);
    return ["accueil", "explorer", "artistes", "creer", "bibliotheque"].includes(view) ? view : "accueil";
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { activeView, guestApi, betaPreviewUrl };
    return;
  }

  const byId = id => document.getElementById(id);
  window.SonaraBetaGuest = {guestApi};
  const labels = { accueil:"Accueil", explorer:"Explorer", artistes:"Artistes", creer:"Créer", bibliotheque:"Bibliothèque" };
  let shown = "";

  document.addEventListener("play", event => {
    if (!(event.target instanceof HTMLAudioElement)) return;
    if (event.target.closest("#beta-demo") && (document.hidden || activeView(window.location.hash) !== "bibliotheque")) {
      event.target.pause();
      return;
    }
    document.querySelectorAll("audio").forEach(audio => {
      if (audio !== event.target) audio.pause();
    });
  }, true);

  function renderView({ focus = false } = {}) {
    const next = activeView(window.location.hash);
    if (shown && shown !== next) {
      byId(shown).querySelectorAll("audio").forEach(audio => audio.pause());
    }
    document.querySelectorAll("[data-beta-view]").forEach(view => { view.hidden = view.id !== next; });
    document.querySelectorAll("[data-beta-nav]").forEach(link => {
      if (link.dataset.betaNav === next) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });
    byId("beta-title").textContent = labels[next];
    document.title = labels[next] + " · Sonara Pack bêta";
    if (focus) {
      window.scrollTo(0, 0);
      byId("beta-title").focus({preventScroll:true});
    }
    shown = next;
  }

  const toggle = byId("beta-create-toggle");
  const wizard = byId("beta-create");
  const localAudio = byId("beta-local-audio");
  const localNote = byId("beta-local-audio-note");
  const audioStatus = byId("beta-audio-status");
  let localUrl = "";
  let limit = null;
  let step = 0;
  const steps = [...document.querySelectorAll("[data-beta-step]")];
  const panels = [...document.querySelectorAll("[data-beta-panel]")];

  function showStep(index) {
    step = index;
    if (!panels[index].contains(localAudio)) localAudio.pause();
    panels.forEach((panel, i) => { panel.hidden = i !== index; });
    steps.forEach((button, i) => {
      if (i === index) button.setAttribute("aria-current", "step");
      else button.removeAttribute("aria-current");
    });
    byId("beta-back").hidden = !index;
    byId("beta-next").hidden = index === steps.length - 1;
    byId("beta-signup").hidden = index !== steps.length - 1;
  }

  toggle.addEventListener("click", () => {
    wizard.hidden = !wizard.hidden;
    toggle.setAttribute("aria-expanded", String(!wizard.hidden));
    if (wizard.hidden) localAudio.pause();
  });
  steps.forEach((button, index) => button.addEventListener("click", () => showStep(index)));
  byId("beta-back").addEventListener("click", () => { if (step > 0) showStep(step - 1); });
  byId("beta-next").addEventListener("click", () => { if (step < steps.length - 1) showStep(step + 1); });

  byId("beta-upload").addEventListener("change", event => {
    localAudio.pause();
    localAudio.removeAttribute("src");
    if (localUrl) URL.revokeObjectURL(localUrl);
    const file = event.target.files[0];
    localUrl = file && /\.mp3$/i.test(file.name) ? URL.createObjectURL(file) : "";
    if (localUrl) localAudio.src = localUrl;
    localAudio.load();
    limit = null;
    localAudio.hidden = !localUrl;
    localNote.hidden = Boolean(localUrl);
    audioStatus.textContent = file && !localUrl ? "Choisissez un fichier MP3." : "";
  });

  async function playRange(from, to) {
    if (!localUrl || !Number.isFinite(localAudio.duration)) {
      audioStatus.textContent = "Le MP3 n’est pas encore prêt pour l’écoute.";
      return;
    }
    const end = Math.min(to, localAudio.duration);
    if (!(from >= 0 && from < end)) {
      audioStatus.textContent = "Le début doit précéder la fin du morceau.";
      return;
    }
    audioStatus.textContent = "";
    limit = end;
    localAudio.currentTime = from;
    try { await localAudio.play(); }
    catch { audioStatus.textContent = "Impossible de lire ce MP3."; }
  }
  localAudio.addEventListener("timeupdate", () => {
    if (limit !== null && localAudio.currentTime >= limit) {
      localAudio.pause();
      limit = null;
    }
  });
  byId("beta-play-preview").addEventListener("click", () => {
    const start = Number(byId("beta-preview-start").value);
    playRange(start, start + 30);
  });
  byId("beta-play-full").addEventListener("click", () => {
    const end = byId("beta-full-end").value;
    playRange(Number(byId("beta-full-start").value), end === "" ? Infinity : Number(end));
  });
  localAudio.preload = "metadata";
  showStep(0);
  renderView();
  const pauseDemoLibrary = () => byId("beta-demo").querySelector("audio").pause();
  document.addEventListener("visibilitychange", () => { if (document.hidden) pauseDemoLibrary(); });
  window.addEventListener("pagehide", pauseDemoLibrary);
  window.addEventListener("hashchange", () => renderView({focus:true}));
  const welcome = byId("beta-welcome-notice");
  welcome.querySelector(".pre-v1-commercial-notice-close").addEventListener("click", () => welcome.close());
  welcome.addEventListener("close", () => byId("beta-title").focus({preventScroll:true}));
  if (window.SonaraPortal) window.SonaraPortal.afterArrival().then(() => { if (!welcome.open) welcome.showModal(); });
  else welcome.showModal();
  loadDemo();
})();
