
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
            "/app/pages/user/library/download.html",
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

async function copyLibraryPackLink(pack = {}) {
    const url = libraryPublicPackUrl(pack.id);

    try {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
            await navigator.clipboard.writeText(url);
        } else if (!copyLibraryTextFallback(url)) {
            throw new Error("Copie indisponible");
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

    const copied = await copyLibraryPackLink(pack);
    if (copied && button) {
        const originalLabel = button.getAttribute("aria-label") || libraryTranslate("Partager");
        const originalTitle = button.getAttribute("title") || originalLabel;
        const copiedLabel = libraryTranslate("Lien du pack copié.");

        button.classList.add("is-copied");
        button.setAttribute("aria-label", copiedLabel);
        button.setAttribute("title", copiedLabel);

        window.setTimeout(() => {
            if (!button.isConnected) return;
            button.classList.remove("is-copied");
            button.setAttribute("aria-label", originalLabel);
            button.setAttribute("title", originalTitle);
        }, 1800);
    }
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
            class="library-preview-pack"
            type="button"
            data-pack-id="${packId}"
            aria-label="Ouvrir le pack ${title}"
        >
            <span class="library-preview-pack-cover">
                ${
                    cover
                        ? `
                            <img
                                src="${cover}"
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

    await loadLibrary();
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
            downloadedPacks.slice(0, 8);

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
  </div>
`).join("")}
       
    </div>
  </section>
  </section>
  `;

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

    setLibraryAmbientCover(packData);

    content.innerHTML = `
  
   ${createLibraryBackButton()}

  <section class="download-pack-accueil"> 

   

    <section class="download-pack-page">

        <div class="pack-hero">
    <div class="left-side">

    <div class="card sonara-pack-book-card sonara-pack-book-hero-card">
      <img 
      src="${getFilePath(packData.coverPack)}"
      data-sonara-book-cover="${getFilePath(packData.coverPack)}"
      class="cover sonara-pack-book-surface">
      <alt="${packData.title} cover image"
      >
     
          <button class="playerBtnMob play"></button>
            <audio src="${getFilePath(packData.audio)}">
            </audio>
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
        )}">Télécharger</button>
        </div>
         <button class="js-download-pack-desktop"
         data-download="${escapeLibraryHtml(
            createLibraryDownloadUrl({
                downloadPage:
                    packData.downloadPage,
                packId:
                    packData.id
            })
        )}">Télécharger</button>

        <button class="pack-share-button pack-share-button-mobile js-share-library-pack" type="button" aria-label="Partager" title="Partager">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 3v12"></path>
            <path d="m8 7 4-4 4 4"></path>
            <path d="M5 10v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-9"></path>
          </svg>
        </button>
      </div>
    </div>
   <div class="track-row-separator"></div>
    <div class="track">

    <div class="track-list-center">
      <div class="track-list">
      <span class="track-number">#</span>
      <span class="track-title">Titre</span>
      <span class="track-artist-placement">Artiste</span>
      <span class="track-duration-placement">Durée</span>
      <span class="track-price-placement">Retéléchargement</span>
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

        <button class="track-price js-download-track"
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
        >Télécharger</button>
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
         


        <button class="track-price-mobile js-download-track"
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
        >Télécharger</button>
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

    function playMobileTrack(row, {prepareOnly = false} = {}) {
        const audio = row.querySelector(".mobile-track-audio, .track-audio");
        if (!audio) return;
        if (currentAudioMobile === audio && (libraryPlayPending.has(audio) || libraryAudioRepairs.has(audio) || (!audio.paused && !audio.ended))) return;

        // Si une autre track était active avant
        if (currentAudioMobile && currentAudioMobile !== audio) {
            const oldAudio = currentAudioMobile;
            const oldRow = currentRowMobile;

            // On change d'abord la source actuelle
            currentAudioMobile = audio;
            currentRowMobile = row;
            currentGrandAudio = audio;

            // Puis on stop l'ancienne
            stopLibraryAudioIntent(oldAudio);
            oldAudio.pause();
            oldAudio.currentTime = 0;

            // Puis on la rend inactive visuellement
            oldRow?.classList.remove("is-playing", "is-paused");
        }

        // Nettoyage général : aucune ancienne track ne reste active
        resetMobileTracks();

        // Nouvelle track active
        currentAudioMobile = audio;
        currentRowMobile = row;
        currentGrandAudio = audio;

        startGrandPlayerLiveProgress();

        row.classList.remove("is-playing", "is-paused");
        syncGrandPlayButton();

        updateMiniPlayer(row, audio);

        audio.onplaying = () => {
            if (currentAudioMobile !== audio) return;
            row.classList.add("is-playing");
            row.classList.remove("is-paused");
            miniPlayerBtn.textContent = "❚❚";

            syncGrandPlayButton()
        };

        audio.onpause = () => {
            if (currentAudioMobile !== audio) {
                row.classList.remove("is-playing", "is-paused");
                return;
            }

            row.classList.remove("is-playing");
            row.classList.add("is-paused");
            miniPlayerBtn.textContent = "▶";

            syncGrandPlayButton()
        };

        audio.onended = () => {
            if (currentAudioMobile !== audio) return;
            const index = trackRowsMobile.indexOf(row);
            const nextRow = trackRowsMobile[index + 1];

            if (nextRow) {
                row.classList.remove("is-playing", "is-paused");
                playMobileTrack(nextRow);
            } else {
                row.classList.remove("is-playing");
                row.classList.add("is-paused");
                miniPlayerBtn.textContent = "▶";
                miniPlayerProgressFill.style.width = "100%";
            }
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



        if (!currentAudioMobile || !currentRowMobile) return;

        if (currentAudioMobile.paused && !libraryPlayPending.has(currentAudioMobile) && !libraryAudioRepairs.has(currentAudioMobile)) {
            startLibraryAudio(currentAudioMobile);


        } else {
            stopLibraryAudioIntent(currentAudioMobile);
            currentAudioMobile.pause();

            currentRowMobile.classList.remove("is-playing");
            currentRowMobile.classList.add("is-paused");

            miniPlayerBtn.textContent = "▶";
        }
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

        grandPlayerCover.src = coverSrc;
        // Le fond mobile utilise exactement la cover de la track active.
        // Le livre 3D reste independant et parfaitement net.
        grandPlayer.style.setProperty(
            "--sonara-player-cover-image",
            coverSrc ? `url(${JSON.stringify(coverSrc)})` : "none"
        );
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

        if (!currentAudioMobile || !currentRowMobile) return;

        if (currentAudioMobile.paused && !libraryPlayPending.has(currentAudioMobile) && !libraryAudioRepairs.has(currentAudioMobile)) {
            startLibraryAudio(currentAudioMobile);
        } else {
            stopLibraryAudioIntent(currentAudioMobile);
            currentAudioMobile.pause();
        }

        syncGrandPlayButton();

    });

grandControlNext.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();

    const rows = getCurrentTrackRows();

    if (rows.length === 1) {
        currentAudioMobile.currentTime =0;
        startLibraryAudio(currentAudioMobile);

        syncGrandPlayButton();
        updateGrandPlayerProgress();
        return;
    }

    const activeRow =
        rows.find(row => row.classList.contains("is-playing")) ||
        rows.find(row => row.classList.contains("is-paused"));

    if (!activeRow) return;

    const currentIndex = rows.indexOf(activeRow);

    const nextRow = rows[currentIndex + 1] || rows[0];

    nextRow.click();

    const audio = nextRow.querySelector(".mobile-track-audio, .track-audio");

    updateGrandPlayerInfo(nextRow, audio);
    updateGrandPlayerProgress();
    syncGrandPlayButton();
});

    grandControlBack.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();

    const rows = getCurrentTrackRows();    
    
    if (rows.length === 1) {
        currentAudioMobile.currentTime =0;
        startLibraryAudio(currentAudioMobile);

        syncGrandPlayButton();
        updateGrandPlayerProgress();
        return;
    }




    const activeRow =
        rows.find(row => row.classList.contains("is-playing")) ||
        rows.find(row => row.classList.contains("is-paused"));

    if (!activeRow) return;

    const currentIndex = rows.indexOf(activeRow);

    const previousRow =
        rows[currentIndex - 1] || rows[rows.length - 1];

    previousRow.click();

    const audio = previousRow.querySelector(".mobile-track-audio, .track-audio");

    updateGrandPlayerInfo(previousRow, audio);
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


    setLibraryAmbientCover(downloadedTracks[0] || null);

    content.innerHTML = `

 ${createLibraryBackButton()}

   <div class="track">

  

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

    function playMobileTrack(row, {prepareOnly = false} = {}) {
        const audio = row.querySelector(".mobile-track-audio, .track-audio");
        if (!audio) return;
        if (currentAudioMobile === audio && (libraryPlayPending.has(audio) || libraryAudioRepairs.has(audio) || (!audio.paused && !audio.ended))) return;

        // Si une autre track était active avant
        if (currentAudioMobile && currentAudioMobile !== audio) {
            const oldAudio = currentAudioMobile;
            const oldRow = currentRowMobile;

            // On change d'abord la source actuelle
            currentAudioMobile = audio;
            currentRowMobile = row;
            currentGrandAudio = audio;

            // Puis on stop l'ancienne
            stopLibraryAudioIntent(oldAudio);
            oldAudio.pause();
            oldAudio.currentTime = 0;

            // Puis on la rend inactive visuellement
            oldRow?.classList.remove("is-playing", "is-paused");
        }

        // Nettoyage général : aucune ancienne track ne reste active
        resetMobileTracks();

        // Nouvelle track active
        currentAudioMobile = audio;
        currentRowMobile = row;
        currentGrandAudio = audio;

        startGrandPlayerLiveProgress();

        row.classList.remove("is-playing", "is-paused");
        syncGrandPlayButton();

        updateMiniPlayer(row, audio);

        audio.onplaying = () => {
            if (currentAudioMobile !== audio) return;
            row.classList.add("is-playing");
            row.classList.remove("is-paused");
            miniPlayerBtn.textContent = "❚❚";

            syncGrandPlayButton()
        };

        audio.onpause = () => {
            if (currentAudioMobile !== audio) {
                row.classList.remove("is-playing", "is-paused");
                return;
            }

            row.classList.remove("is-playing");
            row.classList.add("is-paused");
            miniPlayerBtn.textContent = "▶";

            syncGrandPlayButton()
        };

        audio.onended = () => {
            if (currentAudioMobile !== audio) return;
            const index = trackRowsMobile.indexOf(row);
            const nextRow = trackRowsMobile[index + 1];

            if (nextRow) {
                row.classList.remove("is-playing", "is-paused");
                playMobileTrack(nextRow);
            } else {
                row.classList.remove("is-playing");
                row.classList.add("is-paused");
                miniPlayerBtn.textContent = "▶";
                miniPlayerProgressFill.style.width = "100%";
            }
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



        if (!currentAudioMobile || !currentRowMobile) return;

        if (currentAudioMobile.paused && !libraryPlayPending.has(currentAudioMobile) && !libraryAudioRepairs.has(currentAudioMobile)) {
            startLibraryAudio(currentAudioMobile);


        } else {
            stopLibraryAudioIntent(currentAudioMobile);
            currentAudioMobile.pause();

            currentRowMobile.classList.remove("is-playing");
            currentRowMobile.classList.add("is-paused");

            miniPlayerBtn.textContent = "▶";
        }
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

        grandPlayerCover.src = coverSrc;
        // Le fond mobile utilise exactement la cover de la track active.
        // Le livre 3D reste independant et parfaitement net.
        grandPlayer.style.setProperty(
            "--sonara-player-cover-image",
            coverSrc ? `url(${JSON.stringify(coverSrc)})` : "none"
        );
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

        if (!currentAudioMobile || !currentRowMobile) return;

        if (currentAudioMobile.paused && !libraryPlayPending.has(currentAudioMobile) && !libraryAudioRepairs.has(currentAudioMobile)) {
            startLibraryAudio(currentAudioMobile);
        } else {
            stopLibraryAudioIntent(currentAudioMobile);
            currentAudioMobile.pause();
        }

        syncGrandPlayButton();

    });

grandControlNext.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();

    const rows = getCurrentTrackRows();

    const activeRow =
        rows.find(row => row.classList.contains("is-playing")) ||
        rows.find(row => row.classList.contains("is-paused"));

    if (!activeRow) return;

    const currentIndex = rows.indexOf(activeRow);

    const nextRow = rows[currentIndex + 1] || rows[0];

    nextRow.click();

    const audio = nextRow.querySelector(".mobile-track-audio, .track-audio");

    updateGrandPlayerInfo(nextRow, audio);
    updateGrandPlayerProgress();
    syncGrandPlayButton();
});

    grandControlBack.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();

    const rows = getCurrentTrackRows();

    const activeRow =
        rows.find(row => row.classList.contains("is-playing")) ||
        rows.find(row => row.classList.contains("is-paused"));

    if (!activeRow) return;

    const currentIndex = rows.indexOf(activeRow);

    const previousRow =
        rows[currentIndex - 1] || rows[rows.length - 1];

    previousRow.click();

    const audio = previousRow.querySelector(".mobile-track-audio, .track-audio");

    updateGrandPlayerInfo(previousRow, audio);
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
