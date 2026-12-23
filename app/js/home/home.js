

let packs = [];
let homeSections = [];
let autoPlaylistPayload = null;
let homeQuickPreview = null;
window.addEventListener("pagehide", stopHomeQuickPreview);
document.addEventListener("visibilitychange", () => { if (document.hidden) stopHomeQuickPreview(); });


const homeCommercialState = window.SonaraCommercial;
if (homeCommercialState?.getState?.().environment === "local") {
  Promise.resolve(homeCommercialState.ready())
    .then(state => {
      const confirmedLocalV1 = state?.confirmedByApi === true &&
        state.environment === "local" && state.mode === "COMMERCIAL";
      document.body.classList.toggle("home-local-v1", confirmedLocalV1);
    })
    .catch(() => {});
}

const HOME_RAIL_ITEM_LIMIT = 12;
const HOME_RECENT_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
const HOME_RECENT_LIMIT = 12;

function getHomeContentTimestamp(pack = {}) {
  const packValue =
    pack?.updatedAt ||
    pack?.publishedAt ||
    pack?.moderatedAt ||
    pack?.createdAt ||
    "";
  const packTimestamp = Date.parse(packValue);
  const timestamps = [Number.isFinite(packTimestamp) ? packTimestamp : 0];

  for (const track of Array.isArray(pack?.tracks) ? pack.tracks : []) {
    const trackValue =
      track?.updatedAt ||
      track?.publishedAt ||
      track?.createdAt ||
      track?.addedAt ||
      "";
    const trackTimestamp = Date.parse(trackValue);
    if (Number.isFinite(trackTimestamp)) timestamps.push(trackTimestamp);
  }

  return Math.max(...timestamps);
}

function getHomeNoveltyBaseline() {
  const profile = getStoredHomeProfile();
  const accountId = String(profile?.accountId || profile?.id || "").trim();
  if (!accountId) return 0;

  const environmentKey = String(window.location.origin || window.location.hostname || "sonara");
  const storageKey = `sonaraNoveltyBaseline:${environmentKey}:${accountId}`;
  let value = "";

  try { value = sessionStorage.getItem(storageKey) || ""; } catch {}
  if (!value) {
    value = String(
      profile?.lastSessionActivityAt ||
      profile?.lastSeenAt ||
      profile?.lastSessionAt ||
      profile?.createdAt ||
      ""
    );
  }

  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function createHomeRecentSection(distributedPacks = []) {
  const baseline = getHomeNoveltyBaseline();
  const recentCutoff = Date.now() - HOME_RECENT_WINDOW_MS;
  const items = (Array.isArray(distributedPacks) ? distributedPacks : [])
    .filter((pack) => pack && pack.isAutoPlaylist !== true)
    .map((pack) => {
      const contentTimestamp = getHomeContentTimestamp(pack);
      return {
        ...pack,
        __sonaraContentTimestamp: contentTimestamp,
        __sonaraNewSinceVisit: Boolean(baseline && contentTimestamp > baseline)
      };
    })
    .filter((pack) =>
      pack.__sonaraContentTimestamp >= recentCutoff ||
      pack.__sonaraNewSinceVisit === true
    )
    .sort((a, b) => b.__sonaraContentTimestamp - a.__sonaraContentTimestamp)
    .slice(0, HOME_RECENT_LIMIT);

  if (!items.length) return null;

  return {
    id: "catalog:recent",
    kind: "recent",
    title: "Nouveautés",
    items,
    hasNewSinceVisit: items.some((pack) => pack.__sonaraNewSinceVisit === true)
  };
}


/*
  Titres de packs adaptatifs : on conserve la taille CSS normale tant que
  le titre tient dans sa carte. Si nécessaire, Sonara réduit progressivement
  la police jusqu'à un seuil minimum. Au-delà, l'ellipsis CSS existante prend
  simplement le relais. La largeur réelle de la carte est utilisée : aucun
  breakpoint supplémentaire n'est nécessaire.
*/
let homePackTitleFitFrame = 0;

function fitHomePackTitle(titleElement) {
  if (!(titleElement instanceof HTMLElement)) return;

  titleElement.style.removeProperty("font-size");

  const baseStyle = window.getComputedStyle(titleElement);
  const baseSize = Number.parseFloat(baseStyle.fontSize);

  if (!Number.isFinite(baseSize) || baseSize <= 0 || titleElement.clientWidth <= 0) {
    return;
  }

  if (titleElement.scrollWidth <= titleElement.clientWidth + 1) {
    return;
  }

  const minimumSize = Math.max(14, baseSize * 0.72);
  let low = minimumSize;
  let high = baseSize;

  // Recherche rapide de la plus grande taille qui tient sur une ligne.
  for (let index = 0; index < 8; index += 1) {
    const candidate = (low + high) / 2;
    titleElement.style.setProperty("font-size", `${candidate}px`, "important");

    if (titleElement.scrollWidth <= titleElement.clientWidth + 1) {
      low = candidate;
    } else {
      high = candidate;
    }
  }

  titleElement.style.setProperty("font-size", `${low.toFixed(2)}px`, "important");
}

function fitHomePackTitles() {
  document
    .querySelectorAll("body.home .card .title")
    .forEach(fitHomePackTitle);
}

function scheduleHomePackTitleFit() {
  window.cancelAnimationFrame(homePackTitleFitFrame);
  homePackTitleFitFrame = window.requestAnimationFrame(fitHomePackTitles);
}

window.addEventListener("resize", scheduleHomePackTitleFit, { passive: true });

if (document.fonts?.ready) {
  document.fonts.ready.then(scheduleHomePackTitleFit).catch(() => {});
}

const desktopBrandVersion =
  document.querySelector(
    ".desktop-brand-version"
  );

if (desktopBrandVersion) {
  desktopBrandVersion.textContent =
    `Version ${
      window.SONARA_VERSION ||
      "V5.3.8.56"
    }`;
}

function getFilePath(file) {
  if (!file) return "";

  const rawValue =
    typeof file === "object"
      ? (
          file.url ||
          file.path ||
          file.key ||
          file.location ||
          file.src ||
          ""
        )
      : file;

  const value =
    String(rawValue || "")
      .trim()
      .replace(/\\/g, "/");

  if (!value) return "";

  if (value.startsWith("/app/")) return encodeURI(value);
  if (value.startsWith("app/")) return encodeURI(`/${value}`);

  if (
    /^(https?:|blob:|data:)/i.test(value)
  ) {
    return encodeURI(value);
  }

  // Protected previews and purchased audio use API routes, not /uploads/.
  if (value.startsWith("/api/media/")) return `${API_URL}${value}`;
  if (value.startsWith("api/media/")) return `${API_URL}/${value}`;

  if (value.startsWith("/downloads/")) {
    return encodeURI(`${API_URL}${value}`);
  }

  if (value.startsWith("downloads/")) {
    return encodeURI(`${API_URL}/${value}`);
  }

  if (value.startsWith("/uploads/")) {
    return encodeURI(`${API_URL}${value}`);
  }

  if (value.startsWith("uploads/")) {
    return encodeURI(`${API_URL}/${value}`);
  }

  return encodeURI(
    `${API_URL}/uploads/${
      value.replace(/^\/+/, "")
    }`
  );
}

function getPackCategories(pack = {}) {
  if (Array.isArray(pack.categorie)) {
    return pack.categorie
      .map((category) =>
        String(category || "").trim()
      )
      .filter(Boolean);
  }

  const singleCategory =
    String(
      pack.categorie ||
      pack.category ||
      ""
    ).trim();

  return singleCategory
    ? [singleCategory]
    : [];
}

function normalizeHomeCategoryKey(value = "") {
  return String(value || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function packMatchesHomeCategory(pack = {}, categoryKeys = []) {
  const wanted = new Set(
    (Array.isArray(categoryKeys) ? categoryKeys : [])
      .map(normalizeHomeCategoryKey)
      .filter(Boolean)
  );
  if (!wanted.size) return false;

  return getPackCategories(pack)
    .map(normalizeHomeCategoryKey)
    .some((key) => wanted.has(key));
}

function getPackCoverValue(pack = {}) {
  return (
    pack.coverPack ||
    pack.cover ||
    pack.coverUrl ||
    pack.imagePack ||
    pack.image ||
    ""
  );
}

function getPackDestination(pack = {}) {
  if (pack.packLink) {
    return String(pack.packLink);
  }

  if (pack.id) {
    return (
      "/app/pages/catalog/pack.html?id=" +
      encodeURIComponent(pack.id)
    );
  }

  return "";
}

function getAutoPlaylistCoverValues(pack = {}) {
  const tracks = Array.isArray(pack?.autoPlaylist?.tracks)
    ? pack.autoPlaylist.tracks
    : [];

  return tracks
    .map((track) => track?.coverPack || track?.cover || track?.image || "")
    .filter(Boolean)
    .slice(0, 4);
}

function createAutoPlaylistCoverMosaic(pack = {}) {
  const values = getAutoPlaylistCoverValues(pack);
  const count = values.length;
  const mosaic = document.createElement("div");
  mosaic.className = `home-playlist-cover-mosaic is-${Math.max(1, count)}`;

  const appendPlaceholder = () => {
    const cell = document.createElement("span");
    cell.className = "home-playlist-cover-cell is-sonara-placeholder";
    cell.setAttribute("aria-hidden", "true");
    cell.innerHTML = `
      <svg viewBox="0 0 24 24" focusable="false" aria-hidden="true">
        <path d="M9 18V6l10-2v12"></path>
        <circle cx="6" cy="18" r="3"></circle>
        <circle cx="16" cy="16" r="3"></circle>
      </svg>
    `;
    mosaic.appendChild(cell);
  };

  values.forEach((value) => {
    const cell = document.createElement("span");
    cell.className = "home-playlist-cover-cell";

    const image = document.createElement("img");
    image.src = getFilePath(value);
    image.alt = "";
    image.loading = "lazy";
    image.decoding = "async";
    image.draggable = false;
    image.addEventListener("error", () => {
      cell.classList.add("is-sonara-placeholder");
      image.remove();
      cell.innerHTML = `
        <svg viewBox="0 0 24 24" focusable="false" aria-hidden="true">
          <path d="M9 18V6l10-2v12"></path>
          <circle cx="6" cy="18" r="3"></circle>
          <circle cx="16" cy="16" r="3"></circle>
        </svg>
      `;
    }, { once: true });

    cell.appendChild(image);
    mosaic.appendChild(cell);
  });

  if (count === 0 || count === 3) appendPlaceholder();
  return mosaic;
}

function createHomeCoverFallback() {
  const fallback =
    document.createElement("div");

  fallback.className =
    "home-cover-fallback";

  fallback.setAttribute(
    "aria-hidden",
    "true"
  );

  fallback.innerHTML = `
    <svg
      viewBox="0 0 24 24"
      focusable="false"
      aria-hidden="true"
    >
      <rect
        x="4"
        y="4"
        width="16"
        height="16"
        rx="4"
      ></rect>
      <path d="M8 14.5 11 11l2.4 2.6L16 11l2 2.3"></path>
      <circle cx="9" cy="9" r="1.2"></circle>
    </svg>

    <span>Cover indisponible</span>
  `;

  return fallback;
}

const content =
  document.querySelector(
    ".home-content"
  ) ||
  document.querySelector(
    ".main-content"
  );

const btnAccueil =
  document.querySelector(
    ".accueil-btn"
  );

const pageName =
  document.querySelector(
    ".page"
  );

function getStoredHomeProfile() {
  try {
    return JSON.parse(
      localStorage.getItem(
        "sonaraProfile"
      ) || "null"
    );
  } catch (error) {
    console.warn(
      "Profil Home invalide pour la distribution :",
      error
    );

    return null;
  }
}

function createHomeDistribution(rawPacks = []) {
  const userContext =
    getStoredHomeProfile();

  if (
    window.SonaraDistribution &&
    typeof window.SonaraDistribution
      .createHomeDistribution === "function"
  ) {
    return window.SonaraDistribution
      .createHomeDistribution(
        rawPacks,
        {
          userContext
        }
      );
  }

  /*
    Fallback défensif : la Home ne doit jamais devenir vide
    si le module de distribution ne charge pas.
    Aucun score de secours n'est inventé ici : on garde les
    contenus approuvés et on les trie uniquement par récence.
  */
  const fallbackItems =
    (Array.isArray(rawPacks)
      ? rawPacks
      : [])
      .filter((pack) =>
        String(pack?.status || "")
          .toLowerCase() === "approved" &&
        pack?.moderationHidden !== true &&
        ["", "audio"].includes(String(pack?.contentType || "").trim().toLowerCase())
      )
      .sort((a, b) => {
        const aDate = Date.parse(
          a?.publishedAt ||
          a?.moderatedAt ||
          a?.updatedAt ||
          a?.createdAt ||
          ""
        ) || 0;

        const bDate = Date.parse(
          b?.publishedAt ||
          b?.moderatedAt ||
          b?.updatedAt ||
          b?.createdAt ||
          ""
        ) || 0;

        return bDate - aDate;
      });

  return {
    version: "fallback",
    mode: "global-fallback",
    items: fallbackItems
  };
}

async function fetchHomeWithTimeout(url, timeoutMs, { optional = false } = {}) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { cache: "no-store", signal: controller.signal });
  } catch (error) {
    if (optional) return null;
    throw error;
  } finally {
    window.clearTimeout(timer);
  }
}

async function loadHome() {
  // Autoplaylists are optional: their outage must never freeze the entire home.
  const [packResponse, playlistResponse] = await Promise.all([
    fetchHomeWithTimeout(`${API_URL}/api/packs?surface=creator_home`, 15000),
    fetchHomeWithTimeout(`${API_URL}/api/auto-playlists`, 2500, { optional: true })
  ]);

  const responseData = await packResponse.json();
  const creatorUsages = responseData?.creatorUsages || null;
  const data = creatorUsages ? responseData.packs : responseData;

  if (!packResponse.ok || !Array.isArray(data)) {
    throw new Error(
      responseData?.message ||
      responseData?.error ||
      "Catalogue Sonara indisponible."
    );
  }

  autoPlaylistPayload = playlistResponse?.ok
    ? await playlistResponse.json().catch(() => null)
    : null;

  const distribution =
    createHomeDistribution(data);

  packs = Array.isArray(
    distribution?.items
  )
    ? distribution.items
    : [];

  homeSections = Array.isArray(
    distribution?.sections
  )
    ? distribution.sections.filter(
        (section) =>
          section &&
          Array.isArray(section.items) &&
          section.items.length > 0
      )
    : [];

  if (creatorUsages) {
    homeSections = Object.entries(creatorUsages).map(([id, title]) => ({
      id: `usage:${id}`, kind: "discovery", title,
      items: packs.filter(pack => pack.creator_usage === id || (Array.isArray(pack.creator_usages) && pack.creator_usages.includes(id))),
    })).filter(section => section.items.length);
  } else {
    homeSections = applySingleAndPlaylistPresentation(homeSections, packs, autoPlaylistPayload);
  }

  const recentSection = createHomeRecentSection(packs);
  if (recentSection) {
    homeSections = [
      recentSection,
      ...homeSections.filter((section) => String(section?.id || "") !== recentSection.id)
    ];
  }

  if (!homeSections.length && packs.length) {
    homeSections = [{
      id: "fallback:discovery",
      kind: "discovery",
      title: "À découvrir",
      items: packs
    }];
  }

  console.log(
    "DISTRIBUTION HOME :",
    {
      version: distribution?.version,
      mode: distribution?.mode,
      catalogue: distribution?.catalogue,
      sections: homeSections.map((section) => ({
        id: section.id,
        title: section.title,
        kind: section.kind,
        count: section.items.length
      }))
    }
  );

  renderHome();
}

function homeNetworkUnavailable(error) {
  return navigator.onLine === false || error instanceof TypeError || error?.name === "AbortError";
}

function showHomeOfflineBanner() {
  const id = "sonara-home-connection-error";
  document.getElementById(id)?.remove();
  if (navigator.onLine !== false) return;
  const banner = document.createElement("div");
  banner.id = id;
  banner.setAttribute("role", "alert");
  banner.style.cssText = "position:sticky;top:0;z-index:999;padding:14px 18px;background:#111;color:#fff;border-bottom:1px solid #777;text-align:center";
  banner.textContent = "Aucune connexion Internet. L'accueil et les previews peuvent être indisponibles.";
  (content || document.body).prepend(banner);
}
window.addEventListener("offline", showHomeOfflineBanner);
window.addEventListener("online", showHomeOfflineBanner);
showHomeOfflineBanner();

loadHome().catch((error) => {
  console.error(
    "Erreur chargement Home :",
    error
  );

  if (content) {
    content.innerHTML = `
      <section class="home-state-card" role="status">
        <div class="home-state-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24">
            <path d="M12 3v10"></path>
            <path d="M12 17.5v.5"></path>
            <path d="M5 21h14a2 2 0 0 0 1.75-2.96L13.75 5a2 2 0 0 0-3.5 0l-7 13.04A2 2 0 0 0 5 21Z"></path>
          </svg>
        </div>

        <h2>${homeNetworkUnavailable(error) ? "Erreur de connexion" : "Accueil momentanément indisponible"}</h2>
        <p>${homeNetworkUnavailable(error)
          ? "Impossible de charger cette page à cause d'un problème de connexion ou d'accès au serveur."
          : "Impossible de charger les packs pour le moment."}</p>
        <button class="home-connection-retry" type="button">Réessayer</button>
      </section>
    `;
    content.querySelector(".home-connection-retry")?.addEventListener("click", () => {
      window.location.reload();
    });
  }
});



function getHomeTrackCount(pack = {}) {
  if (Array.isArray(pack.tracks)) return pack.tracks.length;
  const fallback = Number(
    pack?.distribution?.trackCount ??
    pack.trackCount ??
    pack.tracksCount ??
    pack.numberOfTracks
  );
  return Number.isFinite(fallback) && fallback >= 0 ? Math.floor(fallback) : 0;
}

function createAutoPlaylistHomeCard(playlist = {}) {
  return {
    id: playlist.id,
    title: playlist.title || "Playlist Sonara",
    coverPack: playlist.coverPack || playlist.tracks?.[0]?.coverPack || "",
    packLink: `/app/pages/catalog/pack.html?playlistId=${encodeURIComponent(playlist.id || "")}`,
    artist: "Sonara",
    pseudo: "Sonara",
    contentType: "audio",
    isAutoPlaylist: true,
    autoPlaylist: playlist,
    trackCount: Number(playlist.trackCount || playlist.tracks?.length || 0),
    distribution: {
      sectionId: `playlist:${playlist.category?.key || "auto"}`,
      trackCount: Number(playlist.trackCount || playlist.tracks?.length || 0),
      format: "playlist"
    }
  };
}

function applySingleAndPlaylistPresentation(sections = [], distributedPacks = [], payload = null) {
  const singles = (Array.isArray(distributedPacks) ? distributedPacks : [])
    .filter((pack) => getHomeTrackCount(pack) === 1);

  const playlists = Array.isArray(payload?.playlists) ? payload.playlists : [];
  const playlistDataAvailable = Array.isArray(payload?.playlists);
  const discoveryPlaylists = playlists.filter((playlist) => playlist?.scope === "discovery");
  const playlistsByCategory = new Map();

  playlists
    .filter((playlist) => playlist?.scope !== "discovery")
    .forEach((playlist) => {
      const key = String(playlist?.category?.key || "").trim();
      if (!key) return;
      if (!playlistsByCategory.has(key)) playlistsByCategory.set(key, []);
      playlistsByCategory.get(key).push(playlist);
    });

  const playlistKinds = new Set(["category", "dynamic", "exploration"]);

  const transformed = (Array.isArray(sections) ? sections : [])
    .map((section) => {
      if (!playlistDataAvailable || playlists.length === 0) return section;
      if (section?.kind === "single" || section?.kind === "tracks" || section?.kind === "artists") {
        return section;
      }

      const sourceItems = Array.isArray(section?.items) ? section.items : [];
      const sourceSingles = sourceItems.filter((item) => getHomeTrackCount(item) === 1);

      if (section?.kind === "discovery") {
        const discoveryAlbums = (Array.isArray(distributedPacks) ? distributedPacks : [])
          .filter((item) => getHomeTrackCount(item) >= 2);

        if (!discoveryPlaylists.length) {
          return { ...section, items: discoveryAlbums.length ? discoveryAlbums : sourceItems };
        }

        return {
          ...section,
          items: [
            ...discoveryAlbums,
            ...discoveryPlaylists.map(createAutoPlaylistHomeCard)
          ]
        };
      }

      if (!playlistKinds.has(section?.kind)) return section;

      const signatureKeys = (Array.isArray(section?.signature) ? section.signature : [])
        .map((entry) => String(entry?.key || "").trim())
        .filter(Boolean);

      const categoryAlbums = signatureKeys.length
        ? (Array.isArray(distributedPacks) ? distributedPacks : [])
            .filter((item) =>
              getHomeTrackCount(item) >= 2 &&
              packMatchesHomeCategory(item, signatureKeys)
            )
        : sourceItems.filter((item) => getHomeTrackCount(item) >= 2);

      const matchedPlaylists = [];
      const seenPlaylistIds = new Set();
      signatureKeys.forEach((key) => {
        (playlistsByCategory.get(key) || []).forEach((playlist) => {
          if (seenPlaylistIds.has(playlist.id)) return;
          seenPlaylistIds.add(playlist.id);
          matchedPlaylists.push(playlist);
        });
      });

      if (!matchedPlaylists.length) {
        return sourceSingles.length
          ? { ...section, items: categoryAlbums }
          : { ...section, items: categoryAlbums.length ? categoryAlbums : sourceItems };
      }

      return {
        ...section,
        items: [
          ...categoryAlbums,
          ...matchedPlaylists.map(createAutoPlaylistHomeCard)
        ]
      };
    })
    .filter((section) => Array.isArray(section?.items) && section.items.length > 0);

  const quickTracks = Array.isArray(payload?.quickTracks) ? payload.quickTracks.slice(0, 12) : [];
  const trackSection = quickTracks.length
    ? {
        id: "format:tracks",
        kind: "tracks",
        title: "Top Track",
        items: quickTracks
      }
    : null;

  const singleSection = singles.length
    ? {
        id: "format:single",
        kind: "single",
        title: "Single",
        items: singles
      }
    : null;

  if (!trackSection && !singleSection) return transformed;

  const result = [...transformed];

  if (trackSection) {
    const albumIndex = result.findIndex(
      (section) => section?.kind === "album" || section?.id === "format:album"
    );
    const trackInsertionIndex = albumIndex >= 0 ? albumIndex + 1 : result.length;
    result.splice(trackInsertionIndex, 0, trackSection);
  }

  if (singleSection) {
    const discoveryIndex = result.findIndex((section) => section?.kind === "discovery");
    const singleInsertionIndex = discoveryIndex >= 0 ? discoveryIndex + 1 : 0;
    result.splice(singleInsertionIndex, 0, singleSection);
  }

  return result;
}

function resetAccount() {
  /*
    La déconnexion volontaire se fait uniquement
    depuis Paramètres > Compte.
  */
  window.location.href = "/app/pages/account/settings/account.html";
}

function getPackArtistProfile(pack = {}) {
  const publicProfile =
    pack.artistProfile &&
    typeof pack.artistProfile === "object"
      ? pack.artistProfile
      : {};

  return {
    accountId: String(
      publicProfile.accountId ||
      pack.accountId ||
      pack.artistAccountId ||
      pack.artistId ||
      ""
    ).trim(),

    name: String(
      publicProfile.name ||
      publicProfile.pseudo ||
      pack.artist ||
      pack.pseudo ||
      "Artiste Sonara"
    ).trim(),

    avatar:
      publicProfile.avatar ||
      publicProfile.imageArtist ||
      publicProfile.imageProfile ||
      pack.imageArtist ||
      pack.imageProfile ||
      "",

    artistRewards: Array.isArray(publicProfile.artistRewards)
      ? publicProfile.artistRewards
      : []
  };
}


function getPrimaryArtistBadge(artistProfile = {}) {
  const rewards = Array.isArray(artistProfile.artistRewards) ? artistProfile.artistRewards : [];
  return rewards.find((reward) => reward?.type === "BADGE_AND_TITLE" && reward?.badgeImage) || null;
}

function createArtistBadge(artistProfile = {}) {
  const reward = getPrimaryArtistBadge(artistProfile);
  if (!reward) return null;
  const badge = document.createElement("img");
  badge.className = "home-artist-reward-badge";
  badge.src = getFilePath(reward.badgeImage);
  badge.alt = reward.badgeLabel || reward.title || "Badge artiste";
  badge.title = reward.title || reward.badgeLabel || "";
  return badge;
}

function getArtistDestination(artistProfile = {}) {
  const accountId = String(artistProfile.accountId || "").trim();

  return accountId
    ? `/app/pages/catalog/artist.html?id=${encodeURIComponent(accountId)}`
    : "";
}

function createArtistAvatar(
  artistProfile = {}
) {
  const wrapper =
    document.createElement("span");

  wrapper.className =
    "home-artist-avatar";

  wrapper.setAttribute(
    "aria-hidden",
    "true"
  );

  const artistName =
    String(
      artistProfile.name ||
      "Artiste Sonara"
    ).trim();

  const fallback =
    document.createElement("span");

  fallback.className =
    "home-artist-avatar-fallback";

  fallback.textContent =
    artistName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) =>
        part.charAt(0).toUpperCase()
      )
      .join("") || "S";

  wrapper.appendChild(fallback);

  const imageUrl = getFilePath(
    artistProfile.avatar
  );

  if (imageUrl) {
    const image =
      document.createElement("img");

    image.className =
      "home-artist-avatar-image";

    image.alt = "";
    image.loading = "lazy";
    image.decoding = "async";
    image.draggable = false;
    image.src = imageUrl;

    image.addEventListener(
      "load",
      () => {
        wrapper.classList.add(
          "has-image"
        );
      },
      { once: true }
    );

    image.addEventListener(
      "error",
      () => {
        image.remove();
      },
      { once: true }
    );

    wrapper.appendChild(image);
  }

  return wrapper;
}

function createPackCard(pack = {}) {
  const destination =
    getPackDestination(pack);

  const artistProfile =
    getPackArtistProfile(pack);

  const artistDestination =
    getArtistDestination(
      artistProfile
    );

  /*
    La carte n'est plus un <button> afin que le profil artiste puisse
    être un vrai lien indépendant sans créer d'élément interactif imbriqué.
  */
  const card =
    document.createElement("article");

  card.className = "card";

  // Tous les vrais packs Home passent automatiquement par le visuel livre.
  // La classe card reste structurelle pour préserver titre, artiste et dimensions.
  card.classList.add("sonara-pack-book-card");

  if (artistProfile.accountId) {
    card.dataset.artistId =
      artistProfile.accountId;
  }

  if (pack.distribution?.sectionId) {
    card.dataset.distributionSection =
      String(pack.distribution.sectionId);
  }

  if (destination) {
    card.tabIndex = 0;
    card.setAttribute("role", "link");
    card.setAttribute(
      "aria-label",
      pack.isAutoPlaylist === true
        ? `Ouvrir la playlist ${pack.title || "Sonara"}`
        : `Ouvrir le pack ${pack.title || "sans titre"} de ${artistProfile.name}`
    );
  } else {
    card.classList.add(
      "is-unavailable"
    );
    card.setAttribute(
      "aria-disabled",
      "true"
    );
  }

  const cover =
    document.createElement("div");

  cover.className = "cover";

  cover.classList.add("sonara-pack-book-surface");

  {
    const fallback =
      createHomeCoverFallback();

    cover.appendChild(fallback);

    const imageUrl =
      getFilePath(
        getPackCoverValue(pack) ||
        pack?.tracks?.[0]?.coverPack ||
        pack?.tracks?.[0]?.cover ||
        pack?.tracks?.[0]?.image ||
        ""
      );

    if (imageUrl) {
      const image =
        document.createElement("img");

      image.className =
        "image-cover";

      image.alt = `Cover du pack ${pack.title || ""}`.trim();
      image.loading = "lazy";
      image.decoding = "async";
      image.draggable = false;
      image.src = imageUrl;
      image.dataset.sonaraBookCover = imageUrl;

      image.addEventListener(
        "load",
        () => {
          cover.classList.add(
            "has-image"
          );
        },
        { once: true }
      );

      image.addEventListener(
        "error",
        () => {
          cover.classList.add(
            "has-fallback"
          );

          image.remove();
        },
        { once: true }
      );

      cover.appendChild(image);
    } else {
      cover.classList.add(
        "has-fallback"
      );
    }
  }

  if (pack.__sonaraNewSinceVisit === true && pack.isAutoPlaylist !== true) {
    const badge = document.createElement("span");
    badge.className = "home-new-content-badge";
    badge.textContent = "Nouveau";
    cover.appendChild(badge);
  }

  const info =
    document.createElement("div");

  info.className = "info";

  const title =
    document.createElement("p");

  title.className = "title";
  if (pack.isAutoPlaylist === true) {
    title.setAttribute("data-sonara-system-title", "true");
  }
  title.textContent =
    pack.title ||
    "Pack sans titre";

  let artistMeta = null;

  if (pack.isAutoPlaylist === true) {
    artistMeta = document.createElement("div");
    artistMeta.className = "home-artist-meta";

    const trackCount = Math.max(0, getHomeTrackCount(pack));
    const count = document.createElement("span");
    count.className = "artist";
    count.textContent = trackCount === 1 ? "1 titre" : `${trackCount} titres`;

    artistMeta.append(count);
  } else {
    if (artistDestination) {
      artistMeta =
        document.createElement("a");

      artistMeta.href =
        artistDestination;
      artistMeta.className =
        "home-artist-meta home-artist-link";
      artistMeta.setAttribute(
        "aria-label",
        `Voir le profil de ${artistProfile.name}`
      );
    } else {
      artistMeta =
        document.createElement("div");

      artistMeta.className =
        "home-artist-meta";
    }

    const artist =
      document.createElement("p");

    artist.className = "artist";
    artist.setAttribute("data-user-content", "true");
    artist.textContent =
      artistProfile.name;

    /*
      Le petit avatar n'est plus collé au nom sur les cartes :
      l'identité visuelle artiste a maintenant son propre rail dédié.
      Le nom reste un accès direct au profil.
    */
    artistMeta.append(artist);
    const artistRewardBadge = createArtistBadge(artistProfile);
    if (artistRewardBadge) artistMeta.append(artistRewardBadge);
  }

  info.append(
    title,
    artistMeta
  );

  card.append(
    cover,
    info
  );

  card.addEventListener(
    "click",
    (event) => {
      if (!destination) return;

      if (
        event.target.closest(
          ".home-artist-link"
        )
      ) {
        return;
      }

      window.location.href =
        destination;
    }
  );

  card.addEventListener(
    "keydown",
    (event) => {
      if (!destination) return;

      if (
        event.target.closest(
          ".home-artist-link"
        )
      ) {
        return;
      }

      if (
        event.key === "Enter" ||
        event.key === " "
      ) {
        event.preventDefault();
        window.location.href =
          destination;
      }
    }
  );

  return card;
}




function syncHomeQuickPreviewButton(state) {
  const active = state.status === "loading" || state.status === "playing";
  const remaining = Math.max(0, Math.ceil(state.limit - (state.audio?.currentTime || 0)));
  state.button.classList.toggle("is-playing", active);
  state.button.closest?.(".home-track-card")?.classList.toggle("is-playing", active);
  state.button.setAttribute("aria-pressed", String(active));
  state.button.setAttribute("aria-label", active ? `Mettre en pause ${state.title}` : `Écouter ${state.title} pendant ${state.limit} secondes`);
  state.button.innerHTML = `<i data-lucide="${active ? "pause" : "play"}" aria-hidden="true"></i><span class="home-track-preview-time">${remaining}</span>`;
  window.lucide?.createIcons?.();
}

function stopHomeQuickPreview(keepPlayer = false) {
  const state = homeQuickPreview;
  if (!state) { if (keepPlayer !== true) window.SonaraHomeTopTrackPlayer?.hide(); return; }
  if (keepPlayer !== true) window.SonaraHomeTopTrackPlayer?.hide();
  // Invalidate callbacks BEFORE unloading the old media. Chrome may emit
  // an error or reject play() when a source is deliberately interrupted.
  homeQuickPreview = null;
  state.attempt++;
  state.status = "idle";
  state.audio.pause();
  state.audio.removeAttribute("src");
  state.audio.load();
  syncHomeQuickPreviewButton({ ...state, audio: null });
}

function toggleHomeQuickPreview(button, title, source, limit, next = null, metadata = {}, previous = null) {
  let state = homeQuickPreview;
  if (state?.button === button && state.status !== "paused") {
    state.attempt++;
    state.status = "paused";
    state.audio.pause();
    syncHomeQuickPreviewButton(state);
    window.SonaraHomeTopTrackPlayer?.sync(state);
    return;
  }
  if (state?.button !== button) {
    stopHomeQuickPreview(true);
    if (!source) {
      window.SonaraHomeTopTrackPlayer?.hide();
      showHomeAudioError();
      return;
    }
    const audio = new Audio(source);
    state = { audio, button, title, limit, next, previous, metadata, attempt: 0, status: "paused" };
    homeQuickPreview = state;
    const isCurrent = () => homeQuickPreview === state;
    const finish = () => {
      if (!isCurrent()) return;
      const advance = state.status !== "paused" && !document.hidden ? state.next : null;
      stopHomeQuickPreview(Boolean(advance));
      advance?.();
    };
    const fail = () => {
      if (!isCurrent() || state.status === "paused") return;
      stopHomeQuickPreview();
      showHomeAudioError();
    };
    audio.addEventListener("playing", () => {
      if (!isCurrent() || state.status === "paused") return;
      state.status = "playing";
      window.SonaraHomeTopTrackPlayer?.sync(state);
    });
    audio.addEventListener("timeupdate", () => {
      if (!isCurrent()) return;
      const timer = button.querySelector(".home-track-preview-time");
      if (timer) timer.textContent = String(Math.max(0, Math.ceil(limit - audio.currentTime)));
      window.SonaraHomeTopTrackPlayer?.progress(state);
      if (audio.currentTime >= limit) finish();
    });
    audio.addEventListener("ended", finish);
    audio.addEventListener("error", fail);
  }
  state.status = "loading";
  const attempt = ++state.attempt;
  syncHomeQuickPreviewButton(state);
  window.SonaraHomeTopTrackPlayer?.sync(state);
  try {
    Promise.resolve(state.audio.play()).catch(error => {
      if (homeQuickPreview !== state || state.attempt !== attempt || state.status === "paused") return;
      stopHomeQuickPreview();
      if (error?.name !== "AbortError") showHomeAudioError(error);
    });
  } catch (error) {
    if (homeQuickPreview === state && state.attempt === attempt) {
      stopHomeQuickPreview();
      showHomeAudioError(error);
    }
  }
}

function showHomeAudioError(error) {
  const banner = document.createElement("div");
  banner.setAttribute("role", "alert");
  banner.style.cssText = "position:fixed;bottom:20px;left:16px;right:16px;z-index:9999;max-width:520px;margin:auto;padding:14px;background:#111;color:white;border:1px solid #777;border-radius:10px";
  banner.textContent = navigator.onLine === false
    ? "Pas de connexion Internet. Impossible de lire la preview."
    : "Lecture audio indisponible. Vérifie que la preview est accessible puis réessaie.";
  document.body.appendChild(banner);
  window.setTimeout(() => banner.remove(), 5500);
}

function createQuickTrackCard(track = {}, index = 0) {
  const card = document.createElement("article");
  card.className = "home-track-card";
  const number = document.createElement("span");
  number.className = "home-track-number";
  number.textContent = "#" + (index + 1);

  const cover = document.createElement("div");
  cover.className = "home-track-cover";
  const imageUrl = getFilePath(track.coverPack || "");
  if (imageUrl) {
    const image = document.createElement("img");
    image.src = imageUrl;
    image.alt = "";
    image.loading = "lazy";
    image.decoding = "async";
    cover.appendChild(image);
  }

  const copy = document.createElement("div");
  copy.className = "home-track-copy";
  const title = document.createElement("strong");
  title.setAttribute("data-user-content", "true");
  title.textContent = track.title || track.packTitle || "Track Sonara";
  const artist = document.createElement("span");
  artist.setAttribute("data-user-content", "true");
  artist.textContent = track.artist?.name || "Artiste Sonara";
  copy.append(title, artist);

  const previewButton = document.createElement("button");
  previewButton.type = "button";
  previewButton.className = "home-track-preview";
  const limit = Math.min(30, Math.max(1, Number(track.previewDuration) || 30));
  previewButton.innerHTML = `
    <i data-lucide="play" aria-hidden="true"></i>
    <span class="home-track-preview-time">${limit}</span>
  `;
  previewButton.setAttribute("aria-pressed", "false");
  previewButton.setAttribute("aria-label", `Écouter ${title.textContent} pendant ${limit} secondes`);

  previewButton.addEventListener("click", event => {
    event.stopPropagation();
    // All Top Tracks use the protected, already processed preview (never the master).
    const packId = track.packId || track.sourcePackId;
    const trackId = track.trackId || track.id;
    const source = packId && trackId
      ? `${API_URL}/api/media/preview/${encodeURIComponent(packId)}/${encodeURIComponent(trackId)}`
      : "";
    const adjacent = direction => {
      const rail = card.closest(".home-track-grid");
      const rows = rail ? [...rail.querySelectorAll(".home-track-card")] : [];
      const row = rows[rows.indexOf(card) + direction];
      if (!row) return null;
      return () => { row.closest(".home-track-column")?.scrollIntoView({block:"nearest",inline:"start",behavior:"smooth"}); row.querySelector(".home-track-preview")?.click(); };
    };
    toggleHomeQuickPreview(previewButton, title.textContent, source, limit, adjacent(1), {cover:imageUrl,artist:artist.textContent}, adjacent(-1));
  });

  const action = document.createElement("button");
  action.type = "button";
  action.className = "home-track-action";
  const commercialActive = window.SonaraCommercial?.getState?.().paymentsActive === true;
  action.textContent = commercialActive ? "Acheter" : "Obtenir";
  action.addEventListener("click", () => {
    window.location.href = `/app/pages/catalog/pack.html?id=${encodeURIComponent(track.packId || "")}`;
  });

  cover.append(previewButton);
  card.append(number, cover, copy, action);
  card.addEventListener("click", event => {
    if (!event.target.closest("button, a")) previewButton.click();
  });
  return card;
}

function createArtistSpotlightCard(artistProfile = {}) {
  const accountId =
    String(artistProfile.accountId || "").trim();

  const destination = accountId
    ? `/app/pages/catalog/artist.html?id=${encodeURIComponent(accountId)}`
    : "";

  const name =
    String(artistProfile.name || "Artiste Sonara").trim();

  const avatarValue =
    artistProfile.avatar ||
    artistProfile.imageArtist ||
    artistProfile.imageProfile ||
    "";

  const avatarUrl = getFilePath(avatarValue);

  const initials =
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part.charAt(0).toUpperCase())
      .join("") || "S";

  const card = document.createElement(
    destination ? "a" : "article"
  );

  card.className = "home-artist-spotlight-card";

  if (destination) {
    card.href = destination;
    card.setAttribute(
      "aria-label",
      `Voir le profil de ${name}`
    );
  } else {
    card.classList.add("is-unavailable");
  }

  const avatar = document.createElement("span");
  avatar.className = "home-artist-spotlight-avatar";

  const fallback = document.createElement("span");
  fallback.className = "home-artist-spotlight-fallback";
  fallback.textContent = initials;
  avatar.appendChild(fallback);

  if (avatarUrl) {
    const image = document.createElement("img");
    image.className = "home-artist-spotlight-image";
    image.src = avatarUrl;
    image.alt = "";
    image.loading = "lazy";
    image.decoding = "async";
    image.addEventListener("load", () => {
      avatar.classList.add("has-image");
    }, { once: true });
    image.addEventListener("error", () => image.remove(), { once: true });
    avatar.appendChild(image);
  }

  const copy = document.createElement("span");
  copy.className = "home-artist-spotlight-copy";

  const title = document.createElement("strong");
  title.setAttribute("data-user-content", "true");
  title.textContent = name;

  copy.append(title);
  const spotlightRewardBadge = createArtistBadge(artistProfile);
  if (spotlightRewardBadge) copy.append(spotlightRewardBadge);
  card.append(avatar, copy);

  return card;
}

function renderSectionCards(
  row,
  section = {},
  { limit = HOME_RAIL_ITEM_LIMIT } = {}
) {
  if (!row) return;

  const sourceItems = Array.isArray(section?.items)
    ? section.items
    : [];

  const items = Number.isFinite(limit)
    ? sourceItems.slice(0, Math.max(0, limit))
    : sourceItems;

  if (section?.kind === "artists") {
    items.forEach((artistProfile) => {
      row.appendChild(
        createArtistSpotlightCard(artistProfile)
      );
    });
    return;
  }

  if (section?.kind === "tracks") {
    items.slice(0, 12).forEach((track, index) => {
      if (index % 3 === 0) {
        const column = document.createElement("div");
        column.className = "home-track-column";
        row.appendChild(column);
      }
      row.lastElementChild.appendChild(createQuickTrackCard(track, index));
    });
    return;
  }

  items.forEach((pack) => {
    row.appendChild(
      createPackCard(pack)
    );
  });

  // Les catégories sont générées dynamiquement : on rescane la rangée immédiatement
  // afin que tout nouveau pack obtienne le livre sans ajout manuel par catégorie.
  window.SonaraBookCover?.scan?.(row);
}

function escapeHomeHtml(value = "") {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function getHomeSectionBackdrop(section) {
  if (!Array.isArray(section?.items) || ["artists", "tracks"].includes(section.kind)) return "";

  const publishedTime = (pack) => {
    for (const date of [pack.publishedAt, pack.createdAt, pack.moderatedAt]) {
      const timestamp = Date.parse(date);
      if (Number.isFinite(timestamp)) return timestamp;
    }
    return 0;
  };
  const packs = section.items.filter((item) => item && !item.isAutoPlaylist);
  const featured = section.kind === "recent"
    ? packs.reduce((current, pack) =>
        !current || publishedTime(pack) > publishedTime(current) ? pack : current, null)
    : packs[0];
  if (!featured) return "";

  const source = getFilePath(getPackCoverValue(featured));
  if (!source) return "";
  try {
    const url = new URL(source, window.location.href);
    return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url.href : "";
  } catch {
    return "";
  }
}

function createDistributionSectionMarkup(
  section,
  index
) {
  const sectionId =
    String(
      section?.id ||
      `section-${index}`
    );

  const title =
    String(
      section?.title ||
      "À découvrir"
    );

  const kind =
    String(
      section?.kind ||
      "dynamic"
    )
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, "");

  const isArtistSection =
    kind === "artists";
  const backdrop = getHomeSectionBackdrop(section);

  const publicCategoryHref = (() => {
    if (kind !== "category" || !Array.isArray(section?.items) || section.items.length < 3) return "";
    const rawKey = String(section?.signature?.[0]?.key || "").trim().toLowerCase();
    const slug = rawKey
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    return slug ? `/catalog/categories/${slug}` : "";
  })();

  const rowClass =
    isArtistSection
      ? "pack-row home-artist-spotlight-row"
      : kind === "tracks"
        ? "home-track-grid"
        : "pack-row";

  return `
    <section
      class="pack-categorie home-distribution-section home-distribution-${kind}${backdrop ? " has-section-backdrop" : ""}"
      data-distribution-section="${escapeHomeHtml(sectionId)}"
    >
      ${backdrop ? `<img class="home-section-backdrop" src="${escapeHomeHtml(backdrop)}" alt="" aria-hidden="true" loading="lazy" decoding="async">` : ""}
      <div class="categorie-header">
        <div class="category-heading-group">
          <div class="category-heading-copy">
            <div class="home-section-heading">
              <div class="home-section-title-line">
                <h2>${escapeHomeHtml(title)}</h2>
                ${section?.kind === "recent" && section?.hasNewSinceVisit === true ? `<span class="home-section-fresh-badge">Nouveau</span>` : ""}
              </div>
            </div>
          </div>

          ${publicCategoryHref ? `
          <a
            class="category-view-all"
            href="${escapeHomeHtml(publicCategoryHref)}"
            aria-label="Tout voir dans ${escapeHomeHtml(title)}"
            title="Tout voir"
          >
            <span class="category-view-all-label">Tout voir</span>
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m9 18 6-6-6-6"></path></svg>
          </a>` : `
          <button
            class="category-view-all"
            type="button"
            data-view-all-section="${escapeHomeHtml(sectionId)}"
            aria-label="Tout voir dans ${escapeHomeHtml(title)}"
            title="Tout voir"
          >
            <span class="category-view-all-label">Tout voir</span>
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m9 18 6-6-6-6"></path></svg>
          </button>`}
        </div>

        <div
          class="scroll-controls"
          aria-label="Navigation horizontale ${escapeHomeHtml(title)}"
        >
          <button
            class="scroll-btn left"
            type="button"
            aria-label="Voir les packs précédents"
            title="Packs précédents"
          >
            <svg
              viewBox="0 0 24 24"
              aria-hidden="true"
              focusable="false"
            >
              <path d="M15 18 9 12l6-6"></path>
            </svg>
          </button>

          <button
            class="scroll-btn right"
            type="button"
            aria-label="Voir les packs suivants"
            title="Packs suivants"
          >
            <svg
              viewBox="0 0 24 24"
              aria-hidden="true"
              focusable="false"
            >
              <path d="m9 18 6-6-6-6"></path>
            </svg>
          </button>
        </div>
      </div>

      <div
        class="${rowClass}"
        tabindex="0"
        role="region"
        aria-label="${escapeHomeHtml(title)}"
      ></div>
    </section>
  `;
}


function renderHome() {
  stopHomeQuickPreview();
  destroyHomeScrollControls();

  const isCatalogueEmpty = homeSections.length === 0;
  content?.classList.toggle("is-empty-catalogue", isCatalogueEmpty);

  const distributedSections =
    homeSections.length
      ? homeSections
          .map((section, index) =>
            createDistributionSectionMarkup(
              section,
              index
            )
          )
          .join("")
      : `
        <section class="home-empty-catalogue">
          <span class="home-empty-icon" aria-hidden="true">
            <i data-lucide="package-open"></i>
          </span>

          <h2>Le catalogue arrive</h2>

          <p>
            Les prochains contenus Sonara apparaîtront ici.
          </p>
        </section>
      `;

  content.innerHTML = `
    <div class="home-distribution-list">
      ${distributedSections}
    </div>
  `;

  homeSections.forEach((section, index) => {
    const sectionId = String(
      section?.id ||
      `section-${index}`
    );

    const sectionElement =
      [...document.querySelectorAll(
        ".home-distribution-section"
      )].find(
        (element) =>
          element.dataset.distributionSection === sectionId
      );

    const row =
      sectionElement?.querySelector(
        ".pack-row, .home-track-grid"
      );

    renderSectionCards(
      row,
      section
    );
  });

  initializeHomeScrollControls();
  initializeHomeViewAllControls();
  scheduleHomePackTitleFit();

  if (window.lucide) {
    lucide.createIcons();
  }
}


function renderHomeSectionViewAll(sectionId) {
  stopHomeQuickPreview();
  destroyHomeScrollControls();
  content?.classList.remove("is-empty-catalogue");

  const section = homeSections.find(
    (candidate) =>
      String(candidate?.id || "") === String(sectionId || "")
  );

  if (!section || !content) {
    return;
  }

  const title = String(section.title || "À découvrir");
  const isArtistSection = section.kind === "artists";

  content.innerHTML = `
    <section class="home-view-all" data-view-all-open="${escapeHomeHtml(sectionId)}">
      <header class="home-view-all-header">
        <button
          class="home-view-all-back"
          type="button"
          aria-label="Retour à l'accueil"
          title="Retour"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M15 18 9 12l6-6"></path>
          </svg>
        </button>

        <div class="home-view-all-title">
          <span>Tout voir</span>
          <h1>${escapeHomeHtml(title)}</h1>
        </div>
      </header>

      <div class="home-view-all-grid ${isArtistSection ? "is-artists" : ""}"></div>
    </section>
  `;

  const grid = content.querySelector(".home-view-all-grid");

  renderSectionCards(
    grid,
    section,
    { limit: Infinity }
  );
  scheduleHomePackTitleFit();

  const backButton = content.querySelector(".home-view-all-back");
  backButton?.addEventListener("click", renderHome, { once: true });

  if (window.lucide) {
    lucide.createIcons();
  }
}

function initializeHomeViewAllControls() {
  document
    .querySelectorAll(".category-view-all")
    .forEach((button) => {
      const onClick = () => {
        renderHomeSectionViewAll(
          button.dataset.viewAllSection
        );
      };

      button.addEventListener("click", onClick);

      homeScrollControlCleanups.push(() => {
        button.removeEventListener("click", onClick);
      });
    });
}


let homeScrollControlCleanups = [];

function destroyHomeScrollControls() {
  homeScrollControlCleanups.forEach((cleanup) => {
    try {
      cleanup();
    } catch (error) {
      console.warn(
        "Nettoyage scroll Home incomplet :",
        error
      );
    }
  });

  homeScrollControlCleanups = [];
}

function getHomeScrollStep(row) {
  const firstCard =
    row.querySelector(
      ".card, .home-artist-spotlight-card"
    );

  if (!firstCard) {
    return Math.max(
      320,
      row.clientWidth * 0.78
    );
  }

  const rowStyle =
    window.getComputedStyle(row);

  const gap =
    Number.parseFloat(
      rowStyle.columnGap ||
      rowStyle.gap ||
      "0"
    ) || 0;

  const cardWidth =
    firstCard.getBoundingClientRect().width;

  return Math.max(
    cardWidth + gap,
    row.clientWidth * 0.72
  );
}

function initializeHomeScrollControls() {
  const desktopQuery =
    window.matchMedia("(min-width: 900px)");

  document
    .querySelectorAll(".pack-categorie")
    .forEach((section) => {
      const leftButton =
        section.querySelector(
          ".scroll-btn.left"
        );

      const rightButton =
        section.querySelector(
          ".scroll-btn.right"
        );

      const row =
        section.querySelector(".pack-row, .home-track-grid");

      if (
        !leftButton ||
        !rightButton ||
        !row
      ) {
        return;
      }

      const getMaximumScroll = () =>
        Math.max(
          0,
          row.scrollWidth -
            row.clientWidth
        );

      const updateButtons = () => {
        const maximumScroll =
          getMaximumScroll();

        const hasOverflow =
          maximumScroll > 4;

        const atStart =
          row.scrollLeft <= 4;

        const atEnd =
          row.scrollLeft >=
          maximumScroll - 4;

        section.classList.toggle(
          "has-horizontal-overflow",
          hasOverflow
        );

        leftButton.disabled =
          !hasOverflow || atStart;

        rightButton.disabled =
          !hasOverflow || atEnd;

        leftButton.setAttribute(
          "aria-disabled",
          String(leftButton.disabled)
        );

        rightButton.setAttribute(
          "aria-disabled",
          String(rightButton.disabled)
        );

        leftButton.title =
          leftButton.disabled
            ? "Aucun pack précédent"
            : "Voir les packs précédents";

        rightButton.title =
          rightButton.disabled
            ? "Aucun pack suivant"
            : "Voir les packs suivants";
      };

      const scrollRow = (direction) => {
        row.scrollBy({
          left:
            direction *
            getHomeScrollStep(row),
          behavior: "smooth"
        });
      };

      const onLeftClick = () => {
        scrollRow(-1);
      };

      const onRightClick = () => {
        scrollRow(1);
      };

      const onRowScroll = () => {
        window.requestAnimationFrame(
          updateButtons
        );
      };

      const onRowWheel = (event) => {
        if (!desktopQuery.matches) {
          return;
        }

        const maximumScroll =
          getMaximumScroll();

        if (maximumScroll <= 4) {
          return;
        }

        const delta =
          Math.abs(event.deltaX) >
          Math.abs(event.deltaY)
            ? event.deltaX
            : event.deltaY;

        const canMoveLeft =
          delta < 0 &&
          row.scrollLeft > 0;

        const canMoveRight =
          delta > 0 &&
          row.scrollLeft <
            maximumScroll;

        if (
          !canMoveLeft &&
          !canMoveRight
        ) {
          return;
        }

        event.preventDefault();

        row.scrollBy({
          left: delta,
          behavior: "auto"
        });
      };

      const onRowKeyDown = (event) => {
        if (!desktopQuery.matches) {
          return;
        }

        if (event.key === "ArrowLeft") {
          event.preventDefault();
          scrollRow(-1);
        }

        if (event.key === "ArrowRight") {
          event.preventDefault();
          scrollRow(1);
        }
      };

      const onDesktopChange = () => {
        updateButtons();
      };

      leftButton.addEventListener(
        "click",
        onLeftClick
      );

      rightButton.addEventListener(
        "click",
        onRightClick
      );

      row.addEventListener(
        "scroll",
        onRowScroll,
        {
          passive: true
        }
      );

      row.addEventListener(
        "wheel",
        onRowWheel,
        {
          passive: false
        }
      );

      row.addEventListener(
        "keydown",
        onRowKeyDown
      );

      desktopQuery.addEventListener?.(
        "change",
        onDesktopChange
      );

      let resizeObserver = null;

      if (
        typeof ResizeObserver !==
        "undefined"
      ) {
        resizeObserver =
          new ResizeObserver(
            updateButtons
          );

        resizeObserver.observe(row);
      }

      homeScrollControlCleanups.push(
        () => {
          leftButton.removeEventListener(
            "click",
            onLeftClick
          );

          rightButton.removeEventListener(
            "click",
            onRightClick
          );

          row.removeEventListener(
            "scroll",
            onRowScroll
          );

          row.removeEventListener(
            "wheel",
            onRowWheel
          );

          row.removeEventListener(
            "keydown",
            onRowKeyDown
          );

          desktopQuery.removeEventListener?.(
            "change",
            onDesktopChange
          );

          resizeObserver?.disconnect();
        }
      );

      window.requestAnimationFrame(
        updateButtons
      );
    });
}

function escapeHomeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function formatCategoryName(cat) {
  const names = {
    piano: "Piano",
    cinematic: "Cinématique",
    espace: "Espace",
    tiktok: "Tiktok",
    film: "Film",
    youtube: "YouTube",
  };

  return names[cat] || cat.charAt(0).toUpperCase() + cat.slice(1);
}


const loaderText = document.querySelector('.loader-text')

if (loaderText) {
  loaderText.textContent = 'Chargement...'
};


if (btnAccueil) {
  btnAccueil.addEventListener("click", () => {
    console.log("click accueil")
    renderHome();
    btnAccueil.classList.add("active");
  });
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
    "Profil Home invalide :",
    error
  );
}

const homeNavigationButtons =
  document.querySelectorAll(
    "[data-home-nav]"
  );

const homeCreateButtons =
  document.querySelectorAll(
    '[data-home-nav="create"]'
  );

if (profile?.role !== "both") {
  homeCreateButtons.forEach(
    (button) => {
      button.style.display = "none";
    }
  );
}

function setActiveHomeNavigation(
  navigationName
) {
  homeNavigationButtons.forEach(
    (button) => {
      button.classList.toggle(
        "active",
        button.dataset.homeNav ===
          navigationName
      );
    }
  );
}

document
  .querySelectorAll(
    '[data-home-nav="home"]'
  )
  .forEach((button) => {
    button.addEventListener(
      "click",
      () => {
        setActiveHomeNavigation(
          "home"
        );

        window.location.href =
          "/home.html";
      }
    );
  });

homeCreateButtons.forEach(
  (button) => {
    button.addEventListener(
      "click",
      () => {
        setActiveHomeNavigation(
          "create"
        );

        window.location.href =
          "/app/pages/creator/dashboard.html";
      }
    );
  }
);

document
  .querySelectorAll(
    '[data-home-nav="library"]'
  )
  .forEach((button) => {
    button.addEventListener(
      "click",
      () => {
        setActiveHomeNavigation(
          "library"
        );

        window.location.href =
          "/app/pages/catalog/library.html";
      }
    );
  });

setActiveHomeNavigation("home");

if (window.lucide) {
  lucide.createIcons();
}



window.SonaraPreV1Notice?.show({
  audience: "user",
  profile,
  delay: 750
});
