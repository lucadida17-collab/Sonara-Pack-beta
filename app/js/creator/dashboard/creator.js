const creatorPage = document.querySelector(".creator-page");
const creatorParams = new URLSearchParams(window.location.search);
const creatorShopMode = ["shop", "purchases"].includes(creatorParams.get("mode"));
const initialCreatorPreV1 = window.SonaraCommercial?.getState?.().mode === "PRE_V1"
  && window.SonaraCommercial?.getState?.().confirmedByApi === true;
const initialCreatorV1Features = window.SonaraCommercial?.getState?.().paymentsActive === true;

creatorPage.innerHTML = `
  <section class="creator-header">
    <p class="creator-label">SONARA ARTIST DASHBOARD</p>
    <h1>Dashboard Artistique</h1>
  </section>

  <section class="creator-stats">
    <div class="stat-card creator-pack-count-card">
      <span>Packs créés</span>
      <strong id="creator-pack-count">0</strong>
    </div>

    <div class="stat-card creator-revenue-card">
      <span>Revenus</span>
      <strong id="creator-revenue">0,00 €</strong>
    </div>
  </section>

  <section class="creator-actions">
    <button class="creator-action crée-un-pack ${initialCreatorPreV1 ? "" : "is-locked"}" type="button" aria-disabled="${initialCreatorPreV1 ? "false" : "true"}">
      <span class="creator-action-icon">
        <i data-lucide="square-plus" class="svg-create-pack"></i>
      </span>

      <span class="creator-action-copy">
        <strong>Créer un pack</strong>
        <small>Ajouter sons, cover, prix et droits</small>
      </span>


      ${initialCreatorPreV1 ? "" : `
      <span class="create-pack-lock-overlay" aria-live="polite">
        <span class="create-pack-lock-icon">
          <i data-lucide="ban"></i>
        </span>
        <strong>Avant de commencer à vendre un pack, vous devez d’abord ajouter un compte bancaire.</strong>
      </span>`}
    </button>

    <button class="creator-action mes-pack" type="button">
      <span class="creator-action-icon">
        <i data-lucide="library" class="svg-create-pack"></i>
      </span>

      <span class="creator-action-copy">
        <strong>Mes packs</strong>
        <small>Gérer vos packs créés et publiés</small>
      </span>

    </button>

      <a class="creator-action" style="text-decoration:none" href="/app/pages/user/profile/settings/appeals.html">
      <span class="creator-action-icon"><i data-lucide="message-square" class="svg-create-pack" aria-hidden="true"></i></span>
      <span class="creator-action-copy"><strong>Mes contestations</strong><small>Suivre vos demandes de réexamen</small></span>
    </a>
  </section>

  <section class="creator-missions" aria-labelledby="creator-missions-title">
    <div class="creator-missions-heading">
      <h2 id="creator-missions-title">Missions</h2>
      <div class="creator-missions-summary" id="creator-missions-summary" hidden>
        <span>Missions accomplies</span>
        <strong id="creator-missions-completed-count">0</strong>
      </div>
    </div>

    <div class="creator-missions-list" id="creator-missions-list">
      <div class="creator-mission-loading">Chargement…</div>
    </div>
  </section>
`;

if (window.lucide) {
  lucide.createIcons();
}

function setActiveCreatorNavigation(navigationName) {
  document.querySelectorAll("[data-creator-nav]").forEach((button) => {
    button.classList.toggle(
      "active",
      button.dataset.creatorNav === navigationName
    );
  });
}

function setupCreatorShellNavigation() {
  document.querySelectorAll('[data-creator-nav="home"]').forEach((button) => {
    button.addEventListener("click", () => {
      setActiveCreatorNavigation("home");
      window.location.href = "/home.html";
    });
  });

  document.querySelectorAll('[data-creator-nav="create"]').forEach((button) => {
    button.addEventListener("click", () => {
      setActiveCreatorNavigation("create");
      window.location.href = "/app/pages/creator/dashboard.html";
    });
  });

  document.querySelectorAll('[data-creator-nav="library"]').forEach((button) => {
    button.addEventListener("click", () => {
      setActiveCreatorNavigation("library");
      window.location.href = "/app/pages/catalog/library.html";
    });
  });

  setActiveCreatorNavigation("create");
}

function openCreatorManagement() {
  window.location.href = "/app/pages/creator/dashboard.html?mode=management";
}

function mountCreatorHeaderManagementButton() {
  const headerRoot = document.querySelector(".header");
  if (!headerRoot) return;

  const mount = () => {
    const actions = headerRoot.querySelector(".dynamic-header-actions");
    if (!actions || actions.querySelector(".creator-header-settings")) {
      return Boolean(actions);
    }

    const button = document.createElement("button");
    button.className = "creator-header-settings";
    button.type = "button";
    button.setAttribute("aria-label", "Dashboard management");
    button.setAttribute("title", "Dashboard management");
    button.innerHTML = '<i data-lucide="settings" aria-hidden="true"></i>';
    button.addEventListener("click", openCreatorManagement);
    actions.appendChild(button);

    if (window.lucide) {
      lucide.createIcons();
    }

    return true;
  };

  if (mount()) return;

  const observer = new MutationObserver(() => {
    if (mount()) observer.disconnect();
  });

  observer.observe(headerRoot, {
    childList: true,
    subtree: true
  });
}

setupCreatorShellNavigation();
mountCreatorHeaderManagementButton();

const profile = JSON.parse(localStorage.getItem("sonaraProfile"));

function getCurrentCreatorProfile() {
  try {
    return JSON.parse(localStorage.getItem("sonaraProfile") || "null") || profile || {};
  } catch {
    return profile || {};
  }
}

if (!profile) {
  window.location.href = "/app/pages/auth/inscription.html";
}

if (profile.role === "user") {
  window.location.href = "/home.html";
}

if (profile.status === "pending") {
  window.location.href = "/app/pages/auth/pending.html";
}

if (profile.status === "rejected") {
  if (profile.role === "both") {
    window.location.href = "/home.html";
  } else {
    window.location.href = "/app/pages/auth/inscription.html";
  }
}

const createPackBtn = document.querySelector(".crée-un-pack");
const creatorAccountKey = profile.accountId || profile.id || "unknown";
const creatorStripeAnimationKey = `sonaraCreatorStripeAnimationV5355:${creatorAccountKey}`;
let creatorCanCreatePack = false;
let creatorUnlockNoticeShown = false;
let creatorStripeVerificationPromise = null;

function isCreatorPreV1() {
  return window.SonaraCommercial?.getState?.().mode === "PRE_V1";
}

function canOpenCreatePackWithoutStripe() {
  return isCreatorPreV1()
    && window.SonaraCommercial?.getState?.().confirmedByApi === true;
}

function enableCreatePackForPreV1() {
  creatorCanCreatePack = true;
  createPackBtn.classList.remove("is-locked", "is-unlocking");
  createPackBtn.setAttribute("aria-disabled", "false");
  createPackBtn.querySelector(".create-pack-lock-overlay")?.remove();
}

function isStripeVerifiedState(value) {
  return String(value || "")
    .trim()
    .toLowerCase() === "verified";
}

function hasVerifiedStripeAccess(data = {}) {
  return (
    data.canCreatePack === true ||
    data.stripeVerified === true ||
    isStripeVerifiedState(data.stripeStatus) ||
    (data.chargesEnabled === true && data.payoutsEnabled === true)
  );
}

async function refreshCreatorProfileFromServer() {
  const currentProfile = getCurrentCreatorProfile();
  const identifiers = [
    currentProfile.accountId,
    profile.accountId,
    currentProfile.id,
    profile.id,
    currentProfile.userId,
    profile.userId
  ].filter(Boolean);

  if (!identifiers.length) return currentProfile;

  const apiUrl = await waitForApiUrl();

  for (const identifier of [...new Set(identifiers.map(String))]) {
    try {
      const response = await fetch(
        `${apiUrl}/api/profile/${encodeURIComponent(identifier)}`
      );
      const data = await readCreatorJson(response);

      if (!response.ok) continue;

      const mergedProfile = {
        ...currentProfile,
        ...data
      };

      localStorage.setItem(
        "sonaraProfile",
        JSON.stringify(mergedProfile)
      );

      return mergedProfile;
    } catch {
      // On essaie l'identifiant suivant sans casser le dashboard.
    }
  }

  return currentProfile;
}

function persistPermanentStripeUnlock(data = {}) {
  const currentProfile = JSON.parse(
    localStorage.getItem("sonaraProfile") || "{}"
  );

  const updatedProfile = {
    ...currentProfile,
    ...data,
    canCreatePack: true,
    stripeVerified: true,
    stripeStatus: "verified"
  };

  localStorage.setItem(
    "sonaraProfile",
    JSON.stringify(updatedProfile)
  );
}

function readCreatorJson(response) {
  return response.text().then((text) => {
    if (!text.trim()) return {};

    try {
      return JSON.parse(text);
    } catch {
      throw new Error(`Réponse serveur invalide (${response.status}).`);
    }
  });
}

function waitForApiUrl(timeout = 5000) {
  return new Promise((resolve, reject) => {
    const startedAt = Date.now();

    const check = () => {
      if (typeof API_URL !== "undefined" && API_URL) {
        resolve(API_URL);
        return;
      }

      if (Date.now() - startedAt >= timeout) {
        reject(new Error("Configuration API indisponible."));
        return;
      }

      window.setTimeout(check, 40);
    };

    check();
  });
}

function showCreatorUnlockPopup() {
  if (creatorUnlockNoticeShown || localStorage.getItem(creatorStripeAnimationKey) === "true") return;

  creatorUnlockNoticeShown = true;
  localStorage.setItem(creatorStripeAnimationKey, "true");

  const popup = document.createElement("section");
  popup.className = "creator-unlock-popup";
  popup.innerHTML = `
    <div class="creator-unlock-popup-card">
      <button type="button" class="creator-unlock-close" aria-label="Fermer">
        <i data-lucide="x"></i>
      </button>
      <i data-lucide="badge-check" class="creator-unlock-main-icon"></i>
      <p class="creator-unlock-label">SONARA ARTIST DASHBOARD</p>
      <h2>Créer un pack est maintenant disponible</h2>
      <p>Votre compte bancaire Stripe est vérifié. Vous pouvez désormais publier et vendre vos packs.</p>
      <div class="creator-unlock-tips">
        <strong>Conseils pour donner plus de force à votre pack :</strong>
        <span>Présentez-le sur vos réseaux avec un extrait clair et mémorable.</span>
        <span>Utilisez une cover lisible qui représente vraiment l’ambiance du pack.</span>

      </div>
      <button type="button" class="creator-unlock-start">Créer mon premier pack</button>
    </div>
  `;

  document.body.appendChild(popup);
  if (window.lucide) lucide.createIcons();

  requestAnimationFrame(() => popup.classList.add("show"));

  const closePopup = () => {
    popup.classList.remove("show");
    setTimeout(() => popup.remove(), 320);
  };

  popup.querySelector(".creator-unlock-close")?.addEventListener("click", closePopup);
  popup.addEventListener("click", (event) => {
    if (event.target === popup) closePopup();
  });
  popup.querySelector(".creator-unlock-start")?.addEventListener("click", () => {
    window.location.href = "/app/pages/creator/packs/create-pack.html";
  });
}

function removeCreatePackLockPermanently({ animate = false } = {}) {
  creatorCanCreatePack = true;
  persistPermanentStripeUnlock();

  createPackBtn.classList.remove("is-locked");
  createPackBtn.setAttribute("aria-disabled", "false");

  const lockOverlay = createPackBtn.querySelector(".create-pack-lock-overlay");

  if (!animate) {
    lockOverlay?.remove();
    return;
  }

  createPackBtn.classList.remove("is-unlocking");
  void createPackBtn.offsetWidth;
  createPackBtn.classList.add("is-unlocking");

  window.setTimeout(() => {
    createPackBtn.classList.remove("is-unlocking");
    lockOverlay?.remove();
    showCreatorUnlockPopup();
  }, 1150);
}

function keepCreatePackLocked() {
  creatorCanCreatePack = false;
  createPackBtn.classList.add("is-locked");
  createPackBtn.setAttribute("aria-disabled", "true");
}

async function verifyCreatorStripeAccess() {
  await window.SonaraCommercial?.ready?.();

  if (canOpenCreatePackWithoutStripe()) {
    enableCreatePackForPreV1();
    return true;
  }

  if (creatorStripeVerificationPromise) {
    return creatorStripeVerificationPromise;
  }

  creatorStripeVerificationPromise = (async () => {
    let latestProfile = getCurrentCreatorProfile();

    try {
      latestProfile = await refreshCreatorProfileFromServer();
    } catch (error) {
      console.warn("Actualisation du profil Creator impossible :", error);
    }

    const identifiers = [
      latestProfile.accountId,
      profile.accountId,
      latestProfile.id,
      profile.id,
      latestProfile.userId,
      profile.userId
    ].filter(Boolean);

    if (!identifiers.length) {
      keepCreatePackLocked();
      return false;
    }

    try {
      const apiUrl = await waitForApiUrl();

      for (const artistId of [...new Set(identifiers.map(String))]) {
        const response = await fetch(`${apiUrl}/api/stripe/account-status`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ artistId })
        });
        const data = await readCreatorJson(response);

        if (!response.ok) continue;

        if (hasVerifiedStripeAccess(data)) {
          persistPermanentStripeUnlock({
            ...latestProfile,
            stripeAccountId:
              data.stripeAccountId || latestProfile.stripeAccountId || null,
            chargesEnabled: data.chargesEnabled === true,
            payoutsEnabled: data.payoutsEnabled === true,
            stripeStatus: "verified"
          });

          const animationAlreadyPlayed =
            localStorage.getItem(creatorStripeAnimationKey) === "true";

          removeCreatePackLockPermanently({
            animate: !animationAlreadyPlayed
          });

          return true;
        }
      }
    } catch (error) {
      console.warn("Vérification Stripe Creator impossible :", error);
    }

    // En V1, une erreur réseau ne doit jamais transformer un ancien cache local
    // en autorisation Stripe. Le serveur reste la source de vérité.
    keepCreatePackLocked();
    return false;
  })();

  try {
    return await creatorStripeVerificationPromise;
  } finally {
    creatorStripeVerificationPromise = null;
  }
}

createPackBtn.addEventListener("click", async () => {
  await window.SonaraCommercial?.ready?.();

  if (canOpenCreatePackWithoutStripe()) {
    enableCreatePackForPreV1();
    window.location.href = "/app/pages/creator/packs/create-pack.html";
    return;
  }

  // Pendant cette session, creatorCanCreatePack n'est activé qu'après
  // une vérification Stripe serveur réussie.
  if (creatorCanCreatePack) {
    window.location.href = "/app/pages/creator/packs/create-pack.html";
    return;
  }

  const verified = await verifyCreatorStripeAccess();

  if (verified) {
    window.location.href = "/app/pages/creator/packs/create-pack.html";
    return;
  }

  window.location.href = "/app/pages/creator/management/bank.html";
});

window.SonaraPreV1Notice?.show({
  audience: "artist",
  profile,
  delay: 750
});

verifyCreatorStripeAccess();








/* =========================
   DASHBOARD CREATOR — STATS ET REDIRECTION MES PACKS
========================= */

const creatorPackCountElement = document.querySelector("#creator-pack-count");
const creatorRevenueElement = document.querySelector("#creator-revenue");
const mesPacksButton = document.querySelector(".mes-pack");
let creatorPurchasesButton = null;

function mountCreatorBoutiqueButton() {
  if (creatorPurchasesButton?.isConnected) return creatorPurchasesButton;
  const actions = document.querySelector(".creator-actions");
  if (!actions || actions.querySelector(".creator-purchases")) {
    creatorPurchasesButton = actions?.querySelector(".creator-purchases") || null;
    return creatorPurchasesButton;
  }

  const button = document.createElement("button");
  button.className = "creator-action creator-purchases";
  button.type = "button";
  button.innerHTML = `
    <span class="creator-action-icon"><i data-lucide="shopping-bag"></i></span>
    <span class="creator-action-copy">
      <strong>Boutique</strong>
      <small>Découvrir MIDI, projets DAW et ressources pour créer</small>
    </span>`;
  actions.appendChild(button);
  creatorPurchasesButton = button;
  if (window.lucide) lucide.createIcons();
  requestAnimationFrame(() => window.SonaraI18n?.refresh?.());
  return button;
}

async function syncCreatorV2StoreVisibility() {
  const state = await window.SonaraCommercial?.ready?.()
    || window.SonaraCommercial?.getState?.()
    || { mode: "PRE_V1", paymentsActive: false };
  const v2State = await window.SonaraV2?.ready?.()
    || window.SonaraV2?.getState?.()
    || { enabled: false, storeEnabled: false };
  const enabled = v2State.enabled === true && v2State.storeEnabled === true &&
    state.mode === "COMMERCIAL" && state.paymentsActive === true;

  if (!enabled) {
    document.querySelector(".creator-purchases")?.remove();
    creatorPurchasesButton = null;
    return false;
  }

  const button = mountCreatorBoutiqueButton();
  if (button && !button.dataset.bound) {
    button.dataset.bound = "true";
    button.addEventListener("click", async () => {
      if (!(await syncCreatorV2StoreVisibility())) return;
      const url = new URL(window.location.href);
      url.searchParams.set("mode", "shop");
      window.location.href = url.href;
    });
  }
  return true;
}

syncCreatorV2StoreVisibility();

function getCreatorAccountId() {
  const current = getCurrentCreatorProfile();
  return current.accountId || profile.accountId || current.id || profile.id || null;
}

function formatCreatorMoney(value) {
  return new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: "EUR"
  }).format(Number(value || 0));
}


function escapeCreatorMissionText(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function creatorMissionStatusLabel(state) {
  if (state === "COMPLETED_WAITING_REWARD") return "Mission terminée";
  if (state === "REWARDED") return "Récompensée";
  return "En cours";
}

function creatorMissionCloseoutKey(accountId) {
  // Le marqueur concerne seulement la cinématique, pas les récompenses :
  // celles-ci sont enregistrées côté serveur, une seule fois par artiste.
  const environment = String(window.SonaraCommercial?.getState?.().environment || window.location.host || "unknown");
  return `sonara:pre-v1-missions-closeout:v1:${environment}:${accountId}`;
}

function creatorCloseoutSeen(key) {
  try { return localStorage.getItem(key) === "seen"; } catch (_) { return false; }
}

function markCreatorCloseoutSeen(key) {
  try { localStorage.setItem(key, "seen"); } catch (_) { /* private mode */ }
}

function animateCreatorMissionCloseout(missionsList, accountId) {
  const cards = [...missionsList.querySelectorAll(".creator-mission-card[data-closeout='true']")];
  if (!cards.length) return;

  const section = missionsList.closest(".creator-missions");
  const storageKey = creatorMissionCloseoutKey(accountId);
  if (creatorCloseoutSeen(storageKey)) {
    section?.setAttribute("hidden", "");
    return;
  }

  section?.removeAttribute("hidden");
  cards.forEach((card, index) => {
    const bar = card.querySelector(".creator-mission-progress > span");
    const amount = card.querySelector(".creator-mission-progress-row > span");
    const status = card.querySelector(".creator-mission-status");
    const initial = Math.max(0, Math.min(100, Number(card.dataset.initialProgress || 0)));
    if (bar) bar.style.width = `${initial}%`;
    if (amount) amount.textContent = `${initial}%`;
    card.classList.add("is-rewarding");

    // Une animation en cascade, comme la fin de deux quêtes dans un jeu.
    window.setTimeout(() => {
      card.classList.add("is-filling");
      if (bar) bar.style.width = "100%";
      if (amount) amount.textContent = "100%";
      window.setTimeout(() => {
        card.classList.add("is-reward-unlocked");
        if (status) status.textContent = "Récompense obtenue";
      }, 1500);
    }, 250 + index * 550);
  });

  window.setTimeout(() => {
    markCreatorCloseoutSeen(storageKey);
    const message = document.createElement("div");
    message.className = "creator-missions-celebration";
    message.setAttribute("role", "status");
    message.textContent = "✓ 2 missions terminées · Récompenses débloquées";
    section?.appendChild(message);
  }, 2800);

  window.setTimeout(() => {
    section?.classList.add("is-closeout-leaving");
  }, 4500);
  window.setTimeout(() => {
    section?.setAttribute("hidden", "");
  }, 5100);
}

function creatorMissionProgressLabel(mission = {}) {
  if (mission.closeout) return { value: "Mission clôturée", unit: "" };
  const current = Number(mission.currentValue || 0);
  const target = Number(mission.targetValue || 0);
  if (mission.unit === "active_months") {
    return { value: `${current} / ${target}`, unit: "mois actifs" };
  }
  if (mission.unit === "published_packs") {
    return { value: `${current} / ${target}`, unit: "packs publiés" };
  }
  if (mission.unit === "acquisitions") return { value: `${current} / ${target}`, unit: "acquisitions" };
  if (mission.unit === "unique_audience") return { value: `${current} / ${target}`, unit: "comptes" };
  if (mission.unit === "followers") return { value: `${current} / ${target}`, unit: "Abonnés" };
  return { value: `${current} / ${target}`, unit: "" };
}

const CREATOR_MISSION_DIFFICULTIES = Object.freeze({
  EASY: { rank: 1, roman: "I", label: "Facile" },
  MEDIUM: { rank: 2, roman: "II", label: "Intermédiaire" },
  HARD: { rank: 3, roman: "III", label: "Difficile" },
  EXCEPTIONAL: { rank: 4, roman: "IV", label: "Exceptionnel" }
});

function creatorMissionDifficulty(mission) {
  const tier = String(mission?.difficultyTier || "").toUpperCase();
  return Object.hasOwn(CREATOR_MISSION_DIFFICULTIES, tier)
    ? CREATOR_MISSION_DIFFICULTIES[tier] : null;
}

function renderCreatorMissionCard(mission = {}, dynamic = false) {
  const progress = Math.max(0, Math.min(100, Number(mission.progressPercent) || 0));
  const difficulty = dynamic ? creatorMissionDifficulty(mission) : null;
  const difficultyMarkup = difficulty ? `
    <div class="creator-mission-difficulty">
      <span class="creator-mission-rank" aria-hidden="true">${difficulty.roman}</span>
      <span>${escapeCreatorMissionText(difficulty.label)}</span>
    </div>` : "";
  const status = creatorMissionStatusLabel(mission.state);
  const completed = mission.state === "COMPLETED_WAITING_REWARD" || mission.state === "REWARDED";
  let rewardLabel = mission.reward?.label ? escapeCreatorMissionText(mission.reward.label) : "";
  if (mission.rewardState?.rewardType === "VISIBILITY_BOOST" && mission.rewardState?.active) {
    const until = mission.rewardState.expiresAt ? new Date(mission.rewardState.expiresAt).toLocaleDateString() : "";
    rewardLabel = `Boost de visibilité activé${until ? ` · actif jusqu’au ${escapeCreatorMissionText(until)}` : ""}`;
  }
  const progressLabel = creatorMissionProgressLabel(mission);

  return `
    <article class="creator-mission-card ${completed ? "is-completed" : ""}" data-difficulty="${difficulty?.rank || 0}" data-closeout="${mission.closeout === true}" data-initial-progress="${Math.max(0, Math.min(100, Number(mission.actualProgressPercent ?? progress) || 0))}">
      ${difficultyMarkup}
      <div class="creator-mission-topline">
        <div class="creator-mission-copy">
          <h3>${escapeCreatorMissionText(mission.title || "Mission")}</h3>
          <p>${escapeCreatorMissionText(mission.description || "")}</p>
        </div>
        <span class="creator-mission-status">${escapeCreatorMissionText(status)}</span>
      </div>

      <div class="creator-mission-progress-row">
        <strong>${escapeCreatorMissionText(progressLabel.value)}${progressLabel.unit ? ` <span>${escapeCreatorMissionText(progressLabel.unit)}</span>` : ""}</strong>
        <span>${progress}%</span>
      </div>

      <div class="creator-mission-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progress}">
        <span style="width:${progress}%"></span>
      </div>

      ${rewardLabel ? `<small class="creator-mission-reward">${rewardLabel}</small>` : ""}
    </article>
  `;
}

let creatorMissionsDynamic = false;
let creatorMissionsPending = false;
async function refreshCreatorMissions(attempt = 0) {
  if (creatorMissionsPending) return;
  const missionsList = document.querySelector("#creator-missions-list");
  if (!missionsList) return;

  const accountId = getCreatorAccountId();
  if (!accountId) {
    if (attempt < 8) {
      window.setTimeout(() => refreshCreatorMissions(attempt + 1), 250);
      return;
    }
    missionsList.innerHTML = `<div class="creator-mission-empty">Missions indisponibles.</div>`;
    return;
  }

  creatorMissionsPending = true;
  try {
    const apiUrl = await waitForApiUrl();
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 10000);
    let response;
    try {
      response = await fetch(
        `${apiUrl}/api/creator/missions/${encodeURIComponent(accountId)}`,
        { cache: "no-store", signal: controller.signal }
      );
    } finally {
      window.clearTimeout(timeoutId);
    }
    const data = await readCreatorJson(response);

    if (!response.ok) {
      throw new Error(data.message || "Missions indisponibles.");
    }

    creatorMissionsDynamic = data.dynamicEngineEnabled === true;
    const missions = Array.isArray(data.missions) ? [...data.missions] : [];
    if (creatorMissionsDynamic) {
      missions.sort((a, b) => (creatorMissionDifficulty(a)?.rank ?? 99) - (creatorMissionDifficulty(b)?.rank ?? 99));
    }
    const allClosedAndRewarded = missions.length === 2 && missions.every(
      (mission) => mission.closeout === true && mission.rewardGranted === true
    );
    missionsList.innerHTML = missions.length
      ? missions.map(mission => renderCreatorMissionCard(mission, creatorMissionsDynamic)).join("")
      : `<div class="creator-mission-empty">Aucune mission disponible.</div>`;
    const section = missionsList.closest(".creator-missions");
    section?.classList.toggle("is-dynamic-missions", creatorMissionsDynamic);
    const summary = section?.querySelector("#creator-missions-summary");
    const summaryCount = summary?.querySelector("#creator-missions-completed-count");
    const showSummary = creatorMissionsDynamic && Number.isSafeInteger(data.dynamic?.completedCount);
    if (summary) summary.hidden = !showSummary;
    if (summaryCount && showSummary) summaryCount.textContent = String(data.dynamic.completedCount);
    window.SonaraI18n?.refresh?.();
    if (allClosedAndRewarded) {
      animateCreatorMissionCloseout(missionsList, accountId);
    } else {
      section?.removeAttribute("hidden");
    }
    if (window.lucide) lucide.createIcons();
  } catch (error) {
    console.warn("Missions Creator indisponibles :", error);
    if (attempt < 1) {
      missionsList.innerHTML = `<div class="creator-mission-loading">Chargement…</div>`;
      window.setTimeout(() => refreshCreatorMissions(attempt + 1), 600);
      return;
    }
    missionsList.innerHTML = `<div class="creator-mission-empty">Missions indisponibles.</div>`;
  } finally {
    creatorMissionsPending = false;
  }
}

function getCreatorDashboardCover(packs, apiUrl) {
  function publicationTime(pack) {
    for (const date of [pack.publishedAt, pack.moderatedAt, pack.createdAt]) {
      const time = Date.parse(date);
      if (Number.isFinite(time)) return time;
    }
    return -Infinity;
  }

  let latest = null;
  for (const pack of Array.isArray(packs) ? packs : []) {
    if (String(pack?.status || "").toLowerCase() !== "approved" || pack.moderationHidden === true) continue;
    if (!latest || publicationTime(pack) > publicationTime(latest)) latest = pack;
  }

  const raw = typeof latest?.coverPack === "string" ? latest.coverPack.trim() : "";
  if (!raw) return "";
  try {
    const source = /^[a-z][a-z0-9+.-]*:|^\/\//i.test(raw)
      ? raw
      : `${apiUrl}/uploads/${raw.replace(/^\/+/, "").replace(/^uploads\//, "")}`;
    const url = new URL(source, apiUrl);
    return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url.href : "";
  } catch {
    return "";
  }
}

function showCreatorDashboardCover(packs, apiUrl) {
  if (creatorShopMode) return;
  const panel = creatorPage.closest(".scroll-zone");
  const source = getCreatorDashboardCover(packs, apiUrl);
  if (!panel || !source) return;

  const image = new Image();
  image.onload = () => {
    panel.style.setProperty("--creator-published-cover", `url(${JSON.stringify(source)})`);
    panel.classList.add("has-creator-published-cover");
  };
  image.src = source;
}

async function refreshCreatorDashboardStats() {
  const accountId = getCreatorAccountId();
  if (!accountId) return;

  try {
    const apiUrl = await waitForApiUrl();
    const response = await fetch(
      `${apiUrl}/api/creator/packs/${encodeURIComponent(accountId)}`, { cache: "no-store" }
    );
    const data = await readCreatorJson(response);

    if (!response.ok) {
      throw new Error(data.message || "Statistiques Creator indisponibles.");
    }

    showCreatorDashboardCover(data.packs, apiUrl);

    if (creatorPackCountElement) {
      creatorPackCountElement.textContent = String(data.stats?.packCount || 0);
    }

    if (creatorRevenueElement) {
      creatorRevenueElement.textContent = formatCreatorMoney(data.stats?.revenue || 0);
    }
  } catch (error) {
    console.warn("Statistiques Creator indisponibles :", error);
  }
}

mesPacksButton?.addEventListener("click", () => {
  window.location.href = "/app/pages/creator/packs/my-pack.html";
});

const requestedCreatorShopFilter = creatorParams.get("shopType");
let creatorShopFilter = ["midi", "daw", "audio"].includes(requestedCreatorShopFilter) ? requestedCreatorShopFilter : "midi";
let creatorShopOwnedOnly = creatorParams.get("library") === "1";

function creatorPurchaseContentType(pack = {}) {
  const type = String(pack.contentType || "audio").trim().toLowerCase();
  return ["audio", "midi", "daw"].includes(type) ? type : "audio";
}

function creatorPurchaseEligible(pack = {}) {
  const type = creatorPurchaseContentType(pack);
  const audience = String(pack.primaryAudience || "both").trim().toLowerCase();
  if (type === "midi" || type === "daw") return true;
  return type === "audio" && ["artists", "both"].includes(audience);
}

function creatorPurchaseMediaUrl(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  if (/^(https?:|data:|blob:)/i.test(raw)) return raw;
  if (raw.startsWith("/uploads/")) return `${API_URL}${raw}`;
  if (raw.startsWith("uploads/")) return `${API_URL}/${raw}`;
  return `${API_URL}/uploads/${raw.replace(/^\/+/, "")}`;
}

function creatorShopTypeLabel(type) {
  if (type === "midi") return "MIDI";
  if (type === "daw") return "Projet DAW";
  return "Audio pour artistes";
}

function creatorShopIntro(type) {
  if (type === "midi") return {
    eyebrow: "SONARA ARTIST",
    title: "MIDI",
    text: "Fichiers MIDI destinés à la création et à la production musicale.",
    icon: "piano"
  };
  if (type === "daw") return {
    eyebrow: "SONARA ARTIST",
    title: "Projets DAW",
    text: "Projets de production musicale à ouvrir dans un DAW compatible.",
    icon: "panels-top-left"
  };
  return {
    eyebrow: "SONARA ARTIST",
    title: "Audio pour artistes",
    text: "Morceaux, prods, instrumentales, samples et autres fichiers audio.",
    icon: "headphones"
  };
}

function creatorShopProductsFromPack(pack = {}) {
  const type = creatorPurchaseContentType(pack);
  const resources = Array.isArray(pack.resources) ? pack.resources : [];
  const tracks = Array.isArray(pack.tracks) ? pack.tracks : [];
  const itemCount = type === "audio" ? tracks.length : resources.length;
  const singular = type === "midi" ? "MIDI" : type === "daw" ? "projet" : "track";
  const plural = type === "midi" ? "MIDI" : type === "daw" ? "projets" : "tracks";

  return [{
    id: String(pack.id || ""),
    packId: String(pack.id || ""),
    resourceId: "",
    type,
    title: pack.title || "Pack Sonara",
    artist: pack.artistProfile?.name || pack.artist || "Artiste Sonara",
    cover: pack.coverPack,
    price: pack.price || pack.packPrice || pack.totalPrice || "Gratuit",
    meta: `${itemCount} ${itemCount > 1 ? plural : singular}`,
    pack
  }];
}

function creatorShopPackUrl(product = {}, { ownedView = false } = {}) {
  const packId = encodeURIComponent(product.packId || "");
  const ownedQuery = ownedView ? "&library=1" : "";
  if (product.type === "midi") return `/app/pages/creator/shop/midi.html?id=${packId}${ownedQuery}`;
  if (product.type === "daw") return `/app/pages/creator/shop/daw.html?id=${packId}${ownedQuery}`;
  return `/app/pages/catalog/pack.html?id=${packId}`;
}

function renderCreatorShopProduct(product, owned = false, ownedOnly = false) {
  const cover = creatorPurchaseMediaUrl(product.cover);
  const ownedLabel = window.SonaraI18n?.t?.("Déjà téléchargé") || "Déjà téléchargé";
  const ownedBadge = owned && !ownedOnly
    ? `<span class="artist-shop-product-owned" title="${escapeCreatorMissionText(ownedLabel)}" aria-label="${escapeCreatorMissionText(ownedLabel)}"><i data-lucide="circle-check"></i></span>`
    : "";
  return `
    <article class="artist-shop-product" tabindex="0" role="link" aria-label="${escapeCreatorMissionText(product.title || "Pack Sonara")}" data-shop-pack-id="${escapeCreatorMissionText(product.packId)}" data-shop-resource-id="${escapeCreatorMissionText(product.resourceId || "")}">
      <div class="artist-shop-product-media">
        ${cover ? `<img src="${escapeCreatorMissionText(cover)}" alt="">` : `<span><i data-lucide="${product.type === "midi" ? "piano" : product.type === "daw" ? "panels-top-left" : "headphones"}"></i></span>`}
        <span class="artist-shop-product-type">${escapeCreatorMissionText(creatorShopTypeLabel(product.type))}</span>
        ${ownedBadge}
      </div>
      <div class="artist-shop-product-copy">
        <small>${escapeCreatorMissionText(product.artist)}</small>
        <strong>${escapeCreatorMissionText(product.title)}</strong>
        <p>${escapeCreatorMissionText(product.meta || "")}</p>
        <div class="artist-shop-product-footer">
          <b>${escapeCreatorMissionText(ownedOnly ? (window.SonaraI18n?.t?.("Déjà téléchargé") || "Déjà téléchargé") : String(product.price || "Gratuit"))}</b>
        </div>
      </div>
    </article>`;
}

function setCreatorShopTheme(type) {
  document.body.classList.remove("creator-shop-theme-midi", "creator-shop-theme-daw", "creator-shop-theme-audio");
  document.body.classList.add(`creator-shop-theme-${type}`);
  document.title = `Sonara - ${window.SonaraI18n?.t?.("Boutique") || "Boutique"} · ${creatorShopTypeLabel(type)}`;
}

async function renderCreatorShop() {
  if (!(await syncCreatorV2StoreVisibility())) {
    window.location.replace("/app/pages/creator/dashboard.html");
    return;
  }

  document.body.classList.add("creator-shop-mode");
  const intro = creatorShopIntro(creatorShopFilter);
  setCreatorShopTheme(creatorShopFilter);
  creatorPage.innerHTML = `
    <section class="artist-shop-shell">
      <header class="artist-shop-header">
        <button class="artist-shop-back" type="button" aria-label="Retourner à l’Artist Dashboard">
          <i data-lucide="chevron-left"></i><span>Dashboard</span>
        </button>
        <div class="artist-shop-brand">
          <small>SONARA ARTIST</small>
          <strong>Boutique</strong>
        </div>
        <nav class="artist-shop-tabs" aria-label="Catégories Boutique">
          ${[["midi","MIDI","piano"],["daw","Projets DAW","panels-top-left"],["audio","Audio","headphones"]].map(([value,label,icon]) => `
            <button type="button" class="artist-shop-tab ${creatorShopFilter === value ? "is-active" : ""}" data-shop-filter="${value}">
              <i data-lucide="${icon}"></i><span>${label}</span>
            </button>`).join("")}
        </nav>
        <button class="artist-shop-owned ${creatorShopOwnedOnly ? "is-active" : ""}" type="button"><i data-lucide="shopping-bag"></i><span>Mes achats</span></button>
      </header>

      <section class="artist-shop-hero">
        <span class="artist-shop-hero-icon"><i data-lucide="${intro.icon}"></i></span>
        <div><p>${intro.eyebrow}</p><h1>${intro.title}</h1><span>${intro.text}</span></div>
      </section>

      <section class="artist-shop-content">
        <div class="artist-shop-content-head">
          <div><small>${creatorShopOwnedOnly ? "Mes achats" : "À découvrir"}</small><h2>${creatorShopOwnedOnly ? creatorShopTypeLabel(creatorShopFilter) : "À découvrir"}</h2></div>
          <span data-shop-count>—</span>
        </div>
        <div class="artist-shop-grid" data-shop-grid><div class="artist-shop-loading">Chargement…</div></div>
      </section>
    </section>`;

  if (window.lucide) lucide.createIcons();
  document.querySelector(".artist-shop-back")?.addEventListener("click", () => {
    window.location.href = "/app/pages/creator/dashboard.html";
  });
  document.querySelectorAll("[data-shop-filter]").forEach((button) => {
    button.addEventListener("click", () => {
      creatorShopFilter = button.dataset.shopFilter || "midi";
      renderCreatorShop();
    });
  });
  document.querySelector(".artist-shop-owned")?.addEventListener("click", () => {
    creatorShopOwnedOnly = !creatorShopOwnedOnly;
    const url = new URL(window.location.href);
    if (creatorShopOwnedOnly) url.searchParams.set("library", "1");
    else url.searchParams.delete("library");
    window.history.replaceState({}, "", url);
    renderCreatorShop();
  });

  const grid = document.querySelector("[data-shop-grid]");
  try {
    const apiUrl = await waitForApiUrl();
    const [catalogueResponse, freshProfile] = await Promise.all([
      fetch(`${apiUrl}/api/packs`, { cache: "no-store" }),
      refreshCreatorProfileFromServer()
    ]);
    const catalogue = await readCreatorJson(catalogueResponse);
    if (!catalogueResponse.ok || !Array.isArray(catalogue)) throw new Error("La Boutique est indisponible pour le moment.");

    const ownedIds = new Set((Array.isArray(freshProfile?.downloadedPacks) ? freshProfile.downloadedPacks : []).map(String));
    const ownedResourceIds = new Set((Array.isArray(freshProfile?.downloadedResources) ? freshProfile.downloadedResources : []).map(String));
    // La Boutique est aussi le catalogue public de l’artiste : un pack approuvé
    // doit apparaître même pour son propre auteur. On ne filtre donc jamais
    // les ressources publiées par le compte actuellement connecté.
    const eligiblePacks = catalogue
      .filter(creatorPurchaseEligible)
      .filter((pack) => creatorPurchaseContentType(pack) === creatorShopFilter);

    const distributedPacks = window.SonaraDistribution?.createStoreDistribution
      ? window.SonaraDistribution.createStoreDistribution(eligiblePacks, {
          contentType: creatorShopFilter,
          userContext: freshProfile || profile || { role: "artist" }
        }).items
      : eligiblePacks;

    const products = distributedPacks.flatMap(creatorShopProductsFromPack)
      .map((product) => {
        const packOwned = ownedIds.has(String(product.packId));
        const resourceOwned = Array.isArray(product.pack?.resources) && product.pack.resources.some((resource) => ownedResourceIds.has(String(resource?.id || "")));
        return { ...product, owned: packOwned || resourceOwned };
      })
      .filter((product) => !creatorShopOwnedOnly || product.owned);

    document.querySelector("[data-shop-count]").textContent = String(products.length);
    grid.innerHTML = products.length
      ? products.map((product) => renderCreatorShopProduct(product, product.owned, creatorShopOwnedOnly)).join("")
      : `<div class="artist-shop-empty"><i data-lucide="store"></i><strong>${creatorShopOwnedOnly ? "Aucun achat artiste pour le moment." : "Aucune ressource disponible pour le moment."}</strong><small>${creatorShopOwnedOnly ? "Aucun achat artiste pour le moment." : "Aucune ressource disponible pour le moment."}</small></div>`;

    creatorPage.querySelectorAll("[data-shop-pack-id]").forEach((card) => {
      const openCard = () => {
        const packId = card.dataset.shopPackId;
        const sourcePack = eligiblePacks.find((pack) => String(pack.id || "") === String(packId || ""));
        window.location.href = creatorShopPackUrl({
          packId,
          type: creatorPurchaseContentType(sourcePack || {})
        }, { ownedView: creatorShopOwnedOnly });
      };
      card.addEventListener("click", openCard);
      card.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          openCard();
        }
      });
    });
    if (window.lucide) lucide.createIcons();
    requestAnimationFrame(() => window.SonaraI18n?.refresh?.());
  } catch (error) {
    grid.innerHTML = `<div class="artist-shop-empty"><i data-lucide="triangle-alert"></i><strong>Ressources indisponibles.</strong><small>${escapeCreatorMissionText(error.message || "Réessaie dans un instant.")}</small></div>`;
    if (window.lucide) lucide.createIcons();
  }
}

refreshCreatorDashboardStats();
refreshCreatorMissions();
// Only V1 dynamic objectives refresh; never replay the historical closeout.
document.addEventListener("visibilitychange", () => {
  if (creatorMissionsDynamic && document.visibilityState === "visible") refreshCreatorMissions();
});
window.setInterval(() => {
  if (creatorMissionsDynamic && document.visibilityState === "visible") refreshCreatorMissions();
}, 60000);

async function consumeCreatorModerationNotice() {
  const currentProfile = JSON.parse(
    localStorage.getItem("sonaraProfile") || "null"
  );

  const notice = currentProfile?.moderationNotice;

  if (
    !currentProfile?.accountId ||
    !notice ||
    notice.read === true
  ) {
    return;
  }

  try {
    await fetch(
      `${API_URL}/api/profile/${encodeURIComponent(
        currentProfile.accountId
      )}/moderation-notice/read`,
      { method: "PATCH" }
    );

    currentProfile.moderationNotice = {
      ...notice,
      read: true,
      readAt: new Date().toISOString()
    };

    localStorage.setItem(
      "sonaraProfile",
      JSON.stringify(currentProfile)
    );
  } catch (error) {
    console.warn(
      "Notice de modération non confirmée :",
      error
    );
  }
}

consumeCreatorModerationNotice();

const creatorReturnParams = new URLSearchParams(window.location.search);
const returnedPackId = creatorReturnParams.get("packSent");
const storedCreatorToast = localStorage.getItem("creatorToast");
const toastMessage =
  storedCreatorToast ||
  (returnedPackId ? "Pack envoyé en validation" : "");

if (toastMessage) {
  if (storedCreatorToast) {
    localStorage.removeItem("creatorToast");
  }

  const toast = document.createElement("div");
  toast.className = "creator-toast";
  toast.textContent = toastMessage;

  document.body.appendChild(toast);

  setTimeout(() => {
    toast.classList.add("show");
  }, 50);

  setTimeout(() => {
    toast.classList.remove("show");

    setTimeout(() => {
      toast.remove();
    }, 5000);

  }, 5000);
}

if (returnedPackId && window.history?.replaceState) {
  const cleanDashboardUrl = new URL(window.location.href);
  cleanDashboardUrl.searchParams.delete("packSent");
  window.history.replaceState({}, "", cleanDashboardUrl.href);
}

function isCreatorBankAvailable(state = window.SonaraCommercial?.getState?.()) {
  return state?.confirmedByApi === true
    && state.mode === "COMMERCIAL"
    && state.bankAccessible === true
    && state.stripeEnabled === true;
}

function renderCreatorManagement(commercialState = window.SonaraCommercial?.getState?.()) {
  const bankAvailable = isCreatorBankAvailable(commercialState);
  const unavailableMessage = commercialState?.confirmedByApi !== true
    ? "Connexion au serveur indisponible. Vérifie ton serveur local Sonara."
    : "Ajouter un compte bancaire sera disponible au lancement de la V1.";

  creatorPage.innerHTML = `
    <section class="creator-management-head">
      <button class="creator-management-back back-creator-dashboard" type="button">
        <i data-lucide="arrow-left"></i>
        <span>Dashboard Artistique</span>
      </button>

      <div class="creator-management-title-block">
        <p class="creator-label">SONARA ARTIST MANAGEMENT</p>
        <h1>Dashboard management</h1>
        <p class="creator-subtitle">
          Gère ton compte, tes revenus et les paramètres importants de ton espace artiste.
        </p>
      </div>
    </section>

    <section class="creator-actions creator-management-actions">
      <button class="creator-action stripe-connect-btn ${bankAvailable ? "" : "is-locked"}" type="button" aria-disabled="${bankAvailable ? "false" : "true"}">
        ${!bankAvailable ? `
          <div class="pre-v1-bank-lock">
            <i class="pre-v1-bank-lock-icon" data-lucide="lock-keyhole"></i>
            <strong>Compte bancaire</strong>
            <small>${unavailableMessage}</small>
          </div>
        ` : `
          <span class="creator-action-icon"><i data-lucide="landmark"></i></span>
          <span class="creator-action-copy">
            <strong>Compte bancaire</strong>
            <small>Ajoute ton compte bancaire pour recevoir l’argent de tes ventes</small>
          </span>
        `}
      </button>

      <button class="creator-action artist-profile-btn" type="button">
        <span class="creator-action-icon"><i data-lucide="user-round"></i></span>
        <span class="creator-action-copy">
          <strong>Profil artiste</strong>
          <small>Gérer ton image, ton nom et tes informations publiques</small>
        </span>
      </button>

      <button class="creator-action creator-statistics-btn" type="button">
        <span class="creator-action-icon"><i data-lucide="chart-no-axes-combined"></i></span>
        <span class="creator-action-copy">
          <strong>Statistiques</strong>
          <small>Téléchargements, audience, ventes et performances de tes packs</small>
        </span>
      </button>
    </section>
  `;

  if (window.lucide) lucide.createIcons();

  document.querySelector(".back-creator-dashboard")?.addEventListener("click", () => {
    window.location.href = "/app/pages/creator/dashboard.html";
  });

  document.querySelector(".stripe-connect-btn")?.addEventListener("click", async () => {
    const currentState = await window.SonaraCommercial?.ready?.();
    if (!isCreatorBankAvailable(currentState)) return;
    window.location.href = "/app/pages/creator/management/bank.html";
  });

  document.querySelector(".artist-profile-btn")?.addEventListener("click", () => {
    window.location.href = "/app/pages/creator/management/profile-creator.html";
  });

  document.querySelector(".creator-statistics-btn")?.addEventListener("click", () => {
    window.location.href = "/app/pages/creator/management/statistics.html";
  });
}

if (creatorParams.get("mode") === "management") {
  // Le mode serveur n'est pas connu au premier rendu : le fallback PRE_V1
  // ne doit jamais verrouiller à tort la banque en V1 LOCAL.
  creatorPage.innerHTML = '<section class="creator-management-head"><p class="creator-subtitle">Vérification du mode commercial…</p></section>';
  (async () => {
    const commercialState = await window.SonaraCommercial?.ready?.()
      || window.SonaraCommercial?.getState?.();
    renderCreatorManagement(commercialState);
  })().catch((error) => {
    console.warn("Impossible de vérifier le mode commercial Creator :", error);
    renderCreatorManagement(window.SonaraCommercial?.getState?.());
  });
} else if (["shop", "purchases"].includes(creatorParams.get("mode"))) {
  renderCreatorShop();
}
