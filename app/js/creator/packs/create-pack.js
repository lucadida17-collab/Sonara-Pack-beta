
const CreatePack = document.querySelector(".create-pack");

if (!CreatePack) {
  throw new Error("Conteneur .create-pack introuvable.");
}

function createPackTranslate(value) {
  // Le moteur DOM traduit la source française une seule fois, y compris les
  // messages asynchrones. Garder la source permet de changer de langue à chaud.
  return value;
}


const artistProfile = readArtistProfile();
const draftId = new URLSearchParams(window.location.search).get("draft") || "current";
let draftKey = `artist:${artistProfile.id || artistProfile.accountId || "unknown"}:${draftId}`;

const DRAFT_DATABASE = "sonara-create-pack";
const DRAFT_STORE = "drafts";
const MAX_TRACKS = 20;
const MAX_IMAGE_SIZE = 8 * 1024 * 1024;
const AUDIO_UPLOAD_POLICY = window.SonaraAudioUploadPolicy;
const MAX_AUDIO_SIZE = Number(AUDIO_UPLOAD_POLICY?.MAX_MP3_FILE_SIZE_BYTES || 0);
const MAX_AUDIO_SIZE_MB = Number(AUDIO_UPLOAD_POLICY?.MAX_MP3_FILE_SIZE_MB || 0);
const MAX_RESOURCE_SIZE = 250 * 1024 * 1024;
const MAX_RESOURCES = 20;
const TRACK_MIN_PRICE = 1;
const TRACK_MAX_PRICE = 100;
const PACK_MIN_PRICE = 1;
const PACK_MAX_PRICE = 100000;
const FORCE_NEW_PACK_KEY = "sonara-create-pack-force-new";
const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const ALLOWED_MIDI_EXTENSIONS = new Set([".mid", ".midi"]);
const ALLOWED_DAW_EXTENSIONS = new Set([".flp", ".als", ".rpp", ".logicx", ".cpr", ".ptx", ".song"]);
const DAW_OPTIONS = [
  ["fl-studio", "FL Studio"],
  ["ableton-live", "Ableton Live"],
  ["logic-pro", "Logic Pro"],
  ["reaper", "Reaper"],
  ["cubase", "Cubase"],
  ["pro-tools", "Pro Tools"],
  ["studio-one", "Studio One"],
  ["other", "Autre"]
];

const creatorPackUsages = Object.freeze({
  cinematic_emotion: "Cinématique & Émotion",
  vlog_lifestyle: "Vlog & Lifestyle",
  documentary_suspense: "Documentaire & Suspense",
  urban_energy: "Urbain & Énergie",
  podcast_chill: "Podcast & Chill",
  gaming_tech: "Gaming & Tech",
  intro_transition: "Intro & Transition",
});

const distributionCategories = [
  ["rap-hiphop", "Rap & Hip-Hop"],
  ["pop", "Pop"],
  ["rnb-soul", "R&B & Soul"],
  ["electronic", "Électro"],
  ["rock-alternative", "Rock & Alternative"],
  ["chanson", "Chanson"],
  ["vocal", "Vocal & chant"],
  ["beats-production", "Beatmaking & production"],
  ["afro", "Afro"],
  ["reggae-dancehall", "Reggae & Dancehall"],
  ["jazz", "Jazz"],
  ["piano", "Piano"],
  ["cinematic", "Cinématique"],
  ["classical", "Classique"],
  ["drums-percussion", "Batterie & percussions"],
  ["violin-strings", "Violon & cordes"],
  ["guitar", "Guitare"],
  ["orchestral", "Orchestre"],
  ["ambient-textures", "Ambient & textures"],
  ["sound-design", "Sound design"],
  ["other", "Autre"]
];

const CREATE_PACK_LICENSE_PERMISSIONS = [
  ["personalProjects", "Projets personnels", "Utilisation dans ses propres créations personnelles."],
  ["commercialProjects", "Projets commerciaux", "Utilisation professionnelle ou commerciale."],
  ["monetization", "Monétisation", "Les projets intégrant les sons peuvent générer des revenus."],
  ["socialMedia", "Réseaux sociaux", "TikTok, Instagram, YouTube et plateformes similaires."],
  ["videoFilm", "Vidéos et films", "Films, courts métrages, documentaires et contenus vidéo."],
  ["advertising", "Publicités", "Campagnes publicitaires et contenus de marque."],
  ["gamesApps", "Jeux et applications", "Jeux vidéo, applications et expériences interactives."],
  ["podcasts", "Podcasts", "Podcasts, émissions et contenus audio parlés."],
  ["liveStreaming", "Live et streaming", "Diffusion en direct et rediffusions."],
  ["clientWork", "Travail client", "Créations réalisées pour le compte d’un client."],
  ["soundEditing", "Modification dans un DAW", "Découpe, effets, mixage et transformation créative."],
  ["unlimitedProjects", "Projets illimités", "La licence n’impose pas de limite de projets."]
];

const CREATE_PACK_LICENSE_RESTRICTIONS = [
  ["standaloneResale", "Revente isolée", "Interdiction de revendre les sons seuls ou presque inchangés."],
  ["redistribution", "Partage ou redistribution", "Interdiction de partager le pack ou ses fichiers sources."],
  ["musicPlatformUpload", "Upload musical autonome", "Interdiction de publier les sons seuls comme morceau sur une plateforme musicale."],
  ["contentIdRegistration", "Enregistrement Content ID", "Interdiction d’enregistrer les sons seuls dans un système de revendication automatique."],
  ["sublicensing", "Sous-licence", "Interdiction de revendre ou transférer la licence à une autre personne."],
  ["misleadingOwnership", "Fausse propriété", "Interdiction de prétendre être l’auteur original des sons."]
];

function createDefaultPackLicense() {
  return {
    template: "sonara-standard",
    version: 1,
    name: "Licence standard Sonara",
    creditRequired: false,
    permissions: Object.fromEntries(
      CREATE_PACK_LICENSE_PERMISSIONS.map(([key]) => [key, true])
    ),
    restrictions: Object.fromEntries(
      CREATE_PACK_LICENSE_RESTRICTIONS.map(([key]) => [key, true])
    ),
    customPermissions: [],
    customRestrictions: [],
    customTerms: ""
  };
}

function cloneCreatePackLicense(value) {
  const fallback = createDefaultPackLicense();
  const source = value && typeof value === "object" ? value : {};
  return {
    ...fallback,
    ...source,
    version: 1,
    permissions: {
      ...fallback.permissions,
      ...(source.permissions || {})
    },
    restrictions: {
      ...fallback.restrictions,
      ...(source.restrictions || {})
    },
    customPermissions: Array.isArray(source.customPermissions)
      ? source.customPermissions.map((item) => String(item || "").trim()).filter(Boolean)
      : [],
    customRestrictions: Array.isArray(source.customRestrictions)
      ? source.customRestrictions.map((item) => String(item || "").trim()).filter(Boolean)
      : [],
    customTerms: String(source.customTerms || "")
  };
}

let currentStep = 0;
let globalPricePending = false;
let createPackV2StoreEnabled = false;
let createPackLocalV1Review = false;
let createPackPreV1Pricing = false;
let preV1NoticeShownHere = false;
let saveTimer = null;
let isSubmitting = false;
let objectUrls = new Set();

const packData = {
  identity: {
    title: "",
    categorie: "",
    creatorUsage: "",
    contentType: "audio",
    primaryAudience: "",
    dawName: "",
    dawVersion: "",
    dawPlugins: "",
    coverFile: null
  },
  tracks: [createEmptyTrack()],
  resources: [],
  globalPrice: "",
  globalIsFree: false,
  globalPriceCustomized: false,
  license: createDefaultPackLicense(),
  packLicenseTerm: "perpetual",
  rightsDeclarationAccepted: false,
  creationProcess: {
    humanCreationConfirmed: false, daw: "", instruments: [], plugins: [], midiPresent: false,
    aiAssistanceUsed: false, aiAssistanceType: "none", aiAssistanceDetails: "", processComment: ""
  },
  creationEvidenceFiles: [],
  rightsEvidenceFiles: [],
  contentIdEvidenceFiles: [],
  contentIdProofMethod: "",
  creatorAttestation: false,
  contentIdAttestation: false,
  updatedAt: null
};

const resourceDraftsByType = {
  midi: [],
  daw: []
};


CreatePack.innerHTML = `
  <button type="button" class="back-btn"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5m7 7-7-7 7-7"/></svg><span>Retour Dashboard</span></button>

  <section class="hero">
    <p class="create-pack-eyebrow">SONARA CREATOR</p>
    <h1>Créer un pack</h1>
    <span>Construis un pack complet, propre et prêt à être validé.</span><small class="sonara-keyboard-hint">Clavier : flèches · ZQSD / WASD · Entrée pour sélectionner ou continuer</small>
  </section>

  <section class="progress" aria-label="Progression">
    <button type="button" class="step active" data-step="0">Pack</button>
    <button type="button" class="step" data-step="1">Contenu</button>
    <button type="button" class="step" data-step="2">Prix global</button>
    <button type="button" class="step" data-step="3">Contrôle audio</button>
    <button type="button" class="step" data-step="4">Licence</button>
    <button type="button" class="step" data-step="5">Droits d’utilisation</button>
  </section>

  <section class="draft-state" aria-live="polite">
    <span class="draft-state-dot"></span>
    <span class="draft-state-text">Chargement du brouillon…</span>
  </section>

  <section class="mission-card" id="missionCard"></section>
`;

const missionCard = document.querySelector("#missionCard");
const steps = [...document.querySelectorAll(".step")];
const createKeyboardFlow = window.SonaraKeyboardFlow?.install({getRoot:()=>missionCard.querySelector(".step-panel"),getNext:()=>missionCard.querySelector(".next-btn")});

document.querySelector(".back-btn").addEventListener("click", async () => {
  await leaveCreatePackAndSaveDraft();
});

steps.forEach((step) => {
  step.addEventListener("click", async () => {
    const requestedStep = Number(step.dataset.step);

    if (isSubmitting || step.hidden || requestedStep === currentStep) return;
    if (requestedStep === currentStep + 1) {
      missionCard.querySelector(".next-btn")?.click();
      return;
    }
    if (requestedStep > currentStep) return;

    await persistCurrentScreen();
    currentStep = requestedStep;
    render();
  });
});

window.addEventListener("beforeunload", () => {
  releaseObjectUrls();
});

init();

async function verifyStripeBeforeCreatePack() {
  const artistId = artistProfile.accountId || artistProfile.id || "";

  if (!artistId) return false;

  try {
    const response = await fetch(`${API_URL}/api/stripe/account-status`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ artistId })
    });
    const data = await response.json().catch(() => ({}));

    return response.ok && data.stripeStatus === "verified";
  } catch (error) {
    console.warn("Vérification Stripe Create Pack impossible :", error);
    return false;
  }
}

async function init() {
  // L'accès à Create Pack est décidé depuis le dashboard Creator.
  // Les formats Boutique (MIDI / DAW) restent invisibles et bloqués jusqu'à la V2.
  const commercialState = await window.SonaraCommercial?.ready?.()
    || window.SonaraCommercial?.getState?.()
    || { paymentsActive: false };
  // Ne jamais ouvrir la création sur un fallback PRE_V1 si l'API locale
  // n'a pas confirmé l'environnement. Le backend vérifie aussi Stripe.
  if (commercialState.confirmedByApi !== true) {
    CreatePack.innerHTML = '<section class="create-pack-error" role="alert">Impossible de vérifier le mode Sonara. Démarre le serveur de cet environnement et recharge cette page.</section>';
    return;
  }
  createPackPreV1Pricing = commercialState.mode === "PRE_V1" && commercialState.paymentsActive !== true;
  createPackLocalV1Review = commercialState.environment === "local" && commercialState.mode === "COMMERCIAL";
  const v2State = await window.SonaraV2?.ready?.()
    || window.SonaraV2?.getState?.()
    || { enabled: false, storeEnabled: false };
  createPackV2StoreEnabled = commercialState.paymentsActive === true &&
    v2State.enabled === true && v2State.storeEnabled === true;

  if (commercialState.bankRequiredForPackCreation === true) {
    const stripeVerified = await verifyStripeBeforeCreatePack();
    if (!stripeVerified) {
      window.location.replace("/app/pages/creator/management/bank.html");
      return;
    }
  }

  const params = new URLSearchParams(window.location.search);
  const forceNewPack = sessionStorage.getItem(FORCE_NEW_PACK_KEY) === "true";

  if (!createPackV2StoreEnabled) {
    const existing = await readDraft(draftKey);
    if (["midi", "daw"].includes(String(existing?.identity?.contentType || "").toLowerCase())) {
      // Preserve the prepared V2 draft; V1 uses its own audio draft.
      draftKey += ":v1-audio";
    }
  }

  if (forceNewPack) {
    sessionStorage.removeItem(FORCE_NEW_PACK_KEY);
    await deleteDraftSafely(draftKey);
  } else if (params.get("new") === "true") {
    await deleteDraftSafely(draftKey);
  } else {
    const saved = await readDraft(draftKey);
    const savedType = String(saved?.identity?.contentType || "audio").toLowerCase();
    if (saved && (createPackV2StoreEnabled || savedType === "audio")) {
      hydratePackData(saved);
    }
  }

  if (!createPackV2StoreEnabled) {
    // PRE_V1 et V1 = Create Pack audio uniquement.
    // Les choix Boutique / MIDI / DAW / audience attendent le lancement V2.
    packData.identity.contentType = "audio";
    packData.identity.primaryAudience = "both";
    packData.identity.dawName = "";
    packData.identity.dawVersion = "";
    packData.identity.dawPlugins = "";
    packData.resources = [];
  }

  updateDraftState("Brouillon prêt", "ready");
  render();
}

function readArtistProfile() {
  try {
    return JSON.parse(localStorage.getItem("sonaraProfile") || "null") || {};
  } catch {
    return {};
  }
}

function createEmptyTrack({ coverFile = null, coverMode = "pack" } = {}) {
  return {
    id: crypto.randomUUID ? crypto.randomUUID() : `track_${Date.now()}_${Math.random()}`,
    title: "",
    price: "",
    isFree: false,
    coverMode: coverMode === "custom" ? "custom" : "pack",
    coverFile,
    audioFile: null,
    duration: 0,
    licenseTerm: "inherit",
    previewMode: "auto",
    previewStart: 0,
    listeningStart: 0,
    listeningEnd: null,
    rightsInfo: defaultTrackRightsInfo()
  };
}

function defaultTrackRightsInfo() {
  return { status: "controlled", kinds: [], permissionsConfirmed: false,
    management: "none", managerName: "", notes: "" };
}

function normalizeDraftTrackRightsInfo(input) {
  const safe = input && typeof input === "object" ? input : {};
  return {
    status: safe.status === "third_party" ? "third_party" : "controlled",
    kinds: Array.isArray(safe.kinds) ? safe.kinds.filter(k => RIGHTS_KIND_OPTIONS.some(([id]) => id === k)) : [],
    permissionsConfirmed: safe.permissionsConfirmed === true,
    management: RIGHTS_MANAGEMENT_OPTIONS.some(([id]) => id === safe.management) ? safe.management : "none",
    managerName: String(safe.managerName || "").slice(0, 140),
    notes: String(safe.notes || "").slice(0, 500)
  };
}

function trackUsesPackCover(track) {
  // Toutes les tracks audio créées héritent de la pochette du pack.
  return true;
}

function sameFileIdentity(firstFile, secondFile) {
  if (!firstFile || !secondFile) return false;
  return (
    String(firstFile.name || "") === String(secondFile.name || "") &&
    Number(firstFile.size || 0) === Number(secondFile.size || 0) &&
    String(firstFile.type || "") === String(secondFile.type || "") &&
    Number(firstFile.lastModified || 0) === Number(secondFile.lastModified || 0)
  );
}

function resolveHydratedTrackCoverMode(track, packCoverFile) {
  if (track?.coverMode === "custom") {
    // Compatibilité anciens brouillons : sans vraie cover personnalisée,
    // la cover du pack/album reste bien celle de la track.
    if (!track?.coverFile || sameFileIdentity(track.coverFile, packCoverFile)) {
      return "pack";
    }
    return "custom";
  }
  if (track?.coverMode === "pack") return "pack";

  // Migration des brouillons créés avant l'héritage automatique des covers.
  // Une ancienne track qui contient la même image que le pack doit être
  // considérée comme héritée, pas comme une cover personnalisée obligatoire.
  if (!track?.coverFile || sameFileIdentity(track.coverFile, packCoverFile)) {
    return "pack";
  }

  return "custom";
}

function getEffectiveTrackCover(track) {
  return trackUsesPackCover(track)
    ? packData.identity.coverFile || null
    : track?.coverFile || null;
}

function syncInheritedTrackCovers() {
  packData.tracks.forEach((track) => {
    if (!trackUsesPackCover(track)) return;
    track.coverMode = "pack";
    track.coverFile = packData.identity.coverFile || null;
  });
}

function titleFromAudioFile(file) {
  return String(file?.name || "")
    .replace(/\.[^.]+$/, "")
    .replace(/_+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 70);
}

function isBlankTrack(track) {
  return Boolean(track) && !String(track.title || "").trim() && !track.audioFile;
}

function hydratePackData(saved) {
  packData.identity = {
    title: saved.identity?.title || "",
    categorie: saved.identity?.categorie || "",
    creatorUsage: Object.hasOwn(creatorPackUsages, saved.identity?.creatorUsage || saved.creatorUsage || "") ? (saved.identity?.creatorUsage || saved.creatorUsage) : "",
    contentType: ["audio", "midi", "daw"].includes(saved.identity?.contentType)
      ? saved.identity.contentType
      : "audio",
    primaryAudience: ["creators", "artists", "both"].includes(saved.identity?.primaryAudience)
      ? saved.identity.primaryAudience
      : "both",
    dawName: String(saved.identity?.dawName || ""),
    dawVersion: String(saved.identity?.dawVersion || ""),
    dawPlugins: String(saved.identity?.dawPlugins || ""),
    coverFile: saved.identity?.coverFile || null
  };

  packData.tracks =
    Array.isArray(saved.tracks) && saved.tracks.length
      ? saved.tracks.map((track) => ({
          id: track.id || createEmptyTrack().id,
          title: track.title || "",
          price: track.price || "",
          isFree: Boolean(track.isFree),
          coverMode: resolveHydratedTrackCoverMode(
            track,
            saved.identity?.coverFile || null
          ),
          coverFile: track.coverFile || null,
          audioFile: track.audioFile || null,
          duration: Number(track.duration) || 0,
          licenseTerm: track.licenseTerm || "inherit",
          previewMode: track.previewMode === "manual" ? "manual" : "auto",
          previewStart: Math.max(0, Number(track.previewStart) || 0),
          listeningStart: Number(track.listeningStart) || 0,
          listeningEnd: typeof track.listeningEnd === 'number' ? track.listeningEnd : null,
          rightsInfo: normalizeDraftTrackRightsInfo(track.rightsInfo)
        }))
      : [createEmptyTrack()];

  syncInheritedTrackCovers();

  packData.resources = Array.isArray(saved.resources)
    ? saved.resources.map((resource) => ({
        id: resource.id || createResourceId(),
        title: String(resource.title || titleFromResourceFile(resource.file) || "Ressource"),
        price: String(resource.price || ""),
        isFree: Boolean(resource.isFree),
        coverMode: resource?.coverMode === "custom" && resource?.coverFile ? "custom" : "pack",
        coverFile: resource?.coverMode === "custom" && resource?.coverFile
          ? resource.coverFile
          : (saved.identity?.coverFile || resource.coverFile || null),
        file: resource.file || null,
        originalName: String(resource.originalName || resource.file?.name || ""),
        size: Number(resource.size || resource.file?.size || 0),
        extension: String(resource.extension || getFileExtension(resource.file?.name || resource.originalName || ""))
      }))
    : [];
  syncInheritedResourceCovers();
  if (["midi", "daw"].includes(packData.identity.contentType)) {
    resourceDraftsByType[packData.identity.contentType] = packData.resources;
  }

  packData.globalPrice = saved.globalPrice || "";
  packData.globalIsFree = Boolean(saved.globalIsFree);
  packData.globalPriceCustomized = Boolean(saved.globalPriceCustomized);
  packData.license = cloneCreatePackLicense(saved.license);
  packData.packLicenseTerm = saved.packLicenseTerm || "perpetual";
  packData.rightsDeclarationAccepted = Boolean(saved.rightsDeclarationAccepted);
  packData.creationProcess = {
    humanCreationConfirmed: Boolean(saved.creationProcess?.humanCreationConfirmed),
    publicMetadataResearchConsent: saved.creationProcess?.publicMetadataResearchConsent === true,
    daw: String(saved.creationProcess?.daw || ""),
    instruments: Array.isArray(saved.creationProcess?.instruments) ? saved.creationProcess.instruments : [],
    plugins: Array.isArray(saved.creationProcess?.plugins) ? saved.creationProcess.plugins : [],
    midiPresent: Boolean(saved.creationProcess?.midiPresent),
    aiAssistanceUsed: Boolean(saved.creationProcess?.aiAssistanceUsed),
    aiAssistanceType: String(saved.creationProcess?.aiAssistanceType || "none"),
    aiAssistanceDetails: String(saved.creationProcess?.aiAssistanceDetails || ""),
    processComment: String(saved.creationProcess?.processComment || "")
  };
  packData.creationEvidenceFiles = [];
  packData.rightsEvidenceFiles = [];
  packData.contentIdEvidenceFiles = [];
  packData.contentIdProofMethod = "";
  packData.creatorAttestation = false;
  packData.contentIdAttestation = false;
  packData.updatedAt = saved.updatedAt || null;
}

function currentStepReadyForNext() {
  const identity = packData.identity;
  if (currentStep === 0) {
    return Boolean(identity.title.trim() && identity.categorie && identity.coverFile &&
      (!isAudioContent() || Object.hasOwn(creatorPackUsages, identity.creatorUsage)) &&
      (!createPackV2StoreEnabled || !isAudioContent() || ["creators","artists","both"].includes(identity.primaryAudience)));
  }
  if (currentStep === 1 && isAudioContent()) {
    return packData.tracks.length > 0 && packData.tracks.every(track =>
      track.title.trim() && (track.isFree || isPaidPrice(track.price)) &&
      getEffectiveTrackCover(track) && track.audioFile && !validateAudioFile(track.audioFile));
  }
  if (currentStep === 2) {
    return !globalPricePending && (packData.globalIsFree || isValidGlobalPrice(packData.globalPrice));
  }
  if (currentStep === 4) return Boolean(String(packData.license?.name || "").trim());
  return false;
}
function updateSteps() {
  const lastVisible = currentStep + (currentStepReadyForNext() ? 1 : 0);
  steps.forEach((step, index) => {
    step.hidden = index > lastVisible;
    step.classList.toggle("active", index === currentStep);
    step.classList.toggle("completed", index < currentStep);
    step.classList.toggle("available", index === currentStep + 1 && !step.hidden);
    if (index === currentStep) step.setAttribute("aria-current", "step");
    else step.removeAttribute("aria-current");
  });
}
missionCard.addEventListener("input", updateSteps);
missionCard.addEventListener("change", updateSteps);
let createFlowCoverFile = null;
let createFlowCoverUrl = "";
function updateCreateFlowBackground() {
  const file = packData.identity.coverFile;
  if (file === createFlowCoverFile) return;
  if (createFlowCoverUrl) URL.revokeObjectURL(createFlowCoverUrl);
  createFlowCoverFile = file;
  createFlowCoverUrl = file ? URL.createObjectURL(file) : "";
  document.body.classList.toggle("create-flow-has-cover", Boolean(createFlowCoverUrl));
  if (createFlowCoverUrl) {
    document.body.style.setProperty("--create-flow-cover", "url(" + JSON.stringify(createFlowCoverUrl) + ")");
  } else {
    document.body.style.removeProperty("--create-flow-cover");
  }
}
window.addEventListener("pagehide", (event) => {
  if (!event.persisted && createFlowCoverUrl) URL.revokeObjectURL(createFlowCoverUrl);
});
function render() {
  createKeyboardFlow?.clear();
  updateCreateFlowBackground();
  missionCard.querySelectorAll("audio").forEach(audio => audio.pause());
  releaseObjectUrls();
  updateSteps();
  missionCard.classList.toggle("is-license-step", currentStep === 4 || currentStep === 5);

  const screens = [
    renderIdentity,
    renderContent,
    renderPrice,
    renderPreviewSettings,
    renderLicense,
    renderRights
  ];

  screens[currentStep]();
  updateSteps();
  requestAnimationFrame(() => window.SonaraI18n?.refresh?.());
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function visibilityChoiceIcon(iconKey) {
  const icons = {
    audio: `
      <svg viewBox="0 0 32 32" aria-hidden="true" focusable="false">
        <path d="M7 17v-2a9 9 0 0 1 18 0v2"></path>
        <path d="M7 17h2.5v7H7a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2Z"></path>
        <path d="M25 17h-2.5v7H25a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2Z"></path>
        <path d="M12 20h1.5l1.2-3.5 2.3 7 1.7-5 1.1 1.5H22"></path>
      </svg>`,
    midi: `
      <svg viewBox="0 0 32 32" aria-hidden="true" focusable="false">
        <rect x="4.5" y="7" width="23" height="18" rx="3"></rect>
        <path d="M9 7v18M14 7v18M19 7v18M24 7v18"></path>
        <path class="icon-fill" d="M7.5 7h3v10h-3zM12.5 7h3v10h-3zM22.5 7h3v10h-3z"></path>
      </svg>`,
    daw: `
      <svg viewBox="0 0 32 32" aria-hidden="true" focusable="false">
        <rect x="4" y="5" width="24" height="22" rx="3"></rect>
        <path d="M4 11h24M11 11v16M18 11v16"></path>
        <path d="M7 15h2M7 19h2M7 23h2M14 15h2M14 21h2M21 16h4M21 20h3M21 24h4"></path>
        <circle class="icon-fill" cx="15" cy="18" r="1.4"></circle>
      </svg>`,
    creators: `
      <svg viewBox="0 0 32 32" aria-hidden="true" focusable="false">
        <path d="M5 11h22v15H5z"></path>
        <path d="M5 11 8 5h19l-3 6"></path>
        <path d="M10 5 7 11M16 5l-3 6M22 5l-3 6"></path>
        <path class="icon-fill" d="m14 16 6 3.5-6 3.5z"></path>
      </svg>`,
    artists: `
      <svg viewBox="0 0 32 32" aria-hidden="true" focusable="false">
        <rect x="7" y="5" width="8" height="14" rx="4"></rect>
        <path d="M4.5 15a6.5 6.5 0 0 0 13 0M11 21.5V27M7 27h8"></path>
        <path d="M21 10v11"></path>
        <path d="M21 10 27 8v9"></path>
        <circle class="icon-fill" cx="19" cy="22" r="2.4"></circle>
        <circle class="icon-fill" cx="25" cy="18" r="2.4"></circle>
      </svg>`,
    both: `
      <svg viewBox="0 0 36 32" aria-hidden="true" focusable="false">
        <rect x="2.5" y="7" width="14" height="18" rx="3"></rect>
        <path d="M2.5 12h14M5 7l2 5M10 7l2 5"></path>
        <path class="icon-fill" d="m8 16 5 3-5 3z"></path>
        <rect x="21" y="5" width="7" height="13" rx="3.5"></rect>
        <path d="M18.5 15a6 6 0 0 0 12 0M24.5 21v6M21 27h7"></path>
        <path d="M31 9v10"></path>
        <circle class="icon-fill" cx="29" cy="20" r="2"></circle>
      </svg>`
  };
  return icons[iconKey] || icons.audio;
}

function renderVisibilityChoice(group, value, title, description, iconKey) {
  const active = String(packData.identity?.[group] || "") === String(value);
  const safeIconKey = ["audio", "midi", "daw", "creators", "artists", "both"].includes(iconKey)
    ? iconKey
    : "audio";
  return `
    <button
      type="button"
      class="visibility-v2-choice visibility-v2-choice--${safeIconKey} ${active ? "is-active" : ""}"
      data-visibility-group="${group}"
      data-visibility-value="${value}"
      aria-pressed="${active ? "true" : "false"}"
    >
      <span class="visibility-v2-choice-icon">${visibilityChoiceIcon(safeIconKey)}</span>
      <span><strong>${escapeHtml(title)}</strong><small>${escapeHtml(description)}</small></span>
    </button>
  `;
}

function cameraIcon() {
  return `
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M14.5 4 16 6h3a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h3l1.5-2h5Z"></path>
      <circle cx="12" cy="13" r="3.5"></circle>
    </svg>
  `;
}

function renderImageDropzone(inputId, file, title, subtitle, asPackBook = false) {
  const previewUrl = file ? createObjectUrl(file) : "";

  return `
    <label class="cover-picker ${file ? "has-file" : ""}" for="${inputId}">
      <input id="${inputId}" type="file" accept="image/jpeg,image/png,image/webp">

      ${file ? `
        <img class="cover-picker-preview ${asPackBook ? "sonara-pack-book-surface" : ""}" src="${previewUrl}" ${asPackBook ? `data-sonara-book-cover="${previewUrl}"` : ""} alt="Aperçu de la cover sélectionnée">
        <span class="cover-picker-action">
          <span class="cover-picker-camera">${cameraIcon()}</span>
          <span>
            <strong>Changer la pochette</strong>
            <small data-user-content>${escapeHtml(file.name)}</small>
          </span>
        </span>
      ` : `
        <span class="cover-picker-camera">${cameraIcon()}</span>
        <span class="cover-picker-copy">
          <strong>${title}</strong>
          <small>${subtitle}</small>
        </span>
      `}
    </label>
  `;
}

function isAudioContent() {
  return String(packData.identity.contentType || "audio") === "audio";
}

function isMidiContent() {
  return String(packData.identity.contentType || "") === "midi";
}

function isDawContent() {
  return String(packData.identity.contentType || "") === "daw";
}

function renderIdentity() {
  updateCreateFlowBackground();
  missionCard.innerHTML = `
    <section class="step-panel sonara-identity-flow">
      <header class="step-header">
        <p class="step-number">ÉTAPE 1 SUR 6</p>
        <h2>Paramètres du pack</h2><p class="identity-flow-intro">Donnez à votre pack son nom, son univers et sa pochette.</p>
      </header>

      <div class="form-grid">
        <label class="field">
          <span>Nom du pack</span>
          <input
            class="pack-title"
            maxlength="70"
            placeholder="Saisir le nom du pack"
            value="${escapeHtml(packData.identity.title)}"
          >
          <small class="field-hint">Le nom apparaîtra dans le catalogue et sur votre profil.</small>
          <small class="field-error" data-error="identity-title"></small>
        </label>

        <label class="field">
          <span>Style musical</span>
          <select class="pack-category">
            <option value="">Choisir le style</option>
            ${distributionCategories.filter(([key]) => key !== "beats-production").map(([value, label]) => `
              <option value="${value}" ${packData.identity.categorie === value ? "selected" : ""}>
                ${label}
              </option>
            `).join("")}
          </select>
          <small class="field-hint">Choisissez le style musical de votre pack pour aider les créateurs à le trouver.</small>
          <small class="field-error" data-error="identity-category"></small>
        </label>

        ${isAudioContent() ? `<div class="field pack-usage-field">
          <span>Situation / Usage vidéo</span>
          <select id="creator-pack-usage" class="pack-usage" hidden aria-hidden="true" tabindex="-1" aria-describedby="creator-pack-usage-hint creator-pack-usage-error">
            <option value="">Choisir une situation</option>
            ${Object.entries(creatorPackUsages).map(([id, label]) => `<option value="${id}" ${packData.identity.creatorUsage === id ? "selected" : ""}>${escapeHtml(label)}</option>`).join("")}
          </select>
          <button type="button" class="create-usage-open" aria-expanded="false"><i data-lucide="compass"></i><strong data-usage-label>${creatorPackUsages[packData.identity.creatorUsage] || "Choisir une situation"}</strong><i data-lucide="chevron-down"></i></button>
          <div class="creator-explorer-grid create-usage-cards" hidden>${Object.entries(creatorPackUsages).map(([id,label],i)=>`<button type="button" class="creator-explorer-card tone-${["cinema","vlog","documentary","urban","podcast","gaming","intro"][i]}" data-create-usage="${id}" aria-pressed="${String(packData.identity.creatorUsage===id)}"><img class="creator-explorer-category-art" src="/assets/image/explorer/${["cinema","vlog","documentary","urban","podcast","gaming","intro"][i]}.jpg" alt=""><strong>${escapeHtml(label)}</strong></button>`).join("")}</div>
          <small class="field-hint" id="creator-pack-usage-hint">Cette situation classe le pack entier dans Explorer après validation. Toutes ses tracks restent réunies.</small>
          <small class="field-error" id="creator-pack-usage-error" data-error="identity-usage"></small>
        </div>` : ""}
      </div>

      ${createPackV2StoreEnabled ? `
      <section class="visibility-v2-block" aria-labelledby="content-type-title">
        <div class="visibility-v2-heading">
          <h3 id="content-type-title">Type de contenu</h3>
          <small>L’audio garde le fonctionnement Sonara actuel. MIDI et projets DAW sont des ressources de production.</small>
        </div>
        <div class="visibility-v2-choice-grid visibility-v2-content-types">
          ${renderVisibilityChoice("contentType", "audio", "Audio", "Morceaux, prods, instrumentales, samples et autres fichiers audio.", "audio")}
          ${renderVisibilityChoice("contentType", "midi", "MIDI", "Fichiers MIDI destinés à la création et à la production musicale.", "midi")}
          ${renderVisibilityChoice("contentType", "daw", "Projet DAW", "Projet de production à ouvrir dans un logiciel compatible.", "daw")}
        </div>
      </section>

      ${isAudioContent() ? `
      <section class="visibility-v2-block" aria-labelledby="primary-audience-title">
        <div class="visibility-v2-heading">
          <h3 id="primary-audience-title">Destiné principalement à</h3>
          <small>Ce choix améliore la mise en avant. Il ne bloque jamais l’achat par un autre public.</small>
        </div>
        <div class="visibility-v2-choice-grid visibility-v2-audiences">
          ${renderVisibilityChoice("primaryAudience", "creators", "Créateurs & projets", "Pour les vidéos, films, jeux, contenus, podcasts et autres projets créatifs.", "creators")}
          ${renderVisibilityChoice("primaryAudience", "artists", "Artistes / producteurs", "Pour les artistes, compositeurs et producteurs souhaitant créer ou produire de la musique.", "artists")}
          ${renderVisibilityChoice("primaryAudience", "both", "Les deux", "Le contenu peut convenir aux deux publics.", "both")}
        </div>
        <small class="field-error visibility-v2-error" data-error="identity-audience"></small>
      </section>` : `
      <section class="visibility-v2-block visibility-v2-store-routing" aria-label="Visibilité Boutique">
        <span class="visibility-v2-store-routing-icon"><i data-lucide="store"></i></span>
        <span>
          <strong>Boutique artistes</strong>
          <small>Artistes / producteurs</small>
        </span>
      </section>`}
      ` : ""}

      <div class="upload-section identity-flow-art">
        <div class="upload-heading">
          <div>
            <h3>Pochette du pack</h3>
          </div>
          <span>JPG, PNG ou WEBP · 8 Mo max</span>
        </div>

        ${renderImageDropzone(
          "pack-cover-input",
          packData.identity.coverFile,
          "Ajouter une pochette",
          "Carré ou paysage (recadrage automatique) · 600 × 600 px minimum",
          true
        )}

        <small class="field-error" data-error="identity-cover"></small>
      </div>

      <div class="actions actions-end">
        <button type="button" class="next-btn">Continuer <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14m-7-7 7 7-7 7"/></svg></button>
      </div>
    </section>
  `;

  const titleInput = document.querySelector(".pack-title");
  const categoryInput = document.querySelector(".pack-category");
  const usageInput = document.querySelector(".pack-usage");
  usageInput?.addEventListener("change", () => {
    packData.identity.creatorUsage = usageInput.value;
    clearFieldError("identity-usage");
    void saveDraftNow();
  });
  const usageOpen=document.querySelector(".create-usage-open");
  const usageCards=document.querySelector(".create-usage-cards");
  usageOpen?.addEventListener("click",()=>{usageCards.hidden=!usageCards.hidden;usageOpen.setAttribute("aria-expanded",String(!usageCards.hidden));});
  usageCards?.querySelectorAll("[data-create-usage]").forEach(b=>b.addEventListener("click",()=>{
    if(!usageInput)return;
    usageInput.value=b.dataset.createUsage;
    usageInput.dispatchEvent(new Event("change",{bubbles:true}));
    usageOpen.querySelector("[data-usage-label]").textContent=creatorPackUsages[usageInput.value];
    usageCards.querySelectorAll("[data-create-usage]").forEach(c=>c.setAttribute("aria-pressed",String(c===b)));
    usageCards.hidden=true;
    usageOpen.setAttribute("aria-expanded","false");
    usageOpen.focus({preventScroll:true});
  }));
  const coverInput = document.querySelector("#pack-cover-input");

  document.querySelectorAll("[data-visibility-group]").forEach((button) => {
    button.addEventListener("click", () => {
      const group = button.dataset.visibilityGroup;
      const value = button.dataset.visibilityValue;
      if (!group || !value) return;
      if (group === "primaryAudience") {
        packData.identity.primaryAudience = value;
        clearFieldError("identity-audience");
      }

      if (group === "contentType") {
        if (!createPackV2StoreEnabled && ["midi", "daw"].includes(value)) return;
        const previousType = String(packData.identity.contentType || "audio");
        if (previousType === value) return;

        if (["midi", "daw"].includes(previousType)) {
          resourceDraftsByType[previousType] = packData.resources;
        }

        packData.identity.contentType = value;

        if (value === "audio") {
          if (!packData.tracks.length) {
            packData.tracks = [createEmptyTrack({
              coverFile: packData.identity.coverFile,
              coverMode: "pack"
            })];
          }
          syncGlobalPriceFromTracks();
        } else {
          packData.identity.primaryAudience = "artists";
          packData.resources = resourceDraftsByType[value] || [];
          syncInheritedResourceCovers();
          syncGlobalPriceFromResources();
        }
      }
      renderIdentity();
    });
  });

  if (window.lucide) lucide.createIcons();

  /*
    Un ancien brouillon peut encore contenir une ambiance V1.
    On ne la réinterprète pas silencieusement : l'artiste choisit
    explicitement une vraie catégorie de distribution.
  */
  packData.identity.categorie = categoryInput?.value || "";
  updateSteps();

  titleInput.addEventListener("input", () => {
    packData.identity.title = titleInput.value;
    clearFieldError("identity-title");
  });

  categoryInput.addEventListener("change", () => {
    packData.identity.categorie = categoryInput.value;
    clearFieldError("identity-category");
  });

  let coverSelection = 0;
  let coverPending = false;
  coverInput.addEventListener("change", async () => {
    const file = coverInput.files?.[0];
    if (!file) return;
    const selection = ++coverSelection;
    coverPending = true;
    clearFieldError("identity-cover");
    try {
      const prepared = await prepareCoverImage(file);
      if (selection !== coverSelection || !coverInput.isConnected) return;
      const snapshot = await snapshotPackFile(prepared);
      if (selection !== coverSelection || !coverInput.isConnected) return;
      packData.identity.coverFile = snapshot;
    } catch (error) {
      if (selection !== coverSelection || !coverInput.isConnected) return;
      showFieldError("identity-cover", error?.message || "Impossible de lire la pochette.");
      coverInput.value = "";
      return;
    } finally {
      if (selection === coverSelection) coverPending = false;
    }
    syncInheritedTrackCovers();
    syncInheritedResourceCovers();
    clearFieldError("identity-cover");
    renderIdentity();
  });

  document.querySelector(".next-btn").addEventListener("click", async () => {
    if (coverPending || !validateIdentity()) return;

    syncInheritedTrackCovers();
    currentStep = 1;
    render();
  });
}

function createResourceId() {
  return crypto.randomUUID ? crypto.randomUUID() : `resource_${Date.now()}_${Math.random()}`;
}

function getFileExtension(fileName = "") {
  const match = String(fileName || "").trim().toLowerCase().match(/(\.[a-z0-9]+)$/i);
  return match ? match[1] : "";
}

function titleFromResourceFile(file) {
  return String(file?.name || "")
    .replace(/\.[^.]+$/, "")
    .replace(/_+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 70);
}

function createResourceFromFile(file = null) {
  return {
    id: createResourceId(),
    title: titleFromResourceFile(file) || "",
    price: "",
    isFree: false,
    coverMode: "pack",
    coverFile: packData?.identity?.coverFile || null,
    file,
    originalName: String(file?.name || ""),
    size: Number(file?.size || 0),
    extension: getFileExtension(file?.name || "")
  };
}

function resourceUsesPackCover(resource) {
  if (resource?.coverMode !== "custom") return true;
  if (!resource?.coverFile) return true;
  return sameFileIdentity(resource.coverFile, packData.identity.coverFile);
}

function getEffectiveResourceCover(resource) {
  return resourceUsesPackCover(resource)
    ? (packData.identity.coverFile || resource?.coverFile || null)
    : (resource?.coverFile || packData.identity.coverFile || null);
}

function syncInheritedResourceCovers() {
  packData.resources.forEach((resource) => {
    if (!resourceUsesPackCover(resource)) return;
    resource.coverMode = "pack";
    resource.coverFile = packData.identity.coverFile || null;
  });
}

function validateResourceFile(file) {
  if (!(file instanceof File)) return "Ajoute un fichier de ressource.";
  if (file.size > MAX_RESOURCE_SIZE) return "Le fichier dépasse 250 Mo.";
  const extension = getFileExtension(file.name);

  if (isMidiContent() && !ALLOWED_MIDI_EXTENSIONS.has(extension)) {
    return "Utilise un fichier MIDI .mid ou .midi.";
  }

  if (isDawContent() && !ALLOWED_DAW_EXTENSIONS.has(extension)) {
    return "Le fichier du projet DAW doit conserver son extension d’origine.";
  }

  return "";
}

function renderContent() {
  if (isAudioContent()) {
    renderTracks();
    return;
  }
  renderResources();
}

function renderResources() {
  const contentLabel = isMidiContent() ? "MIDI" : "Projet DAW";
  const accept = isMidiContent()
    ? ".mid,.midi,audio/midi,audio/x-midi"
    : ".flp,.als,.rpp,.logicx,.cpr,.ptx,.song";

  missionCard.innerHTML = `
    <section class="step-panel visibility-v2-resources-step">
      <button type="button" class="content-type-back" data-return-to-pack>
        <span aria-hidden="true">‹</span>
        <span>Pack</span>
      </button>
      <header class="step-header">
        <p class="step-number">ÉTAPE 2 SUR 6</p>
        <h2>${contentLabel}</h2>
        <p>${isMidiContent()
          ? "Ajoute les fichiers MIDI que l’acheteur recevra dans leur format d’origine."
          : "Le nom du DAW aide l’artiste à savoir avec quel logiciel ouvrir le projet."}</p>
      </header>

      ${isDawContent() ? `
        <section class="visibility-v2-daw-meta">
          <label class="field visibility-v2-daw-field">
            <span>Logiciel DAW</span>
            <select class="visibility-v2-daw-select">
              <option value="">Choisir le DAW</option>
              ${DAW_OPTIONS.map(([value, label]) => `<option value="${value}" ${packData.identity.dawName === value ? "selected" : ""}>${label}</option>`).join("")}
            </select>
            <small class="field-error" data-error="resource-daw"></small>
          </label>
          <label class="field">
            <span>Version du DAW</span>
            <input class="visibility-v2-daw-version" maxlength="40" placeholder="Ex. 7.33, 12.1, 2026" value="${escapeHtml(packData.identity.dawVersion || "")}">

          </label>
          <label class="field visibility-v2-daw-plugins-field">
            <span>Plugins externes requis</span>
            <input class="visibility-v2-daw-plugins" maxlength="220" placeholder="Ex. Serum, Kontakt — ou Aucun" value="${escapeHtml(packData.identity.dawPlugins || "")}">

          </label>
          <p class="visibility-v2-daw-explainer"><i data-lucide="info"></i><span>Le nom du DAW aide l’artiste à savoir avec quel logiciel ouvrir le projet.</span></p>
        </section>
      ` : ""}

      <section class="visibility-v2-resource-list">
        ${packData.resources.length ? packData.resources.map((resource, index) => {
          const usesPackCover = resourceUsesPackCover(resource);
          const coverFile = getEffectiveResourceCover(resource);
          const fileLabel = isMidiContent() ? "Fichier MIDI" : "Fichier projet DAW";
          return `
          <article class="visibility-v2-resource-card visibility-v2-resource-editor" data-resource-index="${index}">
            <header class="visibility-v2-resource-card-head">
              <span class="visibility-v2-resource-icon"><i data-lucide="${isMidiContent() ? "piano" : "panels-top-left"}"></i></span>
              <span><small>${contentLabel.toUpperCase()} ${index + 1}</small><strong>${escapeHtml(resource.title || `Nouveau ${contentLabel}`)}</strong></span>
              <button type="button" class="visibility-v2-resource-remove" aria-label="Supprimer la ressource">Supprimer</button>
            </header>

            <div class="visibility-v2-resource-fields">
              <label class="field">
                <span>Titre</span>
                <input class="visibility-v2-resource-title" maxlength="70" placeholder="Titre" value="${escapeHtml(resource.title || "")}">
                <small class="field-error" data-resource-error="title"></small>
              </label>

              <div class="field">
                <span>Accès</span>
                <div class="price-mode">
                  <button type="button" class="price-mode-btn ${!resource.isFree ? "active" : ""}" data-resource-price-mode="paid">Payant</button>
                  <button type="button" class="price-mode-btn ${resource.isFree ? "active" : ""}" data-resource-price-mode="free">Gratuit</button>
                </div>
                <div class="price-input ${resource.isFree ? "is-hidden" : ""}">
                  <input class="visibility-v2-resource-price" type="text" inputmode="decimal" autocomplete="off" placeholder="Entre 1 et 100" value="${resource.isFree ? "" : escapeHtml(resource.price || "")}" ${resource.isFree ? "disabled" : ""}>
                  <span>€</span>
                </div>
                <small class="field-error" data-resource-error="price"></small>
              </div>
            </div>

            <div class="visibility-v2-resource-upload-grid">
              <div class="upload-section compact">
                <div class="upload-heading track-cover-heading">
                  <div><h3>${usesPackCover ? "Cover du pack" : `Cover du ${contentLabel}`}</h3></div>
                  ${!usesPackCover ? `<button type="button" class="visibility-v2-use-pack-cover">Cover du pack</button>` : ""}
                </div>
                ${renderImageDropzone(
                  `resource-cover-${index}`,
                  coverFile,
                  "Dépose la cover",
                  "Carré ou paysage · recadrage automatique · JPG, PNG ou WEBP"
                )}
                <small class="field-error" data-resource-error="cover"></small>
              </div>

              <div class="upload-section compact">
                <div class="upload-heading"><div><h3>${fileLabel}</h3></div></div>
                <label class="visibility-v2-resource-file-picker ${resource.file ? "has-file" : ""}" for="resource-file-${index}">
                  <input id="resource-file-${index}" class="visibility-v2-resource-file" type="file" accept="${accept}">
                  <span class="visibility-v2-resource-file-mark"><i data-lucide="${isMidiContent() ? "piano" : "file-cog"}"></i></span>
                  <span>
                    <strong>${resource.file ? "Changer le fichier" : `Ajouter ${fileLabel.toLowerCase()}`}</strong>
                    <small>${escapeHtml(resource.file?.name || resource.originalName || (isMidiContent() ? ".mid / .midi" : ".flp / .als / .rpp / .logicx / .cpr / .ptx / .song"))}</small>
                  </span>
                </label>
                <small class="field-error" data-resource-error="file"></small>
              </div>
            </div>
          </article>`;
        }).join("") : `
          <div class="visibility-v2-resource-empty">
            <i data-lucide="file-plus-2"></i>
            <strong>Aucune ressource ajoutée</strong>
            <small>Ajoute un ou plusieurs fichiers pour commencer.</small>
          </div>
        `}
      </section>

      <label class="add-track-btn visibility-v2-resource-add ${packData.resources.length >= MAX_RESOURCES ? "is-disabled" : ""}">
        <input class="visibility-v2-resource-input" type="file" multiple accept="${accept}" ${packData.resources.length >= MAX_RESOURCES ? "disabled" : ""}>
        <span>+</span>
        ${isMidiContent() ? "Ajouter plusieurs MIDI" : "Ajouter plusieurs projets DAW"}
      </label>
      <small class="field-error visibility-v2-resource-error" data-error="resources"></small>

      <div class="actions">
        <button type="button" class="prev-btn">Retour</button>
        <button type="button" class="next-btn">Continuer</button>
      </div>
    </section>
  `;

  if (window.lucide) lucide.createIcons();

  document.querySelector("[data-return-to-pack]")?.addEventListener("click", () => {
    currentStep = 0;
    render();
  });

  document.querySelector(".visibility-v2-daw-select")?.addEventListener("change", (event) => {
    packData.identity.dawName = event.currentTarget.value;
    clearFieldError("resource-daw");
  });
  document.querySelector(".visibility-v2-daw-version")?.addEventListener("input", (event) => {
    packData.identity.dawVersion = event.currentTarget.value;
  });
  document.querySelector(".visibility-v2-daw-plugins")?.addEventListener("input", (event) => {
    packData.identity.dawPlugins = event.currentTarget.value;
  });

  document.querySelector(".visibility-v2-resource-input")?.addEventListener("change", (event) => {
    const files = Array.from(event.currentTarget.files || []);
    if (!files.length) return;
    const available = Math.max(0, MAX_RESOURCES - packData.resources.length);
    const selected = files.slice(0, available);
    const error = selected.map(validateResourceFile).find(Boolean);
    if (error) {
      showFieldError("resources", error);
      event.currentTarget.value = "";
      return;
    }
    selected.forEach((file) => packData.resources.push(createResourceFromFile(file)));
    syncGlobalPriceFromResources();
    clearFieldError("resources");
    renderResources();
  });

  document.querySelectorAll(".visibility-v2-resource-editor").forEach((card) => {
    const index = Number(card.dataset.resourceIndex);
    const resource = packData.resources[index];
    if (!resource) return;

    card.querySelector(".visibility-v2-resource-title")?.addEventListener("input", (event) => {
      resource.title = event.currentTarget.value;
      card.querySelector(".visibility-v2-resource-card-head strong").textContent = resource.title.trim() || `Nouveau ${contentLabel}`;
      card.querySelector('[data-resource-error="title"]')?.replaceChildren();
    });

    card.querySelectorAll("[data-resource-price-mode]").forEach((button) => {
      button.addEventListener("click", () => {
        resource.isFree = button.dataset.resourcePriceMode === "free";
        resource.price = resource.isFree ? "0.00" : "";
        syncGlobalPriceFromResources();
        renderResources();
      });
    });

    const priceInput = card.querySelector(".visibility-v2-resource-price");
    priceInput?.addEventListener("input", () => {
      resource.price = normalizePriceInput(priceInput.value);
      syncGlobalPriceFromResources();
    });
    priceInput?.addEventListener("blur", () => {
      const numeric = normalizePrice(priceInput.value);
      if (priceInput.value.trim() && Number.isFinite(numeric)) {
        resource.price = numeric.toFixed(2);
        priceInput.value = resource.price;
        syncGlobalPriceFromResources();
      }
    });

    card.querySelector(`#resource-cover-${index}`)?.addEventListener("change", async (event) => {
      const input = event.currentTarget;
      const file = input.files?.[0];
      if (!file) return;
      try {
        const prepared = await prepareCoverImage(file);
        if (!input.isConnected || input.files?.[0] !== file) return;
        const snapshot = await snapshotPackFile(prepared);
        if (!input.isConnected || input.files?.[0] !== file) return;
        resource.coverFile = snapshot;
        resource.coverMode = "custom";
        renderResources();
      } catch (error) {
        if (!input.isConnected || input.files?.[0] !== file) return;
        const errorRoot = card.querySelector('[data-resource-error="cover"]');
        if (errorRoot) errorRoot.textContent = error?.message || "Impossible de lire la pochette.";
        input.value = "";
      }
    });

    card.querySelector(".visibility-v2-use-pack-cover")?.addEventListener("click", () => {
      resource.coverMode = "pack";
      resource.coverFile = packData.identity.coverFile;
      renderResources();
    });

    card.querySelector(".visibility-v2-resource-file")?.addEventListener("change", (event) => {
      const file = event.currentTarget.files?.[0];
      if (!file) return;
      const error = validateResourceFile(file);
      if (error) {
        const errorRoot = card.querySelector('[data-resource-error="file"]');
        if (errorRoot) errorRoot.textContent = error;
        event.currentTarget.value = "";
        return;
      }
      resource.file = file;
      resource.originalName = file.name;
      resource.size = Number(file.size || 0);
      resource.extension = getFileExtension(file.name);
      if (!resource.title.trim()) resource.title = titleFromResourceFile(file);
      renderResources();
    });

    card.querySelector(".visibility-v2-resource-remove")?.addEventListener("click", () => {
      packData.resources.splice(index, 1);
      syncGlobalPriceFromResources();
      renderResources();
    });
  });

  document.querySelector(".prev-btn")?.addEventListener("click", () => {
    currentStep = 0;
    render();
  });

  document.querySelector(".next-btn")?.addEventListener("click", () => {
    if (!validateResources(true)) return;
    currentStep = 2;
    render();
  });
}

function renderTracks() {
  syncInheritedTrackCovers();
  missionCard.innerHTML = `
    <section class="step-panel sonara-content-flow">
      <button type="button" class="content-type-back" data-return-to-pack>
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5m7 7-7-7 7-7"/></svg>
        <span>Retour au pack</span>
      </button>
      <header class="step-header">
        <p class="step-number">ÉTAPE 2 SUR 6</p>
        <h2>Tracks du pack</h2><p class="content-flow-intro">Prépare chaque track et son prix. La pochette du pack est reprise automatiquement.</p>
      </header>

      <section class="tracks-list">
        ${packData.tracks.map((track, index) => renderTrackCard(track, index)).join("")}
      </section>

      <div class="track-footer">
        <div class="track-footer-actions">
          <button
            type="button"
            class="add-track-btn"
            ${packData.tracks.length >= MAX_TRACKS ? "disabled" : ""}
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>
            Ajouter une nouvelle track
          </button>

          <button type="button" class="add-track-btn import-tracks-btn" data-bulk-tracks ${availableBulkTrackSlots() < 2 ? "disabled" : ""}>
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>
            Ajouter plusieurs tracks
          </button>
        </div>

        <small>${packData.tracks.length} / ${MAX_TRACKS} tracks</small>
      </div>

      <small class="field-error track-import-error" data-track-import-error></small>

      <div class="actions">
        <button type="button" class="prev-btn">Retour</button>
        <button type="button" class="next-btn">Continuer</button>
      </div>
    </section>
  `;

  bindTrackCards();
  showPreV1PriceNoticeOnce();
  updateSteps();

  document.querySelector("[data-return-to-pack]")?.addEventListener("click", () => {
    currentStep = 0;
    render();
  });

  document.querySelector("button.add-track-btn").addEventListener("click", async () => {
    if (packData.tracks.length >= MAX_TRACKS) return;

    packData.tracks.push(createEmptyTrack({
      coverFile: packData.identity.coverFile,
      coverMode: "pack"
    }));
    syncGlobalPriceFromTracks();
    renderTracks();

    requestAnimationFrame(() => {
      document.querySelector(".track-card:last-child")?.scrollIntoView({
        behavior: "smooth",
        block: "nearest"
      });
    });
  });

  document.querySelector("[data-bulk-tracks]")?.addEventListener("click", openBulkTrackImport);

  document.querySelector(".prev-btn").addEventListener("click", async () => {
    currentStep = 0;
    render();
  });

  document.querySelector(".next-btn").addEventListener("click", async () => {
    const allValid = packData.tracks.every((_, index) => validateTrack(index, true));

    if (!allValid || packData.tracks.length < 1) {
      scrollToFirstError();
      return;
    }

    currentStep = 2;
    render();
  });
}

const importedPackFiles = new WeakSet();

async function snapshotPackFile(file) {
  const bytes = await file.arrayBuffer();
  if (bytes.byteLength === 0 || bytes.byteLength !== file.size) throw new Error("Fichier illisible.");
  const copy = new File([bytes], file.name, { type: file.type, lastModified: file.lastModified });
  importedPackFiles.add(copy);
  return copy;
}

async function ensureReadablePackUploads(formData) {
  for (const [, file] of formData) {
    if (typeof file === "string" || importedPackFiles.has(file)) continue;
    try {
      if (!(await file.slice(0, 1).arrayBuffer()).byteLength) throw new Error("Fichier vide.");
    } catch {
      const error = new Error("Fichier illisible : " + file.name + ". Remplace uniquement ce fichier dans ton brouillon.");
      error.code = "PACK_FILE_UNREADABLE";
      throw error;
    }
  }
}

function showPreV1PriceNoticeOnce() {
  if (!createPackPreV1Pricing || preV1NoticeShownHere || document.querySelector?.(".pre-v1-pricing-notice[open]")) return;
  const key = "sonara-create-price-notice-pre-v1-flow-final-v2:" + (artistProfile.accountId || artistProfile.id || "guest");
  try { if (localStorage.getItem(key) === "seen") return; } catch {}
  const notice = document.createElement("dialog");
  notice.className = "bulk-track-dialog pre-v1-pricing-notice";
  notice.innerHTML = `
    <div class="bulk-track-inner">
      <header class="bulk-track-header"><div><small>BIENVENUE · PRÉ-V1</small><h2>Les prix sont en préparation</h2></div><button type="button" data-price-notice-close aria-label="Fermer"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg></button></header>
      <p>Attention : Sonara Pack est encore en Pré-V1. Les packs et tracks restent gratuits au téléchargement pendant cette phase de test.</p>
      <p>Les montants renseignés sont affichés comme prix prévus pour la V1. Lorsque la V1 officielle sera lancée, les utilisateurs devront payer le prix prévu des tracks payantes si vous ne le modifiez pas. Les tracks gratuites restent gratuites.</p>
      <button class="bulk-track-select" type="button" data-price-notice-confirm>Compris</button>
    </div>`;
  document.body.appendChild(notice);
  const close=()=>notice.close();
  notice.querySelector("[data-price-notice-close]").addEventListener("click",close);
  notice.querySelector("[data-price-notice-confirm]").addEventListener("click",close);
  notice.addEventListener("close",()=>notice.remove(),{once:true});
  notice.showModal();
  preV1NoticeShownHere = true;
  try { localStorage.setItem(key,"seen"); } catch {}
}

function availableBulkTrackSlots() {
  return packData.tracks.filter(isBlankTrack).length + Math.max(0, MAX_TRACKS - packData.tracks.length);
}

function getBulkTrackPlan(count, mode, price, capacity) {
  count = Number(count);
  if (!Number.isInteger(count) || count < 2 || count > capacity || count > MAX_TRACKS) {
    return { error: "Choisis entre 2 et " + Math.min(capacity, MAX_TRACKS) + " tracks." };
  }
  if (mode === "free") return { count, isFree: true, price: "0.00" };
  if (mode !== "paid" || !isPaidPrice(price)) return { error: "Choisis un prix commun entre 1 € et 100 €." };
  return { count, isFree: false, price: normalizePrice(price).toFixed(2) };
}

const trackAudioFingerprints = new WeakMap();
function trackAudioDigest(file) {
  if (!trackAudioFingerprints.has(file)) {
    const promise = file.arrayBuffer().then(buffer => crypto.subtle.digest("SHA-256",buffer))
      .then(hash => Array.from(new Uint8Array(hash), byte=>byte.toString(16).padStart(2,"0")).join(""));
    trackAudioFingerprints.set(file,promise);
  }
  return trackAudioFingerprints.get(file);
}
async function sameTrackAudio(first, second) {
  if (!first || !second || first.size !== second.size) return false;
  if (first === second) return true;
  if (typeof crypto !== "undefined" && crypto.subtle) {
    return (await trackAudioDigest(first)) === (await trackAudioDigest(second));
  }
  // HTTP local sans Web Crypto : comparaison des octets, sans envoyer les fichiers.
  const a = new Uint8Array(await first.arrayBuffer()), b = new Uint8Array(await second.arrayBuffer());
  return a.length === b.length && a.every((byte,index)=>byte === b[index]);
}
async function findDuplicateTrackAudio(file, skipIndex = -1, otherFiles = []) {
  for (let index=0; index<packData.tracks.length; index++) {
    const track=packData.tracks[index];
    if (index!==skipIndex && track.audioFile && await sameTrackAudio(file,track.audioFile)) {
      return "Ce MP3 est déjà présent dans la track " + (index+1) + " : " + (track.title || track.audioFile.name) + ".";
    }
  }
  for (const other of otherFiles) {
    if (await sameTrackAudio(file,other)) return "Ce MP3 est déjà sélectionné : " + other.name + ".";
  }
  return "";
}
async function screenBulkDuplicates(files,pending) {
  const valid=[],duplicates=[];
  for (const file of files) {
    const error=validateAudioFile(file);
    if (error) return {valid:[],duplicates:[],error};
    const duplicate=await findDuplicateTrackAudio(file,-1,[...pending,...valid]);
    if (duplicate) duplicates.push(duplicate);
    else valid.push(file);
  }
  return {valid,duplicates};
}

function mergeBulkTrackSelection(pending, files, target) {
  const incoming = Array.from(files || []);
  // Valider la sélection, sans effacer les anciens fichiers même en cas d'erreur.
  const fresh = [];
  for (const file of incoming) {
    const error = validateAudioFile(file);
    if (error) return {error};
    if (!pending.some(item => sameFileIdentity(item,file)) && !fresh.some(item=>sameFileIdentity(item,file))) fresh.push(file);
  }
  if (pending.length + fresh.length > target) {
    return {error:"Il reste " + Math.max(0,target-pending.length) + " fichier(s) à ajouter. Les fichiers précédents sont conservés."};
  }
  pending.push(...fresh);
  if (!fresh.length && incoming.length) return {error:"Ces fichiers sont déjà sélectionnés."};
  return {count:pending.length};
}

function openBulkTrackImport() {
  const capacity = availableBulkTrackSlots();
  if (capacity < 2) return;
  const dialog = document.createElement("dialog");
  dialog.className = "bulk-track-dialog";
  dialog.innerHTML = `
    <div class="bulk-track-inner">
      <header class="bulk-track-header">
        <div><small>SONARA FLOW</small><h2>Ajouter plusieurs tracks</h2></div>
        <button type="button" data-bulk-close aria-label="Fermer"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
      </header>
      <p>Choisissez le nombre de tracks et leur prix. Ajoutez vos fichiers MP3 un par un ou plusieurs à la fois (Ctrl + clic sur Windows). Sonara garde les fichiers déjà choisis.</p>
      <label class="bulk-track-field"><span>Combien de tracks ?</span>
        <div class="bulk-track-count"><button type="button" data-bulk-minus aria-label="Diminuer">−</button><input data-bulk-count type="number" min="2" max="${capacity}" step="1" value="${Math.min(5,capacity)}"><button type="button" data-bulk-plus aria-label="Augmenter">+</button></div>
        <small>2 à ${capacity} tracks disponibles · maximum 20 par pack.</small>
      </label>
      <fieldset class="bulk-track-pricing"><legend>Prix automatique par track</legend>
        <div class="bulk-track-modes">
          <label><input type="radio" name="bulkPriceMode" value="paid" checked><span>Payantes</span></label>
          <label><input type="radio" name="bulkPriceMode" value="free"><span>Gratuites</span></label>
        </div>
        <label class="bulk-track-field" data-bulk-price-wrap><span>Prix commun</span><div class="bulk-track-price"><input data-bulk-price inputmode="decimal" type="text" placeholder="0,00" autocomplete="off"><span>€</span></div><small>Le prix sera appliqué uniquement aux tracks importées.</small></label>
      </fieldset>
      <input data-bulk-files type="file" multiple accept=".mp3,audio/mpeg,audio/mp3,audio/x-mp3,audio/mpeg3,audio/x-mpeg-3" hidden>
      <div class="bulk-track-queue" aria-label="Fichiers sélectionnés">
        <div class="bulk-track-queue-head"><strong data-bulk-progress aria-live="polite">0 fichier sélectionné</strong><small>Import automatique quand tous les fichiers sont prêts.</small></div>
        <div data-bulk-list class="bulk-track-list"></div>
      </div>
      <p class="bulk-track-feedback" data-bulk-feedback role="status" aria-live="polite"></p>
      <button type="button" data-bulk-select class="bulk-track-select">Sélectionner les MP3</button>
    </div>`;
  document.body.appendChild(dialog);
  const count = dialog.querySelector("[data-bulk-count]");
  const price = dialog.querySelector("[data-bulk-price]");
  const priceWrap = dialog.querySelector("[data-bulk-price-wrap]");
  const files = dialog.querySelector("[data-bulk-files]");
  const select = dialog.querySelector("[data-bulk-select]");
  const close = dialog.querySelector("[data-bulk-close]");
  const feedback = dialog.querySelector("[data-bulk-feedback]");
  const mode = () => dialog.querySelector("[name=bulkPriceMode]:checked")?.value;
  let busy = false;
  const pending = [];
  const progress = dialog.querySelector("[data-bulk-progress]");
  const queue = dialog.querySelector("[data-bulk-list]");
  function showError(text) { feedback.textContent = text; }
  function updateSelection() {
    const target = Math.max(2, Math.min(capacity, Number(count.value) || 2));
    const remaining = Math.max(0, target - pending.length);
    progress.textContent = pending.length + " / " + target + " MP3 sélectionnés";
    queue.replaceChildren();
    pending.forEach((file,index) => {
      const row = document.createElement("div");
      row.className = "bulk-track-file-row";
      const name = document.createElement("span");
      name.textContent = file.name;
      name.setAttribute("data-user-content","");
      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "Retirer";
      remove.setAttribute("aria-label","Retirer le fichier " + file.name);
      remove.addEventListener("click", () => { if (!busy) { pending.splice(index,1);showError("");updateSelection(); } });
      row.append(name,remove);
      queue.appendChild(row);
    });
    select.textContent = remaining === 0 ? "Importer les " + target + " tracks" :
      (pending.length ? "Ajouter " + remaining + " MP3 restant(s)" : "Sélectionner " + target + " MP3");
  }
  function updateCount(delta = 0) {
    count.value = String(Math.max(2, pending.length, Math.min(capacity, (Number(count.value) || 2) + delta)));
    updateSelection();
  }
  dialog.querySelector("[data-bulk-minus]").addEventListener("click", () => updateCount(-1));
  dialog.querySelector("[data-bulk-plus]").addEventListener("click", () => updateCount(1));
  count.addEventListener("input", updateSelection);
  count.addEventListener("change", () => updateCount());
  dialog.querySelectorAll("[name=bulkPriceMode]").forEach(radio => radio.addEventListener("change", () => { priceWrap.hidden = mode() === "free"; }));
  close.addEventListener("click", () => { if (!busy) dialog.close(); });
  dialog.addEventListener("cancel", event => { if (busy) event.preventDefault(); });
  dialog.addEventListener("close", () => dialog.remove(), {once:true});
  async function finishImport(plan) {
    if (busy || pending.length !== plan.count) return;
    busy = true;
    dialog.setAttribute("aria-busy","true");
    dialog.querySelectorAll("button,input").forEach(control => control.disabled = true);
    showError("Import en cours…");
    try {
      const result = await importMultipleTrackAudios(pending, plan);
      if (result.error) { showError(result.error); return; }
      dialog.close();
    } catch (error) {
      showError("Import impossible. Les fichiers sélectionnés sont conservés.");
    } finally {
      busy = false;
      if (dialog.isConnected) {
        dialog.removeAttribute("aria-busy");
        dialog.querySelectorAll("button,input").forEach(control => control.disabled = false);
      }
    }
  }
  select.addEventListener("click", () => {
    updateCount();
    const plan = getBulkTrackPlan(count.value, mode(), price.value, availableBulkTrackSlots());
    if (plan.error) { showError(plan.error); return; }
    showError("");
    if (pending.length === plan.count) { void finishImport(plan); return; }
    files.value = "";
    files.click();
  });
  files.addEventListener("change", async () => {
    if (busy || !files.files?.length) return;
    const plan = getBulkTrackPlan(count.value, mode(), price.value, availableBulkTrackSlots());
    if (plan.error) { showError(plan.error); return; }
    const incoming = Array.from(files.files);
    busy = true;
    select.disabled = true;
    dialog.setAttribute("aria-busy","true");
    let screened;
    try {
      screened = await screenBulkDuplicates(incoming,pending);
    } catch {
      showError("Impossible de vérifier ce fichier. Les MP3 déjà choisis restent conservés.");
      return;
    } finally {
      busy = false;
      select.disabled = false;
      dialog.removeAttribute("aria-busy");
    }
    if (screened.error) { showError(screened.error); return; }
    const result = mergeBulkTrackSelection(pending, screened.valid, plan.count);
    updateSelection();
    if (result.error) { showError(result.error); return; }
    showError(screened.duplicates[0] || "");
    if (pending.length === plan.count) await finishImport(plan);
  });
  updateCount();
  dialog.showModal();
}

async function importMultipleTrackAudios(fileList, plan) {
  const selectedFiles = Array.from(fileList || []);
  const availableSlots = availableBulkTrackSlots();
  if (!plan || selectedFiles.length !== plan.count || plan.count < 2 || plan.count > availableSlots) {
    return {error:"Le nombre de fichiers ne correspond pas à la sélection. Aucun fichier importé."};
  }
  // Dernière barrière : une track déjà présente, même renommée, ne peut entrer deux fois.
  const screened = await screenBulkDuplicates(selectedFiles,[]);
  if (screened.error) return {error:screened.error};
  if (screened.duplicates.length) return {error:screened.duplicates[0]};
  // Rien n'est ajouté avant que tous les fichiers soient validés et lisibles.
  for (const file of selectedFiles) {
    const error = validateAudioFile(file);
    if (error) return {error};
  }
  const prepared = [];
  for (const file of selectedFiles) {
    try {
      const copy = await snapshotPackFile(file);
      prepared.push({file:copy,duration:await readAudioDuration(copy)});
    } catch {
      return {error:"Impossible de lire le fichier : " + file.name + ". Aucun fichier importé."};
    }
  }
  if (availableBulkTrackSlots() < prepared.length) return {error:"Le pack ne dispose plus d'assez de places."};
  const blankIndexes = packData.tracks.map((track,index)=>isBlankTrack(track)?index:-1).filter(index=>index>=0);
  prepared.forEach(({file,duration}) => {
    const blankIndex = blankIndexes.shift();
    const track = blankIndex !== undefined ? packData.tracks[blankIndex] : createEmptyTrack({coverFile:packData.identity.coverFile,coverMode:"pack"});
    const index = blankIndex !== undefined ? blankIndex : packData.tracks.length;
    track.title = titleFromAudioFile(file) || `Track ${index + 1}`;
    track.audioFile = file;
    track.duration = duration || 0;
    track.isFree = plan.isFree;
    track.price = plan.price;
    track.coverFile = packData.identity.coverFile;
    track.coverMode = "pack";
    if (blankIndex === undefined) packData.tracks.push(track);
  });
  syncGlobalPriceFromTracks();
  renderTracks();
  await saveDraftNow();
  return {count:prepared.length};
}
function renderTrackCard(track, index) {
  const flowCover = getEffectiveTrackCover(track);
  const flowCoverUrl = flowCover ? createObjectUrl(flowCover) : "";

  return `
    <article class="track-card" data-track-index="${index}">
      <header class="track-card-header">
        <div class="content-flow-cover" aria-hidden="true">${flowCoverUrl ? `<img src="${flowCoverUrl}" alt="">` : audioIcon()}</div>
        <div>
          <p>TRACK ${index + 1}</p>
          <h3 ${track.title ? "data-user-content" : ""}>${escapeHtml(track.title || `Nouvelle track ${index + 1}`)}</h3>
        </div>

        ${packData.tracks.length > 1 ? `
          <button type="button" class="remove-track-btn" aria-label="Supprimer la track">
            Supprimer
          </button>
        ` : ""}
      </header>

      <div class="track-fields">
        <label class="field">
          <span>Titre de la track</span>

          <input
            class="track-title"
            maxlength="70"
            placeholder="Titre de la track"
            value="${escapeHtml(track.title)}"
          >
          <small class="field-error" data-track-error="title"></small>
        </label>

        <div class="field">
          <span>Prix de la track ${index + 1}</span>

          <div class="price-mode">
            <button type="button" class="price-mode-btn ${!track.isFree ? "active" : ""}" data-price-mode="paid">
              Payante
            </button>
            <button type="button" class="price-mode-btn ${track.isFree ? "active" : ""}" data-price-mode="free">
              Gratuite
            </button>
          </div>

          <div class="price-input ${track.isFree ? "is-hidden" : ""}">
            <input
              class="track-price"
              type="text"
              inputmode="decimal"
              autocomplete="off"
              placeholder="0,00" aria-label="Prix de la track en euros"
              value="${track.isFree ? "" : escapeHtml(track.price)}"
              ${track.isFree ? "disabled" : ""}
            >
            <span class="content-price-currency" aria-hidden="true">€</span>
          </div>

          <small class="field-hint">
            Prix autorisé : de 1 € à 100 € par track.
          </small>
          ${createPackPreV1Pricing ? `<small class="pre-v1-price-hint">Pré-V1 : le téléchargement reste gratuit. Le montant indiqué sera affiché comme prix prévu pour la V1.</small>` : ""}
          <small class="field-error" data-track-error="price"></small>
        </div>
      </div>

      <div class="track-upload-grid">
        <div class="upload-section compact">
          <div class="upload-heading">
            <div>
              <h3>Fichier audio</h3>
            </div>
          </div>

          ${renderAudioDropzone(
            `track-audio-${index}`,
            track.audioFile,
            track.duration,
            flowCover,
            track.title || `Track ${index + 1}`
          )}

          <small class="field-error" data-track-error="audio"></small><small class="field-error" data-track-error="cover"></small>
        </div>
      </div>
    </article>
  `;
}

function cameraIcon() {
  return `
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M14.5 4 16 6h3a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h3l1.5-2h5Z"></path>
      <circle cx="12" cy="13" r="3.5"></circle>
    </svg>
  `;
}

function audioIcon() {
  return `
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M9 18V5l10-2v13"></path>
      <circle cx="6" cy="18" r="3"></circle>
      <circle cx="16" cy="16" r="3"></circle>
    </svg>
  `;
}

function renderImageDropzone(inputId, file, title, subtitle, asPackBook = false) {
  const previewUrl = file ? createObjectUrl(file) : "";

  return `
    <label class="cover-picker ${file ? "has-file" : ""}" for="${inputId}">
      <input id="${inputId}" type="file" accept="image/jpeg,image/png,image/webp">

      ${file ? `
        <img class="cover-picker-preview ${asPackBook ? "sonara-pack-book-surface" : ""}" src="${previewUrl}" ${asPackBook ? `data-sonara-book-cover="${previewUrl}"` : ""} alt="Aperçu de la cover sélectionnée">
        <span class="cover-picker-action">
          <span class="cover-picker-camera">${cameraIcon()}</span>
          <span>
            <strong>Changer la pochette</strong>
            <small data-user-content>${escapeHtml(file.name)}</small>
          </span>
        </span>
      ` : `
        <span class="cover-picker-camera">${cameraIcon()}</span>
        <span class="cover-picker-copy">
          <strong>${title}</strong>
          <small>${subtitle}</small>
        </span>
      `}
    </label>
  `;
}

function renderAudioDropzone(inputId, file, duration, coverFile, trackTitle) {
  const audioUrl = file ? createObjectUrl(file) : "";
  const coverUrl = coverFile ? createObjectUrl(coverFile) : "";

  return `
    <div class="audio-picker ${file ? "has-file" : ""}">
      <input
        id="${inputId}"
        type="file"
        accept=".mp3,audio/mpeg,audio/mp3,audio/x-mp3,audio/mpeg3,audio/x-mpeg-3"
      >

      ${file ? `
        <div class="sonara-track-preview" data-audio-preview>
          <div class="sonara-track-preview-main">
            <div class="sonara-track-cover ${coverUrl ? "has-cover" : ""}">
              ${coverUrl
                ? `<img src="${coverUrl}" alt="Cover de ${escapeHtml(trackTitle)}">`
                : `<span>${audioIcon()}</span>`}

              <button type="button" class="sonara-preview-play is-play" aria-label="Lire la track"></button>
            </div>

            <div class="sonara-track-meta">
              <strong class="sonara-preview-title" data-user-content>${escapeHtml(trackTitle)}</strong>
              <span data-user-content>${escapeHtml(file.name)}</span>
              <small>${formatFileSize(file.size)}${duration ? ` · ${formatDuration(duration)}` : ""}</small>
            </div>

            <label class="replace-file-btn" for="${inputId}">Remplacer</label>
          </div>

          <audio class="sonara-preview-audio" preload="metadata" src="${audioUrl}"></audio>

          <div class="sonara-preview-progress-row">
            <span class="sonara-preview-current">0:00</span>
            <button type="button" class="sonara-preview-progress" aria-label="Déplacer la lecture">
              <span class="sonara-preview-progress-fill"></span>
            </button>
            <span class="sonara-preview-duration">${duration ? formatDuration(duration) : "0:00"}</span>
          </div>
        </div>
      ` : `
        <label class="audio-picker-empty" for="${inputId}">
          <span class="audio-picker-icon">${audioIcon()}</span>
          <span>
            <strong>Choisir le fichier audio</strong>
            <small>${createPackTranslate(`MP3 uniquement · ${MAX_AUDIO_SIZE_MB} Mo max`)}</small>
          </span>
        </label>
      `}
    </div>
  `;
}

function bindTrackCards() {
  document.querySelectorAll(".track-card").forEach((card) => {
    const index = Number(card.dataset.trackIndex);
    const track = packData.tracks[index];
    const titleInput = card.querySelector(".track-title");
    const priceInput = card.querySelector(".track-price");
    const audioInput = card.querySelector(`#track-audio-${index}`);
    bindAudioPreview(card);

    titleInput.addEventListener("input", () => {
      track.title = titleInput.value;
      const nextTitle = titleInput.value.trim() || `Nouvelle track ${index + 1}`;
      const titleHeading = card.querySelector("h3");
      titleHeading.toggleAttribute("data-user-content", !!titleInput.value.trim());
      titleHeading.textContent = nextTitle;
      const previewTitle = card.querySelector(".sonara-preview-title");
      if (previewTitle) {
        previewTitle.toggleAttribute("data-user-content", !!titleInput.value.trim());
        previewTitle.textContent = nextTitle;
      }
      clearTrackError(card, "title");
      });

    card.querySelectorAll("[data-price-mode]").forEach((button) => {
      button.addEventListener("click", async () => {
        track.isFree = button.dataset.priceMode === "free";
        track.price = track.isFree ? "0.00" : "";
        syncGlobalPriceFromTracks();
        renderTracks();
      });
    });

    priceInput?.addEventListener("input", () => {
      track.price = normalizePriceInput(priceInput.value);
      syncGlobalPriceFromTracks();
      clearTrackError(card, "price");
      });

    priceInput?.addEventListener("blur", () => {
      const rawPrice = priceInput.value.trim();
      const numericPrice = normalizePrice(rawPrice);
      const normalized = rawPrice && Number.isFinite(numericPrice)
        ? numericPrice.toFixed(2)
        : normalizePriceInput(rawPrice);
      track.price = normalized;
      priceInput.value = normalized;
      syncGlobalPriceFromTracks();
    });

    audioInput.addEventListener("change", async () => {
      const file = audioInput.files?.[0];
      if (!file) return;

      const error = validateAudioFile(file);

      if (error) {
        showTrackError(card, "audio", error);
        audioInput.value = "";
        return;
      }

      try {
        const duplicate = await findDuplicateTrackAudio(file,index);
        if (duplicate) {
          showTrackError(card,"audio",duplicate);
          audioInput.value = "";
          return;
        }
        const copy = await snapshotPackFile(file);
        track.audioFile = copy;
        if (!track.title.trim()) track.title = titleFromAudioFile(copy) || `Track ${index + 1}`;
        track.listeningStart = 0;
        track.listeningEnd = null;
        track.duration = await readAudioDuration(copy);
      } catch {
        showTrackError(card, "audio", "Impossible de lire le fichier : " + file.name + ".");
        audioInput.value = "";
        return;
      }
      clearTrackError(card, "audio");
      renderTracks();
    });

    card.querySelector(".remove-track-btn")?.addEventListener("click", async () => {
      packData.tracks.splice(index, 1);
      syncGlobalPriceFromTracks();
      renderTracks();
    });
  });
}

function bindGlobalPriceEditor(total,syncPrice,renderEditor) {
  globalPricePending = false;
  const input = document.querySelector(".global-price-input");
  const status = document.querySelector("[data-global-price-status]");
  const confirm = document.querySelector(".validate-global-price");
  function commit(value) {
    if (packData.globalIsFree || !isValidGlobalPrice(value)) {
      showFieldError("global-price", "Entre un prix valide entre " + PACK_MIN_PRICE + " € et " + PACK_MAX_PRICE + " €.");
      return false;
    }
    packData.globalPriceCustomized = true;
    packData.globalPrice = normalizePrice(value).toFixed(2);
    globalPricePending = false;
    renderEditor();
    void saveDraftNow();
    return true;
  }
  input?.addEventListener("input", () => {
    globalPricePending = !isValidGlobalPrice(input.value) || normalizePrice(input.value) !== normalizePrice(packData.globalPrice);
    if (status) status.textContent = globalPricePending ? "Prix non validé · Entrée ou Valider le prix" : (packData.globalPriceCustomized ? "Prix personnalisé" : "Prix automatique");
    clearFieldError("global-price");
    updateSteps();
  });
  // Aucun enregistrement lors de la perte de focus : un clic sur Réinitialiser reste intact.
  input?.addEventListener("keydown", event => {
    if (event.key === "Enter") {
      event.preventDefault();
      commit(input.value);
    }
  });
  confirm?.addEventListener("click", () => { if (input) commit(input.value); });
  document.querySelectorAll("[data-price-step]").forEach(button => button.addEventListener("click", () => {
    const current = normalizePrice(packData.globalPrice) || total || PACK_MIN_PRICE;
    commit(Math.min(PACK_MAX_PRICE,Math.max(PACK_MIN_PRICE,current + Number(button.dataset.priceStep))));
  }));
  document.querySelector(".reset-global-price")?.addEventListener("click", () => {
    globalPricePending = false;
    packData.globalPriceCustomized = false;
    syncPrice();
    renderEditor();
    void saveDraftNow();
  });
  updateSteps();
}

function renderAudioPrice() {
  syncGlobalPriceFromTracks();
  const tracksTotal = calculateTracksTotal();
  const displayedPrice = packData.globalIsFree
    ? 0
    : normalizePrice(packData.globalPrice);

  missionCard.innerHTML = `
    <section class="step-panel sonara-global-price-flow">
      <header class="step-header">
        <p class="step-number">ÉTAPE 3 SUR 6</p>
        <h2>Prix du pack</h2>
      </header>

      <section class="auto-price-card">
        <span>Prix final du pack</span>
        <strong class="global-price-preview">
          ${packData.globalIsFree ? "Gratuit" : `${displayedPrice.toFixed(2)} €`}
        </strong>
        <small>Base automatique : ${tracksTotal.toFixed(2)} € · ${packData.tracks.length} track(s)</small>

        <div class="global-price-control ${packData.globalIsFree ? "is-free" : ""}">
          <button type="button" class="global-price-step" data-price-step="-1" aria-label="Baisser le prix de 1 euro">−</button>
          <div class="global-price-input-wrap">
            <input
              class="global-price-input"
              type="text"
              inputmode="decimal"
              autocomplete="off"
              value="${packData.globalIsFree ? "0.00" : escapeHtml(packData.globalPrice)}"
              ${packData.globalIsFree ? "disabled" : ""}
              aria-label="Prix final du pack"
            >
            <span>€</span>
          </div>
          <button type="button" class="global-price-step" data-price-step="1" aria-label="Augmenter le prix de 1 euro">+</button>
        </div>

        <div class="global-price-manual-actions">
          <button type="button" class="validate-global-price" ${packData.globalIsFree ? "disabled" : ""}>Valider le prix</button>
          <small class="global-price-status" data-global-price-status role="status" aria-live="polite">${packData.globalIsFree ? "Gratuit" : packData.globalPriceCustomized ? "Prix personnalisé" : "Prix automatique"} · Entrée pour valider</small>
        </div>
        <button type="button" class="reset-global-price" ${packData.globalIsFree ? "disabled" : ""}>
          Revenir au total automatique
        </button>
      </section>

      <section class="price-summary">
        <div>
          <span>Nombre de tracks</span>
          <strong>${packData.tracks.length}</strong>
        </div>
        <div>
          <span>Tracks payantes</span>
          <strong>${packData.tracks.filter((track) => !track.isFree).length}</strong>
        </div>
        <div>
          <span>Total des tracks</span>
          <strong>${tracksTotal.toFixed(2)} €</strong>
        </div>
      </section>

      <small class="field-error" data-error="global-price"></small>

      <div class="actions">
        <button type="button" class="prev-btn">Retour</button>
        <button type="button" class="next-btn">Continuer</button>
      </div>
    </section>
  `;

  bindGlobalPriceEditor(tracksTotal,syncGlobalPriceFromTracks,renderAudioPrice);

  document.querySelector(".prev-btn").addEventListener("click", async () => {
    currentStep = 1;
    render();
  });

  document.querySelector(".next-btn").addEventListener("click", async () => {
    if (globalPricePending) { showFieldError("global-price","Valide le prix saisi avec Entrée ou le bouton Valider le prix."); return; }
    if (!validateGlobalPrice()) return;
    currentStep = 3;
    render();
  });
}


function renderResourcePrice() {
  syncGlobalPriceFromResources();
  const resourceCount = packData.resources.length;
  const resourcesTotal = calculateResourcesTotal();
  const displayedPrice = packData.globalIsFree ? 0 : normalizePrice(packData.globalPrice);

  missionCard.innerHTML = `
    <section class="step-panel sonara-global-price-flow">
      <header class="step-header">
        <p class="step-number">ÉTAPE 3 SUR 6</p>
        <h2>Prix du pack</h2>
      </header>

      <section class="auto-price-card">
        <span>Prix final du pack</span>
        <strong class="global-price-preview">${packData.globalIsFree ? "Gratuit" : `${displayedPrice.toFixed(2)} €`}</strong>
        <small>Base automatique : ${resourcesTotal.toFixed(2)} € · ${resourceCount} ${isMidiContent() ? "MIDI" : "projet"}${resourceCount > 1 ? "s" : ""}</small>

        <div class="global-price-control ${packData.globalIsFree ? "is-free" : ""}">
          <button type="button" class="global-price-step" data-price-step="-1" aria-label="Baisser le prix de 1 euro">−</button>
          <div class="global-price-input-wrap">
            <input class="global-price-input" type="text" inputmode="decimal" autocomplete="off" value="${packData.globalIsFree ? "0.00" : escapeHtml(packData.globalPrice)}" ${packData.globalIsFree ? "disabled" : ""} aria-label="Prix final du pack">
            <span>€</span>
          </div>
          <button type="button" class="global-price-step" data-price-step="1" aria-label="Augmenter le prix de 1 euro">+</button>
        </div>
        <div class="global-price-manual-actions">
          <button type="button" class="validate-global-price" ${packData.globalIsFree ? "disabled" : ""}>Valider le prix</button>
          <small class="global-price-status" data-global-price-status role="status" aria-live="polite">${packData.globalIsFree ? "Gratuit" : packData.globalPriceCustomized ? "Prix personnalisé" : "Prix automatique"} · Entrée pour valider</small>
        </div>
        <button type="button" class="reset-global-price" ${packData.globalIsFree ? "disabled" : ""}>Revenir au total automatique</button>
      </section>

      <section class="price-summary">
        <div><span>Type de contenu</span><strong>${isMidiContent() ? "MIDI" : "Projet DAW"}</strong></div>
        <div><span>Ressources payantes</span><strong>${packData.resources.filter((resource) => !resource.isFree).length}</strong></div>
        <div><span>Total des ressources</span><strong>${resourcesTotal.toFixed(2)} €</strong></div>
      </section>

      <small class="field-error" data-error="global-price"></small>
      <div class="actions">
        <button type="button" class="prev-btn">Retour</button>
        <button type="button" class="next-btn">Continuer</button>
      </div>
    </section>
  `;

  bindGlobalPriceEditor(resourcesTotal,syncGlobalPriceFromResources,renderResourcePrice);

  document.querySelector(".prev-btn")?.addEventListener("click", () => { currentStep = 1; render(); });
  document.querySelector(".next-btn")?.addEventListener("click", () => {
    if (globalPricePending) { showFieldError("global-price","Valide le prix saisi avec Entrée ou le bouton Valider le prix."); return; }
    if (!validateGlobalPrice()) return;
    currentStep = 3;
    render();
  });
}

function renderPrice() {
  if (isAudioContent()) return renderAudioPrice();
  return renderResourcePrice();
}

function previewTimeLabel(seconds) {
  const value = Math.max(0, Number(seconds) || 0);
  return `${Math.floor(value / 60)}:${String(Math.floor(value % 60)).padStart(2,"0")}`;
}

function createReviewTrackPlayer(track,index,full=false) {
  const file=getEffectiveTrackCover(track);
  const cover=file ? createObjectUrl(file) : "";
  const attr=full?"data-listen":"data-preview-listen";
  return '<div class="sonara-track-preview create-review-player"><div class="sonara-track-preview-main"><div class="sonara-track-cover has-cover">'+(cover?'<img src="'+escapeHtml(cover)+'" alt="">':'<span>'+audioIcon()+'</span>')+'<button type="button" class="sonara-preview-play is-play" '+attr+' aria-label="'+(full?"Écouter le réglage intégral":"Écouter les 30 secondes")+'"></button></div><div class="sonara-track-meta"><strong class="sonara-preview-title" data-user-content>'+escapeHtml(track.title || "Track "+(index+1))+'</strong><span>'+escapeHtml(artistProfile?.pseudo || "Artiste Sonara")+'</span><small>'+(full?"Écoute intégrale":"Extrait public · 30 s maximum")+'</small></div></div><div class="sonara-preview-progress-row"><span data-review-current>0:00</span><button type="button" class="sonara-preview-progress" data-review-seek aria-label="Déplacer la lecture"><span class="sonara-preview-progress-fill" data-review-fill></span></button><span data-review-duration>'+(full?previewTimeLabel(track.duration):"0:30")+'</span></div></div>';
}

// Preview settings are a Pre-V1 feature: no Stripe or commercial gate.
function updateSonaraFlowRange(control) {
  if (!control) return;
  const min=Number(control.min)||0;
  const max=Number(control.max)||0;
  const value=Number(control.value)||0;
  const percentage=max>min?Math.max(0,Math.min(100,(value-min)*100/(max-min))):0;
  control.style.setProperty("--sonara-range-fill",percentage+"%");
}
function renderPreviewSettings() {
  const audioContent = isAudioContent();
  missionCard.innerHTML = `
    <section class="step-panel create-preview-step">
      <header class="step-header">
        <p class="step-number">ÉTAPE 4 SUR 6</p>
        <h2>Contrôle audio</h2>
        <p>${audioContent ? "Règle séparément l’extrait public et l’écoute de la track entière. Le téléchargement reste intact." : "Les aperçus audio concernent les packs musicaux uniquement."}</p>
      </header>
      ${audioContent ? `<div class="create-preview-track-list">
        ${packData.tracks.map((track, index) => {
          const duration = Math.max(0, Number(track.duration) || 0);
          const length = Math.min(30, duration || 30);
          const max = Math.max(0, duration - length);
          const start = Math.min(max, Math.max(0, Number(track.previewStart) || 0));
          const manual = track.previewMode === "manual";
          return `<article class="create-preview-track" data-preview-index="${index}">
            <div class="create-preview-track-head"><strong ${track.title ? "data-user-content" : ""}>${escapeHtml(track.title || `Track ${index + 1}`)}</strong></div>
            <details class="create-audio-panel" data-short-panel><summary>Temps fort <small>Extrait public · 30 s maximum</small></summary>
            <div class="create-preview-modes" role="group" aria-label="Sélection du temps fort">
              <label><input type="radio" name="previewMode_${index}" value="auto" ${manual ? "" : "checked"}> Laisser Sonara choisir</label>
              <label><input type="radio" name="previewMode_${index}" value="manual" ${manual ? "checked" : ""}> Choisir mon passage</label>
            </div>
            <div class="create-preview-manual" ${manual ? "" : "hidden"}>
              <div class="create-preview-time"><span>Début du passage</span><strong data-preview-label>${previewTimeLabel(start)} → ${previewTimeLabel(start + length)}</strong></div>
              <input type="range" class="sonara-flow-range" aria-label="Début du passage" data-preview-range min="0" max="${max}" step="0.1" value="${start}">
              <label class="create-preview-seconds">Début (secondes) <input data-preview-number type="number" min="0" max="${max}" step="0.1" value="${start}"></label>
              ${createReviewTrackPlayer(track,index)}
              <audio preload="none" data-preview-audio></audio>
            </div>
            <small class="create-preview-hint">${manual ? "Ton choix sera conservé à la publication. Le modérateur ne le remplacera pas." : "L'analyse automatique choisira le passage à la publication. La modération pourra l'ajuster."}</small>
            </details>
            <details class="create-audio-panel" data-listening-panel><summary>Écoute intégrale <small>Début et fin de la track</small></summary>
              <p>Ces repères s’appliquent au lecteur Sonara Pack, sans modifier le fichier téléchargé.</p>
              <label class="sonara-flow-range-row">Début <output data-start-label></output><input type="range" class="sonara-flow-range" min="0" step="0.01" value="0" data-start disabled></label>
              <label class="sonara-flow-range-row">Fin <output data-end-label></output><input type="range" class="sonara-flow-range" min="0" step="0.01" value="0" data-end disabled></label>
              ${createReviewTrackPlayer(track,index,true)}
              <button class="create-preview-listen" type="button" data-reset>Revenir à la track entière</button>
              <p data-listen-status aria-live="polite"></p>
              <audio preload="metadata" data-full-audio></audio>
            </details>
          </article>`;
        }).join("")}
      </div>` : ""}
      <div class="actions">
        <button type="button" class="prev-btn">Retour</button>
        <button type="button" class="next-btn">Continuer vers la licence</button>
      </div>
    </section>`;

  missionCard.querySelectorAll("[data-preview-index]").forEach(card => {
    const track = packData.tracks[Number(card.dataset.previewIndex)];
    const player = card.querySelector("[data-preview-audio]");
    const panel = card.querySelector("[data-listening-panel]");
    const full = card.querySelector("[data-full-audio]");
    const first = card.querySelector("[data-start]");
    const last = card.querySelector("[data-end]");
    const listen = card.querySelector("[data-listen]");
    const timeLabel = seconds => previewTimeLabel(seconds) + "," + String(Math.floor(seconds * 100 + 1e-6) % 100).padStart(2, "0");
    const duration = () => Math.floor(Math.max(0, (Number.isFinite(full.duration) && full.duration > 0) ? full.duration : (Number(track.duration) || 0)) * 100) / 100;
    const sync = (rawStart, rawEnd) => {
      const total = duration();
      const gap = Math.min(0.1, total);
      const end = rawEnd == null ? total : Math.min(total, Math.max(gap, Number(rawEnd) || 0));
      const start = Math.max(0, Math.min(end - gap, Number(rawStart) || 0));
      first.disabled = last.disabled = !total;
      first.max = String(Math.max(0, end - gap));
      last.min = String(start + gap);
      last.max = String(total);
      first.value = String(start);
      last.value = String(end);
      updateSonaraFlowRange(first);
      updateSonaraFlowRange(last);
      card.querySelector("[data-start-label]").textContent = timeLabel(start);
      card.querySelector("[data-end-label]").textContent = timeLabel(end);
      if (total) {
        track.listeningStart = Math.round(start * 100) / 100;
        track.listeningEnd = end >= total ? null : Math.round(end * 100) / 100;
      }
    };
    const loadFull = () => {
      if (!full.getAttribute("src") && track.audioFile) full.src = createObjectUrl(track.audioFile);
    };
    sync(track.listeningStart, track.listeningEnd);
    full.addEventListener("loadedmetadata", () => sync(track.listeningStart, track.listeningEnd));
    first.addEventListener("input", () => { full.pause(); sync(first.value, track.listeningEnd); });
    last.addEventListener("input", () => { full.pause(); sync(track.listeningStart, last.value); });
    for (const control of [first, last]) control.addEventListener("change", () => void saveDraftNow());
    panel.addEventListener("toggle", () => { if (panel.open) loadFull(); else full.pause(); });
    card.querySelector("[data-short-panel]").addEventListener("toggle", e => { if (!e.currentTarget.open) player.pause(); });
    card.querySelector("[data-reset]").addEventListener("click", () => {
      full.pause();
      track.listeningStart = 0;
      track.listeningEnd = null;
      sync(0, null);
      void saveDraftNow();
    });
    listen.addEventListener("click", () => {
      if (!full.paused) { full.pause(); return; }
      if (!track.audioFile) return;
      missionCard.querySelectorAll("audio").forEach(other => { if (other !== full) other.pause(); });
      loadFull();
      full.currentTime = track.listeningStart || 0;
      const status = card.querySelector("[data-listen-status]");
      status.textContent = "";
      full.play().catch(() => { status.textContent = "Impossible de lire cette track."; });
    });
    full.addEventListener("play", () => { listen.classList.remove("is-play");listen.classList.add("is-pause");listen.setAttribute("aria-label","Mettre en pause"); });
    for (const event of ["pause", "ended"]) full.addEventListener(event, () => { listen.classList.remove("is-pause");listen.classList.add("is-play");listen.setAttribute("aria-label","Écouter le réglage intégral"); });
    const fullVisual=listen.closest(".create-review-player");
    const fullProgress=fullVisual.querySelector("[data-review-seek]");
    const updateFullVisual=()=>{
      const start=Number(track.listeningStart)||0,end=track.listeningEnd==null?duration():Number(track.listeningEnd);
      const span=Math.max(.1,end-start),elapsed=Math.max(0,Math.min(span,full.currentTime-start));
      fullVisual.querySelector("[data-review-current]").textContent=previewTimeLabel(elapsed);
      fullVisual.querySelector("[data-review-duration]").textContent=previewTimeLabel(span);
      fullVisual.querySelector("[data-review-fill]").style.width=100*elapsed/span+"%";
    };
    full.addEventListener("timeupdate",updateFullVisual);
    full.addEventListener("loadedmetadata",updateFullVisual);
    fullProgress.addEventListener("click",e=>{loadFull();const rect=fullProgress.getBoundingClientRect();const start=Number(track.listeningStart)||0,end=track.listeningEnd==null?duration():Number(track.listeningEnd);if(Number.isFinite(full.duration))full.currentTime=start+Math.max(0,Math.min(1,(e.clientX-rect.left)/rect.width))*(end-start);});

    full.addEventListener("timeupdate", () => {
      if (track.listeningEnd != null && full.currentTime >= track.listeningEnd) full.pause();
    });
    const range = card.querySelector("[data-preview-range]");
    const input = card.querySelector("[data-preview-number]");
    const label = card.querySelector("[data-preview-label]");
    const manualPanel = card.querySelector(".create-preview-manual");
    const length = Math.min(30, Number(track.duration) || 30);
    const max = Math.max(0, Number(track.duration || 0) - length);
    let listenStart = 0;
    const syncStart = raw => {
      const value = Number(raw);
      const start = Math.round(Math.max(0, Math.min(max, Number.isFinite(value) ? value : 0)) * 10) / 10;
      track.previewStart = start;
      range.value = input.value = String(start);
      updateSonaraFlowRange(range);
      label.textContent = `${previewTimeLabel(start)} → ${previewTimeLabel(start + length)}`;
    };
    card.querySelectorAll(`input[name^="previewMode_"]`).forEach(radio => radio.addEventListener("change", () => {
      if (!radio.checked) return;
      track.previewMode = radio.value;
      manualPanel.hidden = radio.value !== "manual";
      card.querySelector(".create-preview-hint").textContent = radio.value === "manual"
        ? "Ton choix sera conservé à la publication. Le modérateur ne le remplacera pas."
        : "L'analyse automatique choisira le passage à la publication. La modération pourra l'ajuster.";
      player.pause();
    }));
    updateSonaraFlowRange(range);
    range.addEventListener("input", () => syncStart(range.value));
    input.addEventListener("change", () => syncStart(input.value));
    const shortPlay=card.querySelector("[data-preview-listen]");
    const shortVisual=shortPlay.closest(".create-review-player");
    const shortProgress=shortVisual.querySelector("[data-review-seek]");
    const updateShortVisual=()=>{
      const elapsed=Math.max(0,Math.min(length,player.currentTime-listenStart));
      shortVisual.querySelector("[data-review-current]").textContent=previewTimeLabel(elapsed);
      shortVisual.querySelector("[data-review-duration]").textContent=previewTimeLabel(length);
      shortVisual.querySelector("[data-review-fill]").style.width=100*elapsed/Math.max(1,length)+"%";
    };
    player.addEventListener("play",()=>{shortPlay.classList.remove("is-play");shortPlay.classList.add("is-pause");shortPlay.setAttribute("aria-label","Mettre en pause");});
    player.addEventListener("pause",()=>{shortPlay.classList.remove("is-pause");shortPlay.classList.add("is-play");shortPlay.setAttribute("aria-label","Écouter les 30 secondes");});
    player.addEventListener("timeupdate",updateShortVisual);
    shortProgress.addEventListener("click",e=>{if(!player.src)return;const rect=shortProgress.getBoundingClientRect();player.currentTime=listenStart+Math.max(0,Math.min(.999,(e.clientX-rect.left)/rect.width))*length;});
    shortPlay.addEventListener("click", () => {
      if (!track.audioFile) return;
      if(!player.paused){player.pause();return;}
      missionCard.querySelectorAll("audio").forEach(other => { if (other !== player) other.pause(); });
      if (!player.src) player.src = createObjectUrl(track.audioFile);
      player.pause();
      player.currentTime = Number(track.previewStart) || 0;
      listenStart = player.currentTime;
      player.volume = 0;
      player.play().catch(() => { card.querySelector(".create-preview-hint").textContent = "Lecture impossible sur cet appareil."; });
    });
    player.addEventListener("timeupdate", () => {
      if (player.paused) return;
      const elapsed = Math.max(0, player.currentTime - listenStart);
      player.volume = Math.max(0, Math.min(1, elapsed / 5, (length - elapsed) / 5));
      if (elapsed >= length) { player.pause(); player.volume = 1; }
    });
  });
  missionCard.querySelector(".prev-btn").addEventListener("click", () => {currentStep = 2; render();});
  missionCard.querySelector(".next-btn").addEventListener("click", () => {currentStep = 4; render();});
}

const CREATE_PACK_LICENSE_PLATFORMS = [["youtube","YouTube",""],["tiktok","TikTok",""],["instagram","Instagram",""],["twitch","Twitch",""]];

function createPackLicenseCheckboxGroup(items, values, type) {
  return items.map(([key, title, description]) => `
    <label class="create-license-choice ${values[key] ? "is-active" : ""}">
      <input type="checkbox" name="${type}_${key}" ${values[key] ? "checked" : ""}>
      <span class="create-license-choice-mark" aria-hidden="true">${type === "restriction" ? "−" : "✓"}</span>
      <span>
        <strong>${escapeHtml(title)}</strong>
        <small>${escapeHtml(description)}</small>
      </span>
    </label>
  `).join("");
}

function createPackLicenseLineList(value) {
  return (Array.isArray(value) ? value : [])
    .map((item) => String(item || "").trim())
    .filter(Boolean)
    .join("\n");
}

function readCreatePackLicenseForm(form) {
  if (!form) return cloneCreatePackLicense(packData.license);
  const data = new FormData(form);
  return cloneCreatePackLicense({
    template: "sonara-standard",
    version: 1,
    name: String(data.get("licenseName") || "Licence standard Sonara").trim(),
    creditRequired: data.get("creditRequired") === "on",
    permissions: Object.fromEntries(
      CREATE_PACK_LICENSE_PERMISSIONS.map(([key]) => [key, data.get(`permission_${key}`) === "on"])
    ),
    restrictions: Object.fromEntries(
      CREATE_PACK_LICENSE_RESTRICTIONS.map(([key]) => [key, data.get(`restriction_${key}`) === "on"])
    ),
    ...(form.querySelector("[data-license-platforms]") ? {
      allowedPlatforms: CREATE_PACK_LICENSE_PLATFORMS.map(([key]) => key).filter(key => data.has("platform_" + key))
    } : {}),
    customPermissions: String(data.get("customPermissions") || "")
      .split("\n").map((item) => item.trim()).filter(Boolean),
    customRestrictions: String(data.get("customRestrictions") || "")
      .split("\n").map((item) => item.trim()).filter(Boolean),
    customTerms: String(data.get("customTerms") || "").trim()
  });
}

function createPackLicensePreviewItems(items, values, customItems) {
  return [
    ...items.filter(([key]) => values[key]).map(([, title]) => title),
    ...(Array.isArray(customItems) ? customItems : [])
  ];
}

function updateCreatePackLicensePreview(form) {
  const license = readCreatePackLicenseForm(form);
  if (createPackLocalV1Review) window.SonaraLocalLicenseValidation.show(form, window.SonaraLocalLicenseValidation.issues(license));
  const preview = document.querySelector(".create-license-preview");
  if (!preview) return;

  const permissions = createPackLicensePreviewItems(
    CREATE_PACK_LICENSE_PERMISSIONS,
    license.permissions,
    license.customPermissions
  );
  const restrictions = createPackLicensePreviewItems(
    CREATE_PACK_LICENSE_RESTRICTIONS,
    license.restrictions,
    license.customRestrictions
  );

  preview.innerHTML = `
    <header class="create-license-preview-head">
      <span>LICENCE V1</span>
      <strong ${license.name && license.name !== "Licence standard Sonara" ? "data-user-content" : ""}>${escapeHtml(license.name || "Licence Sonara")}</strong>
    </header>
    <div class="create-license-preview-columns">
      <section>
        <h3>Vous pouvez</h3>
        <ul>${permissions.length
          ? permissions.map((item, index) => `<li ${index >= CREATE_PACK_LICENSE_PERMISSIONS.filter(([key]) => license.permissions[key]).length ? "data-user-content" : ""}>${escapeHtml(item)}</li>`).join("")
          : "<li>Aucune permission sélectionnée.</li>"}</ul>
      </section>
      <section class="is-restricted">
        <h3>Interdit</h3>
        <ul>${restrictions.length
          ? restrictions.map((item, index) => `<li ${index >= CREATE_PACK_LICENSE_RESTRICTIONS.filter(([key]) => license.restrictions[key]).length ? "data-user-content" : ""}>${escapeHtml(item)}</li>`).join("")
          : "<li>Aucune restriction supplémentaire.</li>"}</ul>
      </section>
    </div>
    ${license.creditRequired ? '<p class="create-license-preview-credit">Crédit de l’artiste obligatoire.</p>' : ""}
    ${license.customTerms ? `<p class="create-license-preview-terms" data-user-content>${escapeHtml(license.customTerms)}</p>` : ""}
  `;
  requestAnimationFrame(() => window.SonaraI18n?.refresh?.());
}

function syncCreateDurationForm(form) {
  if(!createPackLocalV1Review || !isAudioContent() || !form?.elements.packLicenseTerm) return;
  const terms=window.SonaraLicenseDuration.read(form,packData.tracks);
  packData.packLicenseTerm=terms.pack;
  packData.tracks.forEach(t=>{t.licenseTerm=terms.tracks[String(t.id)]||'inherit';});
}
function syncCreatePackLicenseForm(form) {
  packData.license = readCreatePackLicenseForm(form);
  syncCreateDurationForm(form);
  clearFieldError("license");
  updateCreatePackLicensePreview(form);
}

function bindCreatePackLicenseForm(form) {
  form.querySelectorAll(".create-license-choice input").forEach((input) => {
    input.addEventListener("change", () => {
      input.closest(".create-license-choice")?.classList.toggle("is-active", input.checked);
      syncCreatePackLicenseForm(form);
    });
  });

  form.querySelectorAll("input, textarea, select").forEach((field) => {
    field.addEventListener("input", () => syncCreatePackLicenseForm(form));
    field.addEventListener("change", () => syncCreatePackLicenseForm(form));
  });
}

function splitCreationList(value) {
  return [...new Set(String(value || "").split(/[,\n;]/g).map((item) => item.trim()).filter(Boolean))].slice(0, 30);
}

function inferCreationEvidenceKind(file) {
  const extension = String(file?.name || "").toLowerCase().split(".").pop();
  if (["mid", "midi"].includes(extension)) return "midi";
  if (["flp", "als", "logicx", "rpp", "cpr", "ptx", "song"].includes(extension)) return "project";
  if (["wav", "flac", "aif", "aiff", "zip"].includes(extension)) return "stems";
  if (["png", "jpg", "jpeg", "webp", "pdf"].includes(extension)) return "capture";
  return "other";
}

function syncHumanCreationForm(form) {
  if (!form) return;
  const aiUsed = Boolean(form.elements.aiAssistanceUsed?.checked);
  packData.creationProcess = {
    humanCreationConfirmed: Boolean(form.elements.humanCreationConfirmed?.checked),
    publicMetadataResearchConsent: Boolean(form.elements.publicMetadataResearchConsent?.checked),
    daw: String(form.elements.creationDaw?.value || "").trim(),
    instruments: splitCreationList(form.elements.creationInstruments?.value),
    plugins: splitCreationList(form.elements.creationPlugins?.value),
    midiPresent: Boolean(form.elements.creationMidiPresent?.checked),
    aiAssistanceUsed: aiUsed,
    aiAssistanceType: aiUsed ? String(form.elements.aiAssistanceType?.value || "other") : "none",
    aiAssistanceDetails: aiUsed ? String(form.elements.aiAssistanceDetails?.value || "").trim() : "",
    processComment: String(form.elements.creationProcessComment?.value || "").trim()
  };
}

const RIGHTS_KIND_OPTIONS = [
  ["collaborators", "Coauteurs ou collaborateurs"],
  ["samples", "Samples ou boucles tierces"],
  ["remix_cover", "Remix ou reprise"],
  ["publisher_label", "Éditeur ou label"],
  ["master_coowners", "Coproducteurs ou titulaires de l’enregistrement"],
  ["collective_management", "Société de gestion collective"]
];
const RIGHTS_MANAGEMENT_OPTIONS = [
  ["none", "Aucune gestion automatisée connue"],
  ["content_id", "YouTube Content ID"],
  ["distributor", "Distributeur musical"],
  ["label", "Label ou prestataire de droits"],
  ["other", "Autre gestionnaire"],
  ["unknown", "Je ne sais pas"]
];
const RIGHTS_EVIDENCE_EXTENSIONS = new Set([
  "mid", "midi", "flp", "als", "rpp", "cpr", "ptx", "song", "logicx",
  "wav", "mp3", "flac", "aif", "aiff", "zip", "pdf", "png", "jpg", "jpeg", "webp", "txt"
]);

function renderTrackRightsCards() {
  if (!isAudioContent()) return "";
  return `<section class="create-rights-tracks" aria-label="${escapeHtml(createPackTranslate("Droits sur les tracks"))}">
    <h3>${escapeHtml(createPackTranslate("Droits sur les tracks"))}</h3>
    <p>${escapeHtml(createPackTranslate("Pour chaque track, indique qui contrôle les droits. Aucun justificatif demandé par défaut."))}</p>
    ${packData.tracks.map((track, index) => {
      const rights = normalizeDraftTrackRightsInfo(track.rightsInfo);
      return `<div class="create-rights-track" data-track-rights-index="${index}">
        <strong>${escapeHtml(track.title || `${createPackTranslate("Track")} ${index + 1}`)}</strong>
        <label><span>${escapeHtml(createPackTranslate("Titularité des droits"))}</span>
          <select class="track-rights-status">
            <option value="controlled" ${rights.status === "controlled" ? "selected" : ""}>${escapeHtml(createPackTranslate("Je contrôle les droits nécessaires"))}</option>
            <option value="third_party" ${rights.status === "third_party" ? "selected" : ""}>${escapeHtml(createPackTranslate("D'autres ayants droit sont impliqués"))}</option>
          </select>
        </label>
        <div class="track-rights-third" ${rights.status === "third_party" ? "" : "hidden"}>
          <p>${escapeHtml(createPackTranslate("Quels droits tiers sont concernés ?"))}</p>
          <div class="create-rights-kind-list">
            ${RIGHTS_KIND_OPTIONS.map(([id, title]) => `<label class="create-rights-check"><input type="checkbox" value="${id}" class="track-rights-kind" ${rights.kinds.includes(id) ? "checked" : ""}><span>${escapeHtml(createPackTranslate(title))}</span></label>`).join("")}
          </div>
          <label><span>${escapeHtml(createPackTranslate("Précisions facultatives"))}</span>
            <textarea class="track-rights-notes" maxlength="500" rows="2">${escapeHtml(rights.notes)}</textarea>
          </label>
          <label class="create-rights-check"><input type="checkbox" class="track-rights-permissions" ${rights.permissionsConfirmed ? "checked" : ""}>
            <span>${escapeHtml(createPackTranslate("Je déclare disposer des autorisations nécessaires des tiers concernés"))}</span>
          </label>
        </div>
        <label><span>${escapeHtml(createPackTranslate("Gestion externe des droits"))}</span>
          <select class="track-rights-management">
            ${RIGHTS_MANAGEMENT_OPTIONS.map(([id, title]) => `<option value="${id}" ${rights.management === id ? "selected" : ""}>${escapeHtml(createPackTranslate(title))}</option>`).join("")}
          </select>
        </label>
        <label class="track-rights-manager" ${rights.management === "none" ? "hidden" : ""}>
          <span>${escapeHtml(createPackTranslate("Nom du gestionnaire, si connu"))}</span>
          <input class="track-rights-manager-name" maxlength="140" value="${escapeHtml(rights.managerName)}">
        </label>
        <small class="create-rights-risk" ${rights.status === "third_party" || rights.management !== "none" ? "" : "hidden"}>${escapeHtml(createPackTranslate("Une vérification humaine des droits peut être nécessaire avant publication."))}</small>
      </div>`;
    }).join("")}
  </section>`;
}

function syncTrackRightsForm(form) {
  if (!form) return;
  form.querySelectorAll("[data-track-rights-index]").forEach(panel => {
    const index = Number(panel.dataset.trackRightsIndex);
    const status = panel.querySelector(".track-rights-status")?.value || "controlled";
    const management = panel.querySelector(".track-rights-management")?.value || "none";
    const rights = {
      status,
      management,
      kinds: status === "third_party"
        ? [...panel.querySelectorAll(".track-rights-kind:checked")].map(input => input.value)
        : [],
      permissionsConfirmed: status === "third_party" && Boolean(panel.querySelector(".track-rights-permissions")?.checked),
      managerName: management === "none" ? "" : (panel.querySelector(".track-rights-manager-name")?.value || "").trim(),
      notes: status === "third_party" ? (panel.querySelector(".track-rights-notes")?.value || "").trim() : ""
    };
    if (packData.tracks[index]) packData.tracks[index].rightsInfo = rights;
    panel.querySelector(".track-rights-third").hidden = status !== "third_party";
    panel.querySelector(".track-rights-manager").hidden = management === "none";
    panel.querySelector(".create-rights-risk").hidden = status !== "third_party" && management === "none";
  });
}

function bindTrackRightsForm(form) {
  form.querySelectorAll("[data-track-rights-index] input, [data-track-rights-index] select, [data-track-rights-index] textarea")
    .forEach(input => {
      input.addEventListener("change", () => syncTrackRightsForm(form));
      input.addEventListener("input", () => syncTrackRightsForm(form));
    });
  const evidenceInput = form.querySelector(".create-evidence-files");
  const evidenceSummary = form.querySelector(".create-evidence-summary");
  evidenceInput?.addEventListener("change", () => {
    const files = Array.from(evidenceInput.files || []);
    const error = files.length > 8 ? createPackTranslate("Maximum 8 justificatifs.")
      : files.some(file => file.size <= 0 || file.size > 100 * 1024 * 1024 || !RIGHTS_EVIDENCE_EXTENSIONS.has(file.name.toLowerCase().split(".").pop()))
        ? createPackTranslate("Type ou taille de justificatif non autorisé.") : "";
    if (error) {
      evidenceInput.value = "";
      packData.creationEvidenceFiles = [];
      evidenceSummary.textContent = error;
    } else {
      packData.creationEvidenceFiles = files;
      evidenceSummary.textContent = files.length ? `${files.length} justificatif(s) sélectionné(s)` : "";
    }
  });
  if (evidenceSummary && packData.creationEvidenceFiles.length) {
    evidenceSummary.textContent = `${packData.creationEvidenceFiles.length} justificatif(s) sélectionné(s)`;
  }
}

function renderLicense() {
  const license = cloneCreatePackLicense(packData.license);

  missionCard.innerHTML = `
    <section class="step-panel create-license-step">
      <header class="step-header">
        <p class="step-number">ÉTAPE 5 SUR 6</p>
        <h2>Licence d’utilisation</h2>
      </header>

      <div class="create-license-layout">
        <form class="create-license-editor">
          <div class="create-license-intro">
            <div>
              <strong>Licence du pack complet</strong>
              <small>Elle s’applique au pack et à toutes ses tracks vendues séparément.</small>
            </div>
            <button class="create-license-reset" type="button">Licence Sonara par défaut</button>
          </div>

          ${createPackLocalV1Review ? '<div class="local-license-errors" data-local-license-errors data-i18n-whole-text role="alert" hidden></div>' : ""}
          <label class="create-license-name">
            <span>Nom de la licence</span>
            <input name="licenseName" maxlength="90" value="${escapeHtml(createPackLocalV1Review && license.name === "Licence standard Sonara" ? "" : license.name)}" ${createPackLocalV1Review ? 'placeholder="Licence standard Sonara"' : "required"}>
            <small>Ce nom sera visible par l’acheteur.</small>
          </label>

          ${createPackLocalV1Review && isAudioContent() && window.SonaraLicenseDuration ? window.SonaraLicenseDuration.fields({packTerm:packData.packLicenseTerm,tracks:packData.tracks.map(t=>({...t,term:t.licenseTerm}))}) : ""}
          <fieldset class="create-license-fieldset">
            <legend>Utilisations autorisées</legend>
            <div class="create-license-choice-grid">
              ${createPackLicenseCheckboxGroup(CREATE_PACK_LICENSE_PERMISSIONS, license.permissions, "permission")}
            </div>
          </fieldset>

          ${createPackLocalV1Review && isAudioContent() ? `<fieldset class="create-license-fieldset" data-license-platforms>
            <legend>Plateformes autorisées</legend>
            <p>Toutes sont autorisées par défaut. Décoche celles où ce pack ne peut pas être utilisé.</p>
            <div class="create-license-choice-grid">
              ${createPackLicenseCheckboxGroup(CREATE_PACK_LICENSE_PLATFORMS, Object.fromEntries(CREATE_PACK_LICENSE_PLATFORMS.map(([key]) => [key, license.allowedPlatforms?.includes(key) ?? true])), "platform")}
            </div>
          </fieldset>` : ""}
          <fieldset class="create-license-fieldset is-danger">
            <legend>Utilisations interdites</legend>
            <div class="create-license-choice-grid">
              ${createPackLicenseCheckboxGroup(CREATE_PACK_LICENSE_RESTRICTIONS, license.restrictions, "restriction")}
            </div>
          </fieldset>

          <label class="create-license-credit">
            <input type="checkbox" name="creditRequired" ${license.creditRequired ? "checked" : ""}>
            <span>
              <strong>Crédit de l’artiste obligatoire</strong>
              <small>L’acheteur devra mentionner l’artiste dans son projet publié.</small>
            </span>
          </label>

          <div class="create-license-custom-grid">
            <label>
              <span>Autorisations personnalisées</span>
              <textarea name="customPermissions" maxlength="2200" placeholder="Une autorisation par ligne">${escapeHtml(createPackLicenseLineList(license.customPermissions))}</textarea>
            </label>
            <label>
              <span>Interdictions personnalisées</span>
              <textarea name="customRestrictions" maxlength="2200" placeholder="Une interdiction par ligne">${escapeHtml(createPackLicenseLineList(license.customRestrictions))}</textarea>
            </label>
          </div>

          <label>
            <span>Conditions complémentaires</span>
            <textarea name="customTerms" maxlength="1600" placeholder="Précisions particulières visibles par l’acheteur">${escapeHtml(license.customTerms || "")}</textarea>
          </label>

        </form>

        <aside class="create-license-preview-panel">
          <p class="step-number">APERÇU ACHETEUR</p>
          <h3>Licence affichée avant l’achat</h3>
          <div class="create-license-preview"></div>
        </aside>
      </div>

      <section class="final-summary create-license-final-summary">
        ${renderSummaryRow("Titre", packData.identity.title)}
        ${isAudioContent() ? renderSummaryRow("Situation / Usage vidéo", creatorPackUsages[packData.identity.creatorUsage] || "À choisir") : ""}
        ${createPackV2StoreEnabled ? renderSummaryRow("Type de contenu", isAudioContent() ? "Audio" : (isMidiContent() ? "MIDI" : "Projet DAW")) : ""}
        ${renderSummaryRow(isAudioContent() ? "Tracks" : "Ressources", String(isAudioContent() ? packData.tracks.length : packData.resources.length))}
        ${createPackV2StoreEnabled ? renderSummaryRow("Destiné principalement à", primaryAudienceLabel(packData.identity.primaryAudience)) : ""}
        ${renderSummaryRow("Prix global", packData.globalIsFree ? "Gratuit" : `${normalizePrice(packData.globalPrice).toFixed(2)} €`)}
        ${renderSummaryRow("Licence", license.name, createPackLocalV1Review && license.name !== "Licence standard Sonara")}
      </section>

      <small class="field-error" data-error="license"></small>
      <div class="actions">
        <button type="button" class="prev-btn">Retour</button>
        <button type="button" class="next-btn">Continuer vers les droits</button>
      </div>
    </section>
  `;

  const form = document.querySelector(".create-license-editor");
  bindCreatePackLicenseForm(form);
  updateCreatePackLicensePreview(form);
  document.querySelector(".create-license-reset").addEventListener("click", () => {
    packData.license = createDefaultPackLicense();
    renderLicense();
  });

  document.querySelector(".prev-btn").addEventListener("click", async () => {
    syncCreatePackLicenseForm(form);
    currentStep = 3;
    render();
  });

  document.querySelector(".next-btn").addEventListener("click", () => {
    syncCreatePackLicenseForm(form);
    if (!String(packData.license?.name || "").trim()) {
      showFieldError("license", "Donne un nom à la licence avant de continuer.");
      return;
    }
    if (createPackLocalV1Review) {
      const issues = window.SonaraLocalLicenseValidation.issues(packData.license);
      if (issues.length) { window.SonaraLocalLicenseValidation.show(form, issues, true); return; }
    }
    currentStep = 5;
    render();
  });
}

function rightsDocumentInput(key, label, details) {
  const files = key === "rights" ? packData.rightsEvidenceFiles : packData.contentIdEvidenceFiles;
  return `<label class="create-evidence-label">
    <strong>${label}</strong>
    <input type="file" data-rights-document="${key}" multiple accept=".pdf,.png,.jpg,.jpeg,.webp">
    <small>${details}</small>
    <small data-rights-document-status="${key}" aria-live="polite">${files.length ? escapeHtml(files.map(file => file.name).join(", ")) : "Aucun justificatif sélectionné"}</small>
  </label>`;
}

function privateEvidenceEntries() {
  return [
    ...packData.creationEvidenceFiles.map(file => ({file, kind: inferCreationEvidenceKind(file)})),
    ...packData.rightsEvidenceFiles.map(file => ({file, kind:"rights_authorization"})),
    ...((packData.contentIdProofMethod === "distributor" ? packData.contentIdEvidenceFiles : []).map(file => ({file, kind:"content_id_distributor"})))
  ];
}

function syncRightsStep(form) {
  if (!form) return;
  syncTrackRightsForm(form);
  syncHumanCreationForm(form);
  packData.rightsDeclarationAccepted = Boolean(form.elements.rightsDeclarationAccepted?.checked);
  packData.creatorAttestation = Boolean(form.querySelector("#creator-pack-attestation")?.checked);
  packData.contentIdAttestation = Boolean(form.querySelector("#creator-content-id-attestation")?.checked);
  const selector = form.elements.contentIdProofMethod;
  if (selector && packData.contentIdProofMethod !== selector.value) {
    packData.contentIdProofMethod = selector.value;
    packData.contentIdEvidenceFiles = [];
    const field = form.querySelector('[data-rights-document="contentId"]');
    if (field) field.value = "";
    const status = form.querySelector('[data-rights-document-status="contentId"]');
    if (status) status.textContent = "Aucun justificatif sélectionné";
  }
  const help = form.querySelector("[data-content-id-proof-help]");
  if (help) help.textContent = packData.contentIdProofMethod === "distributor"
    ? "Fournis une capture du distributeur indiquant Content ID désactivé pour chaque track, ou une confirmation de retrait. Les titres doivent être visibles."
    : packData.contentIdProofMethod === "studio"
      ? "Aucun justificatif Content ID n’est exigé si aucune track du pack n’a jamais été distribuée. Ta déclaration reste obligatoire."
      : "Choisis la situation correspondant à tes tracks.";
  const contentProof = form.querySelector("[data-conditional-content-id-proof]");
  if (contentProof) contentProof.hidden = packData.contentIdProofMethod !== "distributor";
  const rightsProof = form.querySelector("[data-conditional-rights-proof]");
  if (rightsProof) {
    rightsProof.hidden = !packData.tracks.some(track=>normalizeDraftTrackRightsInfo(track.rightsInfo).status==="third_party");
    if (rightsProof.hidden && packData.rightsEvidenceFiles.length) {
      packData.rightsEvidenceFiles=[];
      const input=rightsProof.querySelector("input[type=file]");
      if(input)input.value="";
      const status=rightsProof.querySelector("[data-rights-document-status]");
      if(status)status.textContent="Aucun justificatif sélectionné";
    }
  }
  const aiFields = form.querySelector(".create-human-ai-fields");
  if (aiFields) aiFields.hidden = !form.elements.aiAssistanceUsed?.checked;
}

function renderRights() {
  missionCard.innerHTML = `
    <section class="step-panel create-license-step create-rights-step">
      <header class="step-header"><p class="step-number">ÉTAPE 6 SUR 6</p><h2>Droits d’utilisation</h2><p>Confirme tes droits et fournis les justificatifs privés avant l’envoi à la modération.</p></header>
      <form class="create-license-editor create-rights-editor">
        <fieldset class="create-license-fieldset"><legend>Droits sur le pack</legend>
          ${renderTrackRightsCards()}

          <label class="create-license-credit create-rights-declaration">
            <input type="checkbox" name="rightsDeclarationAccepted" ${packData.rightsDeclarationAccepted ? "checked" : ""}>
            <span>
              <strong>Déclaration de droits obligatoire</strong>
              <small>Je confirme disposer des droits nécessaires pour publier et licencier ce contenu sur Sonara Pack.</small>
            </span>
          </label>


          <div data-conditional-rights-proof hidden>${rightsDocumentInput("rights", "Justificatif de droits tiers obligatoire", "Autorisation des titulaires des droits. Masque les informations personnelles inutiles.")}</div>
        </fieldset>
      ${isAudioContent() ? `<fieldset class="creator-pack-notice"><legend>Un pack pour les créateurs</legend><p>Avant l’envoi, confirme que le pack respecte les règles de publication.</p>
      <label class="creator-pack-notice-check"><input id="creator-pack-attestation" type="checkbox" ${packData.creatorAttestation ? "checked" : ""} required><span>Je certifie que ce pack est conçu pour l’habillage vidéo / création de contenu et ne contient aucun tag vocal de producteur (producer tag).</span></label>
      <label class="creator-pack-notice-check"><input id="creator-content-id-attestation" type="checkbox" ${packData.contentIdAttestation ? "checked" : ""} required><span>Je certifie qu’aucune track de ce pack n’est inscrite à YouTube Content ID ou à un autre système de revendication automatique, et je m’engage à ne pas l’y inscrire tant que des licences Sonara restent valides.</span></label>
      <label class="create-evidence-label"><strong>Situation de distribution</strong>
        <select name="contentIdProofMethod" required>
          <option value="">Choisir une situation</option>
          <option value="studio" ${packData.contentIdProofMethod === "studio" ? "selected" : ""}>Aucune track n’a jamais été distribuée</option>
          <option value="distributor" ${packData.contentIdProofMethod === "distributor" ? "selected" : ""}>Au moins une track déjà distribuée</option>
        </select></label>
        <p data-content-id-proof-help></p>
        <div data-conditional-content-id-proof ${packData.contentIdProofMethod === "distributor" ? "" : "hidden"}>${rightsDocumentInput("contentId", "Justificatif Content ID obligatoire", "Capture ou PDF daté lié aux tracks déjà distribuées. Une preuve peut couvrir plusieurs tracks.")}</div>
        <p>En cas de revendication, le créateur pourra signaler le pack à la modération. Une fausse déclaration pourra entraîner une suspension du pack.</p></fieldset>` : ""}
          <section class="create-human-proof">
            <div class="create-human-proof-head">
              <div>
                <strong>Création humaine & vérification</strong>
                <small>Ces informations et justificatifs restent privés et sont visibles uniquement par la modération.</small>
              </div>
            </div>

            <label class="create-license-credit create-human-declaration">
              <input type="checkbox" name="humanCreationConfirmed" ${packData.creationProcess.humanCreationConfirmed ? "checked" : ""}>
              <span>
                <strong>Déclaration de création humaine obligatoire</strong>
                <small>Je confirme que cette musique a été composée par un humain et ne contient aucune musique générée par intelligence artificielle.</small>
              </span>
            </label>

            <label class="create-license-credit"><input type="checkbox" name="publicMetadataResearchConsent" ${packData.creationProcess.publicMetadataResearchConsent ? "checked" : ""}><span><strong>Recherche publique de métadonnées (facultative)</strong><small>J’autorise Sonara à rechercher les titres et mon nom d’artiste dans MusicBrainz pour aider la modération. Aucun fichier audio, justificatif, identifiant de compte ou donnée de contact ne sera transmis. Le refus n’empêche pas l’envoi à la modération.</small></span></label>
            <div class="create-human-grid">
              <label><span>DAW utilisé</span><input name="creationDaw" maxlength="100" value="${escapeHtml(packData.creationProcess.daw || "")}" placeholder="FL Studio, Ableton Live…"></label>
              <label><span>Instruments utilisés</span><input name="creationInstruments" maxlength="900" value="${escapeHtml((packData.creationProcess.instruments || []).join(", "))}" placeholder="Piano, violon, batterie…"></label>
              <label><span>VST / plugins principaux</span><input name="creationPlugins" maxlength="1200" value="${escapeHtml((packData.creationProcess.plugins || []).join(", "))}" placeholder="Kontakt, Serum, FabFilter…"></label>
            </div>

            <div class="create-human-toggle-row">
              <label class="create-human-check"><input type="checkbox" name="creationMidiPresent" ${packData.creationProcess.midiPresent ? "checked" : ""}><span>MIDI utilisé dans la création</span></label>
              <label class="create-human-check"><input type="checkbox" name="aiAssistanceUsed" ${packData.creationProcess.aiAssistanceUsed ? "checked" : ""}><span>Une aide IA technique a été utilisée</span></label>
            </div>
            <div class="create-human-ai-fields" ${packData.creationProcess.aiAssistanceUsed ? "" : "hidden"}>
              <label><span>Type d’aide IA</span><select name="aiAssistanceType">
                <option value="mastering" ${packData.creationProcess.aiAssistanceType === "mastering" ? "selected" : ""}>Mastering assisté</option>
                <option value="cleanup" ${packData.creationProcess.aiAssistanceType === "cleanup" ? "selected" : ""}>Nettoyage audio</option>
                <option value="correction" ${packData.creationProcess.aiAssistanceType === "correction" ? "selected" : ""}>Correction technique</option>
                <option value="stem-separation" ${packData.creationProcess.aiAssistanceType === "stem-separation" ? "selected" : ""}>Séparation de stems</option>
                <option value="technical" ${packData.creationProcess.aiAssistanceType === "technical" ? "selected" : ""}>Autre aide technique</option>
                <option value="other" ${packData.creationProcess.aiAssistanceType === "other" ? "selected" : ""}>Autre</option>
              </select></label>
              <label><span>Précision sur l’aide IA</span><textarea name="aiAssistanceDetails" maxlength="700" placeholder="Explique brièvement ce que l’outil a fait.">${escapeHtml(packData.creationProcess.aiAssistanceDetails || "")}</textarea></label>
            </div>

            <label><span>Commentaire sur le processus de création</span><textarea name="creationProcessComment" maxlength="1600" placeholder="Optionnel : composition, enregistrement, arrangement, mix…">${escapeHtml(packData.creationProcess.processComment || "")}</textarea></label>
            <label class="create-evidence-label">
              <span>${escapeHtml(createPackTranslate("Justificatif privé de création (facultatif)"))}</span>
              <input type="file" class="create-evidence-files" multiple accept=".mid,.midi,.flp,.als,.rpp,.cpr,.ptx,.song,.logicx,.wav,.mp3,.flac,.aif,.aiff,.zip,.pdf,.png,.jpg,.jpeg,.webp,.txt">
              <small>${escapeHtml(createPackTranslate("Projet DAW, MIDI ou capture du projet, fournis si tu le souhaites ou à la demande de la modération. Maximum 8 justificatifs au total, 100 Mo chacun."))}</small>
              <small class="create-evidence-summary" aria-live="polite"></small>
            </label>
          </section>

      </form>
      <small class="field-error" data-error="rights"></small>
      <section class="submit-error" data-i18n-whole-text hidden></section>
      <div class="actions"><button type="button" class="prev-btn">Retour</button>
        <button type="button" class="submit-btn">Envoyer à la modération</button></div>
    </section>`;
  const form = missionCard.querySelector(".create-rights-editor");
  bindTrackRightsForm(form);
  form.addEventListener("input", () => { syncRightsStep(form); clearFieldError("rights"); });
  form.addEventListener("change", () => { syncRightsStep(form); clearFieldError("rights"); });
  form.querySelectorAll("[data-rights-document]").forEach(input => {
    input.addEventListener("change", () => {
      const key=input.dataset.rightsDocument;
      const files=Array.from(input.files || []);
      const status=form.querySelector(`[data-rights-document-status="${key}"]`);
      const stateKey=key === "rights" ? "rightsEvidenceFiles" : "contentIdEvidenceFiles";
      if(files.length > 8 || files.some(file=>file.size<=0 || file.size>100*1024*1024 || !/\.(pdf|png|jpe?g|webp)$/i.test(file.name))){
        input.value="";
        packData[stateKey]=[];
        status.textContent="Fichier refusé : PDF ou image, maximum 100 Mo.";
      } else {
        packData[stateKey]=files;
        status.textContent=files.length ? files.map(file=>file.name).join(", ") : "Aucun justificatif sélectionné";
      }
    });
  });
  syncRightsStep(form);
  missionCard.querySelector(".prev-btn").addEventListener("click", () => {syncRightsStep(form);currentStep=4;render();});
  missionCard.querySelector(".submit-btn").addEventListener("click", () => {syncRightsStep(form);submitPack();});
}

function primaryAudienceLabel(value) {
  if (value === "artists") return "Artistes / producteurs";
  if (value === "creators") return "Créateurs & projets";
  return "Les deux";
}

function renderSummaryRow(label, value, userContent = false) {
  return `
    <div>
      <span>${label}</span>
      <strong ${userContent ? "data-user-content" : ""}>${escapeHtml(value || "Manquant")}</strong>
    </div>
  `;
}


const PACK_SUBMISSION_TIPS = [
  "Une cover simple et lisible reste plus forte dans le catalogue mobile.",
  "Un titre court et identifiable aide les utilisateurs à retrouver ton pack.",
  "Pour un album, garde une vraie cohérence entre les tracks pour renforcer son identité.",
  "Évite les silences inutiles au début des sons : l'écoute doit commencer proprement.",
  "Des noms de tracks clairs facilitent leur utilisation dans les projets des utilisateurs.",
  "Vérifie le volume de chaque track avant publication pour garder un pack homogène.",
  "Une licence claire rassure l'utilisateur au moment d'intégrer le son dans son projet.",
  "Publier régulièrement aide ton catalogue à rester vivant et à être redécouvert.",
  "Teste toujours tes sons au casque et sur des haut-parleurs avant de les envoyer.",
  "Si plusieurs sons appartiennent au même univers, garde une identité visuelle cohérente."
];

function formatSubmissionElapsed(totalSeconds) {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainingSeconds = seconds % 60;

  if (hours > 0) {
    return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(remainingSeconds).padStart(2, "0")}`;
  }

  return `${String(minutes).padStart(2, "0")}:${String(remainingSeconds).padStart(2, "0")}`;
}

function openPackSubmissionLoader(finalPack) {
  document.querySelector(".pack-submission-overlay")?.remove();

  const isAudio = String(finalPack?.contentType || "audio") === "audio";
  const trackCount = isAudio
    ? (Array.isArray(finalPack?.tracks) ? finalPack.tracks.length : packData.tracks.length)
    : (Array.isArray(finalPack?.resources) ? finalPack.resources.length : packData.resources.length);
  const formatLabel = isAudio
    ? (trackCount > 1 ? "Album" : "Single")
    : (String(finalPack?.contentType) === "midi" ? "MIDI" : "Projet DAW");
  const overlay = document.createElement("div");
  overlay.className = "pack-submission-overlay sonara-loading-surface";
  overlay.dataset.sonaraLoadingAudience = "artist";
  overlay.dataset.sonaraLoadingNativeTips = "true";
  overlay.innerHTML = `
    <section class="pack-submission-dialog" role="status" aria-live="polite" aria-busy="true">

      <p class="pack-submission-eyebrow">SONARA CREATOR</p>
      <h2>${escapeHtml(createPackTranslate("Envoi de ton pack"))}</h2>
      <p class="pack-submission-status" data-submit-status>${escapeHtml(createPackTranslate("Envoi et traitement en cours…"))}</p>

      <div class="pack-submission-pulse" aria-hidden="true"><span></span></div>

      <div class="pack-submission-meta">
        <div><span>${escapeHtml(createPackTranslate("Format"))}</span><strong>${escapeHtml(createPackTranslate(formatLabel))}</strong></div>
        <div><span>${escapeHtml(createPackTranslate(isAudio ? "Tracks" : "Ressources"))}</span><strong>${trackCount}</strong></div>
        <div><span>${escapeHtml(createPackTranslate("Temps écoulé"))}</span><strong data-submit-elapsed>00:00</strong></div>
      </div>

      <aside class="pack-submission-tip">
        <div>
          <span class="pack-submission-tip-label">${escapeHtml(createPackTranslate("CONSEIL ARTISTE"))}</span>
          <strong data-submit-tip>${escapeHtml(createPackTranslate(PACK_SUBMISSION_TIPS[0]))}</strong>
        </div>
        <span class="pack-submission-tip-actions">
          <button type="button" class="sonara-loading-advice-button pack-submission-previous-tip" aria-label="${escapeHtml(createPackTranslate("Conseil précédent"))}"></button>
          <button type="button" class="sonara-loading-advice-button pack-submission-next-tip" aria-label="${escapeHtml(createPackTranslate("Conseil suivant"))}"></button>
        </span>
      </aside>

      <small class="pack-submission-note">${escapeHtml(createPackTranslate("Tu peux rester sur cette page pendant que Sonara finalise l’envoi. Ne ferme pas l’onglet."))}</small>
    </section>
  `;

  document.body.appendChild(overlay);
  const startedAt = Date.now();
  const elapsed = overlay.querySelector("[data-submit-elapsed]");
  const tip = overlay.querySelector("[data-submit-tip]");
  const previousTipButton = overlay.querySelector(".pack-submission-previous-tip");
  const nextTipButton = overlay.querySelector(".pack-submission-next-tip");
  const progressBar = overlay.querySelector(".pack-submission-pulse");
  const progressFill = overlay.querySelector(".pack-submission-pulse span");
  let tipIndex = 0;

  const showTip = (direction) => {
    tipIndex = (tipIndex + direction + PACK_SUBMISSION_TIPS.length) % PACK_SUBMISSION_TIPS.length;
    tip.classList.remove("is-changing");
    void tip.offsetWidth;
    tip.classList.add("is-changing");
    tip.textContent = createPackTranslate(PACK_SUBMISSION_TIPS[tipIndex]);
  };

  const showNextTip = () => showTip(1);
  const showPreviousTip = () => showTip(-1);
  const loadingIcons = window.SonaraLoadingExperience?.icons;
  if (previousTipButton) previousTipButton.innerHTML = loadingIcons?.left || "‹";
  if (nextTipButton) nextTipButton.innerHTML = loadingIcons?.right || "›";

  previousTipButton?.addEventListener("click", showPreviousTip);
  nextTipButton?.addEventListener("click", showNextTip);
  const unbindTipKeyboard = window.SonaraLoadingExperience?.bindTipNavigation?.(overlay, {
    onPrevious: showPreviousTip,
    onNext: showNextTip,
    previousButton: previousTipButton,
    nextButton: nextTipButton
  }) || (() => {});

  const timer = window.setInterval(() => {
    elapsed.textContent = formatSubmissionElapsed((Date.now() - startedAt) / 1000);
  }, 250);

  const tipTimer = window.setInterval(showNextTip, 6500);

  requestAnimationFrame(() => overlay.classList.add("is-visible"));

  return {
    setStatus(message) {
      const status = overlay.querySelector("[data-submit-status]");
      if (status && message) status.textContent = createPackTranslate(message);
    },
    setUploadProgress(value) {
      const percent = Math.max(0, Math.min(100, Number(value) || 0));
      progressBar?.classList.add("is-upload-progress");
      progressBar?.setAttribute("role", "progressbar");
      progressBar?.setAttribute("aria-valuemin", "0");
      progressBar?.setAttribute("aria-valuemax", "100");
      progressBar?.setAttribute("aria-valuenow", String(Math.round(percent)));
      if (progressFill) progressFill.style.width = `${percent}%`;
    },
    setProcessing() {
      progressBar?.classList.remove("is-upload-progress");
      progressBar?.removeAttribute("role");
      progressBar?.removeAttribute("aria-valuemin");
      progressBar?.removeAttribute("aria-valuemax");
      progressBar?.removeAttribute("aria-valuenow");
      if (progressFill) progressFill.style.width = "36%";
    },
    waitMinimum() {
      return window.SonaraLoadingExperience?.waitMinimum?.(startedAt, 6000) || Promise.resolve();
    },
    close() {
      window.clearInterval(timer);
      window.clearInterval(tipTimer);
      unbindTipKeyboard();
      overlay.classList.remove("is-visible");
      window.setTimeout(() => overlay.remove(), 220);
    }
  };
}

async function sendPackFormData(formData, submissionLoader) {
  await window.SonaraApiRouter?.ready?.();

  const activeApi = window.SonaraApiRouter?.getState?.().active || API_URL;
  const requestUrl = `${String(activeApi || API_URL).replace(/\/+$/, "")}/api/packs/pending`;

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", requestUrl, true);
    xhr.timeout = 180000;

    const token = window.SonaraSession?.getToken?.();
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);

    xhr.upload.addEventListener("progress", (event) => {
      if (!event.lengthComputable || event.total <= 0) return;
      submissionLoader?.setUploadProgress((event.loaded / event.total) * 100);
    });

    xhr.upload.addEventListener("load", () => {
      submissionLoader?.setUploadProgress(100);
      submissionLoader?.setStatus("Fichiers reçus · vérification du pack…");
      window.setTimeout(() => submissionLoader?.setProcessing(), 180);
    });

    xhr.addEventListener("load", () => {
      resolve({
        ok: xhr.status >= 200 && xhr.status < 300,
        status: xhr.status,
        responseText: xhr.responseText || ""
      });
    });

    xhr.addEventListener("error", () => {
      reject(new Error("Connexion interrompue pendant l’envoi du pack."));
    });

    xhr.addEventListener("abort", () => {
      reject(new Error("L’envoi du pack a été interrompu."));
    });

    xhr.addEventListener("timeout", () => {
      reject(new Error("Le serveur met trop de temps à finaliser l’envoi du pack. Réessaie dans un instant."));
    });

    submissionLoader?.setUploadProgress(0);
    xhr.send(formData);
  });
}

async function submitPack() {
  if (isSubmitting) return;

  const validation = validateEverything();

  if (!validation.valid) {
    currentStep = validation.step;
    render();

    requestAnimationFrame(() => {
      validation.show?.();
      scrollToFirstError();
    });

    return;
  }

  const submitButton = document.querySelector(".submit-btn");
  const submitError = document.querySelector(".submit-error");

  isSubmitting = true;
  submitButton.disabled = true;
  submitButton.textContent = createPackTranslate("Envoi en cours…");
  submitError.hidden = true;

  let submissionLoader = null;

  try {
    const finalPack = buildFinalPack();
    submissionLoader = openPackSubmissionLoader(finalPack);
    const formData = new FormData();

    formData.append("packData", JSON.stringify(finalPack));
    formData.append("coverPack", packData.identity.coverFile);
    privateEvidenceEntries().forEach(({file}, index) => {
      formData.append(`creationEvidence_${index}`, file, file.name);
    });

    if (isAudioContent()) {
      packData.tracks.forEach((track, index) => {
        // N'envoie une cover de track que si elle est réellement personnalisée.
        // La cover du pack est envoyée une seule fois et sert aux tracks héritées.
        if (!trackUsesPackCover(track) && track.coverFile) {
          formData.append(`trackCover_${index}`, track.coverFile);
        }
        formData.append(`trackAudio_${index}`, track.audioFile);
      });
    } else {
      packData.resources.forEach((resource, index) => {
        if (!resourceUsesPackCover(resource) && resource.coverFile) {
          formData.append(`resourceCover_${index}`, resource.coverFile);
        }
        formData.append(`resourceFile_${index}`, resource.file);
      });
    }

    await ensureReadablePackUploads(formData);
    submissionLoader?.setStatus("Tes fichiers sont envoyés à Sonara…");

    const response = await sendPackFormData(formData, submissionLoader);
    const responseText = response.responseText;
    let result = {};

    try {
      result = responseText ? JSON.parse(responseText) : {};
    } catch {
      throw new Error(`Le serveur a renvoyé une réponse invalide (${response.status}).`);
    }

    if (!response.ok) {
      const error = new Error(result.message || result.error || "Le pack n’a pas pu être envoyé.");
      error.code = result.code; error.issues = result.issues; throw error;
    }

    submissionLoader?.setStatus("Pack confirmé · finalisation…");
    const storedPack = await confirmPackPersistence(finalPack, result);
    await submissionLoader?.waitMinimum?.();
    submissionLoader?.close();
    await finalizePublishedPack(storedPack);
    return;
  } catch (error) {
    submissionLoader?.close();
    if (createPackLocalV1Review && error.code === "LICENSE_CONTRADICTION") {
      currentStep=4;
      render();
      window.SonaraLocalLicenseValidation.show(document.querySelector(".create-license-editor"), error.issues?.length ? error.issues : [{code:"INVALID"}], true);
    } else {
      submitError.hidden = false;
      submitError.textContent = createPackTranslate(error.message);
      window.SonaraI18n?.refresh?.();
    }
    submitButton.disabled = false;
    submitButton.textContent = createPackTranslate("Envoyer à la modération");
    isSubmitting = false;
  }
}

async function confirmPackPersistence(finalPack, result) {
  const responsePack = result?.pack;

  if (
    result?.success !== true ||
    !responsePack?.id ||
    String(responsePack.id) !== String(finalPack.id) ||
    String(responsePack.status || "").toLowerCase() !== "pending"
  ) {
    throw new Error(
      "Le serveur n’a pas confirmé l’enregistrement du pack. Le formulaire est conservé."
    );
  }

  if (result.persisted === true) {
    return responsePack;
  }

  const verificationResponse = await fetch(
    `${API_URL}/api/packs/pending?packId=${encodeURIComponent(finalPack.id)}`,
    { cache: "no-store" }
  );
  const verificationText = await verificationResponse.text();
  let verificationData = [];

  try {
    verificationData = verificationText
      ? JSON.parse(verificationText)
      : [];
  } catch {
    throw new Error(
      "Le pack a été reçu, mais sa sauvegarde n’a pas pu être vérifiée. Le formulaire est conservé."
    );
  }

  if (!verificationResponse.ok) {
    throw new Error(
      verificationData.message ||
      verificationData.error ||
      "Impossible de vérifier la sauvegarde du pack."
    );
  }

  const packs = Array.isArray(verificationData)
    ? verificationData
    : Array.isArray(verificationData.items)
      ? verificationData.items
      : Array.isArray(verificationData.packs)
        ? verificationData.packs
        : [];

  const storedPack = packs.find(
    (pack) =>
      String(pack?.id || "") === String(finalPack.id) &&
      String(pack?.status || "").toLowerCase() === "pending"
  );

  if (!storedPack) {
    throw new Error(
      "Le serveur n’a pas retrouvé le pack après l’envoi. Le formulaire est conservé."
    );
  }

  return storedPack;
}

function buildFinalPack() {
  const packId = `pack_${Date.now()}`;

  return {
    id: packId,
    title: packData.identity.title.trim(),
    ...(isAudioContent() ? { pack_destination: "creator_pack", creator_usage: packData.identity.creatorUsage, creator_attestation: packData.creatorAttestation === true, content_id_attestation: packData.contentIdAttestation === true } : {}),
    artist: artistProfile.pseudo || "",
    artistId: artistProfile.accountId || artistProfile.id || "",
    accountId: artistProfile.accountId || artistProfile.id || "",
    userId: artistProfile.userId || artistProfile.rootUserId || "",
    rootUserId: artistProfile.rootUserId || artistProfile.userId || "",
    imageProfile: artistProfile.imageProfile || null,
    contentType: packData.identity.contentType || "audio",
    primaryAudience: packData.identity.primaryAudience || "both",
    dawName: isDawContent() ? packData.identity.dawName || "" : "",
    dawVersion: isDawContent() ? packData.identity.dawVersion || "" : "",
    dawPlugins: isDawContent() ? packData.identity.dawPlugins || "" : "",
    coverPack: packData.identity.coverFile.name,
    packLink: `app/pages/catalog/pack.html?id=${packId}`,
    isFree: packData.globalIsFree,
    price: packData.globalIsFree ? "Gratuit" : formatPriceForSubmission(packData.globalPrice),
    categorie: getDistributionCategories(packData.identity.categorie),
    downloadPage: `app/pages/catalog/download.html?id=${packId}`,
    paymentReady: false,
    ...(createPackLocalV1Review && isAudioContent() ? {localV1LicenseTerms:{pack:packData.packLicenseTerm||'perpetual',tracks:Object.fromEntries(packData.tracks.map((t,i)=>[`${packId}-${i+1}`,t.licenseTerm||'inherit']))}} : {}),
    tracks: isAudioContent() ? packData.tracks.map((track, index) => {
      const usesPackCover = trackUsesPackCover(track);
      const effectiveCover = getEffectiveTrackCover(track);

      return {
        id: `${packId}-${index + 1}`,
        trackLink: `app/pages/catalog/pack.html?id=${packId}&trackId=${packId}-${index + 1}`,
        downloadPage: `app/pages/catalog/download.html?id=${packId}&trackId=${packId}-${index + 1}`,
        title: track.title.trim(),
        artist: artistProfile.pseudo || "",
        coverMode: usesPackCover ? "pack" : "custom",
        coverPack: effectiveCover?.name || "",
        audioName: track.audioFile.name,
        isFree: track.isFree,
        price: track.isFree ? "Gratuit" : formatPriceForSubmission(track.price),
        previewDuration: Math.min(30, Math.max(1, Number(track.duration) || 30)),
        previewMode: track.previewMode === "manual" ? "manual" : "auto",
        previewStart: track.previewMode === "manual" ? Math.max(0, Number(track.previewStart) || 0) : 0,
        previewFadeIn: 5,
        previewFadeOut: 5,
        listeningStart: track.listeningStart || 0,
        listeningEnd: track.listeningEnd ?? null,
        rightsInfo: normalizeDraftTrackRightsInfo(track.rightsInfo),
        duration: track.duration || 0
      };
    }) : [],
    resources: isAudioContent() ? [] : packData.resources.map((resource, index) => {
      const usesPackCover = resourceUsesPackCover(resource);
      const effectiveCover = getEffectiveResourceCover(resource);
      const resourceId = `${packId}-resource-${index + 1}`;
      return {
        id: resourceId,
        resourceLink: `app/pages/catalog/pack.html?id=${packId}&resourceId=${resourceId}`,
        downloadPage: `app/pages/catalog/download.html?id=${packId}&resourceId=${resourceId}`,
        title: String(resource.title || resource.originalName || `Ressource ${index + 1}`).trim(),
        coverMode: usesPackCover ? "pack" : "custom",
        coverPack: effectiveCover?.name || "",
        isFree: resource.isFree,
        price: resource.isFree ? "Gratuit" : formatPriceForSubmission(resource.price),
        originalName: String(resource.originalName || resource.file?.name || ""),
        extension: String(resource.extension || getFileExtension(resource.file?.name || resource.originalName || "")),
        size: Number(resource.size || resource.file?.size || 0),
        resourceType: packData.identity.contentType,
        dawName: isDawContent() ? packData.identity.dawName || "" : "",
        dawVersion: isDawContent() ? packData.identity.dawVersion || "" : "",
        dawPlugins: isDawContent() ? packData.identity.dawPlugins || "" : ""
      };
    }),
    license: {
      ...cloneCreatePackLicense(packData.license),
      version: 1,
      updatedAt: new Date().toISOString(),
      updatedByAccountId: artistProfile.accountId || artistProfile.id || null
    },
    rightsDeclarationAccepted: packData.rightsDeclarationAccepted === true,
    creationProcess: { ...packData.creationProcess, distributionStatus: isAudioContent() ? (packData.contentIdProofMethod === "studio" ? "never_distributed" : packData.contentIdProofMethod === "distributor" ? "distributed" : "") : "", declaredAt: new Date().toISOString() },
    creationEvidenceKinds: privateEvidenceEntries().map(entry=>entry.kind),
    status: "pending",
    createdAt: new Date().toISOString()
  };
}

function validateIdentity() {
  let valid = true;

  if (!packData.identity.title.trim()) {
    showFieldError("identity-title", "Le titre du pack est obligatoire.");
    valid = false;
  }

  if (!packData.identity.categorie) {
    showFieldError("identity-category", "Choisis une catégorie de distribution.");
    valid = false;
  }

  if (!createPackV2StoreEnabled) {
    packData.identity.contentType = "audio";
    packData.identity.primaryAudience = "both";
  } else if (!isAudioContent()) {
    packData.identity.primaryAudience = "artists";
  } else if (!["creators", "artists", "both"].includes(packData.identity.primaryAudience)) {
    showFieldError("identity-audience", "Choisis à qui ce pack est principalement destiné.");
    valid = false;
  }

  if (isAudioContent() && !Object.hasOwn(creatorPackUsages, packData.identity.creatorUsage)) {
    showFieldError("identity-usage", "Choisis une situation pour le pack.");
    valid = false;
  }

  if (!packData.identity.coverFile) {
    showFieldError("identity-cover", "Ajoute la cover du pack.");
    valid = false;
  }

  if (!valid) scrollToFirstError();
  return valid;
}

function validateTrack(index, focus = false) {
  const track = packData.tracks[index];
  const card = document.querySelector(`[data-track-index="${index}"]`);
  let valid = true;

  if (!track.title.trim()) {
    showTrackError(card, "title", "Le titre de cette track est obligatoire.");
    valid = false;
  }

  if (!track.isFree && !isPaidPrice(track.price)) {
    showTrackError(card, "price", `Le prix doit être compris entre ${TRACK_MIN_PRICE} € et ${TRACK_MAX_PRICE} €.`);
    valid = false;
  }

  // Une track est valide si elle a soit sa propre cover, soit la cover
  // du pack/album. L'erreur n'apparaît ici que si aucune des deux n'existe.
  if (!getEffectiveTrackCover(track)) {
    showTrackError(card, "cover", "Ajoute la cover de cette track.");
    valid = false;
  }

  if (!track.audioFile) {
    showTrackError(card, "audio", "Ajoute le fichier audio de cette track.");
    valid = false;
  } else {
    const audioError = validateAudioFile(track.audioFile);
    if (audioError) {
      showTrackError(card, "audio", audioError);
      valid = false;
    }
  }

  if (!valid && focus) {
    card?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  return valid;
}

function validateResources(focus = false) {
  let valid = true;

  if (!packData.resources.length) {
    showFieldError("resources", "Ajoute au moins une ressource.");
    valid = false;
  }

  for (let index = 0; index < packData.resources.length; index += 1) {
    const resource = packData.resources[index];
    const card = document.querySelector(`[data-resource-index="${index}"]`);
    const setError = (key, message) => {
      const root = card?.querySelector(`[data-resource-error="${key}"]`);
      if (root) root.textContent = message;
      valid = false;
    };

    if (!String(resource.title || "").trim()) setError("title", "Le titre est obligatoire.");
    if (!resource.isFree && !isPaidPrice(resource.price)) setError("price", `Le prix doit être compris entre ${TRACK_MIN_PRICE} € et ${TRACK_MAX_PRICE} €.`);
    if (!getEffectiveResourceCover(resource)) setError("cover", "Ajoute une cover.");
    const fileError = validateResourceFile(resource.file);
    if (fileError) setError("file", fileError);
  }

  if (isDawContent() && !String(packData.identity.dawName || "").trim()) {
    showFieldError("resource-daw", "Choisis le logiciel DAW correspondant.");
    valid = false;
  }

  if (!valid && focus) scrollToFirstError();
  return valid;
}

function validateGlobalPrice() {
  if (isAudioContent()) syncGlobalPriceFromTracks();
  else syncGlobalPriceFromResources();

  if (!packData.globalIsFree && !isValidGlobalPrice(packData.globalPrice)) {
    showFieldError("global-price", `Le prix global calculé doit rester entre ${PACK_MIN_PRICE} € et ${PACK_MAX_PRICE.toLocaleString("fr-FR")} €.`);
    scrollToFirstError();
    return false;
  }

  return true;
}

function validateEverything() {
  if (
    !packData.identity.title.trim() ||
    !packData.identity.categorie ||
    (isAudioContent() && !Object.hasOwn(creatorPackUsages, packData.identity.creatorUsage)) ||
    (createPackV2StoreEnabled && isAudioContent() && !["creators", "artists", "both"].includes(packData.identity.primaryAudience)) ||
    !packData.identity.coverFile
  ) {
    return {
      valid: false,
      step: 0,
      show: validateIdentity
    };
  }

  if (isAudioContent()) {
    const invalidTrackIndex = packData.tracks.findIndex((track) =>
      !track.title.trim() ||
      (!track.isFree && !isPaidPrice(track.price)) ||
      !getEffectiveTrackCover(track) ||
      !track.audioFile
    );

    if (invalidTrackIndex !== -1 || !packData.tracks.length) {
      return {
        valid: false,
        step: 1,
        show: () => validateTrack(Math.max(invalidTrackIndex, 0), true)
      };
    }
  } else if (!validateResources(false)) {
    return {
      valid: false,
      step: 1,
      show: () => validateResources(true)
    };
  }

  if (!packData.globalIsFree && !isValidGlobalPrice(packData.globalPrice)) {
    return {
      valid: false,
      step: 2,
      show: validateGlobalPrice
    };
  }

  if (!String(packData.license?.name || "").trim()) {
    return {
      valid: false,
      step: 4,
      show: () => showFieldError("license", "Donne un nom à la licence avant l’envoi.")
    };
  }

  if (createPackLocalV1Review) {
    const issues = window.SonaraLocalLicenseValidation.issues(packData.license);
    if (issues.length) return { valid:false, step:4, show:()=>window.SonaraLocalLicenseValidation.show(document.querySelector(".create-license-editor"),issues,true) };
  }
  const rightsError = message => ({ valid:false, step:5, show:()=>showFieldError("rights",message) });
  if (packData.rightsDeclarationAccepted !== true) return rightsError("Confirme la déclaration de droits avant l’envoi.");
  if (packData.tracks.some(track=>normalizeDraftTrackRightsInfo(track.rightsInfo).status==="third_party") && !packData.rightsEvidenceFiles.length) return rightsError("Ajoute le justificatif des droits tiers.");
  if (isAudioContent()) {
    if (packData.creatorAttestation !== true) return rightsError("Confirme que le pack est conçu pour la création de contenu et sans tag vocal.");
    if (packData.contentIdAttestation !== true) return rightsError("Confirme la déclaration Content ID avant l’envoi.");
    if (!["studio","distributor"].includes(packData.contentIdProofMethod)) return rightsError("Choisis la situation de distribution.");
    if (packData.contentIdProofMethod === "distributor" && !packData.contentIdEvidenceFiles.length) return rightsError("Ajoute le justificatif Content ID des tracks déjà distribuées.");
    if (packData.contentIdProofMethod === "studio" && packData.tracks.some(track=>normalizeDraftTrackRightsInfo(track.rightsInfo).management==="distributor")) return rightsError("Une track est déclarée sous gestion d’un distributeur. Choisis la situation correspondante.");
    const invalidRights=packData.tracks.findIndex(track=>{
      const rights=normalizeDraftTrackRightsInfo(track.rightsInfo);
      return rights.management==="content_id" || (rights.status==="third_party" && (!rights.kinds.length || rights.permissionsConfirmed!==true));
    });
    if(invalidRights!==-1) return rightsError(`Vérifie les droits de la track ${invalidRights+1} : aucune inscription Content ID ni autorisation de tiers manquante.`);
  }
  if (packData.creationProcess?.humanCreationConfirmed !== true) return rightsError("Confirme la déclaration de création humaine.");
  // La preuve de création humaine peut être demandée par la modération en cas de doute.
  if (privateEvidenceEntries().length > 8) return rightsError("Maximum 8 justificatifs privés au total.");
  return { valid: true };
}

function validateImageFile(file) {
  if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
    return "Format refusé. Utilise JPG, PNG ou WEBP.";
  }

  if (file.size > MAX_IMAGE_SIZE) {
    return "Cette image dépasse 8 Mo.";
  }

  return "";
}

// La pochette envoyée (pas seulement son aperçu) est mise au format carré.
async function prepareCoverImage(file) {
  const fileError = validateImageFile(file);
  if (fileError) throw new Error(fileError);

  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Cette image ne peut pas être lue."));
      img.src = url;
    });
    const width = image.naturalWidth;
    const height = image.naturalHeight;
    if (width < 600 || height < 600) {
      throw new Error("Choisis une image d’au moins 600 × 600 px.");
    }
    if (width < height) {
      throw new Error("Format portrait ou mobile refusé. Choisis une image carrée ou paysage.");
    }
    if (width === height) return file;

    // Recadrage centré, sans étirer ni déformer l'illustration.
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Impossible d’adapter cette pochette.");
    let size = Math.min(height, 2048);
    while (true) {
      canvas.width = canvas.height = size;
      context.drawImage(image, (width - height) / 2, 0, height, height, 0, 0, size, size);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, file.type, 0.94));
      if (!blob) throw new Error("Impossible d’adapter cette pochette.");
      if (blob.size > 0 && blob.size <= MAX_IMAGE_SIZE) {
        const extension = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" }[blob.type];
        if (!extension) throw new Error("Format de pochette non pris en charge.");
        const name = file.name.replace(/\.[^.]+$/, "") + "." + extension;
        return new File([blob], name, { type: blob.type, lastModified: file.lastModified });
      }
      if (size === 600) throw new Error("Cette pochette adaptée dépasse 8 Mo.");
      size = Math.max(600, Math.floor(size * 0.8));
    }
  } finally {
    URL.revokeObjectURL(url);
  }
}

function validateAudioFile(file) {
  if (!AUDIO_UPLOAD_POLICY || !MAX_AUDIO_SIZE) {
    return createPackTranslate("Configuration d’upload audio indisponible.");
  }

  if (!AUDIO_UPLOAD_POLICY.isAllowedMp3Metadata(file)) {
    return createPackTranslate("Sonara Pack accepte actuellement uniquement les fichiers MP3.");
  }

  if (file.size > MAX_AUDIO_SIZE) {
    return createPackTranslate(`Ce fichier MP3 dépasse ${MAX_AUDIO_SIZE_MB} Mo.`);
  }

  return "";
}

function isValidPrice(value) {
  if (value === "" || value === null || value === undefined) return false;
  const number = normalizePrice(value);
  return Number.isFinite(number) && number >= 0;
}

function isPaidPrice(value) {
  const number = normalizePrice(value);
  return Number.isFinite(number) && number >= TRACK_MIN_PRICE && number <= TRACK_MAX_PRICE;
}

function isValidGlobalPrice(value) {
  const number = normalizePrice(value);
  return Number.isFinite(number) && number >= PACK_MIN_PRICE && number <= PACK_MAX_PRICE;
}

function normalizePrice(value) {
  return Number(String(value).replace(",", "."));
}

function normalizePriceInput(value) {
  return String(value).replace(",", ".");
}

function formatPriceForSubmission(value) {
  return `${normalizePrice(value).toFixed(2)}€`;
}

function calculateTracksTotal() {
  return packData.tracks.reduce((total, track) => {
    if (track.isFree) return total;
    const value = normalizePrice(track.price);
    return total + (Number.isFinite(value) ? value : 0);
  }, 0);
}

function calculateResourcesTotal() {
  return packData.resources.reduce((total, resource) => {
    if (resource.isFree) return total;
    const value = normalizePrice(resource.price);
    return total + (Number.isFinite(value) ? value : 0);
  }, 0);
}

function syncGlobalPriceFromResources() {
  const total = calculateResourcesTotal();
  if (total === 0) {
    packData.globalIsFree = true;
    packData.globalPriceCustomized = false;
    packData.globalPrice = "0.00";
    return;
  }
  packData.globalIsFree = false;
  if (!packData.globalPriceCustomized) packData.globalPrice = total.toFixed(2);
}

function syncGlobalPriceFromTracks() {
  const total = calculateTracksTotal();

  if (total === 0) {
    packData.globalIsFree = true;
    packData.globalPriceCustomized = false;
    packData.globalPrice = "0.00";
    return;
  }

  packData.globalIsFree = false;

  if (!packData.globalPriceCustomized) {
    packData.globalPrice = total.toFixed(2);
  }
}

function bindAudioPreview(card) {
  const preview = card.querySelector("[data-audio-preview]");
  if (!preview) return;

  const audio = preview.querySelector(".sonara-preview-audio");
  const playButton = preview.querySelector(".sonara-preview-play");
  const progressButton = preview.querySelector(".sonara-preview-progress");
  const progressFill = preview.querySelector(".sonara-preview-progress-fill");
  const currentLabel = preview.querySelector(".sonara-preview-current");
  const durationLabel = preview.querySelector(".sonara-preview-duration");

  const updateProgress = () => {
    const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
    const ratio = duration > 0 ? audio.currentTime / duration : 0;
    progressFill.style.width = `${Math.min(Math.max(ratio, 0), 1) * 100}%`;
    currentLabel.textContent = formatDuration(Math.floor(audio.currentTime || 0));
    if (duration > 0) durationLabel.textContent = formatDuration(Math.floor(duration));
  };

  playButton.addEventListener("click", async () => {
    if (audio.paused) {
      document.querySelectorAll(".sonara-preview-audio").forEach((otherAudio) => {
        if (otherAudio !== audio) otherAudio.pause();
      });
      try {
        await audio.play();
      } catch (error) {
        console.error("Lecture audio impossible :", error);
      }
    } else {
      audio.pause();
    }
  });

  audio.addEventListener("play", () => {
    playButton.classList.remove("is-play");
    playButton.classList.add("is-pause");
    playButton.setAttribute("aria-label", "Mettre en pause");
  });

  audio.addEventListener("pause", () => {
    playButton.classList.remove("is-pause");
    playButton.classList.add("is-play");
    playButton.setAttribute("aria-label", "Lire la track");
  });

  audio.addEventListener("timeupdate", updateProgress);
  audio.addEventListener("loadedmetadata", updateProgress);
  audio.addEventListener("ended", () => {
    audio.currentTime = 0;
    updateProgress();
  });

  progressButton.addEventListener("click", (event) => {
    if (!Number.isFinite(audio.duration) || audio.duration <= 0) return;
    const rect = progressButton.getBoundingClientRect();
    const ratio = (event.clientX - rect.left) / rect.width;
    audio.currentTime = Math.min(Math.max(ratio, 0), 1) * audio.duration;
  });
}

function showFieldError(key, message) {
  const element = document.querySelector(`[data-error="${key}"]`);
  if (!element) return;
  element.textContent = message;
  element.closest(".field, .upload-section, .step-panel")?.classList.add("has-error");
}

function clearFieldError(key) {
  const element = document.querySelector(`[data-error="${key}"]`);
  if (!element) return;
  element.textContent = "";
  element.closest(".field, .upload-section, .step-panel")?.classList.remove("has-error");
}

function showTrackError(card, key, message) {
  const element = card?.querySelector(`[data-track-error="${key}"]`);
  if (!element) return;
  element.textContent = message;
  element.closest(".field, .upload-section")?.classList.add("has-error");
}

function clearTrackError(card, key) {
  const element = card?.querySelector(`[data-track-error="${key}"]`);
  if (!element) return;
  element.textContent = "";
  element.closest(".field, .upload-section")?.classList.remove("has-error");
}

function scrollToFirstError() {
  document.querySelector(".field-error:not(:empty)")?.scrollIntoView({
    behavior: "smooth",
    block: "center"
  });
}

async function persistCurrentScreen() {
  if (currentStep === 0) {
    packData.identity.title = document.querySelector(".pack-title")?.value ?? packData.identity.title;
    packData.identity.categorie = document.querySelector(".pack-category")?.value ?? packData.identity.categorie;
    packData.identity.creatorUsage = document.querySelector(".pack-usage")?.value ?? packData.identity.creatorUsage;
  }

  if (currentStep === 2 && isAudioContent()) {
    syncGlobalPriceFromTracks();
  }

  if (currentStep === 4) {
    const licenseForm = document.querySelector(".create-license-editor");
    if (licenseForm) {
      packData.license = readCreatePackLicenseForm(licenseForm);
      syncCreateDurationForm(licenseForm);
    }
  }
  if (currentStep === 5) syncRightsStep(document.querySelector(".create-rights-editor"));
}

async function saveDraftNow() {
  clearTimeout(saveTimer);
  packData.updatedAt = new Date().toISOString();

  try {
    await writeDraft(draftKey, structuredClone(packData));
    updateDraftState("Brouillon sauvegardé", "saved");
    return true;
  } catch (error) {
    console.error("Sauvegarde du brouillon impossible :", error);
    updateDraftState("Sauvegarde impossible", "error");
    return false;
  }
}

function stopPendingDraftSave() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
}

async function deleteDraftSafely(key) {
  try {
    await deleteDraft(key);
    return true;
  } catch (error) {
    console.error("Suppression du brouillon impossible :", error);
    return false;
  }
}

async function finalizePublishedPack(storedPack = {}) {
  isSubmitting = true;
  stopPendingDraftSave();

  // Un pack confirmé "pending" ne doit plus rester dans Create Pack.
  // On attend réellement la suppression IndexedDB avant la redirection.
  let draftDeleted = await deleteDraftSafely(draftKey);

  if (!draftDeleted) {
    draftDeleted = await deleteDraftSafely(draftKey);
  }

  // Sécurité de reprise : même si IndexedDB refuse exceptionnellement la suppression,
  // le prochain accès à Create Pack supprimera ce brouillon avant tout affichage.
  sessionStorage.setItem(FORCE_NEW_PACK_KEY, "true");
  localStorage.setItem("creatorToast", createPackTranslate("Pack envoyé à la modération"));

  const dashboardUrl = new URL(
    "/app/pages/creator/dashboard.html",
    window.location.origin
  );
  dashboardUrl.searchParams.set(
    "packSent",
    String(storedPack.id || "confirmed")
  );

  const overlay = document.createElement("div");
  overlay.className = "pack-sent-overlay";
  overlay.innerHTML = `
    <div class="pack-sent-dialog" role="status" aria-live="assertive">
      <strong>${escapeHtml(createPackTranslate("Pack envoyé à la modération"))}</strong>
      <span>${escapeHtml(createPackTranslate("Retour au dashboard…"))}</span>
      <button type="button" class="submit-btn pack-sent-dashboard">
        ${escapeHtml(createPackTranslate("Ouvrir le dashboard Creator"))}
      </button>
    </div>
  `;

  document.body.appendChild(overlay);

  const navigateToDashboard = () => {
    window.location.replace(dashboardUrl.href);
  };

  overlay
    .querySelector(".pack-sent-dashboard")
    .addEventListener("click", navigateToDashboard);

  window.setTimeout(navigateToDashboard, 600);
}

async function leaveCreatePackAndSaveDraft() {
  stopPendingDraftSave();
  await persistCurrentScreen();

  const saved = await saveDraftNow();

  if (!saved) {
    updateDraftState("Retour impossible : brouillon non sauvegardé", "error");
    return;
  }

  const dashboardUrl = new URL("/app/pages/creator/dashboard.html", window.location.href).href;
  window.location.replace(dashboardUrl);
}

function updateDraftState(text, state) {
  const status = document.querySelector(".draft-state");
  const label = document.querySelector(".draft-state-text");

  if (!status || !label) return;

  status.dataset.state = state;
  label.textContent = text;
}

function openDraftDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DRAFT_DATABASE, 1);

    request.onupgradeneeded = () => {
      const database = request.result;

      if (!database.objectStoreNames.contains(DRAFT_STORE)) {
        database.createObjectStore(DRAFT_STORE);
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function writeDraft(key, value) {
  const database = await openDraftDatabase();

  return new Promise((resolve, reject) => {
    const transaction = database.transaction(DRAFT_STORE, "readwrite");
    transaction.objectStore(DRAFT_STORE).put(value, key);
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error);
  });
}

async function readDraft(key) {
  const database = await openDraftDatabase();

  return new Promise((resolve, reject) => {
    const transaction = database.transaction(DRAFT_STORE, "readonly");
    const request = transaction.objectStore(DRAFT_STORE).get(key);
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error);
  });
}

async function deleteDraft(key) {
  const database = await openDraftDatabase();

  return new Promise((resolve, reject) => {
    const transaction = database.transaction(DRAFT_STORE, "readwrite");
    transaction.objectStore(DRAFT_STORE).delete(key);
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error);
  });
}

function createObjectUrl(file) {
  const url = URL.createObjectURL(file);
  objectUrls.add(url);
  return url;
}

function releaseObjectUrls() {
  objectUrls.forEach((url) => URL.revokeObjectURL(url));
  objectUrls.clear();
}

function readAudioDuration(file) {
  return new Promise((resolve) => {
    const audio = document.createElement("audio");
    const url = URL.createObjectURL(file);

    audio.preload = "metadata";
    audio.src = url;

    audio.onloadedmetadata = () => {
      const duration = Number.isFinite(audio.duration)
        ? Math.round(audio.duration)
        : 0;
      URL.revokeObjectURL(url);
      resolve(duration);
    };

    audio.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(0);
    };
  });
}

function formatFileSize(size) {
  if (size < 1024 * 1024) {
    return `${Math.max(1, Math.round(size / 1024))} Ko`;
  }

  return `${(size / (1024 * 1024)).toFixed(1)} Mo`;
}

function formatDuration(seconds) {
  const minutes = Math.floor(seconds / 60);
  const remaining = String(seconds % 60).padStart(2, "0");
  return `${minutes}:${remaining}`;
}

function categoryLabel(value) {
  return distributionCategories.find(([key]) => key === value)?.[1] || value;
}

function getDistributionCategories(selectedCategory) {
  /*
    Une seule catégorie éditoriale est choisie par l'artiste.
    Les regroupements supplémentaires sont calculés dynamiquement
    par le moteur de Home : aucun mapping fixe n'est écrit ici.
  */
  return [selectedCategory].filter(Boolean);
}

function escapeHtml(value = "") {
  const div = document.createElement("div");
  div.textContent = String(value);
  return div.innerHTML;
}
