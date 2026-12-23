const artistContent = document.querySelector(".artist-public-content");
const artistParams = new URLSearchParams(window.location.search);
const requestedArtistId = String(artistParams.get("id") || "").trim();

let artistCatalogue = [];
let artistPacks = [];
let publicArtist = null;
let activePreview = null;
const ARTIST_PUBLIC_REQUEST_TIMEOUT = 60000;


function updateArtistSeo(profile = {}) {
  if (!profile?.name || !requestedArtistId) return;
  document.title = `${profile.name} | Sonara Pack`;
  const description = String(profile.biography || `Découvrez ${profile.name} et ses packs publics sur Sonara Pack.`).trim().slice(0, 160);
  let meta = document.querySelector('meta[name="description"]');
  if (meta) meta.content = description;
  let canonical = document.querySelector('link[rel="canonical"]');
  if (!canonical) { canonical = document.createElement('link'); canonical.rel = 'canonical'; document.head.appendChild(canonical); }
  canonical.href = `https://sonarapack.com/app/pages/catalog/artist.html?id=${encodeURIComponent(requestedArtistId)}`;
}

function artistSafeNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function artistEscape(value = "") {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function artistFilePath(file) {
  if (!file) return "";

  const rawValue = typeof file === "object"
    ? (file.url || file.path || file.key || file.location || file.src || "")
    : file;

  const value = String(rawValue || "")
    .trim()
    .replace(/\\/g, "/");

  if (!value) return "";
  if (value.startsWith("/app/")) return encodeURI(value);
  if (value.startsWith("app/")) return encodeURI(`/${value}`);

  if (/^(https?:|blob:|data:)/i.test(value)) return encodeURI(value);
  if (value.startsWith("/downloads/")) return encodeURI(`${API_URL}${value}`);
  if (value.startsWith("downloads/")) return encodeURI(`${API_URL}/${value}`);
  if (value.startsWith("/uploads/")) return encodeURI(`${API_URL}${value}`);
  if (value.startsWith("uploads/")) return encodeURI(`${API_URL}/${value}`);

  return encodeURI(`${API_URL}/uploads/${value.replace(/^\/+/, "")}`);
}

function artistPrice(value) {
  if (window.SonaraCommercial?.getState?.().mode === "PRE_V1") {
    return "Gratuit";
  }

  const price = String(value ?? "").trim();

  if (!price) return "Voir";
  if (["gratuit", "free"].includes(price.toLowerCase())) return "Gratuit";

  const numeric = Number(
    price
      .replace(/\s*€\s*$/, "")
      .replace(",", ".")
  );

  if (Number.isFinite(numeric)) {
    return `${numeric.toFixed(2)}€`;
  }

  return /€\s*$/.test(price) ? price : `${price}€`;
}

function getPackArtistId(pack = {}) {
  return String(
    pack.artistProfile?.accountId ||
    pack.accountId ||
    pack.artistAccountId ||
    pack.artistId ||
    ""
  ).trim();
}

function getPackArtist(pack = {}) {
  const profile = pack.artistProfile && typeof pack.artistProfile === "object"
    ? pack.artistProfile
    : {};

  return {
    accountId: getPackArtistId(pack),
    name: String(
      profile.name ||
      profile.pseudo ||
      pack.artist ||
      pack.pseudo ||
      "Artiste Sonara"
    ).trim(),
    avatar:
      profile.avatar ||
      profile.imageArtist ||
      profile.imageProfile ||
      pack.imageArtist ||
      pack.imageProfile ||
      "",
    imageArtist: profile.imageArtist || pack.imageArtist || "",
    artistRewards: Array.isArray(profile.artistRewards) ? profile.artistRewards : [],
    imageProfile: profile.imageProfile || pack.imageProfile || "",
    biography: String(profile.biography || "").trim()
  };
}

function artistInitials(name = "") {
  return String(name || "Artiste")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("") || "S";
}

function artistPackDestination(pack = {}, track = null) {
  if (!pack?.id) return "#";

  const base = `/app/pages/catalog/pack.html?id=${encodeURIComponent(pack.id)}`;

  return track?.id
    ? `${base}&trackId=${encodeURIComponent(track.id)}`
    : base;
}

function getStoredArtistViewer() {
  try {
    return JSON.parse(localStorage.getItem("sonaraProfile") || "null");
  } catch {
    return null;
  }
}

function refreshArtistIcons() {
  if (window.lucide) {
    window.lucide.createIcons();
  }

  window.SonaraI18n?.refresh?.();
}

function setupArtistNavigation() {
  const version = document.querySelector(".desktop-brand-version");
  if (version) {
    version.textContent = `Version ${window.SONARA_VERSION || "V5.3.8.56"}`;
  }

  const destinations = {
    home: "/home.html",
    create: "/app/pages/creator/dashboard.html",
    library: "/app/pages/catalog/library.html"
  };

  document.querySelectorAll("[data-artist-nav]").forEach((button) => {
    button.addEventListener("click", () => {
      const destination = destinations[button.dataset.artistNav];
      if (destination) window.location.href = destination;
    });
  });
}

function renderArtistFailure(title, message) {
  artistContent.innerHTML = `
    <section class="artist-public-state">
      <span class="artist-public-state-icon" aria-hidden="true">
        <i data-lucide="user-round-x"></i>
      </span>
      <h1>${artistEscape(title)}</h1>
      <p>${artistEscape(message)}</p>
      <button class="artist-public-state-button" type="button">Retour à l'accueil</button>
    </section>
  `;

  artistContent.querySelector(".artist-public-state-button")
    ?.addEventListener("click", () => {
      window.location.href = "/home.html";
    });

  refreshArtistIcons();
}

function flattenArtistTracks(packs = []) {
  const tracks = [];

  packs.forEach((pack) => {
    (Array.isArray(pack.tracks) ? pack.tracks : []).forEach((track) => {
      tracks.push({
        track,
        pack,
        referenceDate: Date.parse(
          pack.publishedAt ||
          pack.createdAt ||
          pack.moderatedAt ||
          ""
        ) || 0
      });
    });
  });

  return tracks.sort((a, b) => b.referenceDate - a.referenceDate);
}

function resolveDiscoveryPacks(allPacks = [], ownerId = "") {
  let ordered = [...allPacks];

  if (
    window.SonaraDistribution &&
    typeof window.SonaraDistribution.createHomeDistribution === "function"
  ) {
    const distribution = window.SonaraDistribution.createHomeDistribution(
      allPacks,
      { userContext: getStoredArtistViewer() }
    );

    if (Array.isArray(distribution?.items)) {
      ordered = distribution.items;
    }
  }

  const foreign = ordered.filter((pack) => getPackArtistId(pack) !== ownerId);
  const sameArtist = ordered.filter((pack) => getPackArtistId(pack) === ownerId);

  /*
    Les autres artistes passent d'abord. Si le catalogue est encore petit,
    les propres packs de l'artiste complètent la section au lieu de laisser
    un trou artificiel sur la page.
  */
  return [...foreign, ...sameArtist].slice(0, 10);
}


function artistPrimaryReward(profile = {}) {
  const rewards = Array.isArray(profile.artistRewards) ? profile.artistRewards : [];
  return rewards.find((reward) => reward?.type === "BADGE_AND_TITLE") || null;
}

function renderArtistRewardBadge(profile = {}, decorative = false) {
  const reward = artistPrimaryReward(profile);
  if (!reward?.badgeImage) return "";
  const src = artistFilePath(reward.badgeImage);
  if (!src) return "";
  return `<img class="artist-public-reward-badge" src="${artistEscape(src)}" alt="${decorative ? "" : artistEscape(reward.badgeLabel || reward.title || "Badge artiste")}"${decorative ? "" : ` title="${artistEscape(reward.title || "")}"`}>`;
}

function renderArtistRewardTitle(profile = {}) {
  const reward = artistPrimaryReward(profile);
  if (!reward?.title) return "";
  return `<p class="artist-public-reward-title sonara-pioneer-badge">${renderArtistRewardBadge(profile, true)}<span>${artistEscape(reward.title)}</span></p>`;
}

function applyArtistProfileBackdrop(profile = {}) {
  const section = artistContent.closest(".main-content");
  if (!section) return;
  section.querySelector(".artist-profile-backdrop")?.remove();
  section.classList.remove("has-artist-backdrop");
  const source = artistFilePath(profile.avatar || profile.imageProfile || profile.imageArtist);
  if (!source) return;
  const layer = document.createElement("div");
  layer.className = "artist-profile-backdrop";
  layer.setAttribute("aria-hidden", "true");
  const image = document.createElement("img");
  image.alt = "";
  image.decoding = "async";
  image.addEventListener("load", () => {
    if (layer.isConnected) section.classList.add("has-artist-backdrop");
  }, { once: true });
  image.addEventListener("error", () => {
    if (layer.isConnected) {
      section.classList.remove("has-artist-backdrop");
      layer.remove();
    }
  }, { once: true });
  layer.append(image);
  section.prepend(layer);
  image.src = source;
}

function renderArtistPhoto(profile) {
  const image = artistFilePath(
    profile.avatar || profile.imageProfile || profile.imageArtist
  );

  if (image) {
    return `<img src="${artistEscape(image)}" alt="Photo de ${artistEscape(profile.name)}">`;
  }

  return `<span class="artist-public-photo-fallback">${artistEscape(artistInitials(profile.name))}</span>`;
}

function renderArtistMiniAvatar(profile = {}) {
  const image = artistFilePath(
    profile.avatar ||
    profile.imageArtist ||
    profile.imageProfile
  );

  return `
    <span class="artist-public-mini-avatar" aria-hidden="true">
      <span>${artistEscape(artistInitials(profile.name))}</span>
      ${image
        ? `<img src="${artistEscape(image)}" alt="" loading="lazy">`
        : ""
      }
    </span>
  `;
}

function artistTrackScore(entry) {
  const t = entry.track;
  return artistSafeNumber(t.downloadCount ?? t.downloads ?? t.stats?.downloads, 0);
}

function artistBestTracks(entries) {
  const now = new Date();
  const isCurrentMonth = (entry) => {
    const date = new Date(entry.referenceDate);
    return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth();
  };
  // Favoriser les sorties du mois sans retirer le reste de la discographie.
  return [...entries].sort((a, b) =>
    Number(isCurrentMonth(b)) - Number(isCurrentMonth(a)) ||
    artistTrackScore(b) - artistTrackScore(a) ||
    b.referenceDate - a.referenceDate
  );
}

// Same source of artist credit as Pack.js / Library.js, never the pack title.
function artistTrackCredit(track = {}, pack = {}) {
  const credited = String(track.artist || track.artistName || "").trim();
  const profileName = getPackArtist(pack).name;
  if (credited && credited !== String(track.title || "").trim()) return credited;
  return profileName !== "Artiste Sonara" ? profileName : (publicArtist?.name || "Artiste Sonara");
}

function renderTrackRows(trackEntries = []) {
  if (!trackEntries.length) {
    return `<div class="artist-public-empty-section">Les sons publiés par cet artiste apparaîtront ici.</div>`;
  }

  return `
    <div class="artist-track-table-header" aria-hidden="true">
      <span>#</span><span>Titre</span><span>Artiste</span><span>Durée</span><span>Prix</span>
    </div>
    <div class="artist-track-list">
      ${trackEntries.map(({ track, pack }, index) => {
        const cover = artistFilePath(track.coverPack || pack.coverPack || pack.cover || pack.coverUrl);
        // Public artist view, just like Pack.js: ALWAYS request the protected
        // 30-second preview, never the purchased full audio or its ticket.
        const audio = pack?.id
          ? `${API_URL}/api/media/preview/${encodeURIComponent(pack.id)}/${encodeURIComponent(track.id || "single")}`
          : "";
        const previewLimit = Math.max(1, Math.min(30, artistSafeNumber(track.previewDuration, 30) || 30));
        const artistName = artistTrackCredit(track, pack);
        const duration = window.SonaraPackStats?.trackDuration(track) ?? "—";
        const destination = artistPackDestination(pack, track);
        const title = String(track.title || "Sans titre");

        return `
          <article class="artist-track-row" data-preview-limit="${previewLimit}" data-track-id="${artistEscape(track.id || "")}">
            <span class="artist-track-index">#${index + 1}</span>

            <div class="artist-track-title-column">
              <button class="artist-track-preview" type="button"
                ${audio ? `data-audio="${artistEscape(audio)}"` : "disabled"}
                aria-label="Écouter un extrait de ${artistEscape(title)}" aria-pressed="false">
                <span class="artist-track-cover-fallback" aria-hidden="true"><i data-lucide="music-2"></i></span>
                ${cover ? `<img class="artist-track-cover" src="${artistEscape(cover)}" alt="" loading="lazy">` : ""}
                <span class="artist-track-preview-symbol" aria-hidden="true"><i data-lucide="play"></i></span>
                <span class="artist-track-preview-time" aria-hidden="true">${previewLimit}</span>
              </button>
              <div class="artist-track-main">
                <p class="artist-track-title" data-user-content>${artistEscape(title)}</p>
                <p class="artist-track-credit-mobile" data-user-content>${artistEscape(artistName)}</p>
              </div>
            </div>

            <p class="artist-track-credit-desktop" data-user-content>${artistEscape(artistName)}</p>
            <span class="artist-track-duration">${artistEscape(duration)}</span>
            <a class="artist-track-price" href="${artistEscape(destination)}">${artistEscape(artistPrice(track.price ?? track.trackPrice ?? track.unitPrice))}</a>
            <span class="artist-track-error" role="alert" hidden>Preview indisponible. Réessayez.</span>
          </article>
        `;
      }).join("")}
    </div>
  `;
}

function artistPackDate(pack) {
  const date = new Date(pack.publishedAt || pack.createdAt || pack.moderatedAt || "");
  return Number.isFinite(date.getTime()) ? date.toLocaleDateString("fr-FR", { month: "long", year: "numeric" }) : "";
}

function renderPackCard(pack = {}) {
  const profile = getPackArtist(pack);
  const cover = artistFilePath(pack.coverPack || pack.cover || pack.coverUrl || pack.imagePack || pack.image);
  const avatar = artistFilePath(profile.avatar);

  return `
    <a class="artist-pack-card" href="${artistEscape(artistPackDestination(pack))}">
      <div class="artist-pack-cover sonara-pack-book-card">
        <span class="artist-pack-cover-fallback" aria-hidden="true">
          <i data-lucide="package"></i>
        </span>
        ${cover ? `<img class="sonara-pack-book-surface" src="${artistEscape(cover)}" data-sonara-book-cover="${artistEscape(cover)}" alt="Cover de ${artistEscape(pack.title || "Pack Sonara")}" loading="lazy">` : ""}
      </div>

      <p class="artist-pack-title" data-user-content>${artistEscape(pack.title || "Pack sans titre")}</p>
      <p class="artist-pack-date">${artistEscape(artistPackDate(pack))}</p>

      <div class="artist-pack-meta">
        <span class="artist-pack-avatar" aria-hidden="true">
          <span>${artistEscape(artistInitials(profile.name))}</span>
          ${avatar ? `<img src="${artistEscape(avatar)}" alt="" loading="lazy">` : ""}
        </span>
        <span class="artist-pack-artist" data-user-content>${artistEscape(profile.name)}</span>
        ${renderArtistRewardBadge(profile)}
      </div>
    </a>
  `;
}

function renderPackRail(packs = [], emptyMessage = "Aucun pack pour le moment.", railClass = "") {
  if (!packs.length) {
    return `<div class="artist-public-empty-section">${artistEscape(emptyMessage)}</div>`;
  }

  return `
    <div class="artist-pack-rail ${railClass}">
      ${packs.map(renderPackCard).join("")}
    </div>
  `;
}

function artistFollowAvailable() {
  const state = window.SonaraCommercial?.getState?.();
  return state?.environment === "local" && state.mode === "COMMERCIAL";
}
async function setupArtistFollow() {
  const button = artistContent.querySelector("[data-artist-follow]");
  const count = artistContent.querySelector("[data-artist-follow-count]");
  const status = artistContent.querySelector("[data-artist-follow-status]");
  if (!button || !count || !status || !publicArtist?.accountId) return;
  const endpoint = `${API_URL}/api/account/artist-follow/${encodeURIComponent(publicArtist.accountId)}`;
  const bell = artistContent.querySelector("[data-artist-notifications]");
  let following = false, notificationsEnabled = false, busy = false, loaded = false, canFollow = false;
  const translate = text => window.SonaraI18n?.t?.(text) || text;
  const showStatus = text => {
    status.textContent = text;
    status.hidden = !text;
    window.SonaraI18n?.refresh?.();
  };
  const apply = data => {
    loaded = true;
    canFollow = data.canFollow === true;
    following = data.following === true;
    button.setAttribute("aria-pressed", String(following));
    button.textContent = following ? "Abonné" : "S’abonner";
    button.disabled = !canFollow;
    if (bell) {
      notificationsEnabled = data.notificationsEnabled === true;
      bell.hidden = !canFollow || !following;
      bell.setAttribute("aria-pressed", String(notificationsEnabled));
      bell.setAttribute("aria-label", notificationsEnabled ? "Désactiver les notifications" : "Activer les notifications");
      bell.title = bell.getAttribute("aria-label");
      bell.querySelector("[data-bell-off]").hidden = notificationsEnabled;
    }
    count.querySelector("strong").textContent = String(data.followers || 0);
    showStatus(canFollow ? "" : "Vous ne pouvez pas vous abonner à votre propre profil.");
  };
  async function load() {
    if (busy) return;
    busy = true;
    button.disabled = true;
    button.textContent = "Chargement…";
    showStatus("");
    try {
      const res = await fetch(endpoint, {cache:"no-store"});
      if (!res.ok) throw Error("Follow state unavailable");
      const data = await res.json();
      if (data.success !== true || typeof data.canFollow !== "boolean") throw Error("Invalid follow state");
      apply(data);
    } catch (_) {
      loaded = false;
      button.textContent = "Réessayer";
      button.disabled = false;
      showStatus("Impossible de mettre à jour cet abonnement.");
    } finally { busy = false; }
  }
  async function update(payload) {
    if (busy || !loaded || !canFollow) return;
    busy = true;
    button.disabled = true;
    if (bell) bell.disabled = true;
    try {
      const res = await fetch(endpoint, {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(payload)});
      if (!res.ok) throw Error("Follow request failed");
      const data = await res.json();
      if (data.success !== true || typeof data.canFollow !== "boolean") throw Error("Invalid follow state");
      apply(data);
      window.dispatchEvent(new Event("sonara:artist-follow-changed"));
    } catch (_) {
      showStatus("Impossible de mettre à jour cet abonnement.");
    } finally { busy = false; button.disabled = !canFollow; if (bell) bell.disabled = false; }
  }
  button.addEventListener("click", () => {
    if (!loaded) { load(); return; }
    if (following && !window.confirm(translate("Se désabonner de cet artiste ?"))) return;
    update({following:!following});
  });
  bell?.addEventListener("click", () => update({notificationsEnabled:!notificationsEnabled}));
  await load();
}

function renderArtistPage() {
  applyArtistProfileBackdrop(publicArtist);
  const tracks = flattenArtistTracks(artistPacks);
  const discoveryPacks = resolveDiscoveryPacks(
    artistCatalogue,
    publicArtist.accountId
  );
  const featuredTracks = artistBestTracks(tracks);
  const firstTrack = featuredTracks[0] || null;
  const rankedPacks = [...artistPacks].sort((a,b) => artistSafeNumber(b.downloadCount ?? b.downloads ?? b.stats?.downloads) - artistSafeNumber(a.downloadCount ?? a.downloads ?? a.stats?.downloads) || Date.parse(b.publishedAt || b.createdAt || 0) - Date.parse(a.publishedAt || a.createdAt || 0));

  const followAvailable = artistFollowAvailable();
  artistContent.classList.toggle("is-artist-follow-v1", followAvailable);
  artistContent.innerHTML = `
    <section class="artist-public-hero sonara-stats-hero" data-sonara-stats-hero>
      <button class="artist-public-back" type="button" aria-label="Retour">
        <i data-lucide="chevron-left"></i>
      </button>

      <div class="artist-public-photo" data-sonara-stats-cover-surface tabindex="0" role="group" aria-label="Photo et statistiques de l’artiste">
        ${renderArtistPhoto(publicArtist)}
        ${window.SonaraPackStats?.renderArtistCover(artistPacks, publicArtist.name) || ""}
        ${window.SonaraPackStats?.renderNav("cover") || ""}
      </div>

      <div class="artist-public-identity">
        <p class="artist-public-eyebrow">ARTISTE SONARA PACK</p>

        <div class="artist-public-name-row">
          ${renderArtistMiniAvatar(publicArtist)}
          <h1 class="artist-public-name" data-user-content>${artistEscape(publicArtist.name)}</h1>
        </div>
        ${renderArtistRewardTitle(publicArtist)}

        <div class="artist-public-stats">
          <span>${tracks.length} ${tracks.length > 1 ? "sons" : "son"}</span>
          <span>${artistPacks.length} ${artistPacks.length > 1 ? "packs" : "pack"}</span>
          ${followAvailable ? `<span data-artist-follow-count><strong>—</strong> <span>Abonnés</span></span>` : ""}
        </div>

        ${publicArtist.biography
          ? `<p class="artist-public-biography" data-user-content>${artistEscape(publicArtist.biography)}</p>`
          : ""
        }

        <div class="artist-public-actions">
          ${followAvailable ? `<button type="button" class="artist-subscribe-button" data-artist-follow aria-pressed="false" disabled>S’abonner</button><button type="button" class="artist-subscribe-button artist-follow-bell" data-artist-notifications aria-pressed="false" aria-label="Activer les notifications" hidden><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/><path data-bell-off d="M3 3l18 18"/></svg></button>` : ""}
          ${!followAvailable && firstTrack
            ? `<button class="artist-public-play-all" type="button" data-play-first>
                <i data-lucide="play"></i>
                Écouter
              </button>`
            : ""
          }

        </div>
        ${followAvailable ? `<p class="artist-follow-status" data-artist-follow-status role="status" hidden></p>` : ""}
      </div>
      ${window.SonaraPackStats?.renderArtistHero(artistPacks, publicArtist.name) || ""}
      ${window.SonaraPackStats?.renderNav("desktop") || ""}
    </section>

    <section class="artist-public-section" data-artist-tracks>
      <header class="artist-public-section-header">
        <div class="artist-public-section-copy">
          <h2>Sons</h2>
        </div>
      </header>
      ${renderTrackRows(featuredTracks.slice(0, 3))}
      ${featuredTracks.length > 3 ? `<button type="button" class="artist-expand" data-expand-tracks aria-expanded="false">Tout voir <i data-lucide="chevron-down"></i></button>` : ""}
    </section>

    <section class="artist-public-section">
      <header class="artist-public-section-header">
        <div class="artist-public-section-copy">
          <h2>Discographie</h2>
          <button class="artist-expand artist-expand-inline" data-expand-packs type="button" aria-expanded="false">Tout voir <i data-lucide="chevron-down"></i></button>
        </div>
      </header>
      <div class="artist-rail-wrap">
        <div class="artist-rail-arrows">
          <button type="button" data-rail-prev aria-label="Précédent"><i data-lucide="chevron-left"></i></button>
          <button type="button" data-rail-next aria-label="Suivant"><i data-lucide="chevron-right"></i></button>
        </div>
        ${renderPackRail(rankedPacks.slice(0,12), "La discographie de cet artiste arrivera ici.", "artist-discography-rail")}
      </div>
    </section>

    <section class="artist-public-section">
      <header class="artist-public-section-header">
        <div class="artist-public-section-copy">
          <h2>À découvrir sur Sonara Pack</h2>
        </div>
      </header>
      <div class="artist-rail-wrap">
        <div class="artist-rail-arrows">
          <button type="button" data-rail-prev aria-label="Précédent"><i data-lucide="chevron-left"></i></button>
          <button type="button" data-rail-next aria-label="Suivant"><i data-lucide="chevron-right"></i></button>
        </div>
        ${renderPackRail(discoveryPacks, "Les prochains packs du catalogue apparaîtront ici.", "artist-discovery-rail")}
      </div>
    </section>
  `;

  artistContent.querySelector(".artist-public-back")
    ?.addEventListener("click", () => {
      if (window.history.length > 1) {
        window.history.back();
      } else {
        window.location.href = "/home.html";
      }
    });

  const tracksSection = artistContent.querySelector("[data-artist-tracks]");
  artistContent.querySelector("[data-expand-tracks]")?.addEventListener("click", event => {
    const button = event.currentTarget;
    const expanded = button.getAttribute("aria-expanded") !== "true";
    stopArtistPreview();
    tracksSection.querySelector(".artist-track-table-header")?.remove();
    tracksSection.querySelector(".artist-track-list").outerHTML = renderTrackRows(expanded ? featuredTracks : featuredTracks.slice(0, 3)).trim();
    button.setAttribute("aria-expanded", String(expanded));
    button.innerHTML = expanded ? 'Réduire <i data-lucide="chevron-up"></i>' : 'Tout voir <i data-lucide="chevron-down"></i>';
    setupPreviewPlayers(); refreshArtistIcons();
  });
  artistContent.querySelector("[data-expand-packs]")?.addEventListener("click", event => {
    const button = event.currentTarget;
    const expanded = button.getAttribute("aria-expanded") !== "true";
    const rail = artistContent.querySelector(".artist-discography-rail");
    rail.innerHTML = (expanded ? rankedPacks : rankedPacks.slice(0,12)).map(renderPackCard).join("");
    rail.classList.toggle("is-expanded", expanded);
    button.setAttribute("aria-expanded", String(expanded));
    button.innerHTML = expanded ? 'Réduire <i data-lucide="chevron-up"></i>' : 'Tout voir <i data-lucide="chevron-down"></i>';
    refreshArtistIcons();
  });
  artistContent.querySelectorAll("[data-rail-prev], [data-rail-next]").forEach(button => button.addEventListener("click", () => {
    const rail = button.closest(".artist-rail-wrap").querySelector(".artist-pack-rail");
    rail.scrollBy({left: (button.hasAttribute("data-rail-next") ? 1 : -1) * rail.clientWidth * .85, behavior: "smooth"});
  }));
  setupPreviewPlayers();

  artistContent.querySelector("[data-play-first]")
    ?.addEventListener("click", () => {
      artistContent.querySelector(".artist-track-preview:not(:disabled)")?.click();
    });

  refreshArtistIcons();
}

function setupArtistImageFallbacks() {
  artistContent
    .querySelectorAll(
      ".artist-public-photo img, .artist-public-mini-avatar img, .artist-track-cover, .artist-pack-cover img, .artist-pack-avatar img"
    )
    .forEach((image) => {
      image.addEventListener(
        "error",
        () => image.remove(),
        { once: true }
      );
    });
}

function updateArtistPreviewButton(button, playing, limit) {
  button.classList.toggle("is-playing", playing);
  button.setAttribute("aria-pressed", String(playing));
  const symbol = button.querySelector(".artist-track-preview-symbol");
  if (symbol) symbol.innerHTML = `<i data-lucide="${playing ? "pause" : "play"}"></i>`;
  const timer = button.querySelector(".artist-track-preview-time");
  if (timer) timer.textContent = String(limit);
  refreshArtistIcons();
}

function stopArtistPreview(reset = true) {
  if (!activePreview) return;
  const { audio, button, row, limit, onTimeUpdate, onEnded, onError } = activePreview;
  activePreview = null;
  audio.pause();
  audio.removeEventListener("timeupdate", onTimeUpdate);
  audio.removeEventListener("ended", onEnded);
  audio.removeEventListener("error", onError);
  if (reset) { try { audio.currentTime = 0; } catch {} }
  row?.classList.remove("is-playing");
  updateArtistPreviewButton(button, false, limit);
}

function setupPreviewPlayers() {
  artistContent.querySelectorAll(".artist-track-row").forEach((row) => {
    const button = row.querySelector(".artist-track-preview[data-audio]");
    if (!button) return;

    // Identical Pack.js pattern: the track row can be tapped, while links
    // (the pack price) never trigger playback. Desktop cover click works too.
    row.addEventListener("click", (event) => {
      if (event.target.closest("button, a")) return;
      button.click();
    });

    button.addEventListener("click", () => {
      if (activePreview?.button === button) {
        stopArtistPreview();
        return;
      }
      stopArtistPreview();
      const limit = Math.max(1, Math.min(30, artistSafeNumber(row.dataset.previewLimit, 30)));
      const audio = new Audio(button.dataset.audio);
      audio.preload = "metadata";
      const feedback = row.querySelector(".artist-track-error");
      if (feedback) feedback.hidden = true;
      row.classList.add("is-playing");
      updateArtistPreviewButton(button, true, limit);

      const onTimeUpdate = () => {
        if (!activePreview || activePreview.audio !== audio) return;
        const timer = button.querySelector(".artist-track-preview-time");
        if (timer) timer.textContent = String(Math.max(0, Math.ceil(limit - audio.currentTime)));
        if (audio.currentTime >= limit) stopArtistPreview();
      };
      const onEnded = () => stopArtistPreview();
      const onError = () => {
        if (activePreview?.audio !== audio) return;
        stopArtistPreview();
        if (feedback) feedback.hidden = false;
      };
      activePreview = { audio, button, row, limit, onTimeUpdate, onEnded, onError };
      audio.addEventListener("timeupdate", onTimeUpdate);
      audio.addEventListener("ended", onEnded);
      audio.addEventListener("error", onError);

      // iPhone Safari requires play() directly within the click gesture.
      // No fetch or metadata await before starting the public preview.
      audio.play().catch(onError);
    });
  });
}

async function loadPublicArtist() {
  if (!requestedArtistId) {
    renderArtistFailure(
      "Artiste introuvable",
      "Aucun identifiant artiste n'a été fourni."
    );
    return;
  }

  try {
    await window.SonaraCommercial?.ready?.();

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), ARTIST_PUBLIC_REQUEST_TIMEOUT);
    let response;
    try {
      response = await fetch(`${API_URL}/api/packs`, {
        method: "GET",
        cache: "no-store",
        headers: { Accept: "application/json" },
        signal: controller.signal
      });
    } finally {
      window.clearTimeout(timeoutId);
    }

    const data = await response.json();

    if (!response.ok || !Array.isArray(data)) {
      throw new Error(data?.message || data?.error || "Catalogue indisponible.");
    }

    artistCatalogue = data.filter((pack) =>
      String(pack?.status || "").toLowerCase() === "approved" &&
      pack?.moderationHidden !== true
    );

    artistPacks = artistCatalogue.filter((pack) =>
      getPackArtistId(pack) === requestedArtistId
    );

    if (!artistPacks.length) {
      renderArtistFailure(
        "Profil indisponible",
        "Aucun contenu public de cet artiste n'est disponible pour le moment."
      );
      return;
    }

    publicArtist = getPackArtist(artistPacks[0]);
    updateArtistSeo(publicArtist);

    renderArtistPage();
    setupArtistFollow();
  } catch (error) {
    console.error("Erreur profil artiste public :", error);
    renderArtistFailure(
      "Impossible d'ouvrir ce profil",
      "Sonara Pack n'arrive pas à charger la discographie pour le moment."
    );
  }
}

window.addEventListener("beforeunload", () => stopArtistPreview(false));
document.addEventListener("visibilitychange", () => {
  if (document.hidden) stopArtistPreview(true);
});

setupArtistNavigation();
refreshArtistIcons();
loadPublicArtist();
