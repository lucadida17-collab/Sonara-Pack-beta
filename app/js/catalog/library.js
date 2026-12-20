
function getFilePath(file) {
  if (!file) return "";

  const value = String(file).trim();

  if (/^(https?:|blob:|data:)/i.test(value)) return value;

  // Protected previews and purchased audio use API routes, not /uploads/.
  if (value.startsWith("/api/media/")) return `${API_URL}${value}`;
  if (value.startsWith("api/media/")) return `${API_URL}/${value}`;

  if (value.startsWith("/downloads/")) return `${API_URL}${value}`;
  if (value.startsWith("downloads/")) return `${API_URL}/${value}`;

  if (value.startsWith("/uploads/")) return `${API_URL}${value}`;
  if (value.startsWith("uploads/")) return `${API_URL}/${value}`;

  return `${API_URL}/uploads/${value.replace(/^\/+/, "")}`;
}


// Ambiance de Bibliothèque : la cover du pack affiché, sans altérer les livres.
function setLibraryAmbientCover(item = null) {
    const cover = typeof item === "string"
        ? item
        : item?.coverPack || item?.tracks?.[0]?.coverPack || "";
    const url = cover ? getFilePath(cover) : "";
    document.body.style.setProperty(
        "--sonara-library-cover-image",
        url ? `url(${JSON.stringify(url)})` : "none"
    );
    document.body.classList.toggle("has-library-cover", Boolean(url));
}

// La lecture en arrière-plan des pistes intégrales est essayée en LOCAL uniquement.
let libraryAudioInForeground = !document.hidden;
let libraryCurrentAudioElement = null;
let libraryParkedView = null;
const libraryPlayPending = new WeakMap();
const libraryPlayIntent = new WeakMap();

function setLibraryAudioLoading(audio, loading) {
  if (!audio) return;
  const row = audio.closest?.(".track-row, .track-row-mobile");
  row?.classList.toggle("is-audio-loading", loading);
  row?.setAttribute("aria-busy", String(loading));
  if (libraryCurrentAudioElement === audio) {
    document.querySelectorAll(".mini-player-btn, .grand-player-play").forEach(btn => {
      btn.classList.toggle("is-audio-loading", loading);
      btn.setAttribute("aria-busy", String(loading));
    });
  }
}
function stopLibraryAudioIntent(audio) {
  if (!audio) return;
  audio.dataset.sonaraStopped = "1";
  libraryPlayIntent.delete(audio);
  libraryPlayPending.delete(audio);
  setLibraryAudioLoading(audio, false);
}
// Native media events distinguish actual buffering from an ordinary pause.
for (const name of ["waiting", "stalled", "playing", "pause", "ended", "error", "timeupdate"]) {
  document.addEventListener(name, event => {
    const audio = event.target;
    if (!(audio instanceof HTMLMediaElement) || audio !== libraryCurrentAudioElement) return;
    if (name === "waiting" || name === "stalled") {
      if (!audio.paused && audio.readyState < 3 && audio.dataset.sonaraStopped !== "1") setLibraryAudioLoading(audio, true);
    } else if (name === "pause" && audio.paused && !audio.error && !libraryAudioRepairs.has(audio)) {
      stopLibraryAudioIntent(audio);
    } else if (name !== "pause" && (name !== "timeupdate" || (!audio.paused && audio.readyState >= 3))) {
      setLibraryAudioLoading(audio, false);
    }
  }, true);
}

function isLibraryContinuityEnabled() {
  const state = window.SonaraCommercial?.getState?.();
  return state?.confirmedByApi === true && state.libraryContinuityEnabled === true &&
    state.environment === SONARA_ENV && (SONARA_ENV === "local" || SONARA_ENV === "test");
}

function canKeepLibraryTrackInBackground(audio) {
  return isLibraryContinuityEnabled() &&
    audio === libraryCurrentAudioElement && audio?.isConnected &&
    Boolean(audio.dataset.sonaraFullFallback) && audio.dataset.sonaraStopped !== "1";
}

function canPlayLibraryAudio(audio) {
  return (libraryAudioInForeground && !document.hidden) || canKeepLibraryTrackInBackground(audio);
}

function pauseLibraryAudioInBackground(keepCurrent = false) {
  libraryAudioInForeground = false;
  // Inclut les pistes desktop/mobile, la cover et une piste déjà détachée du DOM.
  const audios = new Set(document.querySelectorAll("audio"));
  if (libraryCurrentAudioElement) audios.add(libraryCurrentAudioElement);
  audios.forEach((audio) => {
    if (keepCurrent && canKeepLibraryTrackInBackground(audio)) return;
    stopLibraryAudioIntent(audio);
    if (!audio.paused) audio.pause();
  });
}

function allowLibraryAudioWhenVisible() {
  if (!document.hidden) libraryAudioInForeground = true;
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) pauseLibraryAudioInBackground(true);
  else allowLibraryAudioWhenVisible();
});
window.addEventListener("blur", () => pauseLibraryAudioInBackground(true));
window.addEventListener("pagehide", () => pauseLibraryAudioInBackground());
window.addEventListener("focus", allowLibraryAudioWhenVisible);
window.addEventListener("pageshow", allowLibraryAudioWhenVisible);
// En cas de retour d'une fenêtre système, un geste utilisateur réactive
// uniquement la possibilité de lancer la lecture, jamais la lecture elle-même.
document.addEventListener("pointerdown", allowLibraryAudioWhenVisible, true);
document.addEventListener("keydown", allowLibraryAudioWhenVisible, true);
// Un autre média démarré dans la Bibliothèque prend la main sur le morceau.
document.addEventListener("play", (event) => {
  const audio = event.target;
  if (!canPlayLibraryAudio(audio) && audio instanceof HTMLMediaElement) {
    stopLibraryAudioIntent(audio);
    audio.pause();
  } else if (audio instanceof HTMLMediaElement && audio !== libraryCurrentAudioElement &&
      canKeepLibraryTrackInBackground(libraryCurrentAudioElement)) {
    stopLibraryAudioIntent(libraryCurrentAudioElement);
    libraryCurrentAudioElement.pause();
  }
}, true);

document.addEventListener("playing", ({ target: audio }) => {
  if (!canKeepLibraryTrackInBackground(audio)) return;
  try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch {}
}, true);

// Keep the Library player honest: never claim playback succeeded until
// the browser's `playing` event fires. Network/media errors are surfaced to users.
function reportLibraryAudioError(audio, error) {
  setLibraryAudioLoading(audio, false);
  console.warn("Sonara Library audio indisponible :", error);
  audio?.closest(".track-row, .track-row-mobile")?.classList.remove("is-playing");
  audio?.closest(".track-row, .track-row-mobile")?.classList.add("is-paused");
  document.querySelectorAll(".mini-player-btn").forEach((btn) => { btn.textContent = "▶"; });
  let alert = document.getElementById("sonara-library-audio-error");
  if (!alert) {
    alert = document.createElement("div");
    alert.id = "sonara-library-audio-error";
    alert.setAttribute("role", "alert");
    alert.style.cssText = "position:fixed;bottom:16px;left:16px;right:16px;z-index:99999;max-width:520px;margin:auto;padding:14px;border:1px solid #777;border-radius:10px;background:#111;color:#fff";
    document.body.appendChild(alert);
  }
  alert.textContent = navigator.onLine === false
    ? "Pas de connexion Internet : impossible de lire ce son."
    : "Lecture audio indisponible. Le fichier ou le serveur ne répond pas ; réessaie.";
  clearTimeout(reportLibraryAudioError.hideTimeout);
  reportLibraryAudioError.hideTimeout = setTimeout(() => alert.remove(), 5500);
}

// MAIN only: never accept a raw/private object URL or a preview as full audio.
function libraryEdgeUrl(track, minSeconds = 15) {
  try {
    if (!["https://sonarapack.com", "https://www.sonarapack.com"].includes(window.location.origin)) return "";
    const url = new URL(track?.sonaraFullUrl || "");
    const exp = Number(url.searchParams.get("exp"));
    if (url.origin !== "https://sonara-audio-main.luca-dida17.workers.dev" ||
        !/^\/full\/[A-Za-z0-9_-]{38,1000}$/.test(url.pathname) ||
        !Number.isSafeInteger(exp) || exp <= Math.floor(Date.now()/1000) + minSeconds) return "";
    return url.href;
  } catch { return ""; }
}
function libraryIsEdgeSource(source) {
  return /^https:\/\/sonara-audio-main\.luca-dida17\.workers\.dev\/full\/[A-Za-z0-9_-]+\?exp=\d+$/.test(String(source || ""));
}
function libraryFullTicket(track) {
  const source = String(track?.audioName || track?.audio || "");
  return /^\/api\/media\/full\/[A-Za-z0-9_-]+$/.test(source) ? getFilePath(source) : "";
}
function libraryAudioAttributes(track) {
  const fallback = libraryFullTicket(track);
  const edge = fallback && libraryEdgeUrl(track);
  const source = edge || getFilePath(track.audioName || track.audio);
  const start = Number(track.listeningStart);
  const end = Number(track.listeningEnd);
  const bounds = fallback && (start > 0 || end > 0) ? ` data-listening-start="${start > 0 && Number.isFinite(start) ? start : 0}" data-listening-end="${end > 0 && Number.isFinite(end) ? end : ""}"` : "";
  return `src="${escapeLibraryHtml(source)}" data-sonara-full-fallback="${escapeLibraryHtml(fallback)}"${bounds}`;
}

// A full-file ticket expires after 20 minutes. Safari's <audio> element
// cannot send the bearer token, so a failed ticket needs a fresh catalogue
// capability; NEVER replace purchased audio with a 30-second preview.
const libraryAudioRepairs = new WeakMap();
const libraryAudioLastRefresh = new WeakMap();
const libraryEdgeResume = new WeakMap();

async function recoverLibraryAudioFailure(audio, error) {
  if (!audio || !canPlayLibraryAudio(audio) || audio.dataset.sonaraStopped === "1") return;
  if (error?.name === "AbortError") return;
  if (libraryAudioRepairs.has(audio)) return libraryAudioRepairs.get(audio);

  const intent = libraryPlayIntent.get(audio);
  const stillCurrent = () => libraryCurrentAudioElement === audio &&
    libraryPlayIntent.get(audio) === intent && audio.isConnected &&
    audio.dataset.sonaraStopped !== "1" && canPlayLibraryAudio(audio);
  if (!intent || !stillCurrent()) return;
  setLibraryAudioLoading(audio, true);
  const attempt = (async () => {
    const row = audio.closest?.(".track-row, .track-row-mobile");
    const packId = String(row?.dataset?.packId || "");
    const trackId = String(row?.dataset?.trackId || "");
    let source = String(audio.currentSrc || audio.getAttribute("src") || "");
    let status = null;
    let contentType = null;
    let resolution = "not-a-full-ticket";

    // On an edge failure at startup use the existing protected ticket once.
    // Never replay an interrupted track from zero or restart after the user paused.
    if (libraryIsEdgeSource(source) && stillCurrent()) {
      const fallback = audio.dataset.sonaraFullFallback || "";
      if (fallback && /\/api\/media\/full\/[^/?]+$/.test(fallback) && !(audio.currentTime > 0.1) &&
          libraryAudioLastRefresh.get(audio) !== intent) {
        try {
          audio.src = fallback;
          source = fallback;
          await audio.play();
          return;
        } catch (fallbackError) {
          error = fallbackError;
          // Continue through existing ticket renewal logic if the fallback expired.
          if (!stillCurrent()) return;
        }
      } else {
        if (stillCurrent()) {
          if (audio.currentTime > 0.1) libraryEdgeResume.set(audio, audio.currentTime);
          reportLibraryAudioError(audio, error);
        }
        return;
      }
    }

    // This bounded request reads at most two bytes, not the entire original.
    if (/\/api\/media\/full\/[^/?]+/.test(source)) {
      try {
        const probe = await fetch(source, {
          method: "GET",
          cache: "no-store",
          headers: { Range: "bytes=0-1" }
        });
        status = probe.status;
        contentType = probe.headers?.get?.("content-type") || null;
        await probe.body?.cancel?.();
        resolution = status === 403 ? "full-ticket-expired" : "original-response";
      } catch (probeError) {
        resolution = "media-network-error";
      }

      if (status === 403 && stillCurrent() && packId && trackId && libraryAudioLastRefresh.get(audio) !== intent && !(audio.currentTime > 0.1)) {
        libraryAudioLastRefresh.set(audio, intent);
        try {
          const response = await fetch(`${API_URL}/api/packs?packId=${encodeURIComponent(packId)}&sonaraLibrary=1`, {
            method: "GET",
            cache: "no-store",
            headers: { Accept: "application/json" }
          });
          if (!response.ok) throw new Error(`Catalogue HTTP ${response.status}`);
          const catalogue = await response.json();
          const pack = Array.isArray(catalogue)
            ? catalogue.find((item) => String(item?.id) === packId)
            : null;
          const track = pack?.tracks?.find((item) => String(item?.id) === trackId);
          const nextSource = track?.audioName || track?.audio || "";
          const refreshedUrl = nextSource ? getFilePath(nextSource) : "";
          // Require a new protected full-audio ticket. No preview fallback.
          if (!/\/api\/media\/full\/[^/?]+/.test(refreshedUrl) || refreshedUrl === source) {
            throw new Error("No renewed full-audio ticket");
          }
          if (!stillCurrent()) return;
          audio.dataset.sonaraFullFallback = refreshedUrl;
          audio.src = libraryEdgeUrl(track) || refreshedUrl;
          try {
            await audio.play();
            return;
          } catch (retryError) {
            // Mobile Safari can require another tap after an async renewal.
            error = retryError;
            resolution = "renewed-ticket-needs-retry";
          }
        } catch (renewalError) {
          resolution = "full-ticket-renewal-failed";
          console.warn("[Library audio] Ticket renewal failed", renewalError?.message || renewalError);
        }
      }
    }

    console.warn("[Library audio] Playback failed", {
      packId, trackId, httpStatus: status, contentType, resolution,
      mediaErrorCode: audio.error?.code ?? null,
      errorName: error?.name || null
    });
    if (stillCurrent()) {
      reportLibraryAudioError(audio, error);
    }
  })();

  libraryAudioRepairs.set(audio, attempt);
  try { await attempt; } finally {
    libraryAudioRepairs.delete(audio);
    if (stillCurrent() && audio.paused) setLibraryAudioLoading(audio, false);
  }
}

function libraryListeningWindow(audio) {
  const total = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : Infinity;
  const start = Number(audio.dataset.listeningStart) || 0;
  const end = Math.min(total, Number(audio.dataset.listeningEnd) || total);
  return start >= 0 && start < end ? { start, end } : { start: 0, end: total };
}
function libraryElapsed(audio) {
  return Math.max(0, audio.currentTime - libraryListeningWindow(audio).start);
}
function libraryDuration(audio) {
  const { start, end } = libraryListeningWindow(audio);
  return end - start;
}
for (const event of ["play", "loadedmetadata", "seeking", "timeupdate"]) {
  document.addEventListener(event, ({ target: audio }) => {
    if (!(audio instanceof HTMLAudioElement) || !audio.hasAttribute("data-listening-start")) return;
    const { start, end } = libraryListeningWindow(audio);
    if (audio.currentTime < start || (event === "play" && audio.currentTime >= end)) {
      audio.currentTime = start;
    } else if (event === "seeking" && audio.currentTime > end) {
      audio.currentTime = end;
    } else if (event === "timeupdate" && !audio.paused && audio.currentTime >= end && end < audio.duration) {
      audio.pause();
      audio.currentTime = end;
      audio.dispatchEvent(new Event("ended"));
    }
  }, true);
}

function startLibraryAudio(audio) {
  if (!audio) return;
  if (!canPlayLibraryAudio(audio)) {
    stopLibraryAudioIntent(audio);
    audio.pause();
    return;
  }
  if (!audio.getAttribute("src")) {
    reportLibraryAudioError(audio, new Error("Source audio manquante"));
    return;
  }
  // Une ancienne piste peut survivre en mémoire après un changement de vue.
  if (libraryCurrentAudioElement && libraryCurrentAudioElement !== audio) {
    stopLibraryAudioIntent(libraryCurrentAudioElement);
    libraryCurrentAudioElement.pause();
  }
  if (libraryPlayPending.has(audio) || libraryAudioRepairs.has(audio) || (!audio.paused && !audio.ended)) return;
  if (libraryParkedView && !libraryParkedView.contains(audio)) {
    libraryParkedView.remove();
    libraryParkedView = null;
  }
  libraryCurrentAudioElement = audio;
  const intent = {};
  libraryPlayIntent.set(audio, intent);
  setLibraryAudioLoading(audio, true);
  // Preserve the user gesture for immediate playback (no await before play).
  audio.dataset.sonaraStopped = "0";
  const assignedSource = String(audio.getAttribute("src") || "");
  const resumeAt = libraryEdgeResume.get(audio);
  if (resumeAt > 0.1 && libraryIsEdgeSource(assignedSource)) {
    const row = audio.closest?.(".track-row, .track-row-mobile");
    const packId = String(row?.dataset?.packId || "");
    const trackId = String(row?.dataset?.trackId || "");
    const stillCurrent = () => libraryCurrentAudioElement === audio && libraryPlayIntent.get(audio) === intent &&
      audio.dataset.sonaraStopped !== "1" && audio.isConnected && canPlayLibraryAudio(audio);
    const restore = (async () => {
      try {
        const catalogue = await fetchLibraryJson(`${API_URL}/api/packs?packId=${encodeURIComponent(packId)}&sonaraLibrary=1`, {headers:{Accept:"application/json"}});
        const track = catalogue.find(p => String(p.id) === packId)?.tracks?.find(t => String(t.id) === trackId);
        const fallback = libraryFullTicket(track);
        if (!fallback) throw new Error("Autorisation audio indisponible");
        if (!stillCurrent()) return;
        audio.dataset.sonaraFullFallback = fallback;
        const newSource = libraryEdgeUrl(track) || fallback;
        await new Promise((resolve, reject) => {
          const clean = () => { clearTimeout(timer); audio.removeEventListener("loadedmetadata", ready); audio.removeEventListener("error", failed); };
          const ready = () => { clean(); resolve(); };
          const failed = () => { clean(); reject(new Error("Métadonnées audio indisponibles")); };
          const timer = setTimeout(failed, 10000);
          audio.addEventListener("loadedmetadata", ready, {once:true});
          audio.addEventListener("error", failed, {once:true});
          audio.src = newSource;
          audio.load();
        });
        if (!stillCurrent()) return;
        audio.currentTime = Math.min(resumeAt, Number.isFinite(audio.duration) ? Math.max(0,audio.duration-0.1) : resumeAt);
        libraryEdgeResume.delete(audio);
        await audio.play();
      } catch (error) { if (stillCurrent()) reportLibraryAudioError(audio,error); }
    })();
    libraryAudioRepairs.set(audio,restore);
    restore.finally(() => { libraryAudioRepairs.delete(audio); if (stillCurrent() && audio.paused) setLibraryAudioLoading(audio,false); });
    return restore;
  }
  if (libraryIsEdgeSource(assignedSource) && !(audio.currentTime > 0.1)) {
    const fresh = libraryEdgeUrl({sonaraFullUrl:assignedSource});
    if (!fresh && audio.dataset.sonaraFullFallback) audio.src = audio.dataset.sonaraFullFallback;
  }
  try {
    if (audio.hasAttribute('data-listening-start')) {
      const {start,end} = libraryListeningWindow(audio);
      if (audio.currentTime < start || audio.currentTime >= end) audio.currentTime = start;
    }
    const result = audio.play();
    libraryPlayPending.set(audio, intent);
    Promise.resolve(result).catch(error => {
      if (libraryPlayIntent.get(audio) !== intent) return;
      if (error?.name === "NotAllowedError" && typeof SONARA_ENV !== "undefined" && SONARA_ENV === "local") stopLibraryAudioIntent(audio);
      else if (error?.name !== "AbortError") void recoverLibraryAudioFailure(audio, error);
      else setLibraryAudioLoading(audio, false);
    }).finally(() => {
      if (libraryPlayPending.get(audio) === intent) libraryPlayPending.delete(audio);
    });
    return result;
  } catch (error) {
    void recoverLibraryAudioFailure(audio, error);
  }
}

let packs = [];

const LIBRARY_REQUEST_TIMEOUT = 20000;

let libraryViewSequence = 0;
const libraryTrackPreparers = new WeakMap();

function parkLibraryPlayer() {
    const audio = libraryCurrentAudioElement;
    if (!isLibraryContinuityEnabled() ||
        !audio?.isConnected || !audio.dataset.sonaraFullFallback) return false;
    if (libraryParkedView?.contains(audio)) return true;
    if (!content.contains(audio)) return false;
    const mini = content.querySelector(".mini-player-mobile.active");
    const grand = content.querySelector(".grand-player[data-sonara-current]");
    if (!mini || !grand) return false;
    const parked = document.createElement("div");
    parked.className = "sonara-library-parked";
    const tracks = document.createElement("div");
    tracks.hidden = true;
    parked.append(tracks);
    content.after(parked);
    libraryParkedView?.remove();
    libraryParkedView = parked;
    const move = (parent, child) => {
        if (parent.moveBefore) parent.moveBefore(child, null);
        else parent.append(child);
    };
    for (const row of content.querySelectorAll(".track-row, .track-row-mobile")) move(tracks, row);
    move(parked, mini);
    move(parked, grand);
    grand.classList.remove("active");
    return true;
}

async function restoreLibraryPlayer(state) {
    if (!state || libraryCurrentAudioElement) return;
    const previousView = libraryViewSequence;
    const account = await getLibraryAccountDownloads();
    if (previousView !== libraryViewSequence || libraryCurrentAudioElement) return;
    const pack = getLibraryDownloadedPacks(account).find(item => String(item.id) === state.pack);
    const track = getLibraryDownloadedTracks(account).find(item => String(item.packId) === state.pack && String(item.id) === state.track);
    if (!pack && !track) return;
    if (pack) renderDownloadedPack(state.pack);
    else await renderTrack();
    if (libraryCurrentAudioElement) return;
    const preferred = window.innerWidth >= 900 ? ".track-row" : ".track-row-mobile";
    const row = [...content.querySelectorAll(preferred)].find(item => item.dataset.packId === state.pack && item.dataset.trackId === state.track);
    const audio = row?.querySelector("audio");
    if (!audio?.dataset.sonaraFullFallback || !libraryTrackPreparers.has(row)) return;
    libraryTrackPreparers.get(row)({prepareOnly:true});
    libraryCurrentAudioElement = audio;
    const seek = () => {
        if (libraryCurrentAudioElement !== audio || !audio.isConnected) return;
        const {start, end} = libraryListeningWindow(audio);
        audio.currentTime = Math.min(Math.max(start,state.time), Math.max(start,end-0.1));
        audio.dispatchEvent(new Event("timeupdate"));
        if (state.playing) startLibraryAudio(audio);
    };
    if (audio.readyState >= 1) seek();
    else {
        audio.addEventListener("loadedmetadata", seek, {once:true});
        audio.preload = "metadata";
        audio.load();
    }
    if (state.destination) window.sonaraLibraryResume?.open(state.destination);
}

let libraryRefreshView;

function beginLibraryView(refreshView) {
    libraryRefreshView = refreshView;
    if (libraryCurrentAudioElement && !parkLibraryPlayer()) {
        stopLibraryAudioIntent(libraryCurrentAudioElement);
        libraryCurrentAudioElement.pause();
        libraryCurrentAudioElement = null;
    }
    libraryViewSequence += 1;
    return libraryViewSequence;
}

function isCurrentLibraryView(viewSequence) {
    return (
        viewSequence ===
        libraryViewSequence
    );
}

async function readLibraryResponse(response) {
    const text = await response.text();

    if (!text.trim()) {
        return {};
    }

    try {
        return JSON.parse(text);
    } catch {
        throw new Error(
            `Réponse serveur invalide (${response.status}).`
        );
    }
}

async function fetchLibraryJson(
    url,
    options = {}
) {
    const controller =
        new AbortController();

    const timeoutId =
        window.setTimeout(
            () => controller.abort(),
            LIBRARY_REQUEST_TIMEOUT
        );

    try {
        const response = await fetch(
            url,
            {
                cache: "no-store",
                ...options,
                signal: controller.signal
            }
        );

        const data =
            await readLibraryResponse(
                response
            );

        if (!response.ok) {
            throw new Error(
                data?.message ||
                `Erreur serveur (${response.status}).`
            );
        }

        return data;
    } finally {
        window.clearTimeout(
            timeoutId
        );
    }
}

const desktopBrandVersion =
  document.querySelector(
    ".desktop-brand-version"
  );

if (desktopBrandVersion) {
  desktopBrandVersion.textContent =
    `Version ${
      window.SONARA_VERSION ||
      "Bêta"
    }`;
}

const content = document.querySelector(".library-content");

function alignLibraryMiniPlayerToContent() {
    const miniPlayer =
        document.querySelector(
            ".mini-player-mobile"
        );

    if (!miniPlayer) return;

    if (
        !window.matchMedia(
            "(min-width: 900px)"
        ).matches
    ) {
        miniPlayer.style.removeProperty(
            "left"
        );
        miniPlayer.style.removeProperty(
            "right"
        );
        miniPlayer.style.removeProperty(
            "width"
        );
        return;
    }

    const libraryContent =
        document.querySelector(
            ".library-content"
        );

    if (!libraryContent) return;

    const rect =
        libraryContent.getBoundingClientRect();

    miniPlayer.style.left =
        `${Math.round(rect.left)}px`;
    miniPlayer.style.right = "auto";
    miniPlayer.style.width =
        `${Math.round(rect.width)}px`;
}

if (!window.__sonaraLibraryPlayerAlignBound) {
    window.__sonaraLibraryPlayerAlignBound = true;

    window.addEventListener(
        "resize",
        alignLibraryMiniPlayerToContent,
        { passive: true }
    );
}



    function formatDuration(seconds) {
        if (!seconds) return "--:--";

        const minutes = Math.floor(seconds / 60);
        const secs = Math.floor(seconds % 60).toString().padStart(2, '0');
        return `${minutes}:${secs}`;
    }

function escapeLibraryHtml(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

function createLibraryBackButton() {
    return `
        <button
            class="choice-back-button"
            type="button"
            aria-label="Retour"
            title="Retour"
        >
            <svg
                viewBox="0 0 24 24"
                aria-hidden="true"
                focusable="false"
            >
                <path
                    d="M15 18l-6-6 6-6"
                ></path>
            </svg>

            <span class="library-visually-hidden">
                Retour
            </span>
        </button>
    `;
}

function createLibraryDownloadUrl({
    downloadPage = "",
    packId = "",
    trackId = ""
} = {}) {
    /*
      L'ancienne URL sert uniquement à récupérer ses paramètres.
      Le chemin final est toujours reconstruit depuis la racine.
    */
    let sourceUrl = null;

    try {
        sourceUrl = new URL(
            String(downloadPage || ""),
            window.location.href
        );
    } catch {
        sourceUrl = null;
    }

    const resolvedPackId =
        String(
            packId ||
            sourceUrl?.searchParams.get("id") ||
            ""
        ).trim();

    const resolvedTrackId =
        String(
            trackId ||
            sourceUrl?.searchParams.get("trackId") ||
            ""
        ).trim();

    const targetUrl =
        new URL(
            "/app/pages/catalog/download.html",
            window.location.origin
        );

    if (resolvedPackId) {
        targetUrl.searchParams.set(
            "id",
            resolvedPackId
        );
    }

    if (resolvedTrackId) {
        targetUrl.searchParams.set(
            "trackId",
            resolvedTrackId
        );
    }

    return targetUrl.href;
}



function libraryTranslate(value) {
    return window.SonaraI18n?.t?.(value) || value;
}

function libraryEnvironment() {
    try {
        return typeof SONARA_ENV !== "undefined"
            ? String(SONARA_ENV || "")
            : "";
    } catch {
        return "";
    }
}

function libraryPublicPackUrl(packId) {
    const shareUrl = new URL("/app/pages/catalog/share.html", window.location.origin);
    shareUrl.searchParams.set("id", String(packId || ""));
    return shareUrl.href;
}

function libraryPackShareText(pack = {}) {
    const template = libraryTranslate("{0} — {1}, disponible sur Sonara Pack");
    return template
        .replace("{0}", String(pack.title || pack.name || "Sonara Pack"))
        .replace("{1}", String(pack.artist || pack.pseudo || "Artiste Sonara"));
}

function copyLibraryTextFallback(text) {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    textarea.style.pointerEvents = "none";
    textarea.style.left = "-9999px";

    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, textarea.value.length);

    let copied = false;
    try {
        copied = document.execCommand("copy");
    } finally {
        textarea.remove();
    }

    return copied;
}

async function copyLibraryPackLink(pack = {}, button = null) {
    const url = libraryPublicPackUrl(pack.id);

    try {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
            await navigator.clipboard.writeText(url);
        } else if (!copyLibraryTextFallback(url)) {
            throw new Error("Copie indisponible");
        }

        if (button) {
            const originalLabel = button.getAttribute("aria-label") || libraryTranslate("Partager");
            const originalTitle = button.getAttribute("title") || originalLabel;
            button.classList.add("is-copied");
            button.setAttribute("aria-label", libraryTranslate("Lien du pack copié."));
            button.setAttribute("title", libraryTranslate("Lien du pack copié."));
            window.setTimeout(() => {
                if (!button.isConnected) return;
                button.classList.remove("is-copied");
                button.setAttribute("aria-label", originalLabel);
                button.setAttribute("title", originalTitle);
            }, 1800);
        }

        return true;
    } catch (error) {
        console.warn("Partage Library : copie du lien impossible", error);
        return false;
    }
}

async function shareLibraryPack(pack = {}, button = null) {
    const url = libraryPublicPackUrl(pack.id);
    const shareData = {
        title: String(pack.title || pack.name || "Sonara Pack"),
        text: libraryPackShareText(pack),
        url
    };

    if (typeof navigator.share === "function") {
        try {
            await navigator.share(shareData);
            return;
        } catch (error) {
            if (error?.name === "AbortError") return;
            console.warn("Partage Library natif indisponible, copie du lien utilisée.", error);
        }
    }

    await copyLibraryPackLink(pack, button);
}

async function navigateToLibraryDownload(downloadPage) {
    try {
        await window.SonaraDownloadEntry.navigate(createLibraryDownloadUrl({ downloadPage }));
    } catch (error) {
        console.error("Téléchargement refusé :", error.message);
        alert(libraryTranslate(error.message || "Téléchargement impossible"));
    }
}

function getCurrentLibraryProfile() {
    try {
        return JSON.parse(
            localStorage.getItem(
                "sonaraProfile"
            ) || "null"
        );
    } catch (error) {
        console.warn(
            "Profil Library illisible :",
            error
        );

        return null;
    }
}

function getLibraryAccountIdentifier(profile) {
    return (
        profile?.accountId ||
        profile?.id ||
        null
    );
}

let libraryLicenseDurations = new Map();
let libraryTracksByPack = new Map();
const libraryLicenseKey=(packId,trackId=null)=>JSON.stringify([String(packId),String(trackId||'')]);
function libraryDurationMarkup(packId,trackId=null){return window.SonaraLicenseDuration?.renewal(packId,trackId,libraryLicenseDurations.get(libraryLicenseKey(packId,trackId)))||'';}
function libraryHasDuration(packId, trackId=null) {
    return ['active','expired','perpetual'].includes(libraryLicenseDurations.get(libraryLicenseKey(packId,trackId))?.status);
}
function libraryLicenseCell(packId,trackId) {
    const state=libraryLicenseDurations.get(libraryLicenseKey(packId,trackId));
    const markup=libraryDurationMarkup(packId,trackId);
    const certificate = state?.status ? libraryCertificateLink(packId, "track") : "";
    return `<div class="library-track-license" data-license-state="${libraryHasDuration(packId,trackId)?state.status:'unknown'}">${markup||'<span aria-hidden="true">—</span>'}${certificate}</div>`;
}
function mountLibraryPackLicense(packId) {
    const markup=libraryDurationMarkup(packId);
    if (!markup) return;
    const state=libraryLicenseDurations.get(libraryLicenseKey(packId));
    content.querySelectorAll('[data-sonara-stats-panel]').forEach(panel=>{
        panel.classList.add('library-pack-license-panel');
        panel.insertAdjacentHTML('beforeend', `<div class="library-pack-license" data-license-state="${state.status}"><span class="library-license-label" data-i18n-whole-text>Licence</span>${markup}</div>`);
    });
}
function libraryRenewalAction(packId,trackId=null){
    return window.SonaraLicenseDuration?.renewalAction(packId,trackId,libraryLicenseDurations.get(libraryLicenseKey(packId,trackId)));
}
function applyLibraryRenewalActions(packId=null){
    const buttons=packId===null?content.querySelectorAll('.js-download-track'):content.querySelectorAll('.js-download-pack,.js-download-pack-desktop');
    buttons.forEach(btn=>{
        const row=btn.closest('[data-pack-id][data-track-id]');
        const id=packId??row?.dataset.packId, trackId=packId===null?row?.dataset.trackId:null;
        const action=libraryRenewalAction(id,trackId);
        if(!action)return;
        btn.classList.add('library-renewal-action');btn.textContent=action.label;btn.removeAttribute('title');btn.setAttribute('data-i18n-whole-text','');delete btn.dataset.download;delete btn.dataset.telechargementUrl;
        if(!action.available){btn.disabled=true;btn.classList.add('library-renewal-unavailable');}
        else btn.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();location.href=action.href;});
    });
}
function libraryCertificateLink(packId, source) {
    return `<button type="button" class="library-verify-link" data-library-certificates-for="${escapeLibraryHtml(packId)}" data-history-source="${source}">Certificats du pack</button>`;
}


function libraryUnavailableHistory(trackScope){
    const entries=[...libraryLicenseDurations.values()].filter(x=>Boolean(x.trackId)===trackScope&&x.catalogueAvailable===false&&!packs.some(p=>String(p.id)===String(x.packId)&&(!x.trackId||(p.tracks||[]).some(t=>String(t.id)===String(x.trackId)))));
    if(!entries.length)return '';
    return `<section class="library-unavailable-history">${entries.map(x=>`<div class="library-unavailable-item"><div><strong data-user-content>${escapeLibraryHtml(x.title||x.trackId||x.packId)}</strong>${libraryDurationMarkup(x.packId,x.trackId)}${libraryCertificateLink(x.packId, trackScope ? "track" : "pack")}</div><span class="library-renewal-unavailable" data-i18n-whole-text>${x.trackId?'Impossible de renouveler : track indisponible':'Impossible de renouveler : pack indisponible'}</span></div>`).join('')}</section>`;
}
async function refreshLibraryLicenseDurations(){
  libraryLicenseDurations=new Map();
  libraryTracksByPack=new Map();
  const state=await window.SonaraCommercial?.ready?.();
  const localV1 = Boolean(window.SonaraLicenseDuration?.localMode(state));
  document.body.classList.toggle("library-local-v1", localV1);
  if (!localV1) return;
  try {
      const data = await fetchLibraryJson(API_URL + "/api/account/license-durations", {headers:{Accept:"application/json"}});
      if (!data.enabled) return;
      for (const item of data.items || []) {
          libraryLicenseDurations.set(libraryLicenseKey(item.packId,item.trackId), item);
          if (!item.trackId) continue;
          const packId = String(item.packId);
          if (!libraryTracksByPack.has(packId)) libraryTracksByPack.set(packId, []);
          libraryTracksByPack.get(packId).push(item);
      }
  }
  catch(error){console.warn('Statut de durée LOCAL indisponible :',error.message);}
}

const libraryVerifyDate = value => {
    const timestamp = Date.parse(value);
    return Number.isFinite(timestamp)
        ? new Intl.DateTimeFormat("fr-FR", {dateStyle: "long"}).format(timestamp)
        : "";
};

function libraryLicenseDateLabel(state, subject = "Licence") {
    if (!state) return "";
    const date = libraryVerifyDate(state.expiresAt);
    if (state.status === "perpetual") return subject + " illimitée";
    if (state.status === "active" && date) return subject + " active jusqu’au " + date;
    if (state.status === "expired") return date ? subject + " expirée le " + date : subject + " expirée";
    return "";
}

function libraryPackExpiryMarkup(packId) {
    const label = libraryLicenseDateLabel(libraryLicenseDurations.get(libraryLicenseKey(packId)));
    if (label) return '<span class="library-verify-expiry">' + escapeLibraryHtml(label) + '</span>';
    const tracks = [...(libraryTracksByPack.get(String(packId)) || [])];
    if (!tracks.length) return "";
    const next = tracks.filter(state => state.status === "active" && libraryVerifyDate(state.expiresAt))
        .sort((a,b) => Date.parse(a.expiresAt) - Date.parse(b.expiresAt))[0];
    const short = tracks.length === 1 ? libraryLicenseDateLabel(tracks[0], "Licence du morceau")
        : next ? "Prochaine échéance d’un morceau : " + libraryVerifyDate(next.expiresAt)
        : tracks.every(state => state.status === "perpetual") ? "Licences des morceaux sans expiration"
        : tracks.every(state => state.status === "expired") ? "Licences des morceaux expirées"
        : "Durée selon le morceau";
    return short ? '<span class="library-verify-expiry">' + escapeLibraryHtml(short) + '</span>' : "";
}

function packCertificatePanel() {
    return '<details class="library-verify" data-library-pack-verify>' +
        '<summary>Certificats de licence</summary>' +
        '<p class="library-verify-status" role="status" aria-live="polite"></p>' +
        '<ul class="library-verify-list"></ul></details>' +
        '<details class="library-verify library-channels-panel" data-library-pack-channels>' +
        '<summary>Sonara Channel Link</summary>' +
        '<div class="library-channels-help"></div>' +
        '<details class="library-verify-mention library-channels-fold">' +
        '<summary>Chaînes associées</summary>' +
        '<p class="library-verify-status" role="status"></p>' +
        '<div class="library-channels-groups"></div></details></details>';
}


const LIBRARY_VERIFY_PERMISSION_TEXT = Object.freeze({
    personalProjects: "Projets personnels",
    commercialProjects: "Projets commerciaux",
    monetization: "Monétisation",
    socialMedia: "Réseaux sociaux",
    videoFilm: "Vidéos et films",
    advertising: "Publicités",
    gamesApps: "Jeux et applications",
    podcasts: "Podcasts",
    liveStreaming: "Diffusion en direct",
    clientWork: "Travail client",
    soundEditing: "Retouche du son",
    unlimitedProjects: "Nombre de projets illimité"
});
const LIBRARY_VERIFY_RESTRICTION_TEXT = Object.freeze({
    standaloneResale: "Revente du son seul",
    redistribution: "Partage ou redistribution des fichiers",
    musicPlatformUpload: "Mise en ligne du son seul sur une plateforme musicale",
    contentIdRegistration: "Enregistrement dans Content ID",
    sublicensing: "Sous-licence",
    misleadingOwnership: "Revendication de propriété à tort"
});

function libraryLicensePlatformsText(rights) {
    if (!Array.isArray(rights?.allowedPlatforms)) return "";
    const labels = {youtube:"YouTube",tiktok:"TikTok",instagram:"Instagram",twitch:"Twitch"};
    const allowed = rights.allowedPlatforms.filter(key => Object.hasOwn(labels, key)).map(key => labels[key]);
    return "Plateformes autorisées parmi YouTube, TikTok, Instagram et Twitch : " + (allowed.join(", ") || "aucune") + ".";
}

function libraryArchivedRights(item, historical) {
    const details = document.createElement("details");
    details.className = "library-verify-rights";
    const summary = document.createElement("summary");
    summary.textContent = historical ? "Droits de cette période" : "Droits acquis";
    details.append(summary);

    const body = document.createElement("div");
    body.className = "library-verify-rights-body";
    details.append(body);

    function paragraph(text, parent = body) {
        const node = document.createElement("p");
        node.textContent = text;
        parent.append(node);
        return node;
    }

    const rights = item.rights;
    if (!rights) {
        paragraph(item.status === "legacy"
            ? "Le droit historique est enregistré, mais les conditions détaillées de l’époque ne sont pas archivées."
            : "Les conditions archivées de cette acquisition ne sont pas disponibles.");
        return details;
    }

    const version = Number.isInteger(item.licenseVersion) && item.licenseVersion > 0
        ? " · version " + item.licenseVersion : "";
    const name = paragraph((rights.name || "Licence archivée") + version);
    name.className = "library-verify-rights-name";

    const facts = [];
    if (rights.territory === "worldwide") facts.push("Monde entier");
    if (rights.exclusive === false) facts.push("Non exclusive");
    if (rights.transferable === false) facts.push("Non transférable");
    if (rights.creditRequired === true) facts.push("Crédit obligatoire");
    if (rights.creditRequired === false) facts.push("Crédit non obligatoire");
    if (facts.length) paragraph(facts.join(" · "));
    const platforms = libraryLicensePlatformsText(rights);
    if (platforms) paragraph(platforms);

    const translate = (keys, labels) => Array.isArray(keys)
        ? keys.filter(key => Object.hasOwn(labels, key)).map(key => labels[key]) : [];
    const custom = values => Array.isArray(values) ? values.filter(value => typeof value === "string") : [];

    const groups = document.createElement("div");
    groups.className = "library-verify-rights-groups";
    function group(title, values, empty) {
        const section = document.createElement("section");
        const heading = document.createElement("h4");
        heading.textContent = title;
        section.append(heading);
        if (!values.length) {
            paragraph(empty, section);
        } else {
            const list = document.createElement("ul");
            for (const value of values) {
                const entry = document.createElement("li");
                entry.textContent = value;
                list.append(entry);
            }
            section.append(list);
        }
        groups.append(section);
    }
    group("Usages autorisés", [...translate(rights.permissions, LIBRARY_VERIFY_PERMISSION_TEXT),
        ...custom(rights.customPermissions)], "Aucun usage autorisé n’est indiqué dans cet instantané.");
    group("Restrictions", [...translate(rights.restrictions, LIBRARY_VERIFY_RESTRICTION_TEXT),
        ...custom(rights.customRestrictions)], "Aucune restriction n’est indiquée dans cet instantané.");
    body.append(groups);
    if (rights.customTerms) {
        const heading = document.createElement("h4");
        heading.textContent = "Conditions particulières";
        body.append(heading);
        paragraph(rights.customTerms).className = "library-verify-rights-clauses";
    }
    if (item.term && item.term !== "perpetual" && item.expiresAt) {
        paragraph("Les vidéos publiées légalement pendant la période autorisée restent couvertes selon cette licence. Toute nouvelle utilisation après l’échéance nécessite un renouvellement.");
    }
    return details;
}


function libraryProofLicense(item) {
    const rights = item.rights;
    if (!rights) return null;
    const permissions = { ...LIBRARY_VERIFY_PERMISSION_TEXT, liveStreaming: "Live et streaming",
        soundEditing: "Modification dans un DAW", unlimitedProjects: "Projets illimités" };
    const restrictions = { ...LIBRARY_VERIFY_RESTRICTION_TEXT, standaloneResale: "Revente isolée",
        redistribution: "Partage ou redistribution", musicPlatformUpload: "Upload musical autonome",
        contentIdRegistration: "Enregistrement Content ID", misleadingOwnership: "Fausse propriété" };
    const translate = (keys, labels) => keys.filter(key => Object.hasOwn(labels, key)).map(key => labels[key]);
    const term = window.SonaraLicenseDuration?.labels?.[item.term];
    const facts = [item.scope === "track" ? "Portée : morceau acheté" : "Portée : pack complet"];
    if (term) facts.push("Durée des droits d’utilisation : " + term);
    else if (item.status === "legacy") facts.push("Durée non confirmée pour cette ancienne acquisition");
    if (rights.territory === "worldwide") facts.push("Territoire : monde entier");
    const platforms = libraryLicensePlatformsText(rights);
    if (platforms) facts.push(platforms);
    if (typeof rights.exclusive === "boolean") facts.push(rights.exclusive ? "Licence exclusive" : "Licence non exclusive");
    if (typeof rights.transferable === "boolean") facts.push(rights.transferable ? "Licence transférable" : "Licence non transférable");
    if (typeof rights.creditRequired === "boolean") facts.push(rights.creditRequired ? "Crédit obligatoire" + (item.artistName ? " : " + item.artistName : "") : "Crédit non obligatoire");
    return {
        name: rights.name || "Licence archivée",
        version: item.licenseVersion,
        facts,
        rule: item.status !== "legacy" && item.term !== "perpetual" && term ? window.SonaraLicenseDuration?.ruleText : "",
        permissions: [...translate(rights.permissions, permissions), ...rights.customPermissions],
        restrictions: [...translate(rights.restrictions, restrictions), ...rights.customRestrictions],
        customTerms: rights.customTerms
    };
}

function libraryLicenseMention(item, packTitle, publicArtist) {
    const code = typeof item?.verificationCode === "string" ? item.verificationCode : "";
    if (!/^SV1(?:-[0-9A-HJKMNP-TV-Z]{5}){4}$/.test(code)) return null;

    const inlineText = value => typeof value === "string"
        ? value.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/\s+/gu, " ").trim()
        : "";
    const pack = inlineText(item.packTitle) || inlineText(packTitle);
    const track = inlineText(item.trackTitle);
    const publicName = inlineText(item.artistName || publicArtist);
    const artist = publicName.includes("@") || /^https?:\/\//i.test(publicName) ? "" : publicName;
    const creditMissing = !artist && item.rights?.creditRequired === true;

    const title = item.scope === "track"
        ? "Morceau : « " + (track || "[titre à compléter]") + " »" + (pack ? " (pack « " + pack + " »)" : "")
        : "Pack musical : « " + (pack || "[titre à compléter]") + " »";
    const credit = artist ? "Artiste : " + artist : creditMissing ? "Artiste : [nom à compléter]" : "";
    return {
        text: [title, credit, "Licence Sonara Pack · Code Sonara Verify : " + code].filter(Boolean).join("\n"),
        proofText: [title, credit, "Licence : Sonara Pack", "Code de vérification : " + code].filter(Boolean).join("\n"),
        incomplete: creditMissing || (item.scope === "track" ? !track : !pack)
    };
}

function libraryMentionControls(item, packTitle, publicArtist) {
    const mention = libraryLicenseMention(item, packTitle, publicArtist);
    if (!mention) return null;

    const block = document.createElement("section");
    block.className = "library-verify-mention";
    const title = document.createElement("h4");
    title.textContent = "Mention légale";
    const textarea = document.createElement("textarea");
    textarea.readOnly = true;
    textarea.rows = 3;
    textarea.setAttribute("aria-label", "Mention légale à copier");
    textarea.setAttribute("data-user-content", "");
    const verifyUrl = new URL("/app/pages/catalog/license-verify.html", window.location.origin).href;
    textarea.value = mention.text + "\n" + verifyUrl;

    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "Copier la mention légale";
    const feedback = document.createElement("span");
    feedback.setAttribute("role", "status");
    button.addEventListener("click", async () => {
        try {
            await navigator.clipboard.writeText(textarea.value);
            feedback.textContent = "Mention légale copiée.";
        } catch {
            textarea.focus({ preventScroll: true });
            textarea.select();
            feedback.textContent = "Copie automatique indisponible. Copie le texte sélectionné.";
        }
    });
    block.append(title, textarea);

    if (mention.incomplete || item.status === "expired" || item.rights?.customTerms) {
        const note = document.createElement("p");
        note.textContent = [
            mention.incomplete ? "Complète les éléments entre crochets avant de publier." : "",
            item.status === "expired" ? "Cette mention est destinée aux publications déjà couvertes, pas à un nouvel usage après l’échéance." : "",
            item.rights?.customTerms ? "Vérifie aussi les conditions particulières dans Droits acquis." : ""
        ].filter(Boolean).join(" ");
        block.append(note);
    }
    const actions = document.createElement("div");
    actions.className = "library-verify-mention-actions";
    const link = document.createElement("a");
    link.className = "library-verify-public-link";
    link.href = verifyUrl;
    link.referrerPolicy = "no-referrer";
    link.textContent = "Vérifier cette licence";
    const downloads = libraryProofDownloadControls(item, packTitle, publicArtist);
    actions.append(button, link, downloads, feedback);
    block.append(actions);
    return block;
}

function libraryProofDownloadControls(item, packTitle, publicArtist, collapsed = false) {
    const downloads = document.createElement(collapsed ? "details" : "div");
    downloads.className = "library-proof-downloads" + (collapsed ? " library-proof-in-help" : "");
    const downloadLabel = document.createElement(collapsed ? "summary" : "strong");
    downloadLabel.textContent = "Télécharger le justificatif PDF";
    const formats = document.createElement("div");
    formats.className = "library-proof-formats";
    const proofButtons = [
        ["color", "Couleurs Sonara Pack"],
        ["print", "Noir et blanc · économie d’encre"]
    ].map(([format, label]) => {
        const proof = document.createElement("button");
        proof.type = "button";
        proof.textContent = label;
        proof.addEventListener("click", () => downloadProof(format));
        formats.append(proof);
        return proof;
    });
    const hint = document.createElement("p");
    hint.className = "library-proof-download-hint";
    hint.textContent = "Le PDF est téléchargé sur ton appareil. Rien ne s’imprime automatiquement.";
    const feedback = document.createElement("span");
    feedback.setAttribute("role", "status");
    downloads.append(downloadLabel, hint, formats, feedback);
    let exporting = false;
    async function downloadProof(format) {
        if (exporting) return;
        exporting = true;
        proofButtons.forEach(proof => proof.disabled = true);
        feedback.textContent = "Préparation du justificatif…";
        try {
            const formatDate = value => {
                const time = Date.parse(value);
                return Number.isFinite(time)
                    ? new Intl.DateTimeFormat("fr-FR", {dateStyle:"long", timeStyle:"short"}).format(time)
                    : "";
            };
            const exported = await window.SonaraLicenseProof.create(item, {
                packTitle,
                status: item.status === "legacy"
                    ? (item.term === "perpetual" ? "Licence illimitée" : "Licence vérifiée")
                    : libraryLicenseDateLabel(item),
                artistName: item.artistName || publicArtist,
                purchase: formatDate(item.paidAt),
                firstDownload: formatDate(item.firstDownloadedAt),
                license: libraryProofLicense(item)
            }, format);
            const href = URL.createObjectURL(exported.blob);
            try {
                const download = document.createElement("a");
                download.href = href;
                download.download = exported.filename;
                document.body.append(download);
                try { download.click(); } finally { download.remove(); }
            } finally {
                window.setTimeout(() => URL.revokeObjectURL(href), 60_000);
            }
            feedback.textContent = "Justificatif PDF prêt.";
        } catch {
            feedback.textContent = "Le justificatif n’a pas pu être préparé. Réessaie.";
        } finally {
            exporting = false;
            proofButtons.forEach(proof => proof.disabled = false);
        }
    }
    return downloads;
}

const libraryChannelVerificationKey = "sonara.channelVerification";
const libraryChannelVerificationApi = () => API_URL + "/api/account/channel-verification/";

function postLibraryChannelVerification(action, data) {
    return fetchLibraryJson(libraryChannelVerificationApi() + action, {
        method: "POST",
        credentials: "include",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify(data)
    });
}

async function startLibraryChannelVerification(reference, channel) {
    if (!window.crypto?.subtle) throw new Error("Ouvre la bibliothèque sur une connexion sécurisée pour vérifier ta chaîne.");
    const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
    const verifier = hex(window.crypto.getRandomValues(new Uint8Array(32)));
    const challenge = hex(new Uint8Array(await window.crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
    const result = await postLibraryChannelVerification("start", { reference, platform: channel.platform, url: channel.url, challenge });
    const target = new URL(result.authorizationUrl);
    const hosts = { youtube: "accounts.google.com", tiktok: "www.tiktok.com", instagram: "www.instagram.com", twitch: "id.twitch.tv" };
    if (!/^[0-9a-f]{64}$/.test(result.state) || target.protocol !== "https:" || target.host !== hosts[channel.platform] || target.username || target.password)
        throw new Error("Impossible d’ouvrir la vérification.");
    sessionStorage.setItem(libraryChannelVerificationKey, JSON.stringify({ state: result.state, verifier }));
    window.location.assign(target.href);
}

async function finishLibraryChannelVerification() {
    const current = new URL(window.location.href);
    const state = current.searchParams.get("channelVerification");
    if (!state) return;
    current.searchParams.delete("channelVerification");
    window.history.replaceState(window.history.state, "", current.href);
    const feedback = document.createElement("p");
    feedback.className = "library-channel-return";
    feedback.setAttribute("role", "status");
    feedback.textContent = "Vérification en cours…";
    content.before(feedback);
    try {
        const flow = JSON.parse(sessionStorage.getItem(libraryChannelVerificationKey) || "null");
        if (!flow || flow.state !== state)
            throw new Error("Reprends la vérification depuis le certificat de licence.");
        sessionStorage.removeItem(libraryChannelVerificationKey);
        const result = await postLibraryChannelVerification("finish", { state, verifier: flow.verifier });
        if (!result.verified) throw new Error("La chaîne n’a pas été vérifiée.");
        feedback.textContent = "Chaîne vérifiée. Retrouve son statut dans le certificat de licence.";
    } catch (error) {
        feedback.textContent = error.name === "AbortError" ? "La vérification prend trop de temps. Ouvre ton certificat pour consulter le statut." : error.message;
    }
}


function libraryChannelControls(item, groupTitle = "") {
    if (!Array.isArray(item.channels) || !item.reference) return null;
    const block = document.createElement("section");
    block.className = "library-channel-link";
    const title = document.createElement("h4");
    title.textContent = groupTitle;
    const description = document.createElement("p");
    description.textContent = "Les chaînes restent privées tant que tu ne les partages pas. Si tu partages une chaîne, l’artiste du pack et les personnes qui ont ton code de vérification pourront voir son lien. Tu peux la rendre privée à tout moment sans la dissocier.";
    const channels = document.createElement("ul");
    channels.className = "library-channel-list";
    const labels = { youtube: "YouTube", tiktok: "TikTok", instagram: "Instagram", twitch: "Twitch" };
    const feedback = document.createElement("p");
    feedback.setAttribute("role", "status");
    function announce(text, quiet = false) {
        feedback.classList.toggle("library-channel-quiet", quiet);
        feedback.textContent = text;
    }
    let busy = false;
    function render(items) {
        channels.replaceChildren(...items.filter(channel => Object.hasOwn(labels, channel.platform)).map(channel => {
            const row = document.createElement("li");
            const name = document.createElement("strong");
            name.textContent = labels[channel.platform] + (channel.status === "verified" ? " · Vérifiée" : " · Déclarée, non vérifiée");
            const url = document.createElement("span");
            url.textContent = channel.url;
            const status = document.createElement("span");
            status.className = "library-channel-badge";
            status.textContent = name.textContent.slice(labels[channel.platform].length + 3);
            name.textContent = labels[channel.platform];
            const badges = document.createElement("div");
            badges.className = "library-channel-badges";
            badges.append(status);
            if (channel.status === "verified") {
                const access = document.createElement("span");
                access.className = "library-channel-badge";
                access.dataset.visibility = channel.shared ? "shared" : "private";
                access.textContent = channel.shared ? "Chaîne partagée" : "Chaîne privée";
                badges.append(access);
            }
            const actions = document.createElement("div");
            actions.className = "library-channel-actions";
            row.append(name, url, badges, actions);
            if (channel.status !== "verified" && item.status !== "expired") {
                const verify = document.createElement("button");
                verify.type = "button";
                verify.className = "library-channel-verify";
                verify.textContent = "Vérifier la chaîne";
                verify.setAttribute("aria-label", "Vérifier la chaîne " + labels[channel.platform] + " " + channel.url);
                verify.addEventListener("click", async () => {
                    verify.disabled = true;
                    announce("Ouverture de la vérification…");
                    try { await startLibraryChannelVerification(item.reference, channel); }
                    catch (error) {
                        announce(error.name === "AbortError" ? "Le serveur met trop de temps à répondre. Réessaie." : error.message);
                        verify.disabled = false;
                    }
                });
                actions.append(verify);
            }
            if (channel.linkId && channel.status === "verified" && (item.status !== "expired" || channel.shared)) {
                const visibility = document.createElement("button");
                visibility.type = "button";
                visibility.className = "library-channel-verify";
                visibility.textContent = channel.shared ? "Rendre privée" : "Afficher sur Sonara Verify";
                visibility.addEventListener("click", async () => {
                    if (busy) return;
                    busy = visibility.disabled = true;
                    try {
                        const result = await fetchLibraryJson(API_URL + "/api/account/license-channels/" + encodeURIComponent(item.reference), {
                            method: "POST",
                            headers: { Accept: "application/json", "Content-Type": "application/json" },
                            body: JSON.stringify({ action: "visibility", linkId: channel.linkId, shared: !channel.shared })
                        });
                        if (!result.success || !Array.isArray(result.channels)) throw new Error("Impossible de modifier la visibilité.");
                        render(result.channels);
                        announce(channel.shared ? "Chaîne de nouveau privée." : "Chaîne visible sur Sonara Verify et par l’artiste du pack.", true);
                    } catch (error) {
                        announce(error.name === "AbortError" ? "Le serveur met trop de temps à répondre. Réessaie." : error.message);
                    } finally {
                        busy = visibility.disabled = false;
                    }
                });
                actions.append(visibility);
            }
            if (channel.linkId) {
                const remove = document.createElement("button");
                remove.type = "button";
                remove.className = "library-channel-verify";
                remove.textContent = "Retirer la chaîne";
                remove.setAttribute("aria-label", "Retirer la chaîne " + channel.url);
                remove.addEventListener("click", async () => {
                    if (busy || !window.confirm("Retirer cette chaîne de cette licence ? Le retrait est enregistré dans l’historique.")) return;
                    busy = remove.disabled = true;
                    announce("Retrait en cours…");
                    try {
                        const result = await fetchLibraryJson(API_URL + "/api/account/license-channels/" + encodeURIComponent(item.reference), {
                            method: "POST",
                            headers: { Accept: "application/json", "Content-Type": "application/json" },
                            body: JSON.stringify({ remove: true, linkId: channel.linkId })
                        });
                        if (!result.success || !Array.isArray(result.channels)) throw new Error("Impossible de retirer la chaîne.");
                        render(result.channels);
                        announce("Chaîne retirée de cette licence.");
                    } catch (error) {
                        announce(error.name === "AbortError" ? "Le serveur met trop de temps à répondre. Réessaie." : error.message);
                    } finally {
                        busy = remove.disabled = false;
                    }
                });
                actions.append(remove);
            }
            return row;
        }));
        channels.hidden = !channels.children.length;
    }
    if (groupTitle) block.append(title);
    block.append(description);
    render(item.channels);
    if (item.status === "expired") {
        const expired = document.createElement("p");
        expired.textContent = "Renouvelle la licence pour pouvoir associer une chaîne.";
        block.append(expired, channels, feedback);
        return block;
    }
    const form = document.createElement("form");
    const platformLabel = document.createElement("label");
    platformLabel.textContent = "Plateforme";
    const platform = document.createElement("select");
    for (const [value, name] of Object.entries(labels)) {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = name;
        platform.append(option);
    }
    platformLabel.append(platform);
    const urlLabel = document.createElement("label");
    urlLabel.textContent = "Lien du profil";
    const input = document.createElement("input");
    input.type = "url";
    const profileExamples = {
        youtube: "https://www.youtube.com/@ta-chaine",
        tiktok: "https://www.tiktok.com/@ton-profil",
        instagram: "https://www.instagram.com/ton-profil",
        twitch: "https://www.twitch.tv/ta-chaine"
    };
    const updateProfileExample = () => { input.placeholder = profileExamples[platform.value] || "Colle le lien de ta chaîne"; };
    updateProfileExample();
    input.inputMode = "url";
    input.autocapitalize = "none";
    input.spellcheck = false;
    input.maxLength = 512;
    input.required = true;
    urlLabel.append(input);
    const associate = document.createElement("button");
    associate.type = "submit";
    associate.textContent = "Associer la chaîne";
    const preview = document.createElement("div");
    preview.className = "library-channel-preview";
    preview.hidden = true;
    const previewLabel = document.createElement("span");
    previewLabel.textContent = "Lien à confirmer";
    const previewUrl = document.createElement("span");
    previewUrl.className = "library-channel-preview-url";
    const validate = document.createElement("button");
    validate.type = "submit";
    validate.textContent = "Valider";
    validate.setAttribute("aria-label", "Valider l’association de la chaîne");
    preview.append(previewLabel, previewUrl, validate);
    let pendingChannel = null;
    let revision = 0;
    function clearPreview() {
        revision++;
        pendingChannel = null;
        preview.hidden = true;
        previewUrl.textContent = "";
        announce("");
    }
    input.addEventListener("input", clearPreview);
    platform.addEventListener("change", () => {
        updateProfileExample();
        clearPreview();
    });
    form.addEventListener("submit", async event => {
        event.preventDefault();
        if (busy) return;
        const confirming = event.submitter === validate;
        if (confirming && !pendingChannel) return;
        if (!confirming) clearPreview();
        const currentRevision = revision;
        const channel = confirming ? pendingChannel : { platform: platform.value, url: input.value.trim() };
        busy = associate.disabled = validate.disabled = true;
        announce(confirming ? "Association en cours…" : "Contrôle du lien…");
        try {
            const result = await fetchLibraryJson(API_URL + "/api/account/license-channels/" + encodeURIComponent(item.reference), {
                method: "POST",
                headers: { Accept: "application/json", "Content-Type": "application/json" },
                body: JSON.stringify(confirming ? channel : { ...channel, preview: true })
            });
            if (confirming) {
                if (!result.success || !Array.isArray(result.channels)) throw new Error("Impossible d’associer la chaîne.");
                render(result.channels);
                if (revision === currentRevision) {
                    input.value = "";
                    clearPreview();
                }
                announce(result.created ? "Chaîne déclarée, non vérifiée." : "Cette chaîne est déjà associée à cette licence.");
            } else if (revision === currentRevision) {
                if (!result.success || result.channel?.platform !== channel.platform || typeof result.channel.url !== "string")
                    throw new Error("Impossible de préparer ce lien.");
                pendingChannel = { platform: result.channel.platform, url: result.channel.url };
                previewUrl.textContent = pendingChannel.url;
                preview.hidden = false;
                announce("Lien prêt à confirmer.");
                validate.focus();
            }
        } catch (error) {
            if (confirming || revision === currentRevision)
                announce(error.name === "AbortError" ? "Le serveur met trop de temps à répondre. Réessaie." : error.message);
        } finally {
            busy = associate.disabled = validate.disabled = false;
        }
    });
    form.append(platformLabel, urlLabel, associate, preview);
    block.append(form, feedback, channels);
    return block;
}

function libraryContentIdHelp(item, packTitle, publicArtist) {
    const mention = libraryLicenseMention(item, packTitle, publicArtist);
    if (!mention) return null;
    const block = document.createElement("details");
    block.className = "library-verify-mention";
    const title = document.createElement("summary");
    title.textContent = "Aide Content ID · YouTube";
    const hint = document.createElement("p");
    hint.textContent = "Tu as reçu une réclamation Content ID de YouTube pour une musique dans ta vidéo ?";
    const steps = document.createElement("ol");
    for (const text of [
        "Vérifie que ta licence autorise l’utilisation de cette musique dans la vidéo signalée.",
        "Si elle l’autorise, copie le texte ci-dessous et remplace les champs entre crochets par les infos de ta vidéo.",
        "Colle le texte dans ta contestation sur YouTube. Joins ton justificatif PDF si le formulaire le permet ; sinon, garde le code et le lien de vérification dans ton message."
    ]) {
        const step = document.createElement("li");
        step.textContent = text;
        steps.append(step);
    }
    const note = document.createElement("p");
    note.textContent = "C’est toi qui envoies la contestation. Sonara Pack ne contacte pas YouTube à ta place.";
    const draft = document.createElement("textarea");
    draft.readOnly = true;
    draft.rows = 12;
    draft.className = "library-content-id-draft";
    draft.setAttribute("aria-label", "Brouillon pour une réclamation Content ID");
    draft.setAttribute("data-user-content", "");
    const verifyUrl = new URL("/app/pages/catalog/license-verify.html", window.location.origin).href;
    draft.value = [
        "Bonjour, je demande l’examen de la réclamation Content ID ci-dessous.",
        [
            "Vidéo YouTube : [colle le lien de la vidéo signalée]",
            "Passage concerné : [minutes et secondes, par ex. 01:12 à 01:35]",
            "Date de publication de la vidéo sur YouTube : [jour/mois/année]"
        ].join("\n"),
        mention.proofText,
        [
            "Pour vérifier cette licence, ouvrez Sonara Verify et saisissez le code ci-dessus.",
            "Lien Sonara Verify : " + verifyUrl
        ].join("\n"),
        "Justificatif : [joindre le PDF si le formulaire le permet]"
    ].join("\n\n");
    const copy = document.createElement("button");
    copy.type = "button";
    copy.className = "library-content-id-copy";
    const icon = document.createElement("span");
    icon.className = "library-content-id-copy-icon";
    icon.setAttribute("aria-hidden", "true");
    const label = document.createElement("span");
    label.textContent = "Copier le brouillon";
    copy.append(icon, label);
    let resetCopy;
    const feedback = document.createElement("span");
    feedback.setAttribute("role", "status");
    copy.addEventListener("click", async () => {
        try {
            await navigator.clipboard.writeText(draft.value);
            clearTimeout(resetCopy);
            copy.dataset.copied = "true";
            label.textContent = "Copié";
            feedback.textContent = "";
            resetCopy = setTimeout(() => {
                delete copy.dataset.copied;
                label.textContent = "Copier le brouillon";
            }, 2000);
        } catch {
            draft.focus();
            draft.select();
            clearTimeout(resetCopy);
            delete copy.dataset.copied;
            label.textContent = "Copier le brouillon";
            feedback.textContent = "Le texte est sélectionné. Copie-le manuellement.";
        }
    });
    const actions = document.createElement("div");
    actions.className = "library-verify-mention-actions library-content-id-actions";
    actions.append(copy, libraryProofDownloadControls(item, packTitle, publicArtist, true), feedback);
    block.append(title, hint, steps, note, draft, actions);
    return block;
}

function libraryCertificateRow(item, packTitle, historical = false, publicArtist = "") {
    const row = document.createElement("li");
    const heading = document.createElement("strong");
    heading.textContent = "Pack : " + (item.packTitle || packTitle || "nom non archivé");
    const scope = document.createElement("span");
    scope.textContent = item.scope === "track"
        ? "Morceau : " + (item.trackTitle || "nom non archivé")
        : "Licence du pack complet";

    const status = document.createElement("span");
    status.textContent = item.status === "legacy" ? (item.term === "perpetual" ? "Licence illimitée" : "Licence vérifiée")
        : historical && item.status !== "perpetual" && libraryVerifyDate(item.expiresAt)
            ? "Échéance d’origine : " + libraryVerifyDate(item.expiresAt)
        : libraryLicenseDateLabel(item);
    const formatter = new Intl.DateTimeFormat("fr-FR", {dateStyle: "long", timeStyle: "short"});
    row.append(heading, scope, status);
    if (item.artistName) {
        const artist = document.createElement("span");
        artist.textContent = "Artiste : " + item.artistName;
        row.append(artist);
    }
    if (item.status === "legacy" && item.term !== "perpetual") {
        const archiveNote = document.createElement("span");
        archiveNote.textContent = "Ce pack a été acquis avant l’enregistrement des durées de licence. Les données de l’époque ne permettent pas de confirmer sa durée.";
        row.append(archiveNote);
    }
    const termLabel = window.SonaraLicenseDuration?.labels?.[item.term];
    if (item.status !== "legacy" && typeof termLabel === "string") {
        const term = document.createElement("span");
        term.textContent = "Durée acquise : " + termLabel;
        row.append(term);
    }
    const paidAt = Date.parse(item.paidAt);
    if (Number.isFinite(paidAt)) {
        const purchase = document.createElement("span");
        purchase.textContent = "Licence acquise le " + formatter.format(paidAt);
        row.append(purchase);
    }
    const deliveredAt = Date.parse(item.firstDownloadedAt);
    const download = document.createElement("span");
    download.textContent = Number.isFinite(deliveredAt)
        ? "Premier téléchargement enregistré le " + formatter.format(deliveredAt)
        : "Date du téléchargement non archivée";
    row.append(download, libraryArchivedRights(item, historical));
    const displayCode = item.verificationCode || item.reference;
    const hasVerifyCode = Boolean(item.verificationCode);
    if (!historical && displayCode) {
        const controls = document.createElement("div");
        controls.className = "library-verify-copy";
        const code = document.createElement("code");
        code.textContent = displayCode;
        const copy = document.createElement("button");
        copy.type = "button";
        copy.textContent = "Copier";
        copy.setAttribute("aria-label", hasVerifyCode ? "Copier le code de vérification" : "Copier la référence du certificat");
        const feedback = document.createElement("span");
        feedback.setAttribute("role", "status");
        copy.addEventListener("click", async () => {
            try {
                await navigator.clipboard.writeText(displayCode);
                feedback.textContent = hasVerifyCode ? "Code copié" : "Référence copiée";
            } catch {
                const selection = window.getSelection?.();
                const range = document.createRange();
                range.selectNodeContents(code);
                selection?.removeAllRanges();
                selection?.addRange(range);
                feedback.textContent = "Copie automatique indisponible. Copie le texte sélectionné.";
            }
        });
        const label = document.createElement("span");
        label.className = "library-verify-copy-label";
        label.textContent = hasVerifyCode ? "Code de vérification :" : "Référence du certificat :";
        controls.append(label, code, copy, feedback);
        row.append(controls);
    }
    if (!historical) {
        const mention = libraryMentionControls(item, packTitle, publicArtist);
        if (mention) row.append(mention);
    }
    return row;
}


function mountLibraryPackCertificates(packId, packTitle, open = false, publicArtist = "") {
    const panel = content.querySelector("[data-library-pack-verify]");
    if (!panel) return;
    const channelPanel = content.querySelector("[data-library-pack-channels]");
    const channelNotice = channelPanel.querySelector(".library-verify-status");
    const channelHelp = channelPanel.querySelector(".library-channels-help");
    const channelGroups = channelPanel.querySelector(".library-channels-groups");
    const notice = panel.querySelector(".library-verify-status");
    const list = panel.querySelector(".library-verify-list");
    let loading = false;
    let loaded = false;
    async function refresh() {
        if ((!panel.open && !channelPanel.open) || loading || loaded) return;
        loading = true;
        notice.textContent = "Chargement des certificats…";
        channelNotice.textContent = "Chargement des chaînes…";
        try {
            const data = await fetchLibraryJson(API_URL + "/api/account/license-certificates/" + encodeURIComponent(packId), {
                method: "POST",
                headers: {Accept: "application/json"}
            });
            if (!panel.isConnected) return;
            if (!data.enabled) { panel.hidden = channelPanel.hidden = true; return; }
            const rows = data.items.map(item => libraryCertificateRow(item.current, packTitle, false, publicArtist));
            const archived = data.items.flatMap(item => item.history);
            if (archived.length) {
                const historyRow = document.createElement("li");
                const history = document.createElement("details");
                const summary = document.createElement("summary");
                summary.textContent = "Historique des certificats (" + archived.length + ")";
                const historyList = document.createElement("ul");
                historyList.className = "library-verify-list";
                historyList.append(...archived.map(item => libraryCertificateRow(item, packTitle, true)));
                history.append(summary, historyList);
                historyRow.append(history);
                rows.push(historyRow);
            }
            list.replaceChildren(...rows);
            const current = data.items.map(item => item.current).filter(item => item?.reference && Array.isArray(item.channels));
            const groups = current.map((item, index) => libraryChannelControls(item, current.length > 1
                ? (item.trackTitle || item.trackName || (item.trackId ? "Licence du morceau " + (index + 1) : "Licence du pack"))
                : ""));
            const helpItems = data.items.map(item => item.current).filter(Boolean);
            const helpBlocks = helpItems.map((item, index) => {
                const help = libraryContentIdHelp(item, packTitle, publicArtist);
                if (help && helpItems.length > 1) {
                    const label = item.trackTitle || item.trackName || (item.trackId ? "Licence du morceau " + (index + 1) : "Licence du pack");
                    const summary = help.querySelector("summary");
                    summary.textContent += " · " + label;
                    summary.setAttribute("data-user-content", "");
                }
                return help;
            }).filter(Boolean);
            channelHelp.replaceChildren(...helpBlocks);
            channelGroups.replaceChildren(...groups);
            channelNotice.textContent = groups.length ? "" : "Aucune licence disponible pour associer une chaîne.";
            loaded = true;
            notice.textContent = data.items.length ? "" : "Aucun certificat disponible pour ce pack.";
        } catch {
            if (!panel.isConnected) return;
            list.replaceChildren();
            notice.textContent = "Certificats indisponibles. Ferme et rouvre la section pour réessayer.";
            channelNotice.textContent = "Chaînes indisponibles. Ferme et rouvre la section pour réessayer.";
        } finally {
            loading = false;
        }
    }
    panel.addEventListener("toggle", event => { if (event.target === panel) refresh(); });
    channelPanel.addEventListener("toggle", event => { if (event.target === channelPanel) refresh(); });
    if (open) panel.open = true;
}

function renderLibraryCertificatePack(packId, pack, goBack = renderChoiceTelechargement) {
    beginLibraryView(() => renderLibraryCertificatePack(packId, pack, goBack));
    setLibraryAmbientCover(pack);
    const title = pack?.title || pack?.name || "Pack retiré du catalogue";
    content.innerHTML = createLibraryBackButton() +
        '<section class="library-overview library-verify-pack-view">' +
        '<header class="library-all-packs-heading"><h1 data-user-content>' +
        escapeLibraryHtml(title) + '</h1></header>' +
        libraryPackExpiryMarkup(packId) + packCertificatePanel() + '</section>';
    content.querySelector(".choice-back-button")?.addEventListener("click", goBack);
    const scrollZone = content.closest(".scroll-zone");
    if (scrollZone) scrollZone.scrollTop = 0;
    mountLibraryPackCertificates(packId, pack?.title || pack?.name, true, pack?.artist);
}

content?.addEventListener("click", event => {
    const trigger = event.target.closest("[data-library-certificates-for]");
    if (!trigger || !content.contains(trigger)) return;
    const id = trigger.dataset.libraryCertificatesFor;
    const pack = packs.find(item => String(item.id) === id);
    renderLibraryCertificatePack(id, pack, trigger.dataset.historySource === "pack" ? renderPack : renderTrack);
});

async function getLibraryAccountDownloads() {
    const profile =
        getCurrentLibraryProfile();

    const accountIdentifier =
        getLibraryAccountIdentifier(
            profile
        );

    if (!accountIdentifier) {
        throw new Error(
            "Compte Sonara introuvable."
        );
    }

    const data =
        await fetchLibraryJson(
            `${API_URL}/api/users/${
                encodeURIComponent(
                    accountIdentifier
                )
            }`,
            {
                method: "GET",
                headers: {
                    Accept: "application/json"
                }
            }
        );

    if (!data?.account) {
        throw new Error(
            "Compte Sonara introuvable."
        );
    }

    await refreshLibraryLicenseDurations();
    return data.account;
}

function getLibraryDownloadedPacks(account) {
    // The backend appends a pack ID when it is first acquired/downloaded.
    // Show those IDs newest-first, regardless of the catalogue order.
    const downloadedPackIds = Array.isArray(account?.downloadedPacks)
        ? account.downloadedPacks.map((id) => String(id)).reverse()
        : [];

    const availablePacks = new Map(
        (Array.isArray(packs) ? packs : [])
            .filter((pack) =>
                String(pack?.contentType || "audio").trim().toLowerCase() === "audio"
            )
            .map((pack) => [String(pack.id), pack])
    );

    const seen = new Set();
    return downloadedPackIds.flatMap((id) => {
        if (seen.has(id)) return [];
        seen.add(id);
        const pack = availablePacks.get(id);
        return pack ? [pack] : [];
    });
}

function getLibraryDownloadedTracks(account) {
    const downloadedTrackIds =
        Array.isArray(
            account?.downloadedTracks
        )
            ? account.downloadedTracks.map(
                (id) => String(id)
            )
            : [];

    const downloadedTracks = [];

    (
        Array.isArray(packs)
            ? packs
            : []
    ).forEach((pack) => {
        const packTracks =
            Array.isArray(pack.tracks)
                ? pack.tracks
                : [];

        packTracks.forEach((track) => {
            if (
                downloadedTrackIds.includes(
                    String(track.id)
                )
            ) {
                downloadedTracks.push({
                    ...track,
                    packId: pack.id,
                    artist:
                        track.artist ||
                        pack.artist ||
                        "",
                    coverPack:
                        track.coverPack ||
                        pack.coverPack ||
                        ""
                });
            }
        });
    });

    return downloadedTracks;
}

function createLibraryPackPreview(pack) {
    const packId =
        escapeLibraryHtml(pack.id);

    const title =
        escapeLibraryHtml(
            pack.title ||
            "Pack sans titre"
        );

    const artist =
        escapeLibraryHtml(
            pack.artist ||
            "Artiste Sonara"
        );

    const cover =
        escapeLibraryHtml(
            getFilePath(
                pack.coverPack
            )
        );

    return `
        <button
            class="library-preview-pack sonara-pack-book-card"
            type="button"
            data-pack-id="${packId}"
            aria-label="Ouvrir le pack ${title}"
        >
            <span class="library-preview-pack-cover sonara-pack-book-surface">
                ${
                    cover
                        ? `
                            <img
                                src="${cover}"
                                data-sonara-book-cover="${cover}"
                                alt="Cover du pack ${title}"
                                loading="lazy"
                                decoding="async"
                                onerror="this.remove(); this.parentElement.classList.add('is-fallback');"
                            >
                        `
                        : ""
                }

                <span class="library-preview-cover-fallback">
                    <span>SP</span>
                </span>
            </span>

            <span class="library-preview-pack-info">
                <strong>${title}</strong>
                <small>${artist}</small>
                ${libraryPackExpiryMarkup(pack.id)}
            </span>
        </button>
    `;
}

function createLibraryTrackPreview(track, index) {
    const title =
        escapeLibraryHtml(
            track.title ||
            "Track sans titre"
        );

    const artist =
        escapeLibraryHtml(
            track.artist ||
            "Artiste Sonara"
        );

    const cover =
        escapeLibraryHtml(
            getFilePath(
                track.coverPack
            )
        );

    return `
        <button
            class="library-preview-track"
            type="button"
            data-track-id="${
                escapeLibraryHtml(
                    track.id
                )
            }"
            aria-label="Voir les tracks téléchargées"
        >
            <span class="library-preview-track-index">
                ${String(index + 1).padStart(2, "0")}
            </span>

            <span class="library-preview-track-cover">
                ${
                    cover
                        ? `
                            <img
                                src="${cover}"
                                alt="Cover de la track ${title}"
                                loading="lazy"
                                decoding="async"
                                onerror="this.remove(); this.parentElement.classList.add('is-fallback');"
                            >
                        `
                        : ""
                }

                <span class="library-preview-cover-fallback">
                    <span>SP</span>
                </span>
            </span>

            <span class="library-preview-track-info">
                <strong>${title}</strong>
                <small>${artist}</small>
            </span>

            <span class="library-preview-track-duration">
                ${escapeLibraryHtml(
                    formatDuration(
                        track.duration
                    )
                )}
            </span>

            <span class="library-preview-arrow" aria-hidden="true">›</span>
        </button>
    `;
}

function renderLibraryOverviewLoading() {
    content.innerHTML = `
        <section class="library-overview" aria-busy="true">
            <div class="library-overview-heading">
                <div>
                    <span class="library-overview-kicker">VOTRE BIBLIOTHÈQUE</span>
                    <h1>Mes téléchargements</h1>
                </div>
            </div>

            <div class="library-overview-loading">
                <span></span>
                <span></span>
                <span></span>
            </div>
        </section>
    `;
}

function renderLibraryOverviewError(message) {
    setLibraryAmbientCover();
    content.innerHTML = `
        <section class="library-overview">
            <div class="library-overview-heading">
                <div>
                    <span class="library-overview-kicker">VOTRE BIBLIOTHÈQUE</span>
                    <h1>Mes téléchargements</h1>
                </div>
            </div>

            <div class="library-overview-state" role="status">
                <strong>Chargement impossible</strong>
                <p>${escapeLibraryHtml(message)}</p>
                <button class="library-overview-retry" type="button">Réessayer</button>
            </div>
        </section>
    `;

    document
        .querySelector(".library-overview-retry")
        ?.addEventListener("click", () => {
            renderLibrary();
        });
}

async function loadLibrary() {
    try {
        const loadedPacks =
            await fetchLibraryJson(
                `${API_URL}/api/packs?sonaraLibrary=1`,
                {
                    method: "GET",
                    headers: {
                        Accept: "application/json"
                    }
                }
            );

        if (!Array.isArray(loadedPacks)) {
            throw new Error(
                "Le catalogue reçu est invalide."
            );
        }

        packs = loadedPacks;
        const resume = window.sonaraLibraryResume?.read();

        await renderLibrary();
        if (resume) await restoreLibraryPlayer(resume).catch(() => {});
    } catch (error) {
        console.error(
            "Erreur chargement Library :",
            error
        );

        renderLibraryOverviewError(
            navigator.onLine === false
                ? "Erreur de connexion : impossible de charger cette page sans Internet."
                : error?.name === "AbortError"
                    ? "Le serveur met trop de temps à répondre."
                    : error instanceof TypeError
                        ? "Erreur de connexion au serveur. Vérifie ton réseau puis réessaie."
                        : (error?.message || "Impossible de charger la Librairie.")
        );
    }
}

let libraryEdgeRefreshing = false;
async function refreshLibraryEdgeCapabilities() {
  if (document.hidden || libraryEdgeRefreshing || navigator.onLine === false ||
      !packs.some(pack => (pack.tracks || []).some(track => track.sonaraFullUrl))) return;
  libraryEdgeRefreshing = true;
  try {
    const updated = await fetchLibraryJson(`${API_URL}/api/packs?sonaraLibrary=1`, {headers:{Accept:"application/json"}});
    if (!Array.isArray(updated)) return;
    // Keep view metadata and current player state; update only audio capabilities.
    const byId = new Map(updated.map(pack => [String(pack.id),pack]));
    for (const pack of packs) {
      const freshPack = byId.get(String(pack.id));
      const freshTracks = new Map((freshPack?.tracks || []).map(track => [String(track.id),track]));
      for (const track of pack.tracks || []) {
        const next = freshTracks.get(String(track.id));
        delete track.sonaraFullUrl;
        if (next && libraryFullTicket(next)) {
          track.audioName = next.audioName;
          track.audio = next.audio;
          if (next.sonaraFullUrl) track.sonaraFullUrl = next.sonaraFullUrl;
        }
      }
    }
    for (const audio of document.querySelectorAll(".track-row audio, .track-row-mobile audio")) {
      const row = audio.closest(".track-row, .track-row-mobile");
      const track = byId.get(String(row?.dataset.packId))?.tracks?.find(t => String(t.id) === String(row?.dataset.trackId));
      const fallback = libraryFullTicket(track);
      if (!fallback) continue;
      audio.dataset.sonaraFullFallback = fallback;
      if (audio === libraryCurrentAudioElement || !audio.paused || audio.currentTime > 0.1) continue;
      const next = libraryEdgeUrl(track) || fallback;
      if (audio.getAttribute("src") !== next) audio.src = next;
    }
  } catch { /* Leave existing playback alone on a weak connection. */ }
  finally { libraryEdgeRefreshing = false; }
}
window.setInterval(refreshLibraryEdgeCapabilities, 180000);

let libraryRedownloadNoticeShown = false;

function showLibraryRedownloadNotice() {
    if (libraryRedownloadNoticeShown ||
        !window.SonaraLicenseDuration?.localMode?.()) return;

    const region = document.querySelector("[data-library-redownload-notice]");
    if (!region) return;
    if (document.hidden) {
        document.addEventListener("visibilitychange", showLibraryRedownloadNotice, { once: true });
        return;
    }

    libraryRedownloadNoticeShown = true;
    const key = "sonara.local.v1.library.redownload-notice.seen";
    try {
        if (localStorage.getItem(key) === "1") return;
        localStorage.setItem(key, "1");
    } catch {
        // If browser storage is blocked, still show at most once on this page.
    }

    const card = document.createElement("div");
    card.className = "library-redownload-notice-card";
    card.innerHTML = `
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3v12m-4-4 4 4 4-4M5 15v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4"/></svg>
        <div>
            <strong>Un problème de téléchargement ?</strong>
            <p>Vous pouvez retélécharger gratuitement le pack complet ou le morceau, selon votre achat, tant que votre licence est valide.</p>
        </div>`;
    card.addEventListener("animationend", () => card.remove(), { once: true });
    region.append(card);
    // Fallback if styles are unavailable or the animation is interrupted.
    window.setTimeout(() => card.remove(), 15250);
}

async function startLibraryPage() {
    if (!content) {
        console.error(
            "Library : conteneur .library-content introuvable."
        );
        return;
    }

    const sessionReady =
        window.sonaraPageSessionReady;

    if (sessionReady) {
        const sessionIsValid =
            await sessionReady;

        if (!sessionIsValid) {
            return;
        }
    }

    initializeLibraryNavigation();
    await finishLibraryChannelVerification();
    await loadLibrary();
    showLibraryRedownloadNotice();
}

startLibraryPage();



async function renderLibrary() {
    const viewSequence =
        beginLibraryView(renderLibrary);

    renderLibraryOverviewLoading();

    try {
        const account =
            await getLibraryAccountDownloads();

        if (
            !isCurrentLibraryView(
                viewSequence
            )
        ) {
            return;
        }

        const downloadedPacks =
            getLibraryDownloadedPacks(
                account
            );

        const previewPacks =
            downloadedPacks.slice(0, 4);

        const fallbackTrack = previewPacks.length
            ? null
            : getLibraryDownloadedTracks(account)[0];
        setLibraryAmbientCover(previewPacks[0] || fallbackTrack || null);



        const packPreviewContent =
            previewPacks.length
                ? previewPacks
                    .map(
                        createLibraryPackPreview
                    )
                    .join("")
                : `
                    <div class="library-overview-empty">
                        <strong>Aucun pack téléchargé</strong>

                        <p>
                            Vos packs achetés apparaîtront ici.
                        </p>
                    </div>
                `;

        content.innerHTML = `
            <section
                class="
                    library-overview
                    library-overview-home
                "
            >
                <header class="library-overview-heading">
                    <button
                        class="library-overview-title-action"
                        type="button"
                    >
                        <span class="library-overview-main-title">
                            Mes téléchargements
                        </span>
                    </button>

                    <button
                        class="library-overview-all"
                        type="button"
                    >
                        <span>Tout voir</span>
                        <span aria-hidden="true">›</span>
                    </button>
                </header>

                <div
                    class="
                        library-preview-pack-grid
                        library-home-pack-grid
                    "
                >
                    ${packPreviewContent}
                </div>
            </section>
        `;

        const openDownloadsOverview = () => {
            renderChoiceTelechargement();
        };

        document
            .querySelector(
                ".library-overview-title-action"
            )
            ?.addEventListener(
                "click",
                openDownloadsOverview
            );

        document
            .querySelector(
                ".library-overview-all"
            )
            ?.addEventListener(
                "click",
                openDownloadsOverview
            );

        document
            .querySelectorAll(
                ".library-preview-pack"
            )
            .forEach((card) => {
                card.addEventListener(
                    "click",
                    () => {
                        const packId =
                            card.dataset.packId;

                        if (!packId) return;

                        renderDownloadedPack(
                            packId
                        );
                    }
                );
            });
    } catch (error) {
        if (
            !isCurrentLibraryView(
                viewSequence
            )
        ) {
            return;
        }

        console.error(
            "Erreur accueil Librairie :",
            error
        );

        renderLibraryOverviewError(
            error?.message ||
            "Impossible de charger vos téléchargements."
        );
    }
}


async function renderChoiceTelechargement() {
    const viewSequence =
        beginLibraryView(renderChoiceTelechargement);

    content.innerHTML = `
        <section
            class="
                library-overview
                library-downloads-overview
            "
            aria-busy="true"
        >
            ${createLibraryBackButton()}

            <div class="library-overview-loading">
                <span></span>
                <span></span>
                <span></span>
            </div>
        </section>
    `;

    document
        .querySelector(
            ".choice-back-button"
        )
        ?.addEventListener(
            "click",
            () => {
                renderLibrary();
            }
        );

    try {
        const account =
            await getLibraryAccountDownloads();

        if (
            !isCurrentLibraryView(
                viewSequence
            )
        ) {
            return;
        }

        const downloadedPacks =
            getLibraryDownloadedPacks(
                account
            );

        const downloadedTracks =
            getLibraryDownloadedTracks(
                account
            );

        const previewPacks =
            downloadedPacks.slice(0, 4);

        setLibraryAmbientCover(previewPacks[0] || downloadedTracks[0] || null);

        const previewTracks =
            downloadedTracks.slice(0, 3);

        const packPreviewContent =
            previewPacks.length
                ? previewPacks
                    .map(
                        createLibraryPackPreview
                    )
                    .join("")
                : `
                    <div class="library-overview-empty">
                        <strong>Aucun pack téléchargé</strong>

                        <p>
                            Vos packs achetés apparaîtront ici.
                        </p>
                    </div>
                `;

        const trackPreviewContent =
            previewTracks.length
                ? previewTracks
                    .map(
                        createLibraryTrackPreview
                    )
                    .join("")
                : `
                    <div class="library-overview-empty">
                        <strong>Aucune track téléchargée</strong>

                        <p>
                            Vos tracks achetées apparaîtront ici.
                        </p>
                    </div>
                `;

        content.innerHTML = `
            <section
                class="
                    library-overview
                    library-downloads-overview
                "
            >
                ${createLibraryBackButton()}

                

                <section class="library-overview-section">
                    <header class="library-overview-section-heading">
                        <div>
                            <h2>Packs téléchargés</h2>

                            <span>
                                ${downloadedPacks.length}
                                ${
                                    downloadedPacks.length > 1
                                        ? "packs"
                                        : "pack"
                                }
                            </span>
                        </div>

                        <button
                            class="library-overview-pack-all"
                            type="button"
                        >
                            <span>Tout voir</span>
                            <span aria-hidden="true">›</span>
                        </button>
                    </header>

                    <div
                        class="
                            library-preview-pack-grid
                            library-choice-pack-grid
                        "
                    >
                        ${packPreviewContent}
                    </div>
                </section>

                <section class="library-overview-section">
                    <header class="library-overview-section-heading">
                        <div>
                            <h2>Tracks téléchargées</h2>

                            <span>
                                ${downloadedTracks.length}
                                ${
                                    downloadedTracks.length > 1
                                        ? "tracks"
                                        : "track"
                                }
                            </span>
                        </div>

                        <button
                            class="library-overview-track-all"
                            type="button"
                        >
                            <span>Tout voir</span>
                            <span aria-hidden="true">›</span>
                        </button>
                    </header>

                    <div class="library-preview-track-list">
                        ${trackPreviewContent}
                    </div>
                </section>
            </section>
        `;

        document
            .querySelector(
                ".choice-back-button"
            )
            ?.addEventListener(
                "click",
                () => {
                    renderLibrary();
                }
            );

        document
            .querySelector(
                ".library-overview-pack-all"
            )
            ?.addEventListener(
                "click",
                () => {
                    renderPack();
                }
            );

        document
            .querySelector(
                ".library-overview-track-all"
            )
            ?.addEventListener(
                "click",
                () => {
                    renderTrack();
                }
            );

        document
            .querySelectorAll(
                ".library-preview-pack"
            )
            .forEach((card) => {
                card.addEventListener(
                    "click",
                    () => {
                        const packId =
                            card.dataset.packId;

                        if (!packId) return;

                        renderDownloadedPack(
                            packId
                        );
                    }
                );
            });

        document
            .querySelectorAll(
                ".library-preview-track"
            )
            .forEach((row) => {
                row.addEventListener(
                    "click",
                    () => {
                        renderTrack();
                    }
                );
            });
    } catch (error) {
        if (
            !isCurrentLibraryView(
                viewSequence
            )
        ) {
            return;
        }

        console.error(
            "Erreur vue Mes téléchargements :",
            error
        );

        content.innerHTML = `
            <section
                class="
                    library-overview
                    library-downloads-overview
                "
            >
                ${createLibraryBackButton()}

                <div
                    class="library-overview-state"
                    role="status"
                >
                    <strong>Chargement impossible</strong>

                    <p>
                        ${
                            escapeLibraryHtml(
                                error?.message ||
                                "Impossible de charger vos téléchargements."
                            )
                        }
                    </p>

                    <button
                        class="library-downloads-retry"
                        type="button"
                    >
                        Réessayer
                    </button>
                </div>
            </section>
        `;

        document
            .querySelector(
                ".choice-back-button"
            )
            ?.addEventListener(
                "click",
                () => {
                    renderLibrary();
                }
            );

        document
            .querySelector(
                ".library-downloads-retry"
            )
            ?.addEventListener(
                "click",
                () => {
                    renderChoiceTelechargement();
                }
            );
    }
}



async function renderPack() {
    const viewSequence =
        beginLibraryView(renderPack);

    let packsTelecharges = [];

    try {
        const account =
            await getLibraryAccountDownloads();

        if (
            !isCurrentLibraryView(
                viewSequence
            )
        ) {
            return;
        }

        packsTelecharges =
            getLibraryDownloadedPacks(
                account
            );
    } catch (error) {
        if (
            !isCurrentLibraryView(
                viewSequence
            )
        ) {
            return;
        }

        console.error(
            "Erreur packs téléchargés :",
            error
        );

        renderLibraryOverviewError(
            error?.message ||
            "Impossible de charger les packs téléchargés."
        );

        return;
    }


    setLibraryAmbientCover(packsTelecharges[0] || null);

    content.innerHTML = `

     ${createLibraryBackButton()}


    <section class="pack-accueil">
    <header class="library-all-packs-heading">
      <h1>Tous vos packs</h1>
      <p>Tous vos packs téléchargés se trouveront ici.</p>
    </header>

    <section class="pack-page">


    <div class="pack-grid">
           ${packsTelecharges.map((pack) => `
  <div class="pack-card sonara-pack-book-card" data-pack-id="${pack.id}">

    <img 
  class="pack-cover sonara-pack-book-surface" 
  src="${getFilePath(pack.coverPack)}"
  data-sonara-book-cover="${getFilePath(pack.coverPack)}"
  alt="${pack.title}"
>
    <h3 data-user-content>${pack.title}</h3>
    <p data-user-content>${pack.artist}</p>
    ${libraryPackExpiryMarkup(pack.id)}
  </div>
`).join("")}
       
    </div>
  </section>
  </section>
  `;

    content.querySelector(".pack-page")?.insertAdjacentHTML("afterend",libraryUnavailableHistory(false));
    const choiceBackBtn = document.querySelector(".choice-back-button");


    choiceBackBtn.addEventListener("click", () => {
        renderChoiceTelechargement()
    });


    const packCards = document.querySelectorAll(".pack-card");

    packCards.forEach((card) => {
        card.addEventListener("click", () => {
            const packId = card.dataset.packId;

            renderDownloadedPack(packId);
        });
    });


};

function renderDownloadedPack(packId) {
    beginLibraryView(() => renderDownloadedPack(packId));

    const normalizedPackId =
        String(packId || "");

    const packData =
        packs.find(
            (pack) =>
                String(pack.id) ===
                normalizedPackId
        );

    if (!packData) {
        renderLibraryOverviewError(
            "Ce pack téléchargé est introuvable."
        );
        return;
    }

    const packTracks =
        Array.isArray(packData.tracks)
            ? packData.tracks
            : [];

    const onlyPackAction = Boolean(window.SonaraLicenseDuration?.localMode());
    setLibraryAmbientCover(packData);

    content.innerHTML = `
  
   ${createLibraryBackButton()}

  <section class="download-pack-accueil"> 

   

    <section class="download-pack-page${onlyPackAction ? " library-pack-owned-local" : ""}">

        <div class="pack-hero sonara-stats-hero" data-sonara-stats-hero>
    <div class="left-side">

    <div class="card sonara-pack-book-card sonara-pack-book-hero-card" data-sonara-stats-cover-surface tabindex="0" role="group" aria-label="Couverture du pack et statistiques">
      <img 
      src="${getFilePath(packData.coverPack)}"
      data-sonara-book-cover="${getFilePath(packData.coverPack)}"
      class="cover sonara-pack-book-surface">
      <alt="${packData.title} cover image"
      >
     
          <button class="playerBtnMob play"></button>
            <audio src="../../${packData.audio}">
            </audio>
      ${window.SonaraPackStats?.renderPackCover(packData) || ""}
      ${window.SonaraPackStats?.renderNav("cover") || ""}
    </div>

    <button class="pack-share-button js-share-library-pack" type="button" aria-label="Partager" title="Partager">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M12 3v12"></path>
        <path d="m8 7 4-4 4 4"></path>
        <path d="M5 10v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-9"></path>
      </svg>
    </button>
    

   
    </div>
    

      <div class="pack-info">
        <h1 class="title">${packData.title}</h1>
        <div class="artist-info">
          <img src="${escapeLibraryHtml(getFilePath(packData.artistProfile?.avatar || packData.artistProfile?.imageProfile || packData.artistProfile?.imageArtist || packData.imageProfile))}" class="artist-image">
          <p class="artist">${packData.artist}</p>

        <button class="js-download-pack"
        data-download="${escapeLibraryHtml(
            createLibraryDownloadUrl({
                downloadPage:
                    packData.downloadPage,
                packId:
                    packData.id
            })
        )}">${onlyPackAction ? `<span class="library-pack-download-label">Télécharger le pack</span><svg class="library-pack-download-icon" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3v12m-4-4 4 4 4-4M5 15v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4"/></svg>` : "Télécharger"}</button>
        </div>
         <button class="js-download-pack-desktop" type="button"
         ${onlyPackAction ? 'title="Télécharger le pack"' : ""}
         data-download="${escapeLibraryHtml(
            createLibraryDownloadUrl({
                downloadPage:
                    packData.downloadPage,
                packId:
                    packData.id
            })
        )}">${onlyPackAction ? `<span class="library-pack-download-label">Télécharger le pack</span><svg class="library-pack-download-icon" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3v12m-4-4 4 4 4-4M5 15v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4"/></svg>` : "Télécharger"}</button>

        <button class="pack-share-button pack-share-button-mobile js-share-library-pack" type="button" aria-label="Partager" title="Partager">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 3v12"></path>
            <path d="m8 7 4-4 4 4"></path>
            <path d="M5 10v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-9"></path>
          </svg>
        </button>
      </div>
      ${window.SonaraPackStats?.renderPackHero(packData) || ""}
      ${window.SonaraPackStats?.renderNav("desktop") || ""}
    </div>
    ${window.SonaraLicenseDuration?.localMode() && libraryHasDuration(packData.id) ? packCertificatePanel() : ""}
   <div class="track-row-separator"></div>
    <div class="track${libraryHasDuration(packData.id)?' library-license-list library-pack-track-list':''}">

    <div class="track-list-center">
      <div class="track-list">
      <span class="track-number">#</span>
      <span class="track-title">Titre</span>
      <span class="track-artist-placement">Artiste</span>
      <span class="track-duration-placement">Durée</span>
      ${onlyPackAction ? "" : `<span class="track-price-placement">Retéléchargement</span>`}
      </div>
    </div> 

    ${packTracks.map((track, index) => `
    
 

      <div class="track-row" data-pack-id="${escapeLibraryHtml(packData.id)}" data-track-id="${track.id}">

      <span class="track-number">#${index + 1}</span>

<div class="track-title-column">

    <div class="track-card">
      <img src="${getFilePath(track.coverPack)}"
      alt="${track.title} cover" 
     class="track-cover"
    >
 
       <div class="mobile-equalizer">
    <span></span>
    <span></span>
    <span></span>
  </div>
   <audio preload="none" class="track-audio" ${libraryAudioAttributes(track)}></audio> 
    </div>

      <p class="track-title">${track.title}</p>
      </div>
    
          <p class="track-artist">${track.artist}</p>

         

    <div class="track-duration">
    <span class="duration">${formatDuration(track.duration)}</span>
        </div>

        ${onlyPackAction ? "" : `<button class="track-price js-download-track"
        data-telechargement-url="${track.downloadZip}"
        data-download="${escapeLibraryHtml(
            createLibraryDownloadUrl({
                downloadPage:
                    track.downloadPage,
                packId:
                    packData.id,
                trackId:
                    track.id
            })
        )}"
        >Télécharger</button>`}
      </div> 

   

  <div class="track-row-mobile" data-pack-id="${escapeLibraryHtml(packData.id)}" data-track-id="${track.id}">

      <span class="track-number-mobile">#${index + 1}</span>


    <div class="track-card-mobile">
      
      <img src="${getFilePath(track.coverPack)}"
      alt="${track.title} cover" 
     class="track-cover-mobile"
    >
    
      <div class="mobile-equalizer">
    <span></span>
    <span></span>
    <span></span>
  </div>
    
    <audio preload="none" class="mobile-track-audio" ${libraryAudioAttributes(track)}></audio>

    </div>

  
  

      <div class="track-info">
          <p class="track-title-mobile">${track.title}</p>
          <p class="track-artist-mobile">${track.artist}</p>
      </div>
         


        ${onlyPackAction ? "" : `<button class="track-price-mobile js-download-track"
        data-telechargement-url="${track.downloadZip}"
        data-download="${escapeLibraryHtml(
            createLibraryDownloadUrl({
                downloadPage:
                    track.downloadPage,
                packId:
                    packData.id,
                trackId:
                    track.id
            })
        )}"
        >Télécharger</button>`}
      </div> 

     
  
    `).join('')}
    </div>
    </div>
</section>

<div class="bottom-spacer"></div>


<div class="mini-player-mobile">
  <img class="mini-player-cover" src="" alt="">

  <div class="mini-player-info">
    <h3 class="mini-player-title"></h3>
    <p class="mini-player-artist"></p>

    <div class="mini-player-progress">
      <div class="mini-player-progress-fill"></div>
    </div>
  </div>

  <button class="mini-player-btn">▶</button>

</div>

<div class="grand-player">
 <button class="grand-player-back">⌄</button>
 <div class="grand-player-shell">
    <img class="grand-player-cover sonara-pack-book-surface sonara-grand-player-book" src="" alt="">
<div class="position">
    <div class="player-progress-content">
     <div class="player-time-row">
        <span class="current-time">0:00</span>
        <span class="total-time"></span>
        </div>

        <div class="player-progress-bar">
            <div class="player-progress-fill"></div>
            <div class="player-progress-thumb"></div>
        </div>
    </div>

<div class="grand-player-controls">

  <button class="back">
    <svg class="grand-player-icon" viewBox="0 0 100 100">
      <rect x="24" y="25" width="8" height="50" rx="2"></rect>
      <polygon points="72,25 38,50 72,75"></polygon>
    </svg>
  </button>

  <button class="grand-player-play">
    <svg class="grand-player-icon grand-player-play-icon" viewBox="0 0 100 100">
      <polygon points="38,25 38,75 76,50"></polygon>
    </svg>
  </button>

  <button class="grand-player-next">
    <svg class="grand-player-icon" viewBox="0 0 100 100">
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
     
  `;

    const scrollZone = content.closest(".scroll-zone");
    if (scrollZone) scrollZone.scrollTop = 0;
    mountLibraryPackCertificates(String(packData.id), packData.title || packData.name, false, packData.artist);
    mountLibraryPackLicense(packData.id);
    applyLibraryRenewalActions(packData.id);

    const backPack = document.querySelector(".choice-back-button");

    backPack.addEventListener("click", () => {
        renderPack()
    });

    let currentAudioMobile = null;
    let currentRowMobile = null;


    const trackRowsMobile = [...content.querySelectorAll(".track-row-mobile, .track-row")];

    

    const miniPlayerCover = content.querySelector(".mini-player-cover");
    const miniPlayerMobile = content.querySelector(".mini-player-mobile");
    const miniPlayerTitle = content.querySelector(".mini-player-title");
    const miniPlayerArtist = content.querySelector(".mini-player-artist");
    const miniPlayerBtn = content.querySelector(".mini-player-btn");
    const miniPlayerProgressFill = content.querySelector(".mini-player-progress-fill");
    const grandPlayer = content.querySelector(".grand-player");
    const grandPlayerBack = content.querySelector(".grand-player-back");

    window.requestAnimationFrame(
        alignLibraryMiniPlayerToContent
    );


   

    function resetMobileTracks() {
        trackRowsMobile.forEach(row => {
            row.classList.remove("is-playing", "is-paused");
        });
    }

    function updateMiniPlayer(row, audio) {
        const coverSrc = row.querySelector(".track-cover-mobile, .track-cover")?.src || "";
        miniPlayerCover.src = coverSrc;
        const title = row.querySelector(".track-title-mobile, .track-title")?.textContent || "";
        const artist = row.querySelector(".track-artist-mobile, .track-artist")?.textContent || "";

        miniPlayerTitle.textContent = title;
        miniPlayerArtist.textContent = artist;
        miniPlayerBtn.textContent = "▶";
        miniPlayerProgressFill.style.width = "0%";

        miniPlayerMobile.classList.add("active");

        audio.ontimeupdate = () => {
            if (!audio.duration) return;

            const progress = (libraryElapsed(audio) / libraryDuration(audio)) * 100;
            miniPlayerProgressFill.style.width = `${progress}%`;
        };
    }

    function isLibraryAudioAtEnd(audio) {
        if (!audio) return false;
        if (audio.ended) return true;
        const duration = Number(audio.duration);
        if (!Number.isFinite(duration) || duration <= 0) return false;
        return Number(audio.currentTime) >= Math.max(0, duration - 0.08);
    }

    function getCurrentTrackIndex(rows) {
        if (!Array.isArray(rows) || !rows.length) return -1;
        const activeId = String(currentRowMobile?.dataset?.trackId || "");
        const byId = activeId
            ? rows.findIndex((candidate) => String(candidate?.dataset?.trackId || "") === activeId)
            : -1;
        if (byId >= 0) return byId;

        const byState = rows.findIndex((candidate) =>
            candidate.classList.contains("is-playing") || candidate.classList.contains("is-paused")
        );
        return byState >= 0 ? byState : 0;
    }

    function moveLibraryTrack(direction) {
        const rows = getCurrentTrackRows();
        if (!rows.length) return;

        if (rows.length === 1) {
            const onlyAudio = rows[0].querySelector(".mobile-track-audio, .track-audio");
            if (onlyAudio) onlyAudio.currentTime = 0;
            playMobileTrack(rows[0], { restartIfEnded: false });
            return;
        }

        const currentIndex = getCurrentTrackIndex(rows);
        const nextIndex = (currentIndex + direction + rows.length) % rows.length;
        playMobileTrack(rows[nextIndex], { restartIfEnded: true });
    }

    function toggleCurrentLibraryTrack() {
        if (!currentAudioMobile || !currentRowMobile) return;

        if (!currentAudioMobile.paused || libraryPlayPending.has(currentAudioMobile) || libraryAudioRepairs.has(currentAudioMobile)) {
            stopLibraryAudioIntent(currentAudioMobile);
            currentAudioMobile.pause();
            return;
        }

        if (isLibraryAudioAtEnd(currentAudioMobile)) {
            const rows = getCurrentTrackRows();
            if (rows.length > 1) {
                moveLibraryTrack(1);
                return;
            }
            currentAudioMobile.currentTime = 0;
        }

        startLibraryAudio(currentAudioMobile);
    }

    function playMobileTrack(row, { restartIfEnded = true, prepareOnly = false } = {}) {
        const audio = row?.querySelector(".mobile-track-audio, .track-audio");
        if (!audio) return;
        if (currentAudioMobile === audio && (libraryPlayPending.has(audio) || libraryAudioRepairs.has(audio) || (!audio.paused && !audio.ended))) return;

        if (currentAudioMobile && currentAudioMobile !== audio) {
            const oldAudio = currentAudioMobile;
            const oldRow = currentRowMobile;

            currentAudioMobile = audio;
            currentRowMobile = row;
            currentGrandAudio = audio;

            stopLibraryAudioIntent(oldAudio);
            oldAudio.pause();
            oldAudio.currentTime = 0;
            oldRow?.classList.remove("is-playing", "is-paused");
        }

        resetMobileTracks();

        currentAudioMobile = audio;
        currentRowMobile = row;
        currentGrandAudio = audio;

        if (restartIfEnded && isLibraryAudioAtEnd(audio)) {
            audio.currentTime = 0;
        }

        startGrandPlayerLiveProgress();

        row.classList.remove("is-playing", "is-paused");
        updateMiniPlayer(row, audio);
        updateGrandPlayerInfo(row, audio);
        syncGrandPlayButton();

        audio.onplaying = () => {
            if (currentAudioMobile !== audio) return;
            row.classList.add("is-playing");
            row.classList.remove("is-paused");
            miniPlayerBtn.textContent = "❚❚";
            syncGrandPlayButton();
        };

        audio.onpause = () => {
            if (currentAudioMobile !== audio) {
                row.classList.remove("is-playing", "is-paused");
                return;
            }

            row.classList.remove("is-playing");
            row.classList.add("is-paused");
            miniPlayerBtn.textContent = "▶";
            syncGrandPlayButton();
        };

        audio.onended = () => {
            if (currentAudioMobile !== audio) return;

            const rows = getCurrentTrackRows();
            if (rows.length > 1) {
                moveLibraryTrack(1);
                return;
            }

            row.classList.remove("is-playing");
            row.classList.add("is-paused");
            miniPlayerBtn.textContent = "▶";
            miniPlayerProgressFill.style.width = "100%";
            updateGrandPlayerProgress();
            syncGrandPlayButton();
        };

        audio.onerror = () => { void recoverLibraryAudioFailure(audio, audio.error); };
        document.querySelectorAll(".grand-player[data-sonara-current]").forEach(node => node.removeAttribute("data-sonara-current"));
        grandPlayer.setAttribute("data-sonara-current","");
        if (prepareOnly) {
            miniPlayerBtn.textContent = "▶";
            return;
        }
        audio.dataset.sonaraStopped = "0";
        startLibraryAudio(audio);
    }

trackRowsMobile.forEach(row => {
    libraryTrackPreparers.set(row, options => playMobileTrack(row, options));
    // Single pointer/click path: avoid touchend + synthetic click playing twice.
    row.style.touchAction = "manipulation";
    row.addEventListener("click", (event) => {
        if (event.target.closest("button, a")) return;
        playMobileTrack(row);
    });
});

    miniPlayerBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        toggleCurrentLibraryTrack();
    });

    miniPlayerMobile.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        e.stopPropagation();

    });

    miniPlayerMobile.addEventListener("click", (e) => {


        updateGrandPlayerInfo(currentRowMobile, currentAudioMobile);

        grandPlayer.classList.add("active");
    });

    grandPlayerBack.addEventListener("click", () => {
        grandPlayer.classList.remove("active");
    });




    const grandPlayerCurrentTime = content.querySelector(".current-time");
    const grandPlayerTotalTime = content.querySelector(".total-time");

    const grandPlayerTitle = content.querySelector(".grand-player-title");
    const grandPlayerArtist = content.querySelector(".grand-player-artist");
    const grandPlayerCover = content.querySelector(".grand-player-cover");
    const grandPlayerProgressBar = content.querySelector(".player-progress-bar");
    const grandPlayerProgressFill = content.querySelector(".player-progress-fill");
    const grandPlayerProgressThumb = content.querySelector(".player-progress-thumb");
    const grandControlPlay = content.querySelector(".grand-player-play");
    const grandControlBack = content.querySelector(".back");
    const grandControlNext = content.querySelector(".grand-player-next");


    function updateGrandPlayerInfo(row, audio) {
        const coverSrc = row.querySelector(".track-cover-mobile, .track-cover")?.src || "";
        const title = row.querySelector(".track-title-mobile, .track-title")?.textContent || "";
        const artist = row.querySelector(".track-artist-mobile, .track-artist")?.textContent || "";

        // Le grand player affiche désormais le pack sous forme de livre 3D,
        // avec la cover courante appliquée sur la couverture du livre.
        grandPlayerCover.src = coverSrc;
        // Le fond mobile utilise exactement la cover de la track active.
        // Le livre 3D reste independant et parfaitement net.
        grandPlayer.style.setProperty(
            "--sonara-player-cover-image",
            coverSrc ? `url(${JSON.stringify(coverSrc)})` : "none"
        );
        grandPlayerCover.dataset.sonaraBookCover = coverSrc;
        delete grandPlayerCover.dataset.sonaraBookReady;
        delete grandPlayerCover.dataset.sonaraBookPending;
        if (window.SonaraBookCover?.render) {
            window.SonaraBookCover.render(grandPlayerCover);
        }
        grandPlayerTitle.textContent = title;
        grandPlayerArtist.textContent = artist;

        currentGrandAudio = audio;

        updateGrandPlayerProgress();
    }

    let currentGrandAudio = null;
    let grandPlayerAnimationId = null;

    function startGrandPlayerLiveProgress() {
        if (grandPlayerAnimationId) return;


        function loop() {
            if (currentGrandAudio) {
                updateGrandPlayerProgress();
            }
            grandPlayerAnimationId = requestAnimationFrame(loop);
        }
        loop();
    }

    function updateGrandPlayerProgress() {
        if (!currentGrandAudio || !currentGrandAudio.duration) return;

        const progress =
            (libraryElapsed(currentGrandAudio) / libraryDuration(currentGrandAudio)) * 100;

        grandPlayerCurrentTime.textContent = formatDuration(libraryElapsed(currentGrandAudio));
        grandPlayerTotalTime.textContent = formatDuration(libraryDuration(currentGrandAudio));

        grandPlayerProgressFill.style.width = `${progress}%`;
        grandPlayerProgressThumb.style.left = `${progress}%`;
    }

    function openGrandPlayer() {
        if (!currentAudioMobile) return;

        currentGrandAudio = currentAudioMobile;

        currentGrandAudio = currentAudioMobile;
        updateGrandPlayerProgress();

        grandPlayer.classList.add("active");
    }



    let isDraggingProgress = false;

    function seekProgressPlayer(e) {
        if (!currentGrandAudio || !currentGrandAudio.duration) return;

        const rect = grandPlayerProgressBar.getBoundingClientRect();

        const clientX = e.touches
            ? e.touches[0].clientX
            : e.clientX;

        let percent = (clientX - rect.left) / rect.width;
        percent = Math.max(0, Math.min(1, percent));
        currentGrandAudio.currentTime = libraryListeningWindow(currentGrandAudio).start + percent * libraryDuration(currentGrandAudio);
        updateGrandPlayerProgress();
    }
    grandPlayerProgressBar.addEventListener("click", (e) => {
        seekProgressPlayer(e);
    });

    grandPlayerProgressBar.addEventListener("mousedown", (e) => {
        isDraggingProgress = true;
        seekProgressPlayer(e);
    });

    document.addEventListener("mousemove", (e) => {
        if (!isDraggingProgress) return;
        seekProgressPlayer(e);
    });

    document.addEventListener("mouseup", () => {
        isDraggingProgress = false;
    });

    grandPlayerProgressBar.addEventListener("touchstart", (e) => {
        isDraggingProgress = true;
        seekProgressPlayer(e);
    });

    document.addEventListener("touchmove", (e) => {
        if (!isDraggingProgress) return;
        seekProgressPlayer(e);
    });

    document.addEventListener("touchend", () => {
        isDraggingProgress = false;
    });


    function setGrandPlayIcon(isPlaying) {
        if (!grandControlPlay) return;

        grandControlPlay.innerHTML = isPlaying
            ? `<svg class="grand-player-icon" viewBox="0 0 100 100">
              <rect x="32" y="25" width="12" height="50" rx="2"></rect>
              <rect x="56" y="25" width="12" height="50" rx="2"></rect>
           </svg>`
            : `<svg class="grand-player-icon grand-player-play-icon" viewBox="0 0 100 100">
              <polygon points="38,25 38,75 76,50"></polygon>
           </svg>`;
    }

    function getCurrentTrackRows() {
    if (window.innerWidth >= 900) {
        return trackRowsMobile.filter(row => row.matches(".track-row"));
    }

    return trackRowsMobile.filter(row => row.matches(".track-row-mobile"));
}

    grandControlPlay.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        toggleCurrentLibraryTrack();
        syncGrandPlayButton();
    });

    grandControlNext.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        moveLibraryTrack(1);
        updateGrandPlayerProgress();
        syncGrandPlayButton();
    });

    grandControlBack.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        moveLibraryTrack(-1);
        updateGrandPlayerProgress();
        syncGrandPlayButton();
    });

    function syncGrandPlayButton() {
        if (!currentAudioMobile || !currentRowMobile) {
            setGrandPlayIcon(false);
            return;
        }

        const trackIsPlaying = currentRowMobile.classList.contains("is-playing");

        setGrandPlayIcon(trackIsPlaying);


    }

    document.querySelectorAll(".js-share-library-pack").forEach((sharePackButton) => {
        window.SonaraShareIcon?.apply(sharePackButton);
        sharePackButton.addEventListener("click", async (event) => {
            event.preventDefault();
            event.stopPropagation();
            await shareLibraryPack(packData, sharePackButton);
        });
    });

    const packDownloadBtns = document.querySelectorAll(".js-download-pack, .js-download-pack-desktop");

packDownloadBtns.forEach((btn) => {
    if(btn.classList.contains("library-renewal-action")) return;
    btn.addEventListener("click", (e) => {
        e.stopPropagation();

        const downloadPage = btn.dataset.download;

        if (!downloadPage) {
            console.log("Download pack introuvable", btn);
            return;
        }

        navigateToLibraryDownload(
            downloadPage
        );
    });
});


const trackDownloadBtns = document.querySelectorAll(".js-download-track");

trackDownloadBtns.forEach((btn) => {
    if(btn.classList.contains("library-renewal-action")) return;
    btn.addEventListener("click", (e) => {
        e.stopPropagation();

        const downloadPage = btn.dataset.download;

        if (!downloadPage) {
            console.log("Download track introuvable", btn);
            return;
        }

        navigateToLibraryDownload(
            downloadPage
        );
    });
});


}




async function renderTrack() {
    const viewSequence =
        beginLibraryView(renderTrack);

    let downloadedTracks = [];

    try {
        const account =
            await getLibraryAccountDownloads();

        if (
            !isCurrentLibraryView(
                viewSequence
            )
        ) {
            return;
        }

        downloadedTracks =
            getLibraryDownloadedTracks(
                account
            );
    } catch (error) {
        if (
            !isCurrentLibraryView(
                viewSequence
            )
        ) {
            return;
        }

        console.error(
            "Erreur tracks téléchargées :",
            error
        );

        renderLibraryOverviewError(
            error?.message ||
            "Impossible de charger les tracks téléchargées."
        );

        return;
    }


    const showTrackLicenses = downloadedTracks.some(track=>libraryHasDuration(track.packId,track.id));
    setLibraryAmbientCover(downloadedTracks[0] || null);

    content.innerHTML = `

 ${createLibraryBackButton()}

   <div class="track${showTrackLicenses?' library-license-list library-single-track-list':''}">
   ${showTrackLicenses?`<div class="track-list-center"><div class="track-list"><span class="track-number">#</span><span class="track-title">Titre</span><span class="track-artist-placement">Artiste</span><span class="track-duration-placement">Durée</span><span class="library-license-heading" data-i18n-whole-text>Licence</span><span class="track-price-placement" data-i18n-whole-text>Actions</span></div></div>`:''}
  

    ${downloadedTracks.map((track, index) => `
    
 

      <div class="track-row" data-pack-id="${escapeLibraryHtml(track.packId)}" data-track-id="${track.id}">

      <span class="track-number">#${index + 1}</span>

<div class="track-title-column">

    <div class="track-card">
      <img src="${getFilePath(track.coverPack)}"
      alt="${track.title} cover" 
     class="track-cover"
    >
 
       <div class="mobile-equalizer">
    <span></span>
    <span></span>
    <span></span>
  </div>
   <audio preload="none" class="track-audio" ${libraryAudioAttributes(track)}></audio> 
    </div>

      <p class="track-title">${track.title}</p>
      </div>
    
          <p class="track-artist">${track.artist}</p>

         

    <div class="track-duration">
    <span class="duration">${formatDuration(track.duration)}</span>
        </div>

        ${showTrackLicenses?libraryLicenseCell(track.packId,track.id):''}
        <button class="track-price js-download-track"
        data-telechargement-url="${track.downloadZip}"
        data-download="${escapeLibraryHtml(
            createLibraryDownloadUrl({
                downloadPage:
                    track.downloadPage,
                packId:
                    track.packId,
                trackId:
                    track.id
            })
        )}"
        >Télécharger</button>
      </div> 

   

  <div class="track-row-mobile" data-pack-id="${escapeLibraryHtml(track.packId)}" data-track-id="${track.id}">

      <span class="track-number-mobile">#${index + 1}</span>


    <div class="track-card-mobile">
      
      <img src="${getFilePath(track.coverPack)}"
      alt="${track.title} cover" 
     class="track-cover-mobile"
    >
    
      <div class="mobile-equalizer">
    <span></span>
    <span></span>
    <span></span>
  </div>
    
    <audio preload="none" class="mobile-track-audio" ${libraryAudioAttributes(track)}></audio>

    </div>

  
  

      <div class="track-info">
          <p class="track-title-mobile">${track.title}</p>
          <p class="track-artist-mobile">${track.artist}</p>
      </div>
         


        <button class="track-price-mobile js-download-track"
        data-telechargement-url="${track.downloadZip}"
        data-download="${escapeLibraryHtml(
            createLibraryDownloadUrl({
                downloadPage:
                    track.downloadPage,
                packId:
                    track.packId,
                trackId:
                    track.id
            })
        )}"
        >Télécharger</button>
        ${showTrackLicenses?libraryLicenseCell(track.packId,track.id):''}
      </div> 

     
  
    `).join('')}
    </div>
    </div>
</section>

<div class="bottom-spacer"></div>


<div class="mini-player-mobile">
  <img class="mini-player-cover" src="" alt="">

  <div class="mini-player-info">
    <h3 class="mini-player-title"></h3>
    <p class="mini-player-artist"></p>

    <div class="mini-player-progress">
      <div class="mini-player-progress-fill"></div>
    </div>
  </div>

  <button class="mini-player-btn">▶</button>

</div>

<div class="grand-player">
 <button class="grand-player-back">⌄</button>
 <div class="grand-player-shell">
    <img class="grand-player-cover sonara-pack-book-surface sonara-grand-player-book" src="" alt="">
<div class="position">
    <div class="player-progress-content">
     <div class="player-time-row">
        <span class="current-time">0:00</span>
        <span class="total-time"></span>
        </div>

        <div class="player-progress-bar">
            <div class="player-progress-fill"></div>
            <div class="player-progress-thumb"></div>
        </div>
    </div>

<div class="grand-player-controls">

  <button class="back">
    <svg class="grand-player-icon" viewBox="0 0 100 100">
      <rect x="24" y="25" width="8" height="50" rx="2"></rect>
      <polygon points="72,25 38,50 72,75"></polygon>
    </svg>
  </button>

  <button class="grand-player-play">
    <svg class="grand-player-icon grand-player-play-icon" viewBox="0 0 100 100">
      <polygon points="38,25 38,75 76,50"></polygon>
    </svg>
  </button>

  <button class="grand-player-next">
    <svg class="grand-player-icon" viewBox="0 0 100 100">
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
  `;
   

    applyLibraryRenewalActions();
    content.querySelector(".track")?.insertAdjacentHTML("afterend",libraryUnavailableHistory(true));
    const choiceBackBtn = document.querySelector(".choice-back-button");

    choiceBackBtn.addEventListener("click", () => {
        renderChoiceTelechargement()
    });

 let currentAudioMobile = null;
    let currentRowMobile = null;
 let currentGrandAudio = null;

    const trackRowsMobile = [...content.querySelectorAll(".track-row-mobile, .track-row")];

    

    const miniPlayerCover = content.querySelector(".mini-player-cover");
    const miniPlayerMobile = content.querySelector(".mini-player-mobile");
    const miniPlayerTitle = content.querySelector(".mini-player-title");
    const miniPlayerArtist = content.querySelector(".mini-player-artist");
    const miniPlayerBtn = content.querySelector(".mini-player-btn");
    const miniPlayerProgressFill = content.querySelector(".mini-player-progress-fill");
    const grandPlayer = content.querySelector(".grand-player");
    const grandPlayerBack = content.querySelector(".grand-player-back");

    window.requestAnimationFrame(
        alignLibraryMiniPlayerToContent
    );


   

    function resetMobileTracks() {
        trackRowsMobile.forEach(row => {
            row.classList.remove("is-playing", "is-paused");
        });
    }

    function updateMiniPlayer(row, audio) {
        const coverSrc = row.querySelector(".track-cover-mobile, .track-cover")?.src || "";
        miniPlayerCover.src = coverSrc;
        const title = row.querySelector(".track-title-mobile, .track-title")?.textContent || "";
        const artist = row.querySelector(".track-artist-mobile, .track-artist")?.textContent || "";

        miniPlayerTitle.textContent = title;
        miniPlayerArtist.textContent = artist;
        miniPlayerBtn.textContent = "▶";
        miniPlayerProgressFill.style.width = "0%";

        miniPlayerMobile.classList.add("active");

        audio.ontimeupdate = () => {
            if (!audio.duration) return;

            const progress = (libraryElapsed(audio) / libraryDuration(audio)) * 100;
            miniPlayerProgressFill.style.width = `${progress}%`;
        };
    }

    function isLibraryAudioAtEnd(audio) {
        if (!audio) return false;
        if (audio.ended) return true;
        const duration = Number(audio.duration);
        if (!Number.isFinite(duration) || duration <= 0) return false;
        return Number(audio.currentTime) >= Math.max(0, duration - 0.08);
    }

    function getCurrentTrackIndex(rows) {
        if (!Array.isArray(rows) || !rows.length) return -1;
        const activeId = String(currentRowMobile?.dataset?.trackId || "");
        const byId = activeId
            ? rows.findIndex((candidate) => String(candidate?.dataset?.trackId || "") === activeId)
            : -1;
        if (byId >= 0) return byId;

        const byState = rows.findIndex((candidate) =>
            candidate.classList.contains("is-playing") || candidate.classList.contains("is-paused")
        );
        return byState >= 0 ? byState : 0;
    }

    function moveLibraryTrack(direction) {
        const rows = getCurrentTrackRows();
        if (!rows.length) return;

        if (rows.length === 1) {
            const onlyAudio = rows[0].querySelector(".mobile-track-audio, .track-audio");
            if (onlyAudio) onlyAudio.currentTime = 0;
            playMobileTrack(rows[0], { restartIfEnded: false });
            return;
        }

        const currentIndex = getCurrentTrackIndex(rows);
        const nextIndex = (currentIndex + direction + rows.length) % rows.length;
        playMobileTrack(rows[nextIndex], { restartIfEnded: true });
    }

    function toggleCurrentLibraryTrack() {
        if (!currentAudioMobile || !currentRowMobile) return;

        if (!currentAudioMobile.paused || libraryPlayPending.has(currentAudioMobile) || libraryAudioRepairs.has(currentAudioMobile)) {
            stopLibraryAudioIntent(currentAudioMobile);
            currentAudioMobile.pause();
            return;
        }

        if (isLibraryAudioAtEnd(currentAudioMobile)) {
            const rows = getCurrentTrackRows();
            if (rows.length > 1) {
                moveLibraryTrack(1);
                return;
            }
            currentAudioMobile.currentTime = 0;
        }

        startLibraryAudio(currentAudioMobile);
    }

    function playMobileTrack(row, { restartIfEnded = true, prepareOnly = false } = {}) {
        const audio = row?.querySelector(".mobile-track-audio, .track-audio");
        if (!audio) return;
        if (currentAudioMobile === audio && (libraryPlayPending.has(audio) || libraryAudioRepairs.has(audio) || (!audio.paused && !audio.ended))) return;

        if (currentAudioMobile && currentAudioMobile !== audio) {
            const oldAudio = currentAudioMobile;
            const oldRow = currentRowMobile;

            currentAudioMobile = audio;
            currentRowMobile = row;
            currentGrandAudio = audio;

            stopLibraryAudioIntent(oldAudio);
            oldAudio.pause();
            oldAudio.currentTime = 0;
            oldRow?.classList.remove("is-playing", "is-paused");
        }

        resetMobileTracks();

        currentAudioMobile = audio;
        currentRowMobile = row;
        currentGrandAudio = audio;

        if (restartIfEnded && isLibraryAudioAtEnd(audio)) {
            audio.currentTime = 0;
        }

        startGrandPlayerLiveProgress();

        row.classList.remove("is-playing", "is-paused");
        updateMiniPlayer(row, audio);
        updateGrandPlayerInfo(row, audio);
        syncGrandPlayButton();

        audio.onplaying = () => {
            if (currentAudioMobile !== audio) return;
            row.classList.add("is-playing");
            row.classList.remove("is-paused");
            miniPlayerBtn.textContent = "❚❚";
            syncGrandPlayButton();
        };

        audio.onpause = () => {
            if (currentAudioMobile !== audio) {
                row.classList.remove("is-playing", "is-paused");
                return;
            }

            row.classList.remove("is-playing");
            row.classList.add("is-paused");
            miniPlayerBtn.textContent = "▶";
            syncGrandPlayButton();
        };

        audio.onended = () => {
            if (currentAudioMobile !== audio) return;

            const rows = getCurrentTrackRows();
            if (rows.length > 1) {
                moveLibraryTrack(1);
                return;
            }

            row.classList.remove("is-playing");
            row.classList.add("is-paused");
            miniPlayerBtn.textContent = "▶";
            miniPlayerProgressFill.style.width = "100%";
            updateGrandPlayerProgress();
            syncGrandPlayButton();
        };

        audio.onerror = () => { void recoverLibraryAudioFailure(audio, audio.error); };
        document.querySelectorAll(".grand-player[data-sonara-current]").forEach(node => node.removeAttribute("data-sonara-current"));
        grandPlayer.setAttribute("data-sonara-current","");
        if (prepareOnly) {
            miniPlayerBtn.textContent = "▶";
            return;
        }
        audio.dataset.sonaraStopped = "0";
        startLibraryAudio(audio);
    }

trackRowsMobile.forEach(row => {
    libraryTrackPreparers.set(row, options => playMobileTrack(row, options));
    // Single pointer/click path: avoid touchend + synthetic click playing twice.
    row.style.touchAction = "manipulation";
    row.addEventListener("click", (event) => {
        if (event.target.closest("button, a")) return;
        playMobileTrack(row);
    });
});

    miniPlayerBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        toggleCurrentLibraryTrack();
    });

    miniPlayerMobile.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        e.stopPropagation();

    });

    miniPlayerMobile.addEventListener("click", (e) => {


        updateGrandPlayerInfo(currentRowMobile, currentAudioMobile);

        grandPlayer.classList.add("active");
    });

    grandPlayerBack.addEventListener("click", () => {
        grandPlayer.classList.remove("active");
    });




    const grandPlayerCurrentTime = content.querySelector(".current-time");
    const grandPlayerTotalTime = content.querySelector(".total-time");

    const grandPlayerTitle = content.querySelector(".grand-player-title");
    const grandPlayerArtist = content.querySelector(".grand-player-artist");
    const grandPlayerCover = content.querySelector(".grand-player-cover");
    const grandPlayerProgressBar = content.querySelector(".player-progress-bar");
    const grandPlayerProgressFill = content.querySelector(".player-progress-fill");
    const grandPlayerProgressThumb = content.querySelector(".player-progress-thumb");
    const grandControlPlay = content.querySelector(".grand-player-play");
    const grandControlBack = content.querySelector(".back");
    const grandControlNext = content.querySelector(".grand-player-next");


    function updateGrandPlayerInfo(row, audio) {
        const coverSrc = row.querySelector(".track-cover-mobile, .track-cover")?.src || "";
        const title = row.querySelector(".track-title-mobile, .track-title")?.textContent || "";
        const artist = row.querySelector(".track-artist-mobile, .track-artist")?.textContent || "";

        // Le grand player affiche désormais le pack sous forme de livre 3D,
        // avec la cover courante appliquée sur la couverture du livre.
        grandPlayerCover.src = coverSrc;
        // Le fond mobile utilise exactement la cover de la track active.
        // Le livre 3D reste independant et parfaitement net.
        grandPlayer.style.setProperty(
            "--sonara-player-cover-image",
            coverSrc ? `url(${JSON.stringify(coverSrc)})` : "none"
        );
        grandPlayerCover.dataset.sonaraBookCover = coverSrc;
        delete grandPlayerCover.dataset.sonaraBookReady;
        delete grandPlayerCover.dataset.sonaraBookPending;
        if (window.SonaraBookCover?.render) {
            window.SonaraBookCover.render(grandPlayerCover);
        }
        grandPlayerTitle.textContent = title;
        grandPlayerArtist.textContent = artist;

        currentGrandAudio = audio;

        updateGrandPlayerProgress();
    }

    let grandPlayerAnimationId = null;

    function startGrandPlayerLiveProgress() {
        if (grandPlayerAnimationId) return;


        function loop() {
            if (currentGrandAudio) {
                updateGrandPlayerProgress();
            }
            grandPlayerAnimationId = requestAnimationFrame(loop);
        }
        loop();
    }

    function updateGrandPlayerProgress() {
        if (!currentGrandAudio || !currentGrandAudio.duration) return;

        const progress =
            (libraryElapsed(currentGrandAudio) / libraryDuration(currentGrandAudio)) * 100;

        grandPlayerCurrentTime.textContent = formatDuration(libraryElapsed(currentGrandAudio));
        grandPlayerTotalTime.textContent = formatDuration(libraryDuration(currentGrandAudio));

        grandPlayerProgressFill.style.width = `${progress}%`;
        grandPlayerProgressThumb.style.left = `${progress}%`;
    }

    function openGrandPlayer() {
        if (!currentAudioMobile) return;

        currentGrandAudio = currentAudioMobile;

        currentGrandAudio = currentAudioMobile;
        updateGrandPlayerProgress();

        grandPlayer.classList.add("active");
    }



    let isDraggingProgress = false;

    function seekProgressPlayer(e) {
        if (!currentGrandAudio || !currentGrandAudio.duration) return;

        const rect = grandPlayerProgressBar.getBoundingClientRect();

        const clientX = e.touches
            ? e.touches[0].clientX
            : e.clientX;

        let percent = (clientX - rect.left) / rect.width;
        percent = Math.max(0, Math.min(1, percent));
        currentGrandAudio.currentTime = libraryListeningWindow(currentGrandAudio).start + percent * libraryDuration(currentGrandAudio);
        updateGrandPlayerProgress();
    }
    grandPlayerProgressBar.addEventListener("click", (e) => {
        seekProgressPlayer(e);
    });

    grandPlayerProgressBar.addEventListener("mousedown", (e) => {
        isDraggingProgress = true;
        seekProgressPlayer(e);
    });

    document.addEventListener("mousemove", (e) => {
        if (!isDraggingProgress) return;
        seekProgressPlayer(e);
    });

    document.addEventListener("mouseup", () => {
        isDraggingProgress = false;
    });

    grandPlayerProgressBar.addEventListener("touchstart", (e) => {
        isDraggingProgress = true;
        seekProgressPlayer(e);
    });

    document.addEventListener("touchmove", (e) => {
        if (!isDraggingProgress) return;
        seekProgressPlayer(e);
    });

    document.addEventListener("touchend", () => {
        isDraggingProgress = false;
    });


    function setGrandPlayIcon(isPlaying) {
        if (!grandControlPlay) return;

        grandControlPlay.innerHTML = isPlaying
            ? `<svg class="grand-player-icon" viewBox="0 0 100 100">
              <rect x="32" y="25" width="12" height="50" rx="2"></rect>
              <rect x="56" y="25" width="12" height="50" rx="2"></rect>
           </svg>`
            : `<svg class="grand-player-icon grand-player-play-icon" viewBox="0 0 100 100">
              <polygon points="38,25 38,75 76,50"></polygon>
           </svg>`;
    }

    function getCurrentTrackRows() {
    if (window.innerWidth >= 900) {
        return trackRowsMobile.filter(row => row.matches(".track-row"));
    }

    return trackRowsMobile.filter(row => row.matches(".track-row-mobile"));
}

    grandControlPlay.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        toggleCurrentLibraryTrack();
        syncGrandPlayButton();
    });

    grandControlNext.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        moveLibraryTrack(1);
        updateGrandPlayerProgress();
        syncGrandPlayButton();
    });

    grandControlBack.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        moveLibraryTrack(-1);
        updateGrandPlayerProgress();
        syncGrandPlayButton();
    });

    function syncGrandPlayButton() {
        if (!currentAudioMobile || !currentRowMobile) {
            setGrandPlayIcon(false);
            return;
        }

        const trackIsPlaying = currentRowMobile.classList.contains("is-playing");

        setGrandPlayIcon(trackIsPlaying);


    }

    const packDownloadBtns = document.querySelectorAll(".js-download-pack, .js-download-pack-desktop");

packDownloadBtns.forEach((btn) => {
    if(btn.classList.contains("library-renewal-action")) return;
    btn.addEventListener("click", (e) => {
        e.stopPropagation();

        const downloadPage = btn.dataset.download;

        if (!downloadPage) {
            console.log("Download pack introuvable", btn);
            return;
        }

        navigateToLibraryDownload(
            downloadPage
        );
    });
});


const trackDownloadBtns = document.querySelectorAll(".js-download-track");

trackDownloadBtns.forEach((btn) => {
    if(btn.classList.contains("library-renewal-action")) return;
    btn.addEventListener("click", (e) => {
        e.stopPropagation();

        const downloadPage = btn.dataset.download;

        if (!downloadPage) {
            console.log("Download track introuvable", btn);
            return;
        }

        navigateToLibraryDownload(
            downloadPage
        );
    });
});

};



function initializeLibraryNavigation() {
  if (window.lucide) {
    lucide.createIcons();
  }

  let profile = null;

  try {
    profile = JSON.parse(
      localStorage.getItem(
        "sonaraProfile"
      ) || "null"
    );
  } catch (error) {
    console.warn(
      "Profil Library invalide :",
      error
    );
  }

  const libraryNavigationButtons =
    document.querySelectorAll(
      "[data-library-nav]"
    );

  const libraryCreateButtons =
    document.querySelectorAll(
      '[data-library-nav="create"]'
    );

  if (profile?.role !== "both") {
    libraryCreateButtons.forEach(
      (button) => {
        button.style.display = "none";
      }
    );
  }

  function setActiveLibraryNavigation(
    navigationName
  ) {
    libraryNavigationButtons.forEach(
      (button) => {
        button.classList.toggle(
          "active",
          button.dataset.libraryNav ===
            navigationName
        );
      }
    );
  }

  document
    .querySelectorAll(
      '[data-library-nav="home"]'
    )
    .forEach((button) => {
      button.addEventListener(
        "click",
        () => {
          setActiveLibraryNavigation(
            "home"
          );

          window.location.assign(
            new URL(
              "/home.html",
              window.location.origin
            ).href
          );
        }
      );
    });

  libraryCreateButtons.forEach(
    (button) => {
      button.addEventListener(
        "click",
        () => {
          setActiveLibraryNavigation(
            "create"
          );

          window.location.assign(
            new URL(
              "/app/pages/creator/dashboard.html",
              window.location.origin
            ).href
          );
        }
      );
    }
  );

  document
    .querySelectorAll(
      '[data-library-nav="library"]'
    )
    .forEach((button) => {
      button.addEventListener(
        "click",
        () => {
          setActiveLibraryNavigation(
            "library"
          );

          renderLibrary();
        }
      );
    });

  setActiveLibraryNavigation(
    "library"
  );

  if (window.lucide) {
    lucide.createIcons();
  }
}

window.sonaraMountLibraryContinuity?.({
  current: () => libraryCurrentAudioElement,
  eligible: canKeepLibraryTrackInBackground,
  async refresh() {
    const view = libraryRefreshView || renderLibrary;
    const sequence = libraryViewSequence;
    const latest = await fetchLibraryJson(`${API_URL}/api/packs?sonaraLibrary=1`, {headers:{Accept:"application/json"}});
    if (sequence !== libraryViewSequence) return;
    if (!Array.isArray(latest)) throw new Error("Catalogue indisponible");
    packs = latest;
    await view();
  },
  pause(audio) { stopLibraryAudioIntent(audio); audio.pause(); },
});
