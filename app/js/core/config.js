/* REVIEW TEST : interface Pré-V1 réelle, visite sans compte jusqu'au 25/12 à midi.
   Aucun identifiant de compte ni jeton réel n'est créé ou envoyé. */
(() => {
  const HOST = "sonarapack-test.netlify.app";
  const API = "https://sonara-pack-beta-1.onrender.com";
  const UNTIL = Date.parse("2026-12-25T12:00:00+01:00");
  if (location.hostname.toLowerCase() !== HOST) return;
  const readProfile = () => { try { return JSON.parse(localStorage.getItem("sonaraProfile") || "null"); } catch { return null; } };
  const existing = readProfile();
  if (Date.now() >= UNTIL) {
    if (existing?.testReview === true) {
      localStorage.removeItem("sonaraProfile");
      localStorage.removeItem("sonaraProfileCreated");
      sessionStorage.removeItem("sonaraTestVisit");
    }
    return;
  }
  if (localStorage.getItem("sonaraSessionToken") || sessionStorage.getItem("sonaraSessionToken")) return;
  const path = location.pathname;
  if (/\/(?:founder|admin)(?:[-/]|$)/i.test(path)) return;
  const selected = new URLSearchParams(location.search).get("review");
  const isArtistPage = /^\/app\/pages\/creator\//.test(path);
  const role = selected === "artist" || (selected !== "creator" && (isArtistPage || sessionStorage.getItem("sonaraTestVisit") === "artist")) ? "artist" : "creator";
  sessionStorage.setItem("sonaraTestVisit", role);
  const id = "test-visit-" + role;
  const profile = Object.freeze({id,accountId:id,userId:id,rootUserId:id,role:role === "artist" ? "both" : "user",status:"approved",artistStatus:"approved",pseudo:role === "artist" ? "Artiste TEST" : "Créateur TEST",name:role === "artist" ? "Artiste TEST" : "Créateur TEST",mail:id+"@example.invalid",downloadedPacks:[],downloadedTracks:[],downloadedResources:[],testReview:true,lastSeenHomeAnnouncement:"PRE_V1_1",lastSeenCreatorAnnouncement:"PRE_V1_1"});
  localStorage.setItem("sonaraProfile",JSON.stringify(profile));
  localStorage.setItem("sonaraProfileCreated","true");
  for (const key of ["sonaraLanguageChoice","sonaraLanguageChoiceV1","sonaraLanguageChoiceV2"]) localStorage.setItem(key,"1");
  localStorage.setItem("sonaraLanguage","fr");
  window.SonaraTestVisit = Object.freeze({profile,until:UNTIL,role});
  if (/^\/(?:index\.html)?$/.test(path) || /^\/app\/pages\/auth\//.test(path)) {
    location.replace(role === "artist" ? "/app/pages/creator/dashboard.html?review=artist" : "/home.html?review=creator");
    return;
  }
  const realFetch = window.fetch.bind(window);
  const json = (body,status=200) => Promise.resolve(new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json"}}));
  let catalogue;
  const safeCatalogue = async () => {
    if (!catalogue) catalogue = realFetch(API+"/api/public/catalog/index",{credentials:"omit",cache:"no-store"}).then(async response => {
      if (!response.ok) throw Error("Catalogue TEST indisponible");
      const data = await response.json();
      if (data.environment !== "test" || !Array.isArray(data.packs)) throw Error("Catalogue non TEST");
      return data.packs.filter(p => p && p.id && p.contentType === "audio").map(p => ({
        ...p,status:"approved",coverPack:API+"/api/media/cover/"+encodeURIComponent(p.id),artistId:"public-artist:"+p.artist,artistProfile:{accountId:"public-artist:"+p.artist,pseudo:p.artist,biography:p.artistBiography,imageProfile:p.artistAvatar},tracks:(p.tracks||[]).map(t=>({...t,audioName:t.previewAudioUrl || t.audioName || "",previewStart:0,previewAnalysisVersion:1,previewDuration:Math.min(30,Number(t.previewDuration)||30)}))
      }));
    }).catch(error => { catalogue = null; throw error; });
    return catalogue;
  };
  window.fetch = async (input,init={}) => {
    const raw = typeof input === "string" || input instanceof URL ? input : input?.url;
    const url = new URL(raw,location.href);
    const method = String(init.method || input?.method || "GET").toUpperCase();
    if (url.origin !== API) return realFetch(input,init);
    if (Date.now() >= UNTIL) return json({success:false,message:"Visite TEST terminée."},403);
    const p = url.pathname;
    if (!["GET","HEAD"].includes(method)) return json({success:false,code:"TEST_VISIT_READ_ONLY",message:"Visite temporaire TEST : aucune publication, inscription, transaction ou modification enregistrée."},403);
    if (p === "/api/health") return json({ok:true,environment:"test"});
    if (p === "/api/commercial-mode") return json({environment:"test",mode:"PRE_V1",paymentsActive:false,bankAccessible:false,stripeEnabled:false,checkoutEnabled:false,freeAcquisitionEnabled:true,bankRequiredForPackCreation:false,paymentRequired:false});
    if (p === "/api/v2-mode") return json({environment:"test",enabled:false,phase:"PREPARATION",syncEnabled:false,storeEnabled:false});
    if (p === "/api/profile/"+id) return json(profile);
    if (p === "/api/appeals/decisions/"+id) return json({items:[]});
    if (p === "/api/profile/"+id+"/announcements") return json({lastSeenHomeAnnouncement:"PRE_V1_1",lastSeenCreatorAnnouncement:"PRE_V1_1"});
    if (p === "/api/creator/packs/"+id) return json({packs:[],stats:{packCount:0,revenue:0}});
    if (p === "/api/creator/missions/"+id) return json({missions:[],dynamicEngineEnabled:false});
    if (p === "/api/users/"+id) return json({account:profile});
    if (p === "/api/auto-playlists") return json({playlists:[]});
    if (p === "/api/packs") {
      try {
        let packs = await safeCatalogue();
        const requested=url.searchParams.get("packId");
        if(requested) packs=packs.filter(pack=>String(pack.id)===requested);
        if(url.searchParams.get("surface")==="creator_explorer") return json({packs,creatorUsages:{cinematic_emotion:"Cinématique & Émotion",vlog_lifestyle:"Vlog & Lifestyle",documentary_suspense:"Documentaire & Suspense",urban_energy:"Urbain & Énergie",podcast_chill:"Podcast & Chill",gaming_tech:"Gaming & Tech",intro_transition:"Intro & Transition"}});
        return json(packs);
      }
      catch { return json([],503); }
    }
    if (/^\/api\/public\/catalog\//.test(p) || /^\/api\/media\/(?:preview|cover)\//.test(p)) return realFetch(url.href,{method,credentials:"omit",cache:"no-store"});
    return json({success:false,code:"TEST_VISIT_READ_ONLY",message:"Cette opération est réservée aux comptes authentifiés."},403);
  };
  document.addEventListener("DOMContentLoaded",() => {
    const bar=document.createElement("nav");
    bar.setAttribute("aria-label","Navigation temporaire TEST");
    bar.style.cssText="position:fixed;bottom:8px;right:8px;z-index:2147483640;padding:7px 10px;background:#0b1730;color:white;border:1px solid #6cc9ed;border-radius:12px;display:flex;gap:12px;align-items:center;font:12px/1.3 system-ui";
    const label=document.createElement("span"); label.textContent="TEST · Visite en lecture seule"; bar.append(label);
    for(const [text,href] of [["Créateur","/home.html?review=creator"],["Artiste","/app/pages/creator/dashboard.html?review=artist"]]){const a=document.createElement("a");a.textContent=text;a.href=href;a.style.color="#93e9ff";bar.append(a);}
    document.body.append(bar);
  },{once:true});
  // Les onglets déjà ouverts cessent également la visite à l'heure prévue.
  setTimeout(()=>location.reload(),Math.max(1,UNTIL-Date.now()));
})();

const SONARA_VERSION = "Pre V1.50.31";

window.SONARA_VERSION =
  SONARA_VERSION;

function syncSonaraVersionLabels() {
  document.querySelectorAll(".desktop-brand-version, .sonara-mobile-version").forEach((element) => {
    element.textContent = `Version ${SONARA_VERSION}`;
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", syncSonaraVersionLabels, { once: true });
} else {
  syncSonaraVersionLabels();
}

const HOSTNAME = window.location.hostname.toLowerCase();

const IS_LOCAL =
  HOSTNAME === "localhost" ||
  HOSTNAME === "127.0.0.1" ||
  HOSTNAME.startsWith("192.168.") ||
  HOSTNAME.startsWith("10.");

const IS_TEST =
  HOSTNAME === "sonarapack-test.netlify.app" ||
  HOSTNAME.includes("sonarapack-test") ||
  HOSTNAME.includes("sonara-pack-beta");

const IS_MAIN = !IS_LOCAL && !IS_TEST;

const API_URLS = Object.freeze({
  local: `${window.location.protocol}//${window.location.hostname}:3001`,
  test: "https://sonara-pack-beta-1.onrender.com",
  main: "https://sonara-pack-beta.onrender.com"
});

let API_URL = IS_LOCAL
  ? API_URLS.local
  : IS_TEST
    ? API_URLS.test
    : API_URLS.main;

const SONARA_ENV = IS_LOCAL ? "local" : IS_TEST ? "test" : "main";

/* =========================================================
   SONARA API ROUTER — RENDER ONLY
   ---------------------------------------------------------
   - Local reste sur le serveur local :3001.
   - Test reste sur son service Render Test.
   - Main utilise uniquement Render Main.
   - Aucun failover externe n'est utilisé.
   - L'interface publique du routeur est conservée pour ne pas
     casser les pages qui utilisent getState(), ready() ou fetch().
========================================================= */
const SonaraApiRouter = (() => {
  const nativeFetch = window.fetch.bind(window);
  const ACTIVE_API = String(API_URL || "").replace(/\/+$/, "");

  // Nettoyage de l'ancien choix de route conservé dans les sessions
  // créées avant le passage à Render uniquement.
  try {
    sessionStorage.removeItem("sonaraMainApiRoute");
  } catch {
    // Le routage reste fonctionnel même si sessionStorage est indisponible.
  }

  function normalizeBase(value) {
    return String(value || "").trim().replace(/\/+$/, "");
  }

  function requestUrl(input) {
    if (typeof input === "string") return input;
    if (typeof URL !== "undefined" && input instanceof URL) return input.href;
    return input?.url || "";
  }

  function isKnownApiUrl(input) {
    try {
      const raw = requestUrl(input);
      if (!raw || !ACTIVE_API) return false;
      return new URL(raw, window.location.href).origin === new URL(ACTIVE_API).origin;
    } catch {
      return false;
    }
  }

  async function probe(base = ACTIVE_API, timeoutMs = 3500) {
    const normalized = normalizeBase(base || ACTIVE_API);
    if (!normalized) return { ok: false, status: 0, base: normalized };

    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await nativeFetch(`${normalized}/api/health`, {
        method: "GET",
        cache: "no-store",
        headers: { Accept: "application/json" },
        signal: controller.signal
      });
      const payload = await response.json().catch(() => null);
      return {
        ok: response.ok && payload?.ok === true,
        status: response.status,
        base: normalized,
        payload
      };
    } catch (error) {
      return { ok: false, status: 0, base: normalized, error };
    } finally {
      window.clearTimeout(timeout);
    }
  }

  function ready() {
    API_URL = ACTIVE_API;
    return Promise.resolve(ACTIVE_API);
  }

  async function routedFetch(input, init = {}) {
    // Plus de bascule de serveur : une requête destinée à l'API de
    // l'environnement courant reste toujours sur cette API.
    return nativeFetch(input, init);
  }

  function getState() {
    return Object.freeze({
      environment: SONARA_ENV,
      active: ACTIVE_API,
      primary: ACTIVE_API,
      backup: null,
      usingBackup: false,
      reason: IS_MAIN ? "render_only" : "single_environment"
    });
  }

  return Object.freeze({
    fetch: routedFetch,
    getState,
    isKnownApiUrl,
    probe,
    ready
  });
})();

window.SonaraApiRouter = SonaraApiRouter;
window.fetch = SonaraApiRouter.fetch;

const SonaraCommercial = (() => {
  const fallbackState = Object.freeze({
    environment: SONARA_ENV,
    confirmedByApi: false,
    libraryContinuityEnabled: false,
    mode: "PRE_V1",
    paymentsActive: false,
    bankAccessible: false,
    stripeEnabled: false,
    checkoutEnabled: false,
    freeAcquisitionEnabled: true,
    bankRequiredForPackCreation: false,
    paymentRequired: false
  });

  let state = fallbackState;
  let loadingPromise = null;

  function getState() {
    return state;
  }

  function isPreV1() {
    return state.mode === "PRE_V1";
  }

  function isCommercial() {
    return state.mode === "COMMERCIAL";
  }

  async function refresh() {
    if (loadingPromise) return loadingPromise;

    loadingPromise = (async () => {
      try {
        const response = await fetch(`${API_URL}/api/commercial-mode`, {
          method: "GET",
          cache: "no-store",
          headers: { Accept: "application/json" }
        });

        const data = await response.json().catch(() => ({}));

        if (!response.ok || !data?.mode) {
          throw new Error("Mode commercial indisponible.");
        }

        state = Object.freeze({
          ...fallbackState,
          ...data,
          confirmedByApi: true,
          environment: data.environment || SONARA_ENV
        });
      } catch (error) {
        console.warn("Mode commercial indisponible, sécurité PRE_V1 conservée :", error);
        state = fallbackState;
      } finally {
        loadingPromise = null;
      }

      return state;
    })();

    return loadingPromise;
  }

  function ready() {
    return refresh();
  }

  return Object.freeze({
    getState,
    isPreV1,
    isCommercial,
    ready,
    refresh
  });
})();

window.SonaraCommercial = SonaraCommercial;

/* =========================================================
   SONARA V2 — FEATURE GATE DE PRÉPARATION
   ---------------------------------------------------------
   - OFF par défaut dans Local / Test / Main.
   - PRE-V1 et V1 ne montent aucune fonction Sonara Sync.
   - V2_LANCEMENT=true = lancement OFFICIEL de la V2.
   - Avant ce lancement, le code V2 reste préparé mais inaccessible.
   - Sonara Sync et la Boutique artistes sont rangées derrière ce gate.
========================================================= */
const SonaraV2 = (() => {
  const fallbackState = Object.freeze({
    environment: SONARA_ENV,
    enabled: false,
    phase: "PREPARATION",
    version: "PRE_V2",
    syncEnabled: false,
    storeEnabled: false
  });

  let state = fallbackState;
  let loadingPromise = null;

  function getState() {
    return state;
  }

  function isEnabled() {
    return state.enabled === true;
  }

  function isSyncEnabled() {
    return state.enabled === true && state.syncEnabled === true;
  }

  function isStoreEnabled() {
    return state.enabled === true && state.storeEnabled === true;
  }

  async function refresh() {
    if (loadingPromise) return loadingPromise;

    loadingPromise = (async () => {
      try {
        const response = await fetch(`${API_URL}/api/v2-mode`, {
          method: "GET",
          cache: "no-store",
          headers: { Accept: "application/json" }
        });

        const data = await response.json().catch(() => ({}));
        if (!response.ok || typeof data?.enabled !== "boolean") {
          throw new Error("Mode V2 indisponible.");
        }

        state = Object.freeze({
          ...fallbackState,
          ...data,
          environment: data.environment || SONARA_ENV,
          enabled: data.enabled === true,
          syncEnabled: data.enabled === true && data.syncEnabled === true,
          storeEnabled: data.enabled === true && data.storeEnabled === true
        });
      } catch (error) {
        console.warn("Mode V2 indisponible, fonctionnalités V2 masquées :", error);
        state = fallbackState;
      } finally {
        loadingPromise = null;
      }

      return state;
    })();

    return loadingPromise;
  }

  function ready() {
    return refresh();
  }

  return Object.freeze({
    getState,
    isEnabled,
    isSyncEnabled,
    isStoreEnabled,
    ready,
    refresh
  });
})();

window.SonaraV2 = SonaraV2;

// L'écran d'entrée vérifie déjà /api/health. Il ne lance pas en parallèle
// /api/commercial-mode afin d'éviter plusieurs requêtes au réveil du serveur.
const IS_ENTRY_PAGE = /^\/(?:index\.html)?$/.test(window.location.pathname);
if (!IS_ENTRY_PAGE) {
  SonaraCommercial.refresh();
  SonaraV2.refresh();
}

console.info(`[Sonara API] ${SONARA_ENV} -> ${API_URL}`);

const SonaraSession = (() => {
  const TOKEN_KEY = "sonaraSessionToken";
  const BAN_TOKEN_KEY = "sonaraBanNoticeToken";
  const BAN_URL = "/app/pages/auth/inscription.html?mode=ban";
  let banCheck = null;
  let noticeToken = localStorage.getItem(BAN_TOKEN_KEY) || "";

  function redirectToBan() {
    if (location.pathname + location.search !== BAN_URL) location.replace(BAN_URL);
  }

  function leaveBanNotice(decision = "") {
    if (location.pathname === BAN_URL.split("?")[0] &&
        new URLSearchParams(location.search).get("mode") === "ban") {
      if (decision) sessionStorage.setItem("sonaraModerationOutcome", decision);
      location.replace("/app/pages/auth/inscription.html");
    }
  }

  async function checkBanNotice() {
    if (!IS_LOCAL) return null;
    if (banCheck) return banCheck;
    const token = localStorage.getItem(BAN_TOKEN_KEY) || noticeToken || getToken();
    if (!token) return null;
    banCheck = (async () => {
      const res = await routedFetch(`${API_URL}/api/auth/ban-notice`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
        signal: AbortSignal.timeout(6000)
      });
      if (res.status === 200 || res.status === 204) {
        const decision = res.status === 200 ? (await res.json()).code : "";
        const storedNoticeToken = localStorage.getItem(BAN_TOKEN_KEY);
        if ((storedNoticeToken || noticeToken) === token) {
          noticeToken = "";
          if (storedNoticeToken === token) localStorage.removeItem(BAN_TOKEN_KEY);
          leaveBanNotice(decision);
        }
        return null;
      }
      if (res.status !== 403) throw new Error("Vérification du bannissement indisponible.");
      const notice = await res.json();
      if (notice.code !== "ACCOUNT_BANNED") return null;
      noticeToken = token;
      localStorage.setItem(BAN_TOKEN_KEY, token);
      clear();
      redirectToBan();
      return notice;
    })().finally(() => { banCheck = null; });
    return banCheck;
  }

  if (IS_LOCAL) {
    const pollBan = () => { void checkBanNotice().catch(() => {}); };
    setInterval(() => { if (!document.hidden) pollBan(); }, 2500);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) pollBan(); });
    window.addEventListener("pageshow", pollBan);
    window.addEventListener("storage", event => {
      if (event.key !== BAN_TOKEN_KEY) return;
      if (event.newValue) {
        noticeToken = event.newValue;
        redirectToBan();
      } else if (event.oldValue && noticeToken === event.oldValue) {
        pollBan();
      }
    });
  }
  // À ce stade window.fetch utilise uniquement l'API de l'environnement courant.
  const routedFetch = window.fetch.bind(window);

  function getToken() {
    const persistentToken = localStorage.getItem(TOKEN_KEY);
    if (persistentToken) {
      return persistentToken;
    }

    // Migre sans déconnexion les sessions créées avant le retour
    // de la reconnexion persistante.
    const temporaryToken = sessionStorage.getItem(TOKEN_KEY);
    if (temporaryToken) {
      localStorage.setItem(TOKEN_KEY, temporaryToken);
      sessionStorage.removeItem(TOKEN_KEY);
    }

    return temporaryToken || "";
  }

  function persist(sessionToken, profile) {
    if (sessionToken) {
      localStorage.setItem(TOKEN_KEY, sessionToken);
      sessionStorage.removeItem(TOKEN_KEY);
    }

    if (profile) {
      localStorage.setItem("sonaraProfile", JSON.stringify(profile));
      localStorage.setItem("sonaraProfileCreated", "true");
    }
  }

  function clear() {
    sessionStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem("sonaraKnownAccounts");
    localStorage.removeItem("sonaraProfile");
    localStorage.removeItem("sonaraProfileCreated");
    localStorage.removeItem("sonaraKnownAccounts");
  }

  function targetsSonaraApi(input) {
    if (window.SonaraApiRouter?.isKnownApiUrl) {
      return window.SonaraApiRouter.isKnownApiUrl(input);
    }

    try {
      const requestUrl =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.href
            : input?.url;

      return Boolean(
        requestUrl &&
        new URL(requestUrl, window.location.href).origin ===
          new URL(API_URL).origin
      );
    } catch {
      return false;
    }
  }

  window.fetch = (input, init = {}) => {
    const token = getToken();

    if (!token || !targetsSonaraApi(input)) {
      return routedFetch(input, init);
    }

    const headers = new Headers(
      init.headers ||
      (
        typeof Request !== "undefined" &&
        input instanceof Request
          ? input.headers
          : undefined
      )
    );

    if (!headers.has("Authorization")) {
      headers.set("Authorization", `Bearer ${token}`);
    }

    return routedFetch(input, {
      ...init,
      headers
    });
  };

  async function logout() {
    const token = getToken();

    try {
      if (token) {
        await routedFetch(`${API_URL}/api/auth/logout`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`
          }
        });
      }
    } catch (error) {
      console.warn("Fermeture de session distante impossible :", error);
    } finally {
      clear();
    }
  }

  async function restore(profile) {
    const userId = String(profile?.userId || "");
    const accountId = String(
      profile?.accountId ||
      profile?.id ||
      ""
    );
    const mail = String(profile?.mail || "");

    if (!userId || !accountId || !mail) {
      return null;
    }

    const response = await routedFetch(
      `${API_URL}/api/auth/restore`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          userId,
          accountId,
          mail
        })
      }
    );

    if (!response.ok) {
      return null;
    }

    const data = await response.json();

    if (!data.sessionToken || !data.profile) {
      return null;
    }

    persist(data.sessionToken, data.profile);
    return data.profile;
  }

  return Object.freeze({
    clear,
    getToken,
    checkBanNotice,
    logout,
    persist,
    restore
  });
})();

window.SonaraSession = SonaraSession;

/* =========================================================
   ORGANIC JOURNEY LOADER
   Additif uniquement : charge le tracker sur toutes les pages
   qui utilisent déjà config.js, sans modifier leur logique.
========================================================= */
(() => {
  if (window.__SONARA_ORGANIC_ATTRIBUTION_ACTIVE__ === true) return;
  if (document.querySelector('script[data-sonara-organic-attribution="true"]')) return;

  const script = document.createElement("script");
  script.src = "/app/js/growth/organic-attribution.js?v=organic-acquisition-internal-v2";
  script.async = true;
  script.dataset.sonaraOrganicAttribution = "true";
  (document.head || document.documentElement).appendChild(script);
})();
