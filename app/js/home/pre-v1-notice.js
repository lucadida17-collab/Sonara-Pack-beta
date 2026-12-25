(() => {
  "use strict";

  const NOTICE_SELECTOR = ".pre-v1-commercial-notice";
  const STORAGE_NAMESPACE = "sonaraAnnouncements";
  const ANNOUNCEMENTS = Object.freeze({
    user: Object.freeze({
      version: "PRE_V1_2",
      seenField: "lastSeenHomeAnnouncement"
    }),
    artist: Object.freeze({
      version: "PRE_V1_2",
      seenField: "lastSeenCreatorAnnouncement"
    })
  });

  function getProfile(explicitProfile) {
    if (explicitProfile && typeof explicitProfile === "object") {
      return explicitProfile;
    }

    try {
      return JSON.parse(localStorage.getItem("sonaraProfile") || "null");
    } catch {
      return null;
    }
  }

  function getEnvironment() {
    try {
      if (typeof SONARA_ENV !== "undefined" && SONARA_ENV) {
        return String(SONARA_ENV);
      }
    } catch {
      // Fallback ci-dessous.
    }

    return "unknown";
  }

  function getAccountKey(profile = {}) {
    const stableId = profile.accountId || profile.id || profile.userId;
    if (stableId) return String(stableId).trim();

    if (profile.mail) {
      return String(profile.mail).trim().toLowerCase();
    }

    return "";
  }

  function getStorageKey(profile) {
    const accountKey = getAccountKey(profile);
    if (!accountKey) return "";

    return [STORAGE_NAMESPACE, getEnvironment(), encodeURIComponent(accountKey)].join(":");
  }

  function getApiUrl() {
    try {
      if (typeof API_URL !== "undefined" && API_URL) {
        return String(API_URL).replace(/\/+$/, "");
      }
    } catch {
      // Le stockage local reste disponible si l'API n'est pas initialisée.
    }

    return "";
  }

  function readAnnouncementState(storageKey) {
    if (!storageKey) return {};

    try {
      const value = JSON.parse(localStorage.getItem(storageKey) || "{}");
      return value && typeof value === "object" && !Array.isArray(value)
        ? value
        : {};
    } catch {
      return {};
    }
  }

  function hasSeenAnnouncement(storageKey, announcement) {
    return (
      readAnnouncementState(storageKey)[announcement.seenField] ===
      announcement.version
    );
  }

  function mergeAnnouncementState(storageKey, nextState = {}) {
    const state = readAnnouncementState(storageKey);

    Object.values(ANNOUNCEMENTS).forEach(({ seenField }) => {
      const value = nextState?.[seenField];
      if (typeof value === "string" && value.trim()) {
        state[seenField] = value.trim();
      }
    });

    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
    } catch {
      // Le serveur peut malgré tout conserver la version vue.
    }

    return state;
  }

  function markAnnouncementAsSeen(storageKey, announcement) {
    mergeAnnouncementState(storageKey, {
      [announcement.seenField]: announcement.version
    });
  }

  function syncStoredProfile(profile, announcement) {
    if (!profile || typeof profile !== "object") return;

    profile[announcement.seenField] = announcement.version;

    try {
      const storedProfile = JSON.parse(
        localStorage.getItem("sonaraProfile") || "null"
      );

      if (
        storedProfile &&
        getAccountKey(storedProfile) === getAccountKey(profile)
      ) {
        storedProfile[announcement.seenField] = announcement.version;
        localStorage.setItem("sonaraProfile", JSON.stringify(storedProfile));
      }
    } catch {
      // Le stockage d'annonce séparé reste la référence locale.
    }
  }

  async function readAccountAnnouncementState(profile) {
    const apiUrl = getApiUrl();
    const accountId = profile?.accountId || profile?.id || profile?.userId;

    if (!apiUrl || !accountId) return {};

    try {
      const response = await fetch(
        `${apiUrl}/api/profile/${encodeURIComponent(accountId)}/announcements`,
        {
          method: "GET",
          cache: "no-store",
          headers: { Accept: "application/json" }
        }
      );

      if (!response.ok) return {};

      const data = await response.json().catch(() => ({}));
      return data?.announcements && typeof data.announcements === "object"
        ? data.announcements
        : {};
    } catch {
      return {};
    }
  }

  async function persistAccountAnnouncement(profile, audience, announcement) {
    const apiUrl = getApiUrl();
    const accountId = profile?.accountId || profile?.id || profile?.userId;

    if (!apiUrl || !accountId) return false;

    try {
      const response = await fetch(
        `${apiUrl}/api/profile/${encodeURIComponent(accountId)}/announcements`,
        {
          method: "PATCH",
          headers: {
            Accept: "application/json",
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            audience,
            version: announcement.version
          }),
          keepalive: true
        }
      );

      if (!response.ok) return false;

      const data = await response.json().catch(() => ({}));
      if (data?.announcements) {
        mergeAnnouncementState(getStorageKey(profile), data.announcements);
      }

      return true;
    } catch {
      return false;
    }
  }

  const PLATFORM_RULES = Object.freeze([
    "Aucune musique générée par intelligence artificielle.",
    "Aucune inscription à YouTube Content ID ni à un autre système de revendication automatique.",
    "Aucun tag vocal de producteur ni format Type Beat destiné aux rappeurs ou chanteurs dans le catalogue des créateurs."
  ]);

  function getCopy(audience) {
    if (audience === "artist") {
      return {
        icon: "upload-cloud",
        eyebrow: "PRE-V1",
        title: "PRE-V1 Artistes",
        lead: "La Pre-V1 est ouverte.",
        body: "Vous pouvez dès maintenant publier vos packs et construire votre présence sur Sonara Pack.",
        highlight: "Les prix que vous définissez aujourd’hui sont conservés pour la V1.",
        closing: "Continuez à publier pendant la Pre-V1 : votre activité commence déjà à construire votre présence sur la plateforme avant le lancement commercial.",
        info: "Bank et les paiements seront disponibles lors de la V1.",
        rulesLead: "Pour publier un pack, vous devez disposer des droits nécessaires et respecter ces règles.",
        rulesClosing: "Tout manquement peut être signalé. La modération examinera les justificatifs et prendra les mesures adaptées.",
        action: "Continuer"
      };
    }

    return {
      icon: "sparkles",
      eyebrow: "PRE-V1",
      title: "PRE-V1 Sonara Pack",
      lead: "Bienvenue dans la Pre-V1 de Sonara Pack.",
      body: "Découvrez dès maintenant les artistes et leurs packs gratuitement pendant cette phase de lancement.",
      highlight: "La V1 introduira ensuite le lancement commercial de la plateforme.",
      closing: "",
      info: "",
      rulesLead: "Pour protéger vos créations, les artistes doivent respecter ces règles.",
      rulesClosing: "Si un pack ne respecte pas ces règles ou provoque une revendication, utilisez le bouton Signaler ce pack. Nous examinerons le dossier et prendrons les mesures nécessaires.",
      action: "Découvrir Sonara Pack"
    };
  }

  function closeNotice(notice, previouslyFocusedElement) {
    if (!notice) return;

    notice.classList.remove("show");
    document.body.classList.remove("pre-v1-notice-open");

    window.setTimeout(() => {
      notice.remove();

      if (
        previouslyFocusedElement instanceof HTMLElement &&
        document.contains(previouslyFocusedElement)
      ) {
        previouslyFocusedElement.focus({ preventScroll: true });
      }
    }, 260);
  }

  function keepFocusInsideNotice(notice, event) {
    if (event.key !== "Tab") return;

    const focusableElements = Array.from(
      notice.querySelectorAll(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )
    );

    if (focusableElements.length === 0) return;

    const firstElement = focusableElements[0];
    const lastElement = focusableElements[focusableElements.length - 1];

    if (event.shiftKey && document.activeElement === firstElement) {
      event.preventDefault();
      lastElement.focus();
    } else if (!event.shiftKey && document.activeElement === lastElement) {
      event.preventDefault();
      firstElement.focus();
    }
  }

  function createNotice(audience, version, onDismiss) {
    const copy = getCopy(audience);
    const notice = document.createElement("section");
    const descriptionId = `pre-v1-notice-description-${audience}`;

    notice.className = `pre-v1-commercial-notice pre-v1-commercial-notice-${audience}`;
    notice.dataset.announcementVersion = version;
    notice.setAttribute("role", "dialog");
    notice.setAttribute("aria-modal", "true");
    notice.setAttribute("aria-labelledby", `pre-v1-notice-title-${audience}`);
    notice.setAttribute("aria-describedby", descriptionId);

    notice.innerHTML = `
      <div class="pre-v1-commercial-notice-card">
        <button
          class="pre-v1-commercial-notice-close"
          type="button"
          aria-label="Fermer"
        >
          <i data-lucide="x"></i>
        </button>

        <div class="pre-v1-commercial-notice-icon" aria-hidden="true">
          <i data-lucide="${copy.icon}"></i>
        </div>

        <span class="pre-v1-commercial-notice-eyebrow">${copy.eyebrow}</span>

        <h2 id="pre-v1-notice-title-${audience}">${copy.title}</h2>

        <div id="${descriptionId}" class="pre-v1-commercial-notice-copy">
          <p class="pre-v1-commercial-notice-lead">${copy.lead}</p>
          <p>${copy.body}</p>

          <div class="pre-v1-commercial-notice-highlight">
            <i data-lucide="sparkles" aria-hidden="true"></i>
            <strong>${copy.highlight}</strong>
          </div>

          <section class="pre-v1-platform-rules" aria-labelledby="pre-v1-rules-${audience}">
            <h3 id="pre-v1-rules-${audience}">Règles de la plateforme</h3>
            <p>${copy.rulesLead}</p>
            <ul>${PLATFORM_RULES.map(rule=>`<li>${rule}</li>`).join("")}</ul>
            <p class="pre-v1-rules-closing">${copy.rulesClosing}</p>
          </section>
          ${copy.closing ? `<p>${copy.closing}</p>` : ""}

          ${copy.info ? `
            <p class="pre-v1-commercial-notice-info">
              <i data-lucide="landmark" aria-hidden="true"></i>
              <span>${copy.info}</span>
            </p>
          ` : ""}
        </div>

        <button class="pre-v1-commercial-notice-action" type="button">
          ${copy.action}
        </button>
      </div>
    `;

    const dismiss = () => onDismiss(notice);
    const closeButton = notice.querySelector(".pre-v1-commercial-notice-close");
    const actionButton = notice.querySelector(".pre-v1-commercial-notice-action");

    closeButton?.addEventListener("click", dismiss);
    actionButton?.addEventListener("click", dismiss);

    notice.addEventListener("click", (event) => {
      if (event.target === notice) dismiss();
    });

    notice.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        dismiss();
        return;
      }

      keepFocusInsideNotice(notice, event);
    });

    return notice;
  }


  const V1_VERSION = "V1_LAUNCH_1";
  let v1AnnouncementLoading = false;

  function isV1Local(state = window.SonaraCommercial?.getState?.()) {
    return state?.confirmedByApi === true &&
      state.environment === "local" && state.mode === "COMMERCIAL";
  }

  const V1_COPY = {
    "user": {
      "title": "Bienvenue sur Sonara Pack V1",
      "lead": "La version officielle de Sonara Pack ouvre les achats. Trouvez la musique qui colle à votre projet et sachez, avant de payer, comment vous pouvez l’utiliser.",
      "stages": [
        [
          "Choisissez votre musique",
          "Écoutez les extraits, puis achetez le pack complet ou un morceau proposé séparément."
        ],
        [
          "Lisez la licence avant d’acheter",
          "Vérifiez les usages autorisés et la durée applicable à votre achat. Les packs du catalogue ne sont pas exclusifs : d’autres utilisateurs peuvent aussi les acheter."
        ],
        [
          "Retrouvez vos achats dans la Bibliothèque",
          "Téléchargez ou retéléchargez gratuitement ce que vous avez acheté tant que votre licence est valide. Le certificat conserve le nom du pack, les dates disponibles et la référence de votre licence."
        ],
        [
          "Renouvelez si vous en avez besoin",
          "À l’expiration, vous pouvez renouveler si le contenu est encore commercialisé. Les vidéos publiées légalement pendant la période autorisée restent couvertes selon les conditions acceptées."
        ]
      ],
      "closing": "Achetez la musique qui vous plaît et respectez les conditions de la licence choisie."
    },
    "artist": {
      "title": "Bienvenue aux artistes sur Sonara Pack V1",
      "lead": "La version officielle ouvre la vente de vos packs. Faites écouter vos extraits, publiez vos packs, puis partagez-les avec les personnes qui cherchent de la musique pour leurs projets.",
      "stages": [
        [
          "Préparez vos ventes",
          "Activez votre compte de paiement et complétez les vérifications demandées. Vérifiez que vous êtes autorisé à commercialiser les sons et les éléments que vous incluez."
        ],
        [
          "Fixez le prix et la durée",
          "Définissez le prix du pack et des morceaux vendus séparément. La licence reste commune au pack, mais la durée peut varier selon le morceau acheté. Une vente ne retire pas le pack du catalogue."
        ],
        [
          "Précisez les usages autorisés",
          "Vos clauses personnalisées passent par la modération avant publication. Les conditions acceptées lors d’un achat restent conservées : modifier la licence ne change pas les droits déjà accordés."
        ],
        [
          "Suivez ce que reçoit l’acheteur",
          "L’acheteur retrouve son achat et son certificat dans sa bibliothèque. Il peut retélécharger tant que sa licence est valide et renouveler si le contenu est encore commercialisé. Les vidéos déjà publiées légalement restent couvertes selon la licence acceptée."
        ]
      ],
      "closing": "Préparez vos meilleures prods : une nouvelle ère musicale commence, et cette fois, on monte le son."
    }
  };

  function openV1LaunchNotice(audience) {
    if (!isV1Local() || !Object.hasOwn(V1_COPY, audience) || document.querySelector(NOTICE_SELECTOR)) return false;
    const copy = V1_COPY[audience];
    const previousFocus = document.activeElement;
    const notice = document.createElement("section");
    notice.className = "pre-v1-commercial-notice sonara-v1-launch-notice";
    notice.dataset.announcementVersion = V1_VERSION;
    notice.dataset.announcementAudience = audience;
    notice.setAttribute("role", "dialog");
    notice.setAttribute("aria-modal", "true");
    notice.setAttribute("aria-labelledby", "sonara-v1-launch-title");
    notice.setAttribute("aria-describedby", "sonara-v1-launch-lead");

    notice.innerHTML = `
      <div class="pre-v1-commercial-notice-card sonara-v1-launch-card">
        <header class="sonara-v1-launch-head">
          <span class="pre-v1-commercial-notice-eyebrow">VERSION OFFICIELLE · V1</span>
          <button type="button" class="pre-v1-commercial-notice-close" aria-label="Fermer la notice">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>
          </button>
        </header>
        <div class="sonara-v1-launch-scroll" tabindex="0" role="region" aria-label="Détails du lancement V1">
          <h2 id="sonara-v1-launch-title">${copy.title}</h2>
          <p id="sonara-v1-launch-lead" class="pre-v1-commercial-notice-lead">${copy.lead}</p>
          <ol class="sonara-v1-launch-steps">${copy.stages.map(([title, detail], i) => `
            <li><span class="sonara-v1-step-index" aria-hidden="true">${String(i + 1).padStart(2, "0")}</span>
              <div><h3>${title}</h3><p>${detail}</p></div>
            </li>`).join("")}</ol>
          <p class="sonara-v1-launch-closing">${copy.closing}</p>
        </div>
        <footer class="sonara-v1-launch-foot">
          <button class="pre-v1-commercial-notice-action" type="button">Fermer</button>
        </footer>
      </div>`;
    let closed = false;
    function dismiss() {
      if (closed) return;
      closed = true;
      closeNotice(notice, previousFocus);
    }
    const closeButton = notice.querySelector(".pre-v1-commercial-notice-close");
    closeButton.addEventListener("click", dismiss);
    notice.querySelector(".pre-v1-commercial-notice-action").addEventListener("click", dismiss);
    notice.addEventListener("keydown", event => {
      if (event.key === "Escape") {
        event.preventDefault();
        dismiss();
      } else {
        keepFocusInsideNotice(notice, event);
      }
    });
    document.body.appendChild(notice);
    document.body.classList.add("pre-v1-notice-open");
    window.requestAnimationFrame(() => {
      notice.classList.add("show");
      closeButton.focus({ preventScroll: true });
    });
    window.SonaraI18n?.refresh?.();
    return true;
  }

  async function showV1Launch({ explicitProfile }) {
    if (!(await window.sonaraPageSessionReady) || !isV1Local()) return false;
    const profile = getProfile(explicitProfile);
    if (!profile || !getAccountKey(profile)) return false;
    // Read/claim even for existing accounts. The version is independent of Pre-V1.
    const apiUrl = getApiUrl();
    if (!apiUrl || v1AnnouncementLoading || document.querySelector(NOTICE_SELECTOR)) return false;
    if (document.hidden) {
      document.addEventListener("visibilitychange", () => void showV1Launch({ explicitProfile }), { once: true });
      return false;
    }
    v1AnnouncementLoading = true;
    try {
      const response = await fetch(`${apiUrl}/api/account/v1-launch-notice`, {
        method: "POST",
        headers: { Accept: "application/json" },
        cache: "no-store"
      });
      if (!response.ok) return false;
      const data = await response.json();
      return data.version === V1_VERSION && data.show === true && openV1LaunchNotice(data.audience);
    } catch {
      return false;
    } finally {
      v1AnnouncementLoading = false;
    }
  }

  async function show({ audience = "user", profile: explicitProfile = null, delay = 650 } = {}) {
    if (window.SonaraMainDemo) return false;
    const announcement = ANNOUNCEMENTS[audience];
    if (!announcement) return false;

    try {
      await window.SonaraCommercial?.ready?.();
    } catch {
      // SonaraCommercial conserve son fallback central PRE_V1.
    }

    if (isV1Local()) return showV1Launch({ explicitProfile });

    if (window.SonaraCommercial?.getState?.().mode !== "PRE_V1") {
      return false;
    }

    const profile = getProfile(explicitProfile);
    if (!profile) return false;

    if (audience === "artist" && !["artist", "both"].includes(profile.role)) {
      return false;
    }

    if (audience === "user" && profile.role === "artist") {
      return false;
    }

    const storageKey = getStorageKey(profile);
    if (
      !storageKey ||
      profile[announcement.seenField] === announcement.version ||
      hasSeenAnnouncement(storageKey, announcement)
    ) {
      return false;
    }

    const accountAnnouncementState =
      await readAccountAnnouncementState(profile);

    mergeAnnouncementState(storageKey, accountAnnouncementState);

    if (
      accountAnnouncementState[announcement.seenField] === announcement.version ||
      hasSeenAnnouncement(storageKey, announcement)
    ) {
      return false;
    }

    if (delay > 0) {
      await new Promise((resolve) => window.setTimeout(resolve, delay));
    }

    if (
      document.querySelector(NOTICE_SELECTOR) ||
      window.SonaraCommercial?.getState?.().mode !== "PRE_V1" ||
      hasSeenAnnouncement(storageKey, announcement)
    ) {
      return false;
    }

    const previouslyFocusedElement = document.activeElement;
    let dismissed = false;

    const notice = createNotice(audience, announcement.version, (currentNotice) => {
      if (dismissed) return;
      dismissed = true;
      markAnnouncementAsSeen(storageKey, announcement);
      syncStoredProfile(profile, announcement);
      void persistAccountAnnouncement(profile, audience, announcement);
      closeNotice(currentNotice, previouslyFocusedElement);
    });

    document.body.appendChild(notice);
    document.body.classList.add("pre-v1-notice-open");

    if (window.lucide) {
      window.lucide.createIcons();
    }

    try {
      await window.SonaraI18n?.ready;
      window.SonaraI18n?.refresh?.();
    } catch {
      // Le français reste affiché si la traduction n'est pas disponible.
    }

    window.requestAnimationFrame(() => {
      notice.classList.add("show");
      notice
        .querySelector(".pre-v1-commercial-notice-close")
        ?.focus({ preventScroll: true });
    });

    return true;
  }

  window.SonaraPreV1Notice = Object.freeze({
    show,
    versions: Object.freeze({
      home: ANNOUNCEMENTS.user.version,
      creator: ANNOUNCEMENTS.artist.version
    })
  });
})();
