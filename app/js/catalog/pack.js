
function packArtistRewardBadgeMarkup(profile = {}) {
  const rewards = Array.isArray(profile?.artistRewards) ? profile.artistRewards : [];
  const reward = rewards.find((item) => item?.type === "BADGE_AND_TITLE" && item?.badgeImage);
  if (!reward) return "";
  return `<img class="pack-artist-reward-badge" src="${getFilePath(reward.badgeImage)}" alt="${reward.badgeLabel || reward.title || "Badge artiste"}" title="${reward.title || ""}">`;
}

function showPopup({ type = "info", title = "", message = "" }) {
  const oldPopup = document.querySelector(".sonara-popup-overlay");
  if (oldPopup) oldPopup.remove();

  const popup = document.createElement("div");
  popup.className = "sonara-popup-overlay";

  popup.innerHTML = `
    <div class="sonara-popup ${type}">
      <h3>${title}</h3>
      <p>${message}</p>
      <button class="sonara-popup-btn">OK</button>
    </div>
  `;

  document.body.appendChild(popup);
  window.SonaraI18n?.refresh?.();

  popup.querySelector(".sonara-popup-btn").addEventListener("click", () => {
    popup.remove();
  });
}

let selectedPackId = null;
let selectedTrackId = null;
let selectedPurchaseType = null;
let selectedPlaylistLicenseManifest = [];

/*
  Le titre principal du pack garde sa taille CSS normale tant qu'elle tient.
  Si le titre devient long, Sonara réduit automatiquement la police jusqu'à
  un seuil lisible. Contrairement aux cartes du catalogue, le titre complet
  reste toujours visible sur la page Pack : aucune ellipse ici.
*/
let packTitleFitFrame = 0;

function fitPackPageTitle() {
  const titleElement = document.querySelector("body.pack-page .pack-info > .title");
  if (!(titleElement instanceof HTMLElement)) return;

  titleElement.style.removeProperty("font-size");

  const baseStyle = window.getComputedStyle(titleElement);
  const baseSize = Number.parseFloat(baseStyle.fontSize);

  if (!Number.isFinite(baseSize) || baseSize <= 0 || titleElement.clientWidth <= 0) {
    return;
  }

  const isMobile = window.innerWidth < 900;
  const targetLines = isMobile ? 3 : 2;
  const minimumSize = Math.max(isMobile ? 22 : 24, baseSize * 0.58);

  const lineCount = () => {
    const style = window.getComputedStyle(titleElement);
    const lineHeight = Number.parseFloat(style.lineHeight) ||
      (Number.parseFloat(style.fontSize) * 1.05);
    return lineHeight > 0 ? titleElement.scrollHeight / lineHeight : 1;
  };

  if (lineCount() <= targetLines + 0.05) {
    return;
  }

  let low = minimumSize;
  let high = baseSize;

  for (let index = 0; index < 8; index += 1) {
    const candidate = (low + high) / 2;
    titleElement.style.setProperty("font-size", `${candidate}px`, "important");

    if (lineCount() <= targetLines + 0.05) {
      low = candidate;
    } else {
      high = candidate;
    }
  }

  titleElement.style.setProperty("font-size", `${low.toFixed(2)}px`, "important");
}

function schedulePackPageTitleFit() {
  window.cancelAnimationFrame(packTitleFitFrame);
  packTitleFitFrame = window.requestAnimationFrame(fitPackPageTitle);
}

window.addEventListener("resize", schedulePackPageTitleFit, { passive: true });

if (document.fonts?.ready) {
  document.fonts.ready.then(schedulePackPageTitleFit).catch(() => {});
}

const PACK_LICENSE_PERMISSION_LABELS = {
  personalProjects: "Projets personnels",
  commercialProjects: "Projets commerciaux",
  monetization: "Monétisation",
  socialMedia: "Réseaux sociaux",
  videoFilm: "Vidéos et films",
  advertising: "Publicités",
  gamesApps: "Jeux et applications",
  podcasts: "Podcasts",
  liveStreaming: "Live et streaming",
  clientWork: "Travail client",
  soundEditing: "Modification dans un DAW",
  unlimitedProjects: "Projets illimités"
};

const PACK_LICENSE_RESTRICTION_LABELS = {
  standaloneResale: "Revente isolée",
  redistribution: "Partage ou redistribution",
  musicPlatformUpload: "Upload musical autonome",
  contentIdRegistration: "Enregistrement Content ID",
  sublicensing: "Sous-licence",
  misleadingOwnership: "Fausse propriété"
};

const PACK_DEFAULT_LICENSE = {
  version: 1,
  name: "Licence standard Sonara",
  creditRequired: false,
  permissions: Object.fromEntries(
    Object.keys(PACK_LICENSE_PERMISSION_LABELS).map((key) => [key, true])
  ),
  restrictions: Object.fromEntries(
    Object.keys(PACK_LICENSE_RESTRICTION_LABELS).map((key) => [key, true])
  ),
  customPermissions: [],
  customRestrictions: [],
  customTerms: ""
};

function escapePackLicenseHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function normalizePackLicense(value) {
  const source = value && typeof value === "object" ? value : {};
  return {
    ...PACK_DEFAULT_LICENSE,
    ...source,
    permissions: {
      ...PACK_DEFAULT_LICENSE.permissions,
      ...(source.permissions || {})
    },
    restrictions: {
      ...PACK_DEFAULT_LICENSE.restrictions,
      ...(source.restrictions || {})
    },
    customPermissions: Array.isArray(source.customPermissions)
      ? source.customPermissions.filter(Boolean)
      : [],
    customRestrictions: Array.isArray(source.customRestrictions)
      ? source.customRestrictions.filter(Boolean)
      : []
  };
}

function packLicenseList(labels, states, customItems) {
  return [
    ...Object.entries(labels)
      .filter(([key]) => Boolean(states?.[key]))
      .map(([, label]) => label),
    ...(Array.isArray(customItems) ? customItems : [])
  ];
}


function playlistLicenseSignature(licenseValue = {}) {
  const license = normalizePackLicense(licenseValue);
  return JSON.stringify({
    version: Number(license.version || 1),
    name: String(license.name || ""),
    creditRequired: Boolean(license.creditRequired),
    permissions: license.permissions,
    restrictions: license.restrictions,
    customPermissions: license.customPermissions,
    customRestrictions: license.customRestrictions,
    customTerms: String(license.customTerms || "")
  });
}

function buildPlaylistLicenseManifest(pack = {}) {
  return (Array.isArray(pack?.tracks) ? pack.tracks : []).map((track) => ({
    packId: String(track?.sourcePackId || track?.packId || ""),
    trackId: String(track?.sourceTrackId || track?.id || ""),
    licenseId: String(track?.license?.id || ""),
    licenseVersion: Number(track?.license?.version || 1)
  }));
}

function renderPurchaseDurationBadge(duration = 'perpetual') {
  const badge = document.querySelector('[data-sonara-purchase-duration-badge]');
  if (!badge) return;
  const label = window.SonaraLicenseDuration?.labels?.[duration];
  badge.innerHTML = duration !== 'perpetual' && label
    ? `<i data-lucide="clock"></i><strong><b data-i18n-whole-text>Durée</b> : <b data-i18n-whole-text>${escapePackLicenseHtml(label)}</b></strong>`
    : '<i data-lucide="infinity"></i>Durée permanente';
}

function renderPlaylistLicenseNotice(pack) {
  renderPurchaseDurationBadge();
  const termNotice=document.querySelector("[data-sonara-purchase-duration]");if(termNotice){termNotice.hidden=true;termNotice.innerHTML='';}
  const tracks = Array.isArray(pack?.tracks) ? pack.tracks : [];
  const normalized = tracks.map((track) => ({ track, license: normalizePackLicense(track?.license) }));
  const groups = new Map();

  normalized.forEach(({ track, license }) => {
    const signature = playlistLicenseSignature(track?.license);
    const current = groups.get(signature) || { license, tracks: [] };
    current.tracks.push(track);
    groups.set(signature, current);
  });

  const permissionKeys = Object.keys(PACK_LICENSE_PERMISSION_LABELS);
  const restrictionKeys = Object.keys(PACK_LICENSE_RESTRICTION_LABELS);
  const commonPermissions = permissionKeys.filter((key) =>
    normalized.length > 0 && normalized.every(({ license }) => Boolean(license.permissions?.[key]))
  );
  const applicableRestrictions = restrictionKeys.filter((key) =>
    normalized.some(({ license }) => Boolean(license.restrictions?.[key]))
  );

  const title = document.getElementById("licenseNoticeTitle");
  const packLabel = document.querySelector(".notice-license-pack");
  const permissionList = document.querySelector(".notice-license-permissions");
  const restrictionList = document.querySelector(".notice-license-restrictions");
  const details = document.querySelector(".notice-license-details");
  const credit = document.querySelector(".notice-license-credit");
  const confirmation = document.querySelector(".notice-license-confirmation");
  const price = document.querySelector(".notice-license-price");
  const summary = document.querySelector(".notice-playlist-license-summary");
  const intro = document.querySelector(".notice-playlist-license-intro");
  const groupList = document.querySelector(".notice-playlist-license-groups");
  const trackList = document.querySelector(".notice-playlist-license-tracks");
  const detailBox = document.querySelector(".notice-playlist-license-details");
  const toggle = document.querySelector(".notice-playlist-license-toggle");

  selectedPlaylistLicenseManifest = buildPlaylistLicenseManifest(pack);
  if (title) title.textContent = "Licences de la playlist";
  if (packLabel) packLabel.textContent = `${tracks.length} titres`;
  if (price) {
    const displayedPrice = displayPriceWithEuro(pack?.price || pack?.packPrice || pack?.totalPrice) || "Prix indisponible";
    price.textContent = isPreV1CommercialMode() ? `Prix prévu : ${displayedPrice}` : displayedPrice;
  }
  if (permissionList) {
    permissionList.innerHTML = commonPermissions.length
      ? commonPermissions.map((key) => `<li>${escapePackLicenseHtml(PACK_LICENSE_PERMISSION_LABELS[key])}</li>`).join("")
      : "<li>Consultez le détail : les droits diffèrent selon les titres.</li>";
  }
  if (restrictionList) {
    restrictionList.innerHTML = applicableRestrictions.length
      ? applicableRestrictions.map((key) => `<li>${escapePackLicenseHtml(PACK_LICENSE_RESTRICTION_LABELS[key])}</li>`).join("")
      : "<li>Aucune restriction standard supplémentaire.</li>";
  }
  if (details) details.hidden = true;
  if (credit) credit.hidden = !normalized.some(({ license }) => license.creditRequired);
  if (confirmation) confirmation.textContent = "Une seule acceptation valide les licences de tous les titres de cette playlist. Chaque licence reste enregistrée séparément avec sa version.";
  if (summary) summary.hidden = false;
  if (intro) intro.textContent = "Sonara regroupe ici les licences pour éviter de vous faire accepter chaque titre un par un.";
  if (groupList) {
    groupList.innerHTML = [...groups.values()].map(({ license, tracks: groupTracks }) =>
      `<li><strong>${escapePackLicenseHtml(license.name || "Licence Sonara")}</strong><span>${groupTracks.length} titre${groupTracks.length > 1 ? "s" : ""} · v${Number(license.version || 1)}</span></li>`
    ).join("");
  }
  if (trackList) {
    trackList.innerHTML = tracks.map((track) =>
      `<li><span>${escapePackLicenseHtml(track.title || "Track Sonara")}</span><span>${escapePackLicenseHtml(typeof track?.artist === "string" ? track.artist : (track?.artist?.name || track?.artistName || "Artiste"))}</span><strong>${escapePackLicenseHtml(track?.license?.name || "Licence Sonara")} · v${Number(track?.license?.version || 1)}</strong></li>`
    ).join("");
  }
  if (detailBox) detailBox.hidden = true;
  if (toggle) {
    toggle.setAttribute("aria-expanded", "false");
    toggle.textContent = "Voir le détail des licences";
  }

  if (window.lucide) lucide.createIcons();
  window.SonaraI18n?.refresh?.();
}

function renderPackLicenseNotice(pack, selectedItem = null) {
  selectedPlaylistLicenseManifest = [];
  const playlistSummary = document.querySelector(".notice-playlist-license-summary");
  if (playlistSummary) playlistSummary.hidden = true;
  const license = normalizePackLicense(pack?.license);
  const permissions = packLicenseList(
    PACK_LICENSE_PERMISSION_LABELS,
    license.permissions,
    license.customPermissions
  );
  const restrictions = packLicenseList(
    PACK_LICENSE_RESTRICTION_LABELS,
    license.restrictions,
    license.customRestrictions
  );
  const itemTitle = selectedItem && selectedItem !== pack
    ? `${selectedItem.title || "Track"} — ${pack?.title || pack?.name || "Pack Sonara"}`
    : (pack?.title || pack?.name || "Pack Sonara");

  const packLabel = document.querySelector(".notice-license-pack");
  const title = document.getElementById("licenseNoticeTitle");
  const permissionList = document.querySelector(".notice-license-permissions");
  const restrictionList = document.querySelector(".notice-license-restrictions");
  const details = document.querySelector(".notice-license-details");
  const customTerms = document.querySelector(".notice-license-custom");
  const credit = document.querySelector(".notice-license-credit");
  const price = document.querySelector(".notice-license-price");
  const confirmation = document.querySelector(".notice-license-confirmation");

  const termEnabled=window.SonaraLicenseDuration?.localMode?.() && !pack.isAutoPlaylist && ['', 'audio'].includes(String(pack.contentType||'audio').toLowerCase());
  const purchaseDuration = termEnabled
    ? window.SonaraLicenseDuration.term(pack, selectedItem && selectedItem !== pack ? selectedItem.id : null)
    : 'perpetual';
  renderPurchaseDurationBadge(purchaseDuration);
  let termNotice=document.querySelector('[data-sonara-purchase-duration]');
  if(!termNotice && confirmation){termNotice=document.createElement('div');termNotice.dataset.sonaraPurchaseDuration='';confirmation.before(termNotice);}
  if(termNotice){termNotice.hidden=!termEnabled;termNotice.innerHTML=termEnabled?`<p data-i18n-whole-text>${escapePackLicenseHtml(window.SonaraLicenseDuration.ruleText)}</p>`:'';}
  let platformNotice = document.querySelector("[data-sonara-purchase-platforms]");
  if (!platformNotice && confirmation) {
    platformNotice = document.createElement("p");
    platformNotice.dataset.sonaraPurchasePlatforms = "";
    confirmation.before(platformNotice);
  }
  if (platformNotice) {
    const labels = {youtube:"YouTube",tiktok:"TikTok",instagram:"Instagram",twitch:"Twitch"};
    const allowed = Array.isArray(license.allowedPlatforms)
      ? license.allowedPlatforms.filter(key => Object.hasOwn(labels, key)).map(key => labels[key]) : null;
    platformNotice.hidden = !termEnabled || allowed === null;
    platformNotice.textContent = allowed ? "Plateformes autorisées parmi YouTube, TikTok, Instagram et Twitch : " +
      (allowed.join(", ") || "aucune") + "." : "";
  }
  if (title) title.textContent = license.name || "Licence d’utilisation";
  if (packLabel) packLabel.textContent = itemTitle;
  if (price) {
    const displayedPrice = displayPriceWithEuro(
      selectedItem?.price ??
      selectedItem?.trackPrice ??
      selectedItem?.unitPrice ??
      pack?.price ??
      pack?.packPrice ??
      pack?.totalPrice
    ) || "Prix indisponible";

    price.textContent = isPreV1CommercialMode()
      ? `Prix prévu : ${displayedPrice}`
      : displayedPrice;
  }

  if (confirmation) {
    confirmation.textContent = isPreV1CommercialMode()
      ? "En acceptant, cette licence sera associée à votre téléchargement."
      : "En acceptant, vous confirmez avoir lu cette licence. La version acceptée sera associée à votre achat.";
  }
  if (permissionList) {
    permissionList.innerHTML = permissions.length
      ? permissions.map((item) => `<li>${escapePackLicenseHtml(item)}</li>`).join("")
      : "<li>Aucune utilisation supplémentaire n’est accordée.</li>";
  }
  if (restrictionList) {
    restrictionList.innerHTML = restrictions.length
      ? restrictions.map((item) => `<li>${escapePackLicenseHtml(item)}</li>`).join("")
      : "<li>Aucune restriction personnalisée supplémentaire.</li>";
  }
  if (details && customTerms) {
    const hasTerms = Boolean(String(license.customTerms || "").trim());
    details.hidden = !hasTerms;
    customTerms.textContent = hasTerms ? license.customTerms : "";
  }
  if (credit) credit.hidden = !license.creditRequired;

  if (window.lucide) lucide.createIcons();
  window.SonaraI18n?.refresh?.();
}

function fitPackLicenseTitle() {
  const title = document.getElementById("licenseNoticeTitle");
  if (!title) return;
  title.style.removeProperty("--license-title-fit");
  if (!title.clientWidth || !title.textContent.trim()) return;

  const start = parseFloat(window.getComputedStyle(title).fontSize);
  const root = parseFloat(window.getComputedStyle(document.documentElement).fontSize);
  const min = Math.min(start, Math.max(16, 1.125 * (root || 16)));
  if (!Number.isFinite(start)) return;

  // Aim for two lines but never truncate, including when zoom makes the column narrow.
  let size = start;
  while (title.scrollHeight > size * 1.05 * 2 + 1 && size > min) {
    size = Math.max(min, size - 1);
    title.style.setProperty("--license-title-fit", size + "px");
  }
}

window.addEventListener("resize", fitPackLicenseTitle, { passive: true });
function openPackLicenseNotice(selectedItem = null) {
  if (packData?.isAutoPlaylist && (!selectedItem || selectedItem === packData)) {
    renderPlaylistLicenseNotice(packData);
  } else {
    renderPackLicenseNotice(packData, selectedItem);
  }
  const overlay = document.querySelector(".notice-overlay");
  if (!overlay) return;
  overlay.style.display = "flex";
  document.body.classList.add("license-modal-open");
  fitPackLicenseTitle();
  document.fonts?.ready?.then(fitPackLicenseTitle);
  overlay.querySelector(".notice-close")?.focus();
}

function closePackLicenseNotice() {
  const overlay = document.querySelector(".notice-overlay");
  if (overlay) overlay.style.display = "none";
  document.body.classList.remove("license-modal-open");
}

function getStoredPackProfile() {
  const rawProfile = localStorage.getItem("sonaraProfile");

  if (!rawProfile) {
    return null;
  }

  try {
    return JSON.parse(rawProfile);
  } catch (error) {
    console.error("Profil Sonara local invalide :", error);
    return null;
  }
}


const PACK_REQUEST_TIMEOUT = 60000;

function updatePackLoading(progress, message) {
  const loader = document.querySelector(".my-pack-page-loader");
  const fill = loader?.querySelector(".my-pack-loader-progress-fill");
  const label = loader?.querySelector(".my-pack-loader-message");
  const value = Math.min(100, Math.max(0, Number(progress) || 0));

  if (fill) fill.style.width = `${value}%`;
  if (label && message) label.textContent = message;
  loader?.setAttribute("aria-valuenow", String(value));
}

function finishPackLoading(message = "Pack prêt") {
  updatePackLoading(100, message);
  const loader = document.querySelector(".my-pack-page-loader");
  const content = document.querySelector(".my-pack-loaded-content");
  // There is no artificial minimum loading time: show the pack as soon as the
  // server has returned and rendering has finished.
  content?.classList.add("is-ready");
  loader?.classList.add("is-hidden");
  window.setTimeout(() => loader?.remove(), 450); // CSS fade, not a navigation wait.
}

function isFreeCatalogItem(item = {}) {
  return (
    item.isFree === true ||
    ["gratuit", "free"].includes(String(item.price || "").trim().toLowerCase())
  );
}

function getCommercialState() {
  return window.SonaraCommercial?.getState?.() || {
    mode: "PRE_V1",
    paymentsActive: false,
    freeAcquisitionEnabled: true
  };
}

function isPreV1CommercialMode() {
  return getCommercialState().mode === "PRE_V1";
}

function displayPreV1TrackAction(track = {}) {
  if (!isPreV1CommercialMode()) {
    return displayPriceWithEuro(track.price || track.trackPrice || track.unitPrice);
  }

  return "Gratuit";
}

async function downloadAutoPlaylistPreparedFiles(downloads = []) {
  for (const item of downloads) {
    const response = await fetch(`${API_URL}${item.fileUrl}`, { cache: "no-store" });
    if (!response.ok) throw new Error("Téléchargement impossible.");

    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${String(item.title || "sonara-track").replace(/[^a-z0-9._-]+/gi, "-")}.zip`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  }
}

async function acquireAutoPlaylist(profile, commercialState) {
  const userId = String(profile?.accountId || profile?.id || "").trim();
  if (!userId) {
    showPopup({ type: "error", title: "Compte introuvable", message: "Reconnecte-toi puis réessaie." });
    return;
  }

  if (commercialState?.paymentsActive === true) {
    showPopup({
      type: "info",
      title: packData?.title || "Playlist Sonara",
      message: "Le paiement multi-artistes reste verrouillé tant que le checkout playlist V1 n’est pas activé."
    });
    return;
  }

  const response = await fetch(`${API_URL}/api/auto-playlists/${encodeURIComponent(packData.id)}/acquire`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      userId,
      licensesAccepted: true,
      licenseManifest: selectedPlaylistLicenseManifest
    })
  });
  const data = await response.json().catch(() => ({}));

  if (!response.ok || data.success !== true) {
    if (data.code === "PLAYLIST_LICENSES_CHANGED") {
      showPopup({
        type: "info",
        title: "Licences mises à jour",
        message: "Une licence a changé depuis l’ouverture de la playlist. Recharge la page pour consulter la nouvelle version avant de continuer."
      });
      closePackLicenseNotice();
      return;
    }
    throw new Error(data.message || "Playlist indisponible.");
  }

  await downloadAutoPlaylistPreparedFiles(Array.isArray(data.downloads) ? data.downloads : []);
  closePackLicenseNotice();
  showPopup({
    type: "info",
    title: packData?.title || "Playlist Sonara",
    message: "Playlist ajoutée à votre bibliothèque. Les statistiques ont été attribuées à chaque artiste."
  });
}

async function startStripePayment() {
  console.log("====================================");
  console.log("🟢 [FRONT 1] startStripePayment lancé");

  try {
    const commercialState = await window.SonaraCommercial?.ready?.() || getCommercialState();
    if (commercialState.confirmedByApi !== true) {
      showPopup({ type: "error", title: "Paiement indisponible", message: "Impossible de vérifier le mode Sonara. Démarre le serveur LOCAL et réessaie." });
      return;
    }
    const rawProfile = localStorage.getItem("sonaraProfile");

    console.log("🟢 [FRONT 2] rawProfile :", rawProfile);

    if (!rawProfile) {
      console.log("🔴 [STOP FRONT] Aucun profil localStorage");
      showPopup({
        type: "error",
        title: "Profil introuvable",
        message: "Reconnecte-toi puis réessaie."
      });
      return;
    }

    const profile = JSON.parse(rawProfile);

    if (packData?.isAutoPlaylist && !selectedTrackId) {
      await acquireAutoPlaylist(profile, commercialState);
      return;
    }

    console.log("🟢 [FRONT 3] Profile parsé :", profile);
    console.log("profile.id :", profile?.id);

    console.log("🟢 [FRONT 4] Sélection actuelle");
    console.log("selectedPackId :", selectedPackId);
    console.log("selectedTrackId :", selectedTrackId);
    console.log("selectedPurchaseType :", selectedPurchaseType);

    if (!selectedPackId) {
      console.log("🔴 [STOP FRONT] selectedPackId manquant");

      showPopup({
        type: "error",
        title: "Pack introuvable",
        message: "Recharge la page puis réessaie."
      });

      return;
    }

    const selectedItem = selectedTrackId
      ? packData?.tracks?.find((track) => String(track.id) === String(selectedTrackId))
      : packData;

    if (!selectedItem) {
      showPopup({
        type: "error",
        title: "Contenu introuvable",
        message: "Recharge la page puis réessaie."
      });
      return;
    }

    const userId = profile.accountId || profile.id;

    if (!userId) {
      showPopup({
        type: "error",
        title: "Compte introuvable",
        message: "Reconnecte-toi puis réessaie."
      });
      return;
    }

    const purchaseType = selectedTrackId ? "track" : "pack";

    // En V1, tous les contenus payants passent par Stripe TEST.
    // L'ancien indicateur isFree des packs Pre-V1 ne doit plus
    // rediriger un achat commercial vers la route gratuite désactivée.
    if (commercialState.freeAcquisitionEnabled === true) {
      const freeResponse = await fetch(`${API_URL}/api/free-download-access`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          userId,
          packId: selectedPackId,
          trackId: selectedTrackId || null,
          licenseVersion: Number(packData?.license?.version || 1),
          licenseId: String(
            packData?.license?.id ||
            `${selectedPackId}:license:v${Number(packData?.license?.version || 1)}`
          )
        })
      });

      const freeData = await freeResponse.json();

      if (!freeResponse.ok || !freeData.redirectUrl) {
        showPopup({
          type: "error",
          title: "Téléchargement impossible",
          message: freeData.message || freeData.error || "Réessaie dans un instant."
        });
        return;
      }

      await window.SonaraDownloadEntry.navigate(freeData.redirectUrl);
      return;
    }

    const payload = {
      userId,
      packId: selectedPackId,
      trackId: selectedTrackId || null,
      purchaseType
    };

    console.log("🟢 [FRONT 5] Préparation du chargement Stripe :", payload);

    sessionStorage.setItem(
      "sonaraStripePurchase",
      JSON.stringify({
        ...payload,
        ...(window.SonaraLicenseDuration?.localMode?.(commercialState) && ['', 'audio'].includes(String(packData?.contentType||'audio').toLowerCase()) ? {acceptedDuration:window.SonaraLicenseDuration.term(packData,selectedTrackId)} : {}),
        returnUrl: window.location.href,
        licenseVersion: Number(packData?.license?.version || 1),
        licenseId: String(packData?.license?.id || `${selectedPackId}:license:v${Number(packData?.license?.version || 1)}`),
        createdAt: Date.now()
      })
    );

    const noticeOverlay = document.querySelector(".notice-overlay");
    const acceptButton = document.querySelector(".notice-accept");

    if (noticeOverlay) closePackLicenseNotice();
    if (acceptButton) {
      acceptButton.disabled = true;
      acceptButton.textContent = "Chargement...";
    }

    window.location.href = "/app/pages/system/stripe-loading.html";

  } catch (err) {
    console.log("🔴 [ERREUR FRONT CATCH]");
    console.error(err);
    console.log("Message :", err.message);
    console.log("====================================");

    showPopup({
      type: "error",
      title: "Erreur paiement",
      message: "Impossible de lancer le paiement pour le moment."
    });
  }
}
function getFilePath(file) {
  if (!file) return "";

  const value = String(file).trim();

  if (value.startsWith("/app/")) return encodeURI(value);
  if (value.startsWith("app/")) return encodeURI(`/${value}`);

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

function displayPriceWithEuro(value) {
  const price = String(value ?? "").trim();

  if (!price) return "";
  if (["gratuit", "free"].includes(price.toLowerCase())) return "Gratuit";

  const numericPrice = Number(
    price
      .replace(/\s*€\s*$/, "")
      .replace(",", ".")
  );

  if (Number.isFinite(numericPrice)) {
    return `${numericPrice.toFixed(2)}€`;
  }

  return /€\s*$/.test(price) ? price : `${price}€`;
}

const params = new URLSearchParams(window.location.search);

const packId = params.get("id");
const playlistId = params.get("playlistId") || (String(packId || "").startsWith("auto:") ? packId : null);
const trackId = params.get("trackId");

let packData = null;


function updatePackSeo(pack = {}) {
  if (!pack?.id) return;
  const title = String(pack.title || 'Pack').trim();
  const artist = String(pack.artistProfile?.name || pack.artist || 'Artiste Sonara').trim();
  document.title = `${title} - ${artist} | Sonara Pack`;
  const description = `Découvrez ${title} par ${artist} sur Sonara Pack.`.slice(0, 160);
  const meta = document.querySelector('meta[name="description"]');
  if (meta) meta.content = description;
  let canonical = document.querySelector('link[rel="canonical"]');
  if (!canonical) { canonical = document.createElement('link'); canonical.rel = 'canonical'; document.head.appendChild(canonical); }
  canonical.href = `https://sonarapack.com/app/pages/catalog/pack.html?id=${encodeURIComponent(String(pack.id))}`;
}

function normalizeAutoPlaylistAsPack(playlist = {}) {
  const tracks = Array.isArray(playlist.tracks) ? playlist.tracks : [];
  const artistNames = [...new Set(
    tracks
      .map((track) => String(track?.artist?.name || "").trim())
      .filter(Boolean)
  )];

  return {
    id: String(playlist.id || ""),
    title: String(playlist.title || "Playlist Sonara"),
    coverPack: playlist.coverPack || tracks[0]?.coverPack || "",
    artist: artistNames.join(" • ") || "Sonara",
    artistProfile: {},
    contentType: "audio",
    isAutoPlaylist: true,
    autoPlaylist: playlist,
    price: playlist?.pricing?.totalPrice || "0.00",
    packPrice: playlist?.pricing?.totalPrice || "0.00",
    totalPrice: playlist?.pricing?.totalPrice || "0.00",
    license: {
      id: `${String(playlist.id || "playlist")}:licenses`,
      version: 1,
      name: "Sonara Pack"
    },
    tracks: tracks.map((track, index) => ({
      id: String(track.trackId || `${playlist.id}:track:${index + 1}`),
      sourcePackId: String(track.packId || ""),
      title: String(track.title || "Track Sonara"),
      artist: String(track?.artist?.name || "Artiste Sonara"),
      coverPack: track.coverPack || playlist.coverPack || "",
      audioName: track.audioName || track.audio || "",
      previewStart: Number(track.previewStart || 0),
      previewDuration: Math.min(30, Math.max(1, Number(track.previewDuration || 30))),
      previewAnalysisVersion: 1,
      price: track.price || "0.00",
      trackPrice: track.price || "0.00",
      license: track.license || null
    }))
  };
}

async function loadAutoPlaylist({ render = true } = {}) {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), PACK_REQUEST_TIMEOUT);
  let response;

  try {
    response = await fetch(`${API_URL}/api/auto-playlists/${encodeURIComponent(playlistId)}`, {
      method: "GET",
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal: controller.signal
    });
  } finally {
    window.clearTimeout(timeoutId);
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.playlist) {
    throw new Error(data.message || "Playlist Sonara introuvable.");
  }

  packData = normalizeAutoPlaylistAsPack(data.playlist);
  document.title = `${packData.title} | Sonara Pack`;
  const meta = document.querySelector('meta[name="robots"]');
  if (meta) meta.content = "noindex, follow";
  if (render) renderPack();
  return packData;
}

async function loadPack({ render = true } = {}) {

  if (playlistId) {
    return loadAutoPlaylist({ render });
  }

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), PACK_REQUEST_TIMEOUT);
  let response;
  try {
    response = await fetch(`${API_URL}/api/packs?packId=${encodeURIComponent(packId)}`, {
      method: "GET",
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal: controller.signal
    });
  } finally {
    window.clearTimeout(timeoutId);
  }

  if (!response.ok) {
    throw new Error(`Chargement du pack impossible (${response.status}).`);
  }

  const packs = await response.json();

  packData = packs.find(pack => pack.id === packId);

  if (!packData) {
    throw new Error("Pack introuvable.");
  }

  updatePackSeo(packData);
  if (render) renderPack();
  return packData;

}

const packList = document.querySelector(".pack-list");


const btnAccueil = document.querySelector('.accueil-btn');
const pageName = document.querySelector('.page');


const PACK_PREVIEW_DURATION = 30;
let packPreviewAnalysisPromise = null;
let packPreviewAudio = null;
let packPreviewState = null;

function packTrackPreviewReady(track = {}) {
  return Number.isFinite(Number(track.previewStart)) &&
    Number(track.previewAnalysisVersion || 0) >= 1;
}

function preparePackPreviewIntelligence() {
  if (packData?.isAutoPlaylist) {
    return Promise.resolve();
  }

  if (!packData || !Array.isArray(packData.tracks)) {
    return Promise.resolve();
  }

  if (packData.tracks.every(packTrackPreviewReady)) {
    return Promise.resolve();
  }

  if (packPreviewAnalysisPromise) return packPreviewAnalysisPromise;

  packPreviewAnalysisPromise = fetch(
    `${API_URL}/api/packs/${encodeURIComponent(packData.id)}/preview-analysis`,
    {
      method: "POST",
      cache: "no-store",
      headers: { Accept: "application/json" }
    }
  )
    .then(async (response) => {
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.message || "Analyse preview indisponible.");
      }

      const previewByTrack = new Map(
        (Array.isArray(data.tracks) ? data.tracks : [])
          .map((track) => [String(track.id), track])
      );

      packData.tracks.forEach((track) => {
        const preview = previewByTrack.get(String(track.id));
        if (!preview) return;
        // The signed derivative describes the previous metadata; discard it after analysis.
        delete track.sonaraPreviewUrl;
        track.previewStart = Number(preview.previewStart || 0);
        track.previewDuration = Number(preview.previewDuration || PACK_PREVIEW_DURATION);
        track.previewAnalysisVersion = Number(preview.previewAnalysisVersion || 0);
      });
    })
    .catch((error) => {
      console.warn("Sélection intelligente du preview indisponible, fallback conservé :", error);
    })
    .finally(() => {
      packPreviewAnalysisPromise = null;
    });

  return packPreviewAnalysisPromise;
}

function formatPackPreviewTime(value) {
  const seconds = Math.max(0, Math.floor(Number(value) || 0));
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

function fallbackPackPreviewStart(track, duration) {
  const stored = Number(track?.previewStart);
  if (Number.isFinite(stored) && stored >= 0) {
    return Math.min(stored, Math.max(0, duration - 1));
  }

  if (!Number.isFinite(duration) || duration <= PACK_PREVIEW_DURATION) return 0;

  return Math.min(
    Math.max(0, duration * 0.32),
    Math.max(0, duration - PACK_PREVIEW_DURATION)
  );
}

function ensurePackPreviewPlayerMarkup() {
  document.querySelector(".pack-preview-player-root")?.remove();

  const root = document.createElement("div");
  root.className = "pack-preview-player-root";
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

  document.body.appendChild(root);
  return root;
}

function alignPackMiniPlayerToContent() {
  const miniPlayer = document.querySelector(
    "body.pack-page .pack-preview-player-root .mini-player-mobile"
  );

  if (!miniPlayer) return;

  if (!window.matchMedia("(min-width: 900px)").matches) {
    miniPlayer.style.removeProperty("left");
    miniPlayer.style.removeProperty("right");
    miniPlayer.style.removeProperty("width");
    return;
  }

  const packContent = document.querySelector("body.pack-page .pack-content");
  if (!packContent) return;

  const rect = packContent.getBoundingClientRect();
  miniPlayer.style.left = `${Math.round(rect.left)}px`;
  miniPlayer.style.right = "auto";
  miniPlayer.style.width = `${Math.round(rect.width)}px`;
}

if (!window.__sonaraPackPreviewPlayerAlignBound) {
  window.__sonaraPackPreviewPlayerAlignBound = true;
  window.addEventListener("resize", alignPackMiniPlayerToContent, { passive: true });
}

function setupPackPreviewPlayer() {
  if (String(packData?.contentType || "audio").toLowerCase() !== "audio") return;
  const tracks = Array.isArray(packData?.tracks) ? packData.tracks : [];
  if (!tracks.length) return;

  if (packPreviewAudio) {
    packPreviewAudio.pause();
    packPreviewAudio.removeAttribute("src");
    packPreviewAudio.load();
  }

  const root = ensurePackPreviewPlayerMarkup();
  const audio = new Audio();
  audio.preload = "auto";
  const failedEdgeUrls = new Set();
  function edgePreviewUrl(track) {
    try {
      if (!["https://sonarapack.com", "https://www.sonarapack.com"].includes(window.location.origin)) return "";
      const url = new URL(track?.sonaraPreviewUrl || "");
      const exp = Number(url.searchParams.get("exp"));
      if (url.origin !== "https://sonara-audio-main.luca-dida17.workers.dev" ||
          !/^\/preview\/[a-f0-9]{64}$/.test(url.pathname) ||
          !/^[a-f0-9]{64}$/.test(url.searchParams.get("sig") || "") ||
          !Number.isSafeInteger(exp) || exp <= Math.floor(Date.now()/1000) + 45 ||
          failedEdgeUrls.has(url.href)) return "";
      return url.href;
    } catch { return ""; }
  }
  function previewSource(track) {
    const id = track?.sourcePackId || packData?.id;
    return edgePreviewUrl(track) || (id
      ? `${API_URL}/api/media/preview/${encodeURIComponent(id)}/${encodeURIComponent(track.id || "single")}`
      : getFilePath(track.audioName || track.audio));
  }
  function isEdgeSource(source) {
    return typeof source === "string" && source.startsWith("https://sonara-audio-main.luca-dida17.workers.dev/preview/");
  }
  // Warm only the first (or deep-linked) preview. Reusing the SAME Audio element
  // avoids a second request when the user clicks Play, without autoplaying.
  // Browsers may ignore this hint on data-saver/mobile networks.
  const initialTrack = tracks.find((item) => String(item.id) === String(trackId || "")) || tracks[0];
  const warmPackId = initialTrack?.sourcePackId || packData?.id;
  if (warmPackId && initialTrack?.id && navigator.connection?.saveData !== true) {
    audio.src = previewSource(initialTrack);
  }
  packPreviewAudio = audio;
  packPreviewState = null;

  // Native preload hints are ignored on some mobile browsers. A tiny Range
  // request forces the server to start preparing the 30 s MP3 ahead of Play,
  // without downloading the whole preview or any private master.
  const warmedPreviewUrls = new Set();
  function warmPreviewUrl(url) {
    if (!url || document.hidden || packPreviewAudio !== audio || navigator.connection?.saveData === true ||
        /2g/.test(String(navigator.connection?.effectiveType || "")) ||
        warmedPreviewUrls.has(url)) return;
    warmedPreviewUrls.add(url);
    fetch(url, {
      method: "GET",
      headers: { Range: "bytes=0-0" },
      cache: "no-store",
      credentials: "omit"
    }).then(response => response.body?.cancel?.()).catch(() => {});
  }
  if (warmPackId && initialTrack?.id) {
    const initialPreviewUrl = previewSource(initialTrack);
    window.setTimeout(() => {
      // Native preload is preferred. Only fall back to a tiny Range request
      // if the browser did not start loading and the user has not pressed Play.
      if (packPreviewAudio !== audio || packPreviewState || audio.error ||
          audio.networkState === 2 || audio.readyState >= 1) return;
      warmPreviewUrl(initialPreviewUrl);
    }, 200);
  }

  const miniPlayer = root.querySelector(".mini-player-mobile");
  const miniCover = root.querySelector(".mini-player-cover");
  const miniTitle = root.querySelector(".mini-player-title");
  const miniArtist = root.querySelector(".mini-player-artist");
  const miniButton = root.querySelector(".mini-player-btn");
  const miniProgressFill = root.querySelector(".mini-player-progress-fill");

  const grandPlayer = root.querySelector(".grand-player");
  const grandBack = root.querySelector(".grand-player-back");
  const grandCover = root.querySelector(".grand-player-cover");
  const grandTitle = root.querySelector(".grand-player-title");
  const grandArtist = root.querySelector(".grand-player-artist");
  const grandPlay = root.querySelector(".grand-player-play");
  const grandPrevious = root.querySelector(".back");
  const grandNext = root.querySelector(".grand-player-next");
  const grandProgressBar = root.querySelector(".player-progress-bar");
  const grandProgressFill = root.querySelector(".player-progress-fill");
  const grandProgressThumb = root.querySelector(".player-progress-thumb");
  const grandCurrent = root.querySelector(".current-time");
  const grandTotal = root.querySelector(".total-time");
  const heroPlayButton = document.querySelector("body.pack-page .playerBtnMob");

  let switchingTrack = false;
  let draggingProgress = false;

  const currentTrack = () => Number.isInteger(packPreviewState?.trackIndex)
    ? tracks[packPreviewState.trackIndex]
    : null;

  function setGrandPlayIcon(isPlaying) {
    grandPlay.innerHTML = isPlaying
      ? `<svg class="grand-player-icon" viewBox="0 0 100 100" aria-hidden="true">
          <rect x="32" y="25" width="12" height="50" rx="2"></rect>
          <rect x="56" y="25" width="12" height="50" rx="2"></rect>
        </svg>`
      : `<svg class="grand-player-icon grand-player-play-icon" viewBox="0 0 100 100" aria-hidden="true">
          <polygon points="38,25 38,75 76,50"></polygon>
        </svg>`;
  }

  function syncPlayButtons() {
    const playing = Boolean(packPreviewState) && !audio.paused;
    miniButton.textContent = playing ? "❚❚" : "▶";
    setGrandPlayIcon(playing);

    if (heroPlayButton) {
      const firstTrackActive = packPreviewState?.trackIndex === 0;
      heroPlayButton.classList.toggle("pause", firstTrackActive && playing);
      heroPlayButton.classList.toggle("play", !(firstTrackActive && playing));
    }
  }

  function syncRows() {
    const activeTrack = currentTrack();
    const activeId = String(activeTrack?.id || "");
    const playing = Boolean(activeTrack) && !audio.paused;
    const remaining = packPreviewState
      ? Math.max(0, Math.ceil(packPreviewState.end - audio.currentTime))
      : PACK_PREVIEW_DURATION;

    document.querySelectorAll("body.pack-page [data-track-id]").forEach((row) => {
      const isActive = String(row.dataset.trackId || "") === activeId;
      const isPlaying = isActive && playing;

      row.classList.toggle("mobile-playing", isPlaying);

      const playButton = row.querySelector(".track-btn-play");
      if (playButton) {
        playButton.classList.toggle("active", isActive);
        playButton.classList.toggle("pause", isPlaying);
        playButton.classList.toggle("play", !isPlaying);
        if (isActive) playButton.style.opacity = "1";
        else playButton.style.removeProperty("opacity");
      }

      const timer = row.querySelector(".track-preview-time, .mobile-preview-time");
      if (timer) {
        timer.textContent = String(Math.min(PACK_PREVIEW_DURATION, remaining));
        if (isPlaying) timer.style.display = "flex";
        else timer.style.removeProperty("display");
      }
    });
  }

  function updatePlayerIdentity(track) {
    const title = track?.title || "Track Sonara";
    const artist = track?.artist || packData?.artistProfile?.name || packData?.artist || "Artiste Sonara";
    const cover = getFilePath(track?.coverPack || packData?.coverPack);

    miniCover.src = cover;
    miniTitle.textContent = title;
    miniArtist.textContent = artist;
    grandCover.src = cover;
    // Meme source que le livre : fond floute uniquement sur mobile.
    grandPlayer.style.setProperty(
      "--sonara-player-cover-image",
      cover ? `url(${JSON.stringify(cover)})` : "none"
    );
    grandCover.dataset.sonaraBookCover = cover;
    delete grandCover.dataset.sonaraBookReady;
    window.SonaraBookCover?.render?.(grandCover);
    grandTitle.textContent = title;
    grandArtist.textContent = artist;
    miniPlayer.classList.add("active");
  }

  function previewWindowDuration() {
    if (!packPreviewState) return PACK_PREVIEW_DURATION;
    return Math.max(0.1, packPreviewState.end - packPreviewState.start);
  }

  function syncProgress() {
    if (!packPreviewState) return;

    const duration = previewWindowDuration();
    const elapsed = Math.max(
      0,
      Math.min(duration, audio.currentTime - packPreviewState.start)
    );
    const ratio = Math.min(1, elapsed / duration);

    miniProgressFill.style.width = `${ratio * 100}%`;
    grandProgressFill.style.width = `${ratio * 100}%`;
    grandProgressThumb.style.left = `${ratio * 100}%`;
    grandProgressBar.setAttribute("aria-valuemax", String(Math.round(duration)));
    grandProgressBar.setAttribute("aria-valuenow", String(Math.round(elapsed)));
    grandCurrent.textContent = formatPackPreviewTime(elapsed);
    grandTotal.textContent = formatPackPreviewTime(duration);
    syncRows();
  }

  let previewRequestId = 0;
  let playbackTimer = null;

  function clearPlaybackTimer() {
    if (playbackTimer !== null) {
      window.clearTimeout(playbackTimer);
      playbackTimer = null;
    }
  }

  function playbackErrorMessage(error) {
    if (navigator.onLine === false) {
      return "Aucune connexion Internet. Vérifie ton réseau puis réessaie.";
    }
    if (error?.name === "NotAllowedError") {
      return "La lecture a été bloquée par le navigateur. Appuie à nouveau pour écouter.";
    }
    return "Le son n'a pas pu être chargé. Réessaie ; si le problème persiste, le fichier ou le serveur audio est indisponible.";
  }

  function retryLegacyPreview(requestId) {
    if (requestId !== previewRequestId || !packPreviewState ||
        packPreviewAudio !== audio || !isEdgeSource(audio.src) || failedEdgeUrls.has(audio.src)) return false;
    failedEdgeUrls.add(audio.src);
    clearPlaybackTimer();
    // Never auto-resume after switching away from the page.
    selectTrack(packPreviewState.trackIndex, { autoplay: !document.hidden });
    return true;
  }

  function showPreviewError(error) {
    audio.pause();
    syncPlayButtons();
    syncRows();
    showPopup({
      type: "error",
      title: navigator.onLine === false ? "Connexion indisponible" : "Preview indisponible",
      message: playbackErrorMessage(error)
    });
  }

  // A play request must go out before rendering the 3D cover and the whole
  // player UI. This protects mobile gesture activation and shaves JS time off
  // the perceived startup latency; the network/FFmpeg cache handles the rest.
  function beginPreviewPlayback(requestId) {
    playbackTimer = window.setTimeout(() => {
      playbackTimer = null;
      if (requestId === previewRequestId && audio.readyState < 3) {
        if (!retryLegacyPreview(requestId)) showPreviewError(new Error("Audio loading timeout"));
      }
    }, 15000);
    try {
      const playback = audio.play();
      playback?.catch?.((error) => {
        if (requestId !== previewRequestId || error?.name === "AbortError") return;
        clearPlaybackTimer();
        if (error?.name === "NotAllowedError" || !retryLegacyPreview(requestId)) showPreviewError(error);
      });
    } catch (error) {
      clearPlaybackTimer();
      if (error?.name === "NotAllowedError" || !retryLegacyPreview(requestId)) showPreviewError(error);
    }
  }

  // Important: audio.play() must be called in the *same click event*, before
  // any await/fetch/metadata promise, especially on iOS Safari.
  function selectTrack(index, { autoplay = true } = {}) {
    const track = tracks[index];
    if (!track) return;

    const requestId = ++previewRequestId;
    clearPlaybackTimer();
    // Pack page = preview only, even for a signed-in buyer entitled to the full song.
    // The protected endpoint exports the artist-selected 30 s passage with 5 s
    // fade-in and 5 s fade-out; library playback keeps the untouched master.
    const source = previewSource(track);
    if (!source) {
      showPreviewError(new Error("Missing preview URL"));
      return;
    }

    // The server's /api/media/preview is already a clipped 30-second MP3.
    // Seeking previewStart again would jump outside that short file.
    const serverClipped = isEdgeSource(source) || /\/api\/media\/preview\//.test(source);
    const requestedDuration = Math.min(
      PACK_PREVIEW_DURATION,
      Math.max(1, Number(track.previewDuration) || PACK_PREVIEW_DURATION)
    );
    const initialStart = serverClipped ? 0 : Math.max(0, Number(track.previewStart) || 0);

    let absoluteSource = source;
    try { absoluteSource = new URL(source, window.location.href).href; } catch {}

    // A failed background preload must be retried on an explicit Play click.
    const isNewSource = audio.src !== absoluteSource || Boolean(audio.error);
    if (isNewSource) {
      audio.pause();
      audio.src = source;
      // Do not await audio.load() or metadata: play immediately on user gesture.
    }

    packPreviewState = {
      trackIndex: index,
      start: initialStart,
      end: initialStart + requestedDuration
    };
    // Server-generated previews always begin at 0, so Play can be requested
    // immediately, before costly cover/mini-player DOM work. Other sources
    // still align their custom previewStart before playback.
    const earlyPlay = autoplay && serverClipped;
    if (earlyPlay) beginPreviewPlayback(requestId);
    updatePlayerIdentity(track);

    const alignStart = () => {
      if (requestId !== previewRequestId || !packPreviewState) return;
      const duration = Number(audio.duration);
      const safeStart = serverClipped ? 0 : fallbackPackPreviewStart(track, duration);
      const start = Number.isFinite(safeStart) ? Math.max(0, safeStart) : 0;
      const end = Number.isFinite(duration) && duration > 0
        ? Math.min(duration, start + requestedDuration)
        : start + requestedDuration;
      packPreviewState.start = start;
      packPreviewState.end = Math.max(start, end);
      if (Math.abs(audio.currentTime - start) > 0.15) {
        try { audio.currentTime = start; } catch {}
      }
      syncProgress();
    };

    if (isNewSource) {
      if (audio.readyState >= 1) alignStart();
      else audio.addEventListener("loadedmetadata", alignStart, { once: true });
    } else if (audio.currentTime >= packPreviewState.end - 0.05 ||
               audio.currentTime < packPreviewState.start - 0.05) {
      try { audio.currentTime = initialStart; } catch {}
    }

    syncProgress();
    syncPlayButtons();
    syncRows();

    if (!autoplay) return;

    // After a selected preview starts loading, warm one neighbour for an
    // uninterrupted next-track transition. Keep requests tightly bounded.
    const nextTrack = tracks[index + 1];
    const nextPackId = nextTrack?.sourcePackId || packData?.id;
    if (nextTrack?.id && nextPackId) {
      window.setTimeout(() => {
        if (requestId !== previewRequestId || audio.paused) return;
        warmPreviewUrl(previewSource(nextTrack));
      }, 350);
    }

    if (!earlyPlay) beginPreviewPlayback(requestId);
  }

  function togglePlayback() {
    if (!packPreviewState) {
      selectTrack(0, { autoplay: true });
      return;
    }

    if (!audio.paused) {
      ++previewRequestId;
      clearPlaybackTimer();
      audio.pause();
      return;
    }

    // A paused preview may outlive its short capability; use the protected legacy route.
    if (isEdgeSource(audio.src) && !edgePreviewUrl(currentTrack())) {
      selectTrack(packPreviewState.trackIndex, { autoplay: true });
      return;
    }

    if (audio.currentTime >= packPreviewState.end - 0.05) {
      audio.currentTime = packPreviewState.start;
    }

    beginPreviewPlayback(previewRequestId);
  }

  async function finishCurrentPreview() {
    if (!packPreviewState || switchingTrack) return;
    switchingTrack = true;

    const currentIndex = packPreviewState.trackIndex;
    const nextIndex = currentIndex + 1;

    if (nextIndex < tracks.length) {
      await selectTrack(nextIndex, { autoplay: true });
    } else {
      audio.pause();
      audio.currentTime = packPreviewState.end;
      syncProgress();
      syncPlayButtons();
      syncRows();
    }

    switchingTrack = false;
  }

  function seekPreviewFromPointer(event) {
    if (!packPreviewState) return;

    const rect = grandProgressBar.getBoundingClientRect();
    if (!rect.width) return;

    const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const duration = previewWindowDuration();
    audio.currentTime = packPreviewState.start + ratio * duration;
    syncProgress();
  }

  audio.addEventListener("timeupdate", () => {
    syncProgress();
    if (packPreviewState && audio.currentTime >= packPreviewState.end - 0.04) {
      finishCurrentPreview();
    }
  });
  audio.addEventListener("ended", finishCurrentPreview);
  audio.addEventListener("playing", clearPlaybackTimer);
  audio.addEventListener("error", () => {
    clearPlaybackTimer();
    if (packPreviewState && audio.error && !retryLegacyPreview(previewRequestId)) showPreviewError(audio.error);
  });
  audio.addEventListener("play", () => {
    syncPlayButtons();
    syncRows();
  });
  audio.addEventListener("pause", () => {
    syncPlayButtons();
    syncRows();
  });

  miniButton.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    togglePlayback();
  });

  miniPlayer.addEventListener("click", () => {
    if (!packPreviewState) return;
    grandPlayer.classList.add("active");
    syncProgress();
  });

  grandBack.addEventListener("click", () => {
    grandPlayer.classList.remove("active");
  });

  grandPlay.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    togglePlayback();
  });

  grandPrevious.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (!tracks.length) return;

    const currentIndex = Number.isInteger(packPreviewState?.trackIndex)
      ? packPreviewState.trackIndex
      : 0;
    const previousIndex = currentIndex - 1 >= 0
      ? currentIndex - 1
      : tracks.length - 1;
    selectTrack(previousIndex, { autoplay: true });
  });

  grandNext.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (!tracks.length) return;

    const currentIndex = Number.isInteger(packPreviewState?.trackIndex)
      ? packPreviewState.trackIndex
      : -1;
    const nextIndex = currentIndex + 1 < tracks.length
      ? currentIndex + 1
      : 0;
    selectTrack(nextIndex, { autoplay: true });
  });

  grandProgressBar.addEventListener("pointerdown", (event) => {
    if (!packPreviewState) return;
    draggingProgress = true;
    grandProgressBar.setPointerCapture?.(event.pointerId);
    seekPreviewFromPointer(event);
  });

  grandProgressBar.addEventListener("pointermove", (event) => {
    if (!draggingProgress) return;
    seekPreviewFromPointer(event);
  });

  const stopDragging = (event) => {
    draggingProgress = false;
    try {
      grandProgressBar.releasePointerCapture?.(event.pointerId);
    } catch {}
  };

  grandProgressBar.addEventListener("pointerup", stopDragging);
  grandProgressBar.addEventListener("pointercancel", stopDragging);

  grandProgressBar.addEventListener("keydown", (event) => {
    if (!packPreviewState || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
    event.preventDefault();

    const direction = event.key === "ArrowRight" ? 1 : -1;
    const duration = previewWindowDuration();
    const elapsed = Math.max(0, audio.currentTime - packPreviewState.start);
    const nextElapsed = Math.max(0, Math.min(duration, elapsed + direction * 5));
    audio.currentTime = packPreviewState.start + nextElapsed;
    syncProgress();
  });

  document.querySelectorAll("body.pack-page .track-btn-play").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();

      const row = button.closest("[data-track-id]");
      const index = tracks.findIndex((track) => String(track.id) === String(row?.dataset.trackId || ""));
      if (index < 0) return;

      if (packPreviewState?.trackIndex === index) togglePlayback();
      else selectTrack(index, { autoplay: true });
    });
  });

  document.querySelectorAll("body.pack-page .track-row").forEach((row) => {
    row.addEventListener("click", (event) => {
      if (event.target.closest("button, a")) return;
      const index = tracks.findIndex((track) => String(track.id) === String(row.dataset.trackId || ""));
      if (index < 0) return;
      if (packPreviewState?.trackIndex === index) togglePlayback();
      else selectTrack(index, { autoplay: true });
    });
  });

  document.querySelectorAll("body.pack-page .track-row-mobile").forEach((row) => {
    row.addEventListener("click", (event) => {
      if (event.target.closest(".track-price-mobile")) return;

      const index = tracks.findIndex((track) => String(track.id) === String(row.dataset.trackId || ""));
      if (index < 0) return;

      if (packPreviewState?.trackIndex === index) togglePlayback();
      else selectTrack(index, { autoplay: true });
    });
  });

  heroPlayButton?.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();

    if (packPreviewState?.trackIndex === 0) togglePlayback();
    else selectTrack(0, { autoplay: true });
  });

  window.requestAnimationFrame(alignPackMiniPlayerToContent);
}

function getPackShareUrl(packId) {
  const shareUrl = new URL("/app/pages/catalog/share.html", window.location.origin);
  shareUrl.searchParams.set("id", String(packId || ""));
  return shareUrl.href;
}

function copyPackShareLinkFallback(text) {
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

async function shareCurrentPack() {
  if (!packData?.id) return;

  const url = getPackShareUrl(packData.id);
  const title = String(packData.title || packData.name || "Sonara Pack");
  const artist = String(
    packData.artistProfile?.name ||
    packData.artist ||
    "Artiste Sonara"
  );
  const shareTemplate = window.SonaraI18n?.t?.("{0} — {1}, disponible sur Sonara Pack") || "{0} — {1}, disponible sur Sonara Pack";
  const shareData = {
    title,
    text: shareTemplate
      .replace("{0}", title)
      .replace("{1}", artist),
    url
  };

  if (typeof navigator.share === "function") {
    try {
      await navigator.share(shareData);
      return;
    } catch (error) {
      if (error?.name === "AbortError") return;
      console.warn("Pack : partage natif indisponible, copie du lien utilisée.", error);
    }
  }

  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(url);
    } else if (!copyPackShareLinkFallback(url)) {
      throw new Error("Copie indisponible");
    }
  } catch (error) {
    console.warn("Pack : copie du lien partagé impossible.", error);
  }
}

function packReportMarkup(pack) {
  if (!pack?.id || pack.isAutoPlaylist) return "";
  return `<button type="button" class="pack-report-button"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 21V4m0 1c5-4 9 4 14 0v11c-5 4-9-4-14 0"/></svg><span>Signaler ce pack</span></button>`;
}

function openCreatorPackReport(pack) {
  if(!pack?.id || pack.isAutoPlaylist || document.querySelector(".pack-report-dialog"))return;
  const profile=getStoredPackProfile();
  const accountId=String(profile?.accountId||profile?.id||"").trim();
  if(!accountId || !window.SonaraSession?.getToken?.()){
    showPopup({title:"Connexion requise",message:"Connecte-toi à ton compte Sonara pour signaler un pack."});
    return;
  }
  const localDossier=getCommercialState()?.confirmedByApi===true && getCommercialState()?.environment==="local";
  const dialog=document.createElement("dialog");
  dialog.className="pack-report-dialog";
  dialog.innerHTML=`<form class="pack-report-form">
    <header><div><h2>Signaler ce pack</h2><p data-user-content>${escapePackLicenseHtml(pack.title||"Pack Sonara")}</p></div><button type="button" data-report-close aria-label="Fermer">×</button></header>
    <p>Ton signalement sera examiné par la modération. Rien n'est retiré automatiquement.</p>
    <label>Motif<select name="reportReason" required><option value="">Choisir un motif</option><option value="content_id">Revendication Content ID / automatique</option><option value="rights_ai">Droits ou musique générée par IA</option><option value="format">Tag vocal / format Type Beat non adapté</option></select></label>
    ${Array.isArray(pack.tracks)&&pack.tracks.length ? `<label>Track concernée<select name="trackId"><option value="">Pack complet</option>${pack.tracks.map(track=>`<option value="${escapePackLicenseHtml(String(track.id||""))}">${escapePackLicenseHtml(track.title||"Track")}</option>`).join("")}</select></label>`:""}
    <label data-report-platform hidden>Plateforme concernée<select name="externalPlatform"><option value="">Choisir une plateforme</option><option>YouTube</option><option>TikTok</option><option>Twitch</option><option>Instagram</option><option>Facebook</option><option value="other">Autre plateforme</option></select></label>
    <label data-report-platform-other hidden>Nom de la plateforme<input name="externalPlatformOther" maxlength="120" placeholder="Précise la plateforme" disabled></label>
    <label>Lien du contenu (facultatif)<input type="url" name="externalUrl" maxlength="1200" placeholder="https://…"><small>Colle le lien de la vidéo, du live ou du contenu concerné, si tu l’as.</small></label>
    <label>Décris le problème<textarea name="message" minlength="10" maxlength="1000" required placeholder="Que s’est-il passé ?"></textarea></label>
    <label>Référence de revendication ou lien de preuve (facultatif)<input name="evidence" maxlength="1200" placeholder="Identifiant de revendication ou adresse https://…"><small>Si tu as un identifiant de réclamation ou un lien vers une preuve, indique-le ici. Sinon, joins une capture dans le champ suivant lorsqu’il est disponible.</small></label>
    ${localDossier? `<label>Joindre un justificatif privé (PNG, JPG ou PDF · 1 Mo maximum)<input type="file" name="reportProofFile" accept="image/png,image/jpeg,application/pdf"><small>Clique sur Choisir un fichier pour joindre une capture de la revendication ou un document PDF. Masque les informations personnelles inutiles. Le fichier est visible uniquement dans Founder.</small></label>`:""}
    <p class="pack-report-status" role="status" aria-live="polite"></p>
    <button class="pack-report-send" type="submit">Envoyer à la modération</button>
  </form>`;
  document.body.append(dialog);
  const form=dialog.querySelector("form");
  const button=form.querySelector(".pack-report-send"), status=form.querySelector(".pack-report-status");
  const close=dialog.querySelector("[data-report-close]");
  close.addEventListener("click",()=>dialog.close());
  dialog.addEventListener("close",()=>dialog.remove(),{once:true});
  const refreshReportPlatform = () => {
    const claim=form.elements.reportReason.value==="content_id";
    const platform=form.elements.externalPlatform, other=form.elements.externalPlatformOther;
    form.querySelector("[data-report-platform]").hidden=!claim;
    platform.required=claim;
    platform.disabled=!claim;
    if(!claim)platform.value="";
    const custom=claim && platform.value==="other";
    form.querySelector("[data-report-platform-other]").hidden=!custom;
    other.required=custom;
    other.disabled=!custom;
    if(!custom)other.value="";
  };
  form.elements.reportReason.addEventListener("change",refreshReportPlatform);
  form.elements.externalPlatform.addEventListener("change",refreshReportPlatform);
  refreshReportPlatform();
  form.addEventListener("submit",async event=>{
    event.preventDefault();
    if(button.disabled || !form.reportValidity())return;
    if(form.elements.message.value.trim().length<10){status.textContent="Décris le problème en au moins 10 caractères.";return;}
    button.disabled=true; button.textContent="Envoi…";status.textContent="";
    try{
      const data=Object.fromEntries(new FormData(form));
      delete data.reportProofFile;
      if(data.externalPlatform==="other"){
        data.externalPlatform=String(data.externalPlatformOther||"").trim();
        if(!data.externalPlatform)throw new Error("Précise la plateforme concernée.");
      }
      delete data.externalPlatformOther;
      const proof=form.elements.reportProofFile?.files?.[0];
      if(proof){
        if(proof.size>1024*1024)throw new Error("Choisis un justificatif de 1 Mo maximum.");
        const base64=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(",")[1]);reader.onerror=()=>reject(new Error("Lecture du justificatif impossible."));reader.readAsDataURL(proof);});
        data.reportProof={name:proof.name,type:proof.type,base64};
      }
      if(localDossier && data.reportReason==="content_id" && !data.externalUrl?.trim() && !data.evidence?.trim() && !data.reportProof)throw new Error("Ajoute le lien du contenu, une référence de revendication ou un justificatif.");
      const response=await fetch(`${API_URL}/api/support/tickets`,{method:"POST",headers:{"Content-Type":"application/json","Authorization":`Bearer ${window.SonaraSession.getToken()}`},
        body:JSON.stringify({...data,accountId,packId:String(pack.id),category:"creator_pack_report",subject:"Signalement créateur",role:profile.role||"user"})});
      const result=await response.json();
      if(!response.ok||result.success!==true)throw new Error(result.message||"Impossible d’envoyer le signalement.");
      status.textContent="Signalement reçu. La modération va examiner ton dossier.";
      button.textContent="Signalement envoyé";
      form.querySelectorAll("input,textarea,select").forEach(field=>field.disabled=true);
    }catch(error){status.textContent=error.message||"Le signalement n’a pas pu être envoyé.";button.disabled=false;button.textContent="Réessayer";}
  });
  dialog.showModal();
  window.SonaraI18n?.refresh?.();
}

function bindPackShareButton() {
  document.querySelectorAll(".pack-report-button").forEach(button=>button.addEventListener("click",()=>openCreatorPackReport(packData)));
  document.querySelectorAll(".pack-share-button").forEach((button) => {
    window.SonaraShareIcon?.apply(button);
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      void shareCurrentPack();
    });
  });
}

function isResourcePack(pack = {}) {
  return ["midi", "daw"].includes(String(pack.contentType || "audio").trim().toLowerCase());
}

function resourcePackTypeLabel(pack = {}) {
  return String(pack.contentType || "").toLowerCase() === "midi" ? "MIDI" : "Projet DAW";
}

function resourcePackAudienceLabel(pack = {}) {
  const audience = String(pack.primaryAudience || "both").toLowerCase();
  if (audience === "artists") return "Artistes / producteurs";
  if (audience === "creators") return "Créateurs & projets";
  return "Les deux";
}

function formatResourceBytes(value) {
  const bytes = Math.max(0, Number(value || 0));
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(bytes >= 10 * 1024 * 1024 ? 0 : 1)} Mo`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} Ko`;
  return bytes ? `${bytes} o` : "Taille inconnue";
}

function renderResourcePack() {
  const preV1 = isPreV1CommercialMode();
  const futurePackPrice = displayPriceWithEuro(packData.price || packData.packPrice || packData.totalPrice);
  const packActionLabel = preV1 ? "Télécharger gratuitement" : futurePackPrice;
  const resources = Array.isArray(packData.resources) ? packData.resources : [];
  const dawLabel = String(packData.dawName || "").replaceAll("-", " ");
  const dawVersion = String(packData.dawVersion || "").trim();
  const dawPlugins = String(packData.dawPlugins || "").trim();
  const requestedResourceId = new URLSearchParams(window.location.search).get("resourceId") || "";

  packList.innerHTML = `
    <button class="retour"><i data-lucide="chevron-left"></i></button>
    <section class="body-pack resource-pack-body">
      <div class="pack-hero resource-pack-hero">
        <div class="left-side">
          <div class="card resource-pack-cover-card sonara-pack-book-card sonara-pack-book-hero-card">
            <img src="${getFilePath(packData.coverPack)}" data-sonara-book-cover="${getFilePath(packData.coverPack)}" class="cover sonara-pack-book-surface" alt="${escapePackLicenseHtml(packData.title || "Pack")} cover image">
          </div>
          <button class="pack-share-button" type="button" aria-label="Partager" title="Partager">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M12 3v12"></path>
              <path d="m8 7 4-4 4 4"></path>
              <path d="M5 10v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-9"></path>
            </svg>
          </button>
        </div>
        <div class="pack-info">
          <div class="resource-pack-badges">
            <span>${resourcePackTypeLabel(packData)}</span>
            <span>${resourcePackAudienceLabel(packData)}</span>
          </div>
          <h1 class="title">${escapePackLicenseHtml(packData.title || "Pack Sonara")}</h1>
          <div class="artist-info">
            <img src="${getFilePath(packData.artistProfile?.avatar || packData.artistProfile?.imageArtist || packData.artistProfile?.imageProfile || packData.imageProfile)}" class="artist-image" alt="">
            <p class="artist">${escapePackLicenseHtml(packData.artistProfile?.name || packData.artist || "Artiste Sonara")}</p>
            ${packArtistRewardBadgeMarkup(packData.artistProfile)}
            <button class="btn-acheter">${escapePackLicenseHtml(packActionLabel || "Voir le prix")}</button>
          </div>
          <button class="pack-share-button pack-share-button-mobile" type="button" aria-label="Partager" title="Partager">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M12 3v12"></path>
              <path d="m8 7 4-4 4 4"></path>
              <path d="M5 10v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-9"></path>
            </svg>
          </button>
          <button class="btn-acheter-desktop">${escapePackLicenseHtml(packActionLabel || "Voir le prix")}</button>
          ${preV1 && futurePackPrice && futurePackPrice !== "Gratuit" ? `<small class="pre-v1-price-note">Prix prévu : ${escapePackLicenseHtml(futurePackPrice)}</small>` : ""}
          ${packReportMarkup(packData)}
        </div>
      </div>

      <section class="resource-pack-section">
        <header>
          <div><p>RESSOURCES</p><h2>${resourcePackTypeLabel(packData)}</h2></div>
          ${packData.contentType === "daw" && dawLabel ? `<span class="resource-pack-daw">${escapePackLicenseHtml(dawLabel)}</span>` : ""}
        </header>
        ${packData.contentType === "daw" && (dawVersion || dawPlugins) ? `<div class="resource-pack-compatibility">${dawVersion ? `<span><b>Version du DAW</b>${escapePackLicenseHtml(dawVersion)}</span>` : ""}${dawPlugins ? `<span><b>Plugins externes requis</b>${escapePackLicenseHtml(dawPlugins)}</span>` : ""}</div>` : ""}
        <div class="resource-pack-list">
          ${resources.map((resource, index) => {
            const resourceId = String(resource.id || `${packData.id}-resource-${index + 1}`);
            const selected = requestedResourceId && requestedResourceId === resourceId;
            const resourceCover = getFilePath(resource.coverPack || packData.coverPack);
            const resourcePrice = displayPriceWithEuro(resource.price || packData.price || "Gratuit") || "Gratuit";
            return `
            <article class="resource-pack-row ${selected ? "is-selected" : ""}" data-resource-id="${escapePackLicenseHtml(resourceId)}">
              <span class="resource-pack-index">${String(index + 1).padStart(2, "0")}</span>
              <span class="resource-pack-thumb">${resourceCover ? `<img src="${escapePackLicenseHtml(resourceCover)}" alt="">` : `<i data-lucide="${packData.contentType === "midi" ? "piano" : "file-cog"}"></i>`}</span>
              <div>
                <strong>${escapePackLicenseHtml(resource.title || resource.originalName || `Ressource ${index + 1}`)}</strong>
                <small>${escapePackLicenseHtml(resource.originalName || resource.extension || "Fichier d’origine")} · ${formatResourceBytes(resource.size)}</small>
              </div>
              <strong class="resource-pack-item-price">${escapePackLicenseHtml(resourcePrice)}</strong>
            </article>`;
          }).join("")}
        </div>
        <p class="resource-pack-note">Ces fichiers sont fournis dans leur format d’origine. Aucun player audio ni waveform artificiel n’est utilisé.</p>
      </section>
    </section>`;

  schedulePackPageTitleFit();
  if (window.lucide) lucide.createIcons();
  bindPackShareButton();

  document.querySelector(".retour")?.addEventListener("click", () => {
    if (document.referrer && document.referrer.startsWith(window.location.origin)) window.history.back();
    else window.location.href = "/app/pages/creator/dashboard.html?mode=shop";
  });

  const publicArtistId = String(packData.artistProfile?.accountId || packData.accountId || packData.artistAccountId || packData.artistId || "").trim();
  if (publicArtistId) {
    const destination = `/app/pages/catalog/artist.html?id=${encodeURIComponent(publicArtistId)}`;
    document.querySelectorAll('.artist-image, .artist-info > .artist').forEach((element) => {
      element.classList.add('pack-artist-profile-link');
      element.setAttribute('role', 'link');
      element.setAttribute('tabindex', '0');
      element.addEventListener('click', () => { window.location.href = destination; });
      element.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') window.location.href = destination;
      });
    });
  }

  document.querySelectorAll('.btn-acheter, .btn-acheter-desktop').forEach((button) => {
    button.addEventListener('click', () => {
      selectedPackId = packData.id;
      selectedTrackId = null;
      selectedPurchaseType = "pack";
      openPackLicenseNotice(packData);
    });
  });

  const noticeOverlay = document.querySelector('.notice-overlay');
  const noticeClose = document.querySelector('.notice-close');
  const noticeRefuse = document.querySelector('.notice-refuse');
  const noticeAccept = document.querySelector('.notice-accept');
  noticeClose?.addEventListener('click', closePackLicenseNotice);
  noticeRefuse?.addEventListener('click', closePackLicenseNotice);
  noticeOverlay?.addEventListener('click', (event) => {
    if (event.target === noticeOverlay) closePackLicenseNotice();
  });
  noticeAccept?.addEventListener('click', startStripePayment);
  requestAnimationFrame(() => window.SonaraI18n?.refresh?.());
}

function autoPlaylistCoverValues(pack = {}) {
  const tracks = Array.isArray(pack?.autoPlaylist?.tracks) ? pack.autoPlaylist.tracks : [];
  return tracks
    .map((track) => track?.coverPack || track?.cover || track?.image || "")
    .filter(Boolean)
    .slice(0, 4);
}

function autoPlaylistCoverMarkup(pack = {}) {
  const values = autoPlaylistCoverValues(pack);
  const count = values.length;
  const cells = values.map((value) => `
    <span class="playlist-cover-cell">
      <img src="${escapePackLicenseHtml(getFilePath(value))}" alt="">
    </span>
  `);

  if (count === 0 || count === 3) {
    cells.push(`
      <span class="playlist-cover-cell is-sonara-placeholder" aria-hidden="true">
        <svg viewBox="0 0 24 24" focusable="false" aria-hidden="true">
          <path d="M9 18V6l10-2v12"></path>
          <circle cx="6" cy="18" r="3"></circle>
          <circle cx="16" cy="16" r="3"></circle>
        </svg>
      </span>
    `);
  }

  return `
    <div class="cover playlist-cover-mosaic is-${Math.max(1, count)}" role="img" aria-label="Cover de la playlist ${escapePackLicenseHtml(pack.title || "Sonara")}">
      ${cells.join("")}
    </div>
  `;
}

function renderPack() {
  // Le fond mobile reprend exactement la cover du pack affiché.
  const ambientCover = document.querySelector(".pack-page-ambient-cover");
  if (ambientCover) {
    const coverPath = packData?.coverPack || packData?.tracks?.[0]?.coverPack || "";
    if (coverPath) ambientCover.src = getFilePath(coverPath);
    else ambientCover.removeAttribute("src");
  }

  if (packData && packList && isResourcePack(packData)) {
    renderResourcePack();
    return;
  }

  if (packData && packList) {
    const preV1 = isPreV1CommercialMode();
    const futurePackPrice = displayPriceWithEuro(
      packData.price || packData.packPrice || packData.totalPrice
    );
    const packActionLabel = preV1
      ? "Télécharger gratuitement"
      : futurePackPrice;
    const fullPrice = Number(String(futurePackPrice).replace(/\s*€\s*$/, "").replace(",", "."));
    const mobileFullPurchase = window.SonaraLicenseDuration?.localMode?.() === true &&
      !packData.isAutoPlaylist && Number.isFinite(fullPrice) && fullPrice > 0;
    const mobileFullPrice = mobileFullPurchase
      ? escapePackLicenseHtml(new Intl.NumberFormat("fr-FR", {
          style: "currency", currency: "EUR", minimumFractionDigits: 0, maximumFractionDigits: 2
        }).format(fullPrice))
      : "";

    const plannedPriceMarkup = preV1 && futurePackPrice && futurePackPrice !== "Gratuit"
      ? `<small class="pre-v1-price-note">Prix prévu : ${futurePackPrice}</small>`
      : "";

    packList.innerHTML = `
<button class="retour">
    <i data-lucide="ChevronLeft"></i>
   </button>
    

    <section class="body-pack">
    <div class="pack-hero sonara-stats-hero" data-sonara-stats-hero>
    <div class="left-side">

    <div class="card sonara-pack-book-card sonara-pack-book-hero-card" data-sonara-stats-cover-surface tabindex="0" role="group" aria-label="Couverture du pack et statistiques">
      ${packData.isAutoPlaylist
        ? `<img src="${getFilePath(packData.coverPack || packData.tracks?.[0]?.coverPack || "")}" data-sonara-book-cover="${getFilePath(packData.coverPack || packData.tracks?.[0]?.coverPack || "")}" class="cover sonara-pack-book-surface" alt="${escapePackLicenseHtml(packData.title || "Pack")} cover image">`
        : `<img src="${getFilePath(packData.coverPack)}" data-sonara-book-cover="${getFilePath(packData.coverPack)}" class="cover sonara-pack-book-surface" alt="${escapePackLicenseHtml(packData.title || "Pack")} cover image">`}
     

      ${window.SonaraPackStats?.renderPackCover(packData) || ""}
      ${window.SonaraPackStats?.renderNav("cover") || ""}
    </div>

    <button class="pack-share-button" type="button" aria-label="Partager" title="Partager">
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
          ${packData.isAutoPlaylist
            ? ``
            : `<img src="${getFilePath(
                packData.artistProfile?.avatar ||
                packData.artistProfile?.imageArtist ||
                packData.artistProfile?.imageProfile ||
                packData.imageProfile
              )}" class="artist-image">
              `}
          <p class="artist">${packData.isAutoPlaylist ? "Playlist faite par Sonara" : (packData.artistProfile?.name || packData.artist)}</p>
          ${packData.isAutoPlaylist ? "" : packArtistRewardBadgeMarkup(packData.artistProfile)}
          ${mobileFullPurchase ? "" : `<button class="btn-acheter">${packActionLabel}</button>`}
        </div>
        ${mobileFullPurchase ? `
        <div class="pack-mobile-full-actions">
          <button type="button" class="btn-acheter">
            <span data-i18n-whole-text>Acheter le pack</span><span class="pack-full-price">· ${mobileFullPrice}</span>
          </button>
          <button class="pack-share-button pack-share-button-mobile" type="button" aria-label="Partager" title="Partager">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
              <path d="M13 5h6v6m0-6-8 8m5 1v5H5V8h5"/>
            </svg>
          </button>
        </div>` : `
        <button class="pack-share-button pack-share-button-mobile" type="button" aria-label="Partager" title="Partager">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 3v12"></path>
            <path d="m8 7 4-4 4 4"></path>
            <path d="M5 10v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-9"></path>
          </svg>
        </button>`}
         <button class="btn-acheter-desktop">${packActionLabel}</button>
         ${plannedPriceMarkup}
         ${packReportMarkup(packData)}
      </div>
      ${window.SonaraPackStats?.renderPackHero(packData) || ""}
      ${window.SonaraPackStats?.renderNav("desktop") || ""}
    </div>

    <div class="track">

    <div class="track-list-center">
      <div class="track-list">
      <span class="track-number">#</span>
      <span class="track-title">Titre</span>
      <span class="track-artist-placement">Artiste</span>
      <span class="track-duration-placement">Durée</span>
      <span class="track-price-placement">Prix</span>
      </div>
    </div> 

    ${packData.tracks.map((track, index) => `
    
 

      <div class="track-row" data-track-id="${track.id}">

      <span class="track-number">#${index + 1}</span>

<div class="track-title-column">

    <div class="track-card">
      <img src="${track.coverPack ? `${getFilePath(track.coverPack)}` : ''}"
      alt="${track.title} cover" 
     class="track-cover"
    >
   <button class="track-btn-play">
 <span class="track-preview-time">30</span> 

 </button>

    </div>

      <p class="track-title">${track.title}</p>
      </div>
    
          <p class="track-artist">${track.artist}</p>

         

    <div class="track-duration">
          <span class="duration">${window.SonaraPackStats?.trackDuration(track) ?? "—"}</span>
        </div>

        <button class="track-price"
        data-telechargement-url="${track.downloadZip}"
        data-download="${track.downloadPage}"
        title="${preV1 ? `Prix prévu : ${displayPriceWithEuro(track.price || track.trackPrice || track.unitPrice)}` : ""}"
        >${displayPreV1TrackAction(track)}</button>
      </div> 

  <div class="track-row-mobile" data-track-id="${track.id}">

      <span class="track-number-mobile">#${index + 1}</span>


    <div class="track-card-mobile">
      <img src="${getFilePath(track.coverPack)}"
      alt="${track.title} cover" 
     class="track-cover-mobile"
    >   
    <span class="mobile-preview-time">30</span>


    </div>

  
  

      <div class="track-info">
          <p class="track-title-mobile">${track.title}</p>
          <p class="track-artist-mobile">${track.artist}</p>
      </div>
         


        <button class="track-price-mobile"
        data-telechargement-url="${track.downloadZip}"
        data-download="${track.downloadPage}"
        title="${preV1 ? `Prix prévu : ${displayPriceWithEuro(track.price || track.trackPrice || track.unitPrice)}` : ""}"
        >${displayPreV1TrackAction(track)}</button>
      </div> 

  
    `).join('')}
    </div>
    </div>
    </section>
    `;

    schedulePackPageTitleFit();

    const retourBtn = document.querySelector('.retour');

    retourBtn.addEventListener('click', () => {
      window.location.href = "/home.html";
    });

    const publicArtistId = String(
      packData.artistProfile?.accountId ||
      packData.accountId ||
      packData.artistAccountId ||
      packData.artistId ||
      ""
    ).trim();

    if (publicArtistId) {
      const artistDestination =
        `/app/pages/catalog/artist.html?id=${encodeURIComponent(publicArtistId)}`;

      document.querySelectorAll('.artist-image, .artist-info > .artist')
        .forEach((element) => {
          element.classList.add('pack-artist-profile-link');
          element.setAttribute('role', 'link');
          element.setAttribute('tabindex', '0');
          element.setAttribute('aria-label', 'Voir le profil artiste');

          const openArtist = (event) => {
            event.preventDefault();
            event.stopPropagation();
            window.location.href = artistDestination;
          };

          element.addEventListener('click', openArtist);
          element.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              openArtist(event);
            }
          });
        });
    }

    if (pageName) {
      pageName.textContent = "V0.9.3 - Sonara ";
    };

    if (btnAccueil) {
      btnAccueil.addEventListener("click", () => {
        console.log("click accueil")

        window.location.href = "/home.html";
        btnAccueil.classList.add("active");
      });
    }

    lucide.createIcons();
    bindPackShareButton();

    setupPackPreviewPlayer();
    const explorerUsage = params.get("situation");
    const relevantTracks = new Set((Array.isArray(packData.creator_track_usages)?packData.creator_track_usages:[]).filter(item=>item.usage===explorerUsage).map(item=>String(item.trackId)));
    if (explorerUsage && relevantTracks.size) {
      const matched = [...document.querySelectorAll(".track-row[data-track-id], .track-row-mobile[data-track-id]")].filter(row=>relevantTracks.has(row.dataset.trackId));
      matched.forEach(row=>{ row.classList.add("explorer-situation-match"); row.setAttribute("aria-label","Track adaptée à la situation Explorer"); });
      requestAnimationFrame(()=>{
        const first=matched.find(row=>row.dataset.trackId===trackId && row.getClientRects().length)||matched.find(row=>row.getClientRects().length);
        first?.scrollIntoView({block:"center",behavior:"smooth"});
      });
    }

    const btnAcheter = document.querySelectorAll('.btn-acheter, .btn-acheter-desktop');
    const noticeOverlay = document.querySelector('.notice-overlay');
    const noticeClose = document.querySelector('.notice-close');
    const noticeRefuse = document.querySelector('.notice-refuse');
    const noticeAccept = document.querySelector('.notice-accept');
    const playlistLicenseToggle = document.querySelector('.notice-playlist-license-toggle');
    const playlistLicenseDetails = document.querySelector('.notice-playlist-license-details');

    playlistLicenseToggle?.addEventListener('click', () => {
      const willOpen = Boolean(playlistLicenseDetails?.hidden);
      if (playlistLicenseDetails) playlistLicenseDetails.hidden = !willOpen;
      playlistLicenseToggle.setAttribute('aria-expanded', String(willOpen));
      playlistLicenseToggle.textContent = willOpen ? 'Masquer le détail des licences' : 'Voir le détail des licences';
      window.SonaraI18n?.refresh?.();
    });

    const zipTrackButtons = document.querySelectorAll(".track-price, .track-price-mobile");


    let selectedDownloadUrl = null

    zipTrackButtons.forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();

        const trackRow = btn.closest("[data-track-id]");

        selectedPackId = packData.id;
        selectedTrackId = trackRow?.dataset.trackId || null;
        selectedPurchaseType = "track";
        selectedDownloadUrl = btn.dataset.download;

        if (packData?.isAutoPlaylist) {
          const playlistTrack = packData.tracks?.find(
            (track) => String(track.id) === String(selectedTrackId)
          );
          if (playlistTrack?.sourcePackId) {
            window.location.href = `/app/pages/catalog/pack.html?id=${encodeURIComponent(playlistTrack.sourcePackId)}&trackId=${encodeURIComponent(selectedTrackId || "")}`;
            return;
          }
        }

        if (!selectedTrackId) {
          showPopup({
            type: "error",
            title: "Track introuvable",
            message: "Recharge la page puis réessaie."
          });
          return;
        }

        openPackLicenseNotice(
          packData.tracks?.find((track) => String(track.id) === String(selectedTrackId)) || null
        );
      });
    });


    btnAcheter.forEach(btn => {
      btn.addEventListener("click", () => {

        selectedPackId = packData.id;
        selectedTrackId = null;
        selectedPurchaseType = "pack";

        openPackLicenseNotice(packData);
      });
    });


    noticeClose.addEventListener("click", closePackLicenseNotice);

    noticeRefuse.addEventListener("click", closePackLicenseNotice);

    noticeOverlay.addEventListener("click", (event) => {
      if (event.target === noticeOverlay) closePackLicenseNotice();
    });

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && noticeOverlay.style.display === "flex") {
        closePackLicenseNotice();
      }
    });

    noticeAccept.addEventListener("click", () => {
      startStripePayment();
    });




  }

};



const profile = getStoredPackProfile();

const mobileCreateBtn = document.querySelector(".nav-mobile-create");

if (mobileCreateBtn && profile?.role !== "both") {
  mobileCreateBtn.style.display = "none";
}

function setActiveNav(activeBtn) {
  document.querySelectorAll(".nav-mobile-btn").forEach(btn => {
    btn.classList.remove("active");
  });

  activeBtn.classList.add("active");
}


document.querySelector(".nav-mobile-home").addEventListener("click", () => {
    setActiveNav(document.querySelector(".nav-mobile-home"))
  window.location.href = "/home.html";
});

document.querySelector(".nav-mobile-create").addEventListener("click", () => {
  window.location.href = "/app/pages/creator/dashboard.html";
});

document.querySelector(".nav-mobile-library").addEventListener("click", () => {


  window.location.href = "/app/pages/catalog/library.html"
});

async function initializePackPage() {
  try {
    updatePackLoading(10, "Préparation du pack…");

    if (!packId && !playlistId) {
      throw new Error("Lien de pack invalide.");
    }

    updatePackLoading(48, "Connexion au catalogue Sonara…");
    updatePackLoading(66, "Chargement du pack…");

    // API mode and pack data are independent requests; start both together.
    // Rendering waits for the verified mode so pricing/access rules stay correct.
    await Promise.all([
      window.SonaraCommercial?.ready?.() || Promise.resolve(),
      loadPack({ render: false })
    ]);
    renderPack();
    if(params.get('renewLicense')==='1' && window.SonaraLicenseDuration?.localMode?.() && !packData?.isAutoPlaylist && ['', 'audio'].includes(String(packData?.contentType||'audio').toLowerCase())) {
      const item=trackId?packData.tracks?.find(t=>String(t.id)===String(trackId)):packData;
      if(item){selectedPackId=packData.id;selectedTrackId=trackId||null;selectedPurchaseType=trackId?'track':'pack';openPackLicenseNotice(item);}
    }
    finishPackLoading("Pack prêt");
  } catch (error) {
    console.error("Erreur ouverture du pack :", error);

    const networkIssue = navigator.onLine === false || error instanceof TypeError || error?.name === "AbortError";
    const message = navigator.onLine === false
      ? "Aucune connexion Internet : impossible de charger cette page."
      : error?.name === "AbortError"
        ? "Connexion au serveur trop lente : impossible de charger cette page."
        : networkIssue
          ? "Erreur de connexion : impossible de charger le pack depuis le serveur."
          : error?.message || "Impossible d’ouvrir ce pack.";

    updatePackLoading(100, message);
    finishPackLoading(message);

    showPopup({
      type: "error",
      title: networkIssue ? "Erreur de connexion" : "Pack indisponible",
      message
    });
  }
}

function syncPackOfflineBanner() {
  const id = "sonara-pack-network-error";
  document.getElementById(id)?.remove();
  if (navigator.onLine !== false) return;
  const banner = document.createElement("div");
  banner.id = id;
  banner.setAttribute("role", "alert");
  banner.style.cssText = "position:sticky;top:0;z-index:9999;padding:14px 18px;background:#111;color:white;border-bottom:1px solid #777;text-align:center";
  banner.textContent = "Erreur de connexion : impossible de charger ce pack ou ses previews tant que le réseau est indisponible.";
  (packList || document.body).prepend(banner);
}
window.addEventListener("offline", syncPackOfflineBanner);
window.addEventListener("online", syncPackOfflineBanner);
syncPackOfflineBanner();

initializePackPage();

