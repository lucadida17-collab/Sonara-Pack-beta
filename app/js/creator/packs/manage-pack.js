"use strict";

const managePackRoot = document.getElementById("managePackRoot");
window.SonaraKeyboardFlow?.install({getRoot:()=>managePackRoot.querySelector("[data-manage-panel-content]:not([hidden])")||managePackRoot,getNext:()=>managePackRoot.querySelector("[data-edit-next]:not([hidden])")});
const managePackParams = new URLSearchParams(window.location.search);
const managePackId = managePackParams.get("id");
const MANAGE_PACK_MIN_LOADING_TIME = 450;
const MANAGE_PACK_REQUEST_TIMEOUT = 60000;
const managePackLoadingStartedAt = Date.now();

const MANAGE_PACK_PERMISSIONS = [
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
  ["unlimitedProjects", "Projets illimités", "La licence n’impose pas de limite de projets." ]
];

const MANAGE_PACK_RESTRICTIONS = [
  ["standaloneResale", "Revente isolée", "Interdiction de revendre les sons seuls ou presque inchangés."],
  ["redistribution", "Partage ou redistribution", "Interdiction de partager le pack ou ses fichiers sources."],
  ["musicPlatformUpload", "Upload musical autonome", "Interdiction de publier les sons seuls comme morceau sur une plateforme musicale."],
  ["contentIdRegistration", "Enregistrement Content ID", "Interdiction d’enregistrer les sons seuls dans un système de revendication automatique."],
  ["sublicensing", "Sous-licence", "Interdiction de revendre ou transférer la licence à une autre personne."],
  ["misleadingOwnership", "Fausse propriété", "Interdiction de prétendre être l’auteur original des sons." ]
];

const MANAGE_PACK_DEFAULT_LICENSE = {
  template: "sonara-standard",
  version: 1,
  name: "Licence standard Sonara",
  creditRequired: false,
  permissions: Object.fromEntries(MANAGE_PACK_PERMISSIONS.map(([key]) => [key, true])),
  restrictions: Object.fromEntries(MANAGE_PACK_RESTRICTIONS.map(([key]) => [key, true])),
  customPermissions: [],
  customRestrictions: [],
  customTerms: ""
};

function managePackEscape(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function managePackProfile() {
  try {
    return JSON.parse(localStorage.getItem("sonaraProfile") || "null");
  } catch {
    return null;
  }
}

function managePackAccountId() {
  const profile = managePackProfile();
  return profile?.accountId || profile?.id || profile?.userId || null;
}

function managePackMediaUrl(value) {
  if (!value) return "";
  if (/^(https?:|blob:|data:)/i.test(String(value))) return String(value);
  return `${API_URL}/uploads/${String(value).replace(/^\/+/, "")}`;
}

const SONARA_MANAGE_USAGES = [
 ["cinematic_emotion","Cinématique & Émotion","cinema"],["vlog_lifestyle","Vlog & Lifestyle","vlog"],
 ["documentary_suspense","Documentaire & Suspense","documentary"],["urban_energy","Urbain & Énergie","urban"],
 ["podcast_chill","Podcast & Chill","podcast"],["gaming_tech","Gaming & Tech","gaming"],["intro_transition","Intro & Transition","intro"]
];
function manageTrackDuration(track) {
  const d=Math.round(Number(track.audioDuration || track.duration)||0);
  return d>0 ? Math.floor(d/60)+":"+String(d%60).padStart(2,"0") : "—";
}
function manageTrackIdentity(pack,track,index) {
  const cover=managePackMediaUrl(track.coverPack || pack.coverPack);
  return '<span class="manage-track-number">#'+(index+1)+'</span><span class="manage-track-cover">'+(cover?'<img src="'+managePackEscape(cover)+'" alt="">':'<i data-lucide="music"></i>')+'</span><span class="manage-track-text"><strong>'+managePackEscape(track.title || "Morceau")+'</strong><small>'+managePackEscape(track.artist || pack.artist || "")+'</small></span><span class="manage-track-duration">'+manageTrackDuration(track)+'</span>';
}
function updateManageSonaraRange(control) {
  const min=Number(control.min)||0,max=Number(control.max)||0,value=Number(control.value)||0;
  control.style.setProperty("--range-fill",(max>min?Math.max(0,Math.min(100,(value-min)*100/(max-min))):0)+"%");
}
function manageEditTrackMarkup(pack,track,index) {
  const d=Math.max(0,Number(track.audioDuration || track.duration)||0);
  const start=Math.max(0,Number(track.listeningStart)||0);
  const end=Number(track.listeningEnd)>0?Number(track.listeningEnd):d;
  return '<article class="manage-edit-item"><button type="button" class="manage-sonara-track" data-edit-track aria-expanded="false">'+manageTrackIdentity(pack,track,index)+'<i data-lucide="chevron-down"></i></button><div class="manage-edit-track" data-edit-track-panel hidden><label class="manage-flow-field"><span>Titre du morceau</span><input name="trackTitle_'+index+'" maxlength="70" required value="'+managePackEscape(track.title || "")+'"></label><div class="manage-flow-range" data-edit-range="'+index+'" data-total="'+d+'"><strong>Écoute intégrale</strong><small>Les repères ne modifient pas le fichier téléchargé.</small><label>Début <output data-edit-start-label>'+start.toFixed(2)+' s</output><input type="range" min="0" max="'+Math.max(0,end-.1)+'" step=".01" value="'+start+'" data-edit-start '+(d?"":"disabled")+'></label><label>Fin <output data-edit-end-label>'+end.toFixed(2)+' s</output><input type="range" min="'+Math.min(d,start+.1)+'" max="'+d+'" step=".01" value="'+end+'" data-edit-end '+(d?"":"disabled")+'></label><input type="hidden" name="listeningStart_'+index+'" value="'+start+'"><input type="hidden" name="listeningEnd_'+index+'" value="'+(track.listeningEnd==null?"":end)+'"><button class="manage-flow-action" type="button" data-edit-reset>Revenir au morceau entier</button></div><div class="manage-flow-upload"><input id="manage-track-file-'+index+'" type="file" name="trackAudio_'+index+'" accept=".mp3,audio/mpeg" class="manage-flow-file"><label for="manage-track-file-'+index+'" class="manage-upload-button"><i data-lucide="upload-cloud"></i><span><strong>Remplacer le fichier MP3</strong><small data-edit-filename>Conserver le fichier actuel</small></span><i data-lucide="chevron-right"></i></label><small>Un remplacement du MP3 demande une nouvelle validation.</small></div></div></article>';
}


function manageUsageCards(current, attribute) {
  return SONARA_MANAGE_USAGES.map(([id,label,art])=>'<button type="button" class="creator-explorer-card tone-'+art+'" '+attribute+'="'+id+'" aria-pressed="'+String(current===id)+'"><img loading="lazy" class="creator-explorer-category-art" src="/assets/image/explorer/'+art+'.jpg" alt=""><strong>'+managePackEscape(label)+'</strong><span>Choisir cette situation</span></button>').join("");
}
function manageSituationMarkup(pack) {
  const assignments = new Map((Array.isArray(pack.creator_track_usages)?pack.creator_track_usages:[]).map(item=>[String(item.trackId),item.usage]));
  const tracks = (Array.isArray(pack.tracks)?pack.tracks:[]).map((track,index)=>{
    const id=String(track.id??"");
    if(!id)return "";
    const usage=assignments.get(id)||"";
    return '<article class="manage-edit-item" data-track-situation-id="'+managePackEscape(id)+'"><button type="button" class="manage-sonara-track" data-track-situation-open aria-expanded="false">'+manageTrackIdentity(pack,track,index)+'<i data-lucide="chevron-down"></i></button><div class="manage-track-situation-body" data-track-situation-panel hidden><p><strong data-track-situation-label>'+managePackEscape(SONARA_MANAGE_USAGES.find(u=>u[0]===usage)?.[1]||"Situation du pack")+'</strong></p><button class="manage-flow-action" type="button" data-track-usage="" aria-pressed="'+String(!usage)+'">Utiliser la situation du pack</button><div class="creator-explorer-grid">'+manageUsageCards(usage,"data-track-usage")+'</div></div></article>';
  }).join("");
  return '<section class="manage-preview-settings manage-situation" data-manage-panel-content="situation" hidden><header><p class="manage-pack-eyebrow">EXPLORER · VERSION BÊTA</p><h2>Situation du pack</h2><p>Choisissez la situation principale du pack. Vous pouvez également préciser une situation pour certaines tracks, sans séparer le pack dans Explorer.</p></header><div class="manage-situation-picker"><div class="creator-explorer-grid">'+manageUsageCards(pack.creator_usage,"data-situation-choice")+'</div><h3>Situations des tracks · facultatif</h3><p>Par défaut, chaque track reprend la situation du pack. Ouvrez une track pour lui attribuer une autre situation.</p><div class="manage-situation-tracks">'+tracks+'</div><label class="manage-situation-attestation"><input type="checkbox" data-situation-attest '+(pack.creator_attestation===true?"checked":"")+'> Je certifie que ce pack est conçu pour la création de contenu et sans tag vocal de producteur.</label><button type="button" class="manage-edit-submit" data-situation-save disabled>Enregistrer les situations</button></div></section>';
}

function managePackStatusLabel(status) {
  return {
    draft: "Brouillon",
    pending: "En attente de modération",
    approved: "Publié",
    rejected: "Refusé",
    suspended: "Suspendu",
    archived: "Archivé"
  }[String(status || "draft").toLowerCase()] || "Brouillon";
}

function bindManagePackChannels(panel, packId) {
  if (!panel) return;
  const status = panel.querySelector("[data-channels-status]");
  const list = panel.querySelector("[data-channels-list]");
  const help = panel.querySelector("[data-channels-help]");
  const labels = {youtube: "YouTube", tiktok: "TikTok", instagram: "Instagram", twitch: "Twitch"};
  const date = new Intl.DateTimeFormat("fr-FR", {dateStyle: "long", timeZone: "UTC"});
  let revision = 0;
  panel.addEventListener("toggle", async () => {
    if (!panel.open) return;
    const run = ++revision;
    list.replaceChildren();
    help.replaceChildren();
    help.hidden = true;
    status.textContent = "Chargement…";
    try {
      const api = await managePackWaitForApi();
      const response = await fetch(api + "/api/creator/packs/" + encodeURIComponent(packId) + "/licensed-channels",
        { headers: {Accept: "application/json"}, cache: "no-store", signal: AbortSignal.timeout(9000) });
      const result = await managePackReadJson(response);
      if (run !== revision) return;
      if (!response.ok || !Array.isArray(result.channels)) throw new Error("Liste indisponible. Réessaie.");
      const youtube = new Set();
      for (const channel of result.channels) {
        if (!Object.hasOwn(labels, channel.platform)) continue;
        const li = document.createElement("li");
        const scope = channel.scope === "track" ? "Morceau : " + (channel.trackTitle || "titre non archivé") : "Pack complet";
        const expires = channel.expiresAt ? " · Jusqu’au " + date.format(new Date(channel.expiresAt)) : "";
        li.textContent = labels[channel.platform] + " · " + scope + expires + " · " + channel.url;
        list.append(li);
        if (channel.platform === "youtube") youtube.add(channel.url);
      }
      status.textContent = list.children.length ? "Chaînes vérifiées que les titulaires ont choisi de partager." : "Aucune chaîne vérifiée et partagée pour ce pack.";
      if (youtube.size) {
        const heading = document.createElement("h3");
        heading.textContent = "Content ID · Liste blanche YouTube";
        const note = document.createElement("p");
        note.textContent = "Pour l’artiste ou le distributeur habilité uniquement. Une mise en liste blanche concerne la chaîne, pas seulement ce pack, et ne retire pas les réclamations existantes. Pour un morceau ou une durée limitée, privilégie le traitement de la réclamation au cas par cas.";
        const link = document.createElement("a");
        link.href = "https://support.google.com/youtube/answer/6070344?hl=fr";
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = "Guide officiel YouTube";
        const draft = document.createElement("textarea");
        draft.readOnly = true;
        draft.rows = Math.min(5, youtube.size);
        draft.setAttribute("aria-label", "Liens de chaînes YouTube à copier");
        draft.value = [...youtube].join("\n");
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = "Copier les liens YouTube";
        button.addEventListener("click", async () => {
          try { await navigator.clipboard.writeText(draft.value); }
          catch { draft.focus(); draft.select(); }
        });
        help.append(heading, note, link, draft, button);
        help.hidden = false;
      }
    } catch (error) {
      if (run === revision) status.textContent = "Impossible de charger les chaînes. Ferme puis rouvre cette section.";
    }
  });
}

function managePackCloneLicense(value) {
  const source = value && typeof value === "object" ? value : {};
  return {
    ...MANAGE_PACK_DEFAULT_LICENSE,
    ...source,
    permissions: {
      ...MANAGE_PACK_DEFAULT_LICENSE.permissions,
      ...(source.permissions || {})
    },
    restrictions: {
      ...MANAGE_PACK_DEFAULT_LICENSE.restrictions,
      ...(source.restrictions || {})
    },
    customPermissions: Array.isArray(source.customPermissions) ? source.customPermissions : [],
    customRestrictions: Array.isArray(source.customRestrictions) ? source.customRestrictions : []
  };
}

async function managePackWaitForApi(timeout = 5000) {
  const startedAt = Date.now();
  while (typeof API_URL === "undefined" || !API_URL) {
    if (Date.now() - startedAt > timeout) throw new Error("Configuration API indisponible.");
    await new Promise((resolve) => window.setTimeout(resolve, 40));
  }
  return API_URL;
}

async function managePackReadJson(response) {
  const text = await response.text();
  if (!text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`Réponse serveur invalide (${response.status}).`);
  }
}

function managePackToast(message, type = "success", exact = false) {
  const toast = document.createElement("div");
  toast.className = `manage-pack-toast manage-pack-toast-${type}`;
  if (exact) toast.setAttribute("data-i18n-whole-text", "");
  toast.textContent = message;
  document.body.appendChild(toast);
  if (exact) window.SonaraI18n?.refresh?.();
  requestAnimationFrame(() => toast.classList.add("show"));
  window.setTimeout(() => {
    toast.classList.remove("show");
    window.setTimeout(() => toast.remove(), 260);
  }, 3300);
}

const MANAGE_PACK_LICENSE_PLATFORMS = [["youtube","YouTube",""],["tiktok","TikTok",""],["instagram","Instagram",""],["twitch","Twitch",""]];

function managePackCheckboxGroup(items, values, type) {
  return items.map(([key, title, description]) => `
    <label class="license-choice ${values[key] ? "is-active" : ""}">
      <input type="checkbox" name="${type}_${key}" ${values[key] ? "checked" : ""}>
      <span class="license-choice-icon"><i data-lucide="${type === "restriction" ? "ban" : "check"}"></i></span>
      <span>
        <strong>${managePackEscape(title)}</strong>
        <small>${managePackEscape(description)}</small>
      </span>
    </label>
  `).join("");
}

function managePackLineList(value) {
  return (Array.isArray(value) ? value : [])
    .map((item) => String(item || "").trim())
    .filter(Boolean)
    .join("\n");
}

function managePackFormLicense(form) {
  const data = new FormData(form);
  return {
    template: "sonara-standard",
    name: String(data.get("licenseName") || "Licence standard Sonara").trim(),
    creditRequired: data.get("creditRequired") === "on",
    permissions: Object.fromEntries(
      MANAGE_PACK_PERMISSIONS.map(([key]) => [key, data.get(`permission_${key}`) === "on"])
    ),
    restrictions: Object.fromEntries(
      MANAGE_PACK_RESTRICTIONS.map(([key]) => [key, data.get(`restriction_${key}`) === "on"])
    ),
    ...(form.querySelector("[data-license-platforms]") ? {
      allowedPlatforms: MANAGE_PACK_LICENSE_PLATFORMS.map(([key]) => key).filter(key => data.has("platform_" + key))
    } : {}),
    customPermissions: String(data.get("customPermissions") || "")
      .split("\n").map((item) => item.trim()).filter(Boolean),
    customRestrictions: String(data.get("customRestrictions") || "")
      .split("\n").map((item) => item.trim()).filter(Boolean),
    customTerms: String(data.get("customTerms") || "").trim()
  };
}

function managePackPreviewItems(items, values, customItems) {
  return [
    ...items.filter(([key]) => values[key]).map(([, title]) => title),
    ...(Array.isArray(customItems) ? customItems : [])
  ];
}

function updateManagePackLicensePreview(form, version = 1) {
  const license = managePackFormLicense(form);
  if (form.dataset.localLicenseReview === "true") window.SonaraLocalLicenseValidation.show(form, window.SonaraLocalLicenseValidation.issues(license));
  const permissions = managePackPreviewItems(
    MANAGE_PACK_PERMISSIONS,
    license.permissions,
    license.customPermissions
  );
  const restrictions = managePackPreviewItems(
    MANAGE_PACK_RESTRICTIONS,
    license.restrictions,
    license.customRestrictions
  );

  const preview = document.querySelector(".license-live-preview");
  if (!preview) return;

  preview.innerHTML = `
    <div class="license-preview-head">
      <span><i data-lucide="shield-check"></i>Licence v${Number(version || 1)}</span>
      <strong ${form.dataset.localLicenseReview === "true" && license.name !== "Licence standard Sonara" ? "data-user-content" : ""}>${managePackEscape(license.name || "Licence Sonara")}</strong>
    </div>
    <div class="license-preview-columns">
      <section>
        <h3><i data-lucide="circle-check-big"></i>Vous pouvez</h3>
        <ul>${permissions.length
          ? permissions.map((item, index) => `<li ${form.dataset.localLicenseReview === "true" && index >= MANAGE_PACK_PERMISSIONS.filter(([key]) => license.permissions[key]).length ? "data-user-content" : ""}>${managePackEscape(item)}</li>`).join("")
          : "<li>Aucune permission sélectionnée.</li>"}</ul>
      </section>
      <section class="is-restricted">
        <h3><i data-lucide="circle-slash-2"></i>Interdit</h3>
        <ul>${restrictions.length
          ? restrictions.map((item, index) => `<li ${form.dataset.localLicenseReview === "true" && index >= MANAGE_PACK_RESTRICTIONS.filter(([key]) => license.restrictions[key]).length ? "data-user-content" : ""}>${managePackEscape(item)}</li>`).join("")
          : "<li>Aucune restriction supplémentaire.</li>"}</ul>
      </section>
    </div>
    ${license.creditRequired ? `<p class="license-preview-credit"><i data-lucide="at-sign"></i>Crédit de l’artiste obligatoire.</p>` : ""}
    ${license.customTerms ? `<p class="license-preview-terms" data-user-content>${managePackEscape(license.customTerms)}</p>` : ""}
  `;
  if (window.lucide) lucide.createIcons();
}

function bindManagePackChoiceStates(form) {
  form.querySelectorAll(".license-choice input").forEach((input) => {
    input.addEventListener("change", () => {
      input.closest(".license-choice")?.classList.toggle("is-active", input.checked);
      updateManagePackLicensePreview(form, form.dataset.licenseVersion);
    });
  });

  form.querySelectorAll("input, textarea").forEach((field) => {
    field.addEventListener("input", () => {
      updateManagePackLicensePreview(form, form.dataset.licenseVersion);
    });
  });
}

async function loadManagePackModerationRequest(pack) {
  const accountId = managePackAccountId();
  if (!accountId || !pack?.id) return;
  try {
    const response = await fetch(`${API_URL}/api/packs/${encodeURIComponent(pack.id)}/moderation-request?accountId=${encodeURIComponent(accountId)}`, { cache: "no-store" });
    if (!response.ok) return;
    const data = await response.json();
    const openRequest = [...(data.requests || [])].reverse().find((item) => item?.status === "open");
    if (!openRequest) return;
    const hero = managePackRoot.querySelector(".manage-pack-hero");
    if (!hero) return;
    const section = document.createElement("section");
    section.className = "manage-pack-moderation-request";
    section.innerHTML = `
      <div><p class="manage-pack-eyebrow">MODÉRATION · INFORMATIONS REQUISES</p><h2>${managePackEscape(openRequest.question || "La modération demande des informations supplémentaires.")}</h2><small>Ta réponse sera conservée dans l’historique de review du pack.</small></div>
      <form><textarea name="response" maxlength="2200" required placeholder="Réponds précisément sur ton processus de création ou les justificatifs demandés."></textarea><button type="submit">Envoyer la réponse</button></form>`;
    hero.insertAdjacentElement("afterend", section);
    section.querySelector("form").addEventListener("submit", async (event) => {
      event.preventDefault();
      const form = event.currentTarget; const button = form.querySelector("button");
      button.disabled = true;
      try {
        const send = await fetch(`${API_URL}/api/packs/${encodeURIComponent(pack.id)}/moderation-response`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ accountId, response: form.response.value })
        });
        const result = await managePackReadJson(send);
        if (!send.ok) throw new Error(result.message || "Réponse non enregistrée.");
        section.remove(); managePackToast("Réponse envoyée à la modération.");
      } catch (error) { managePackToast(error.message, "error"); button.disabled = false; }
    });
  } catch {}
}

function renderManagePack(pack) {
  const isLocalV1Review = pack.localV1LicenseReviewEnabled === true;
  const durationEnabled = isLocalV1Review && ["", "audio"].includes(String(pack.contentType||"audio").toLowerCase()) && Boolean(window.SonaraLicenseDuration);
  const license = managePackCloneLicense(isLocalV1Review && pack.localV1LicenseReview?.scope === "update" ? pack.localV1LicenseReview.license : pack.license);
  const title = pack.title || pack.name || "Pack sans titre";
  const status = String(pack.status || "draft").toLowerCase();
  const cover = managePackMediaUrl(pack.coverPack);
  if (cover) document.body.style.setProperty("--manage-cover-bg", "url("+JSON.stringify(cover)+")");

  managePackRoot.innerHTML = `
    <header class="manage-pack-topbar">
      <button class="manage-pack-back" type="button">
        <i data-lucide="arrow-left"></i>
        Mes packs
      </button>
      <div class="manage-pack-top-actions">
        ${status === "approved" ? `
          <button class="manage-pack-view" type="button">
            <i data-lucide="external-link"></i>
            Voir côté acheteur
          </button>` : ""}
      </div>
    </header>

    <section class="manage-pack-hero">
      <div class="manage-pack-cover sonara-pack-book-card">
        ${cover ? `<img class="sonara-pack-book-surface" src="${managePackEscape(cover)}" data-sonara-book-cover="${managePackEscape(cover)}" alt="" data-i18n-ignore>` : `<i data-lucide="package"></i>`}
      </div>
      <div>
        <p class="manage-pack-eyebrow">PARAMÈTRES DU PACK</p>
        <h1 data-user-content>${managePackEscape(title)}</h1>
        <div class="manage-pack-meta">
          <span class="manage-pack-status status-${managePackEscape(status)}">${managePackEscape(managePackStatusLabel(status))}</span>
          <span><i data-lucide="${["midi", "daw"].includes(String(pack.contentType || "audio").toLowerCase()) ? "file-cog" : "music-2"}"></i>${["midi", "daw"].includes(String(pack.contentType || "audio").toLowerCase()) ? `${Number(pack.resourceCount || pack.resources?.length || 0)} ressources` : `${Number(pack.trackCount || pack.tracks?.length || 0)} tracks`}</span>
          <span><i data-lucide="shield-check"></i>Licence v${Number(pack.license?.version || 1)}</span>
        </div>
      </div>
    </section>

    <nav class="manage-pack-options" aria-label="Paramètres du pack">
      ${String(pack.contentType || "audio").toLowerCase() === "audio" ? `<button type="button" class="manage-option" data-manage-panel="preview"><i data-lucide="music-2"></i><strong>Temps fort</strong><small>Choisir les 30 secondes et écouter les fondus</small></button>` : ""}
      <button type="button" class="manage-option" data-manage-panel="license"><i data-lucide="shield-check"></i><strong>Licence</strong><small>Configurer les droits d'utilisation</small></button>
      <button type="button" class="manage-option" data-manage-panel="edit"><i data-lucide="pencil"></i><strong>Modifier le pack</strong><small>Titre, prix et versions audio</small></button>
      ${String(pack.contentType || "audio").toLowerCase() === "audio" ? `<button type="button" class="manage-option" data-manage-panel="situation"><i data-lucide="compass"></i><strong>Situation</strong><small>Ajouter ou modifier la situation dans Explorer</small></button>` : ""}
      ${status === "approved" ? `<button type="button" class="manage-option" data-manage-share><i data-lucide="share-2"></i><strong>Partager</strong><small>Obtenir le lien public du pack</small></button>` : ""}
      ${status === "rejected" ? `<button type="button" class="manage-option" data-manage-decline><i data-lucide="archive"></i><strong>Ne pas contester</strong><small>Retirer ce pack refusé</small></button>` : ""}
      ${["draft", "rejected"].includes(status) ? `<button type="button" class="manage-option" data-manage-publish><i data-lucide="send"></i><strong>${pack.wasPublished || pack.publishedAt ? "Republier" : "Envoyer à la modération"}</strong><small>Soumettre les changements à Sonara</small></button>` : ""}
    </nav>

    <section class="manage-preview-settings" data-manage-panel-content="edit" hidden>
      <header><p class="manage-pack-eyebrow">MODIFIER LE PACK</p><h2>Modifier les informations</h2><p>Les repères d’écoute intégrale s’appliquent sans modération. Remplacer un MP3 remet ses repères à zéro et demande une nouvelle validation.</p></header>
      <form class="manage-pack-edit-form" novalidate>
        <div class="manage-edit-flow-progress" aria-label="Étapes de modification">
          <button type="button" data-edit-go="0" aria-current="step"><span>01</span> Pack</button>
          <button type="button" data-edit-go="1"><span>02</span> Morceaux</button>
          <button type="button" data-edit-go="2"><span>03</span> Vérifier</button>
        </div>
        <section data-edit-step="0" class="manage-edit-flow-step">
          <h3>Identité du pack</h3>
          <div class="manage-edit-identity">
            ${cover ? `<img class="manage-flow-cover" src="${managePackEscape(cover)}" alt="">` : ""}
            <div class="manage-edit-fields">
              <label class="manage-flow-field"><span>Nom du pack</span><input type="text" name="title" maxlength="70" required value="${managePackEscape(title)}"></label>
              <label class="manage-flow-field"><span>Prix du pack</span><input name="price" inputmode="decimal" placeholder="${managePackEscape(pack.price || "Gratuit")}"><small>Laissez vide pour conserver le prix existant.</small></label>
            </div>
          </div>
        </section>
        <section data-edit-step="1" class="manage-edit-flow-step" hidden>
          <h3>Vos morceaux</h3><p>Choisissez le titre à modifier. Les autres restent intacts.</p>
          <div class="manage-edit-tracks">${(pack.tracks || []).map((track,index)=>manageEditTrackMarkup(pack,track,index)).join("")}</div>
        </section>
        <section data-edit-step="2" class="manage-edit-flow-step" hidden>
          <h3>Vérifier les modifications</h3>
          <div class="manage-flow-summary" data-edit-summary></div>
          <label class="manage-audio-rights-confirmation" hidden><input type="checkbox" name="rightsDeclarationAccepted"><span>Je confirme disposer des droits nécessaires pour publier et licencier ce contenu sur Sonara Pack.</span></label>
          <p>Les repères d’écoute ne modifient pas le téléchargement. Les nouveaux fichiers sont soumis à une nouvelle validation.</p>
        </section>
        <div class="manage-edit-flow-actions"><button type="button" class="manage-flow-action" data-edit-back hidden><i data-lucide="chevron-left"></i>Retour</button><button type="button" class="manage-edit-submit" data-edit-next>Continuer <i data-lucide="chevron-right"></i></button><button type="submit" class="manage-edit-submit" data-edit-finish hidden>Enregistrer les modifications</button></div>
      </form>
    </section>

    ${String(pack.contentType || "audio").toLowerCase() === "audio" ? manageSituationMarkup(pack) : ""}
    <section class="manage-preview-settings" data-manage-panel-content="preview" hidden>
      <header><p class="manage-pack-eyebrow">PRÉVIEW · PRE-V1</p><h2>Choisir le temps fort</h2><p>Les 30 secondes entendues par l'acheteur, avec un fondu d'ouverture et de fin de 5 secondes.</p></header>
      ${(pack.tracks || []).map((track,index) => {
        const duration = Math.max(0, Number(track.audioDuration || track.duration) || 0);
        const length = Math.min(30, duration || 30);
        const max = Math.max(0, duration - length);
        const start = Math.min(max, Math.max(0, Number(track.previewStart) || 0));
        const manual = track.previewMode === "manual";
        return `<article class="manage-preview-track" data-track-id="${managePackEscape(track.id)}" data-duration="${duration}">
          <button type="button" class="manage-sonara-track manage-preview-head" data-preview-expand aria-expanded="false">${manageTrackIdentity(pack,track,index)}<span data-preview-status>${manual ? "Choix artiste" : "Automatique"}</span><i data-lucide="chevron-down"></i></button>
          <div class="manage-preview-controls" hidden>
          <div class="manage-preview-modes">
            <label><input type="radio" name="mode_${managePackEscape(track.id)}" value="auto" ${manual ? "" : "checked"}> Laisser Sonara choisir</label>
            <label><input type="radio" name="mode_${managePackEscape(track.id)}" value="manual" ${manual ? "checked" : ""}> Choisir moi-même</label>
          </div>
          <div class="manage-preview-manual" ${manual ? "" : "hidden"}>
            <div class="manage-preview-time"><span>Début du passage</span><strong data-preview-time>${start.toFixed(1)} s → ${(start + length).toFixed(1)} s</strong></div>
            <input type="range" data-preview-range min="0" max="${max}" step="0.1" value="${start}" aria-label="Début du passage">
            <div class="manage-start-controls"><span>Seconde de départ</span><button type="button" data-start-step="-1" aria-label="Reculer d’une seconde"><i data-lucide="minus"></i></button><input type="number" data-preview-number aria-label="Seconde de départ" min="0" max="${max}" step="0.1" value="${start}"><button type="button" data-start-step="1" aria-label="Avancer d’une seconde"><i data-lucide="plus"></i></button></div>
            <div class="artist-preview-track track-row"><div class="track-title-column"><div class="track-card">${track.coverPack || pack.coverPack ? `<img class="track-cover" src="${managePackEscape(managePackMediaUrl(track.coverPack || pack.coverPack))}" alt="">` : ""}<button class="track-btn-play" type="button" data-preview-toggle aria-label="Écouter les 30 secondes avec fondus"><i data-lucide="play"></i></button></div><div class="track-text"><p class="track-title">${managePackEscape(track.title || "Morceau")}</p><p class="track-artist">${managePackEscape(track.artist || pack.artist || "")}</p></div></div><span class="artist-preview-badge">30 s</span><div class="artist-preview-progress"><span data-preview-elapsed>0:00</span><input type="range" min="0" max="30" step="0.1" value="0" data-preview-progress aria-label="Progression de l’extrait"><span data-preview-total>0:30</span></div></div><audio preload="none" data-preview-audio hidden></audio>
          </div>
          <div class="manage-preview-footer"><small data-preview-help>${manual ? "Choix personnel prioritaire sur la modération." : "Le modérateur peut ajuster le temps fort automatique."}</small><button type="button" data-preview-save>Enregistrer</button></div>
          </div>
        </article>`;
      }).join("")}
    </section>

    <section class="manage-pack-layout" data-manage-panel-content="license" hidden>
      <form class="license-editor" data-local-license-review="${isLocalV1Review}" data-license-version="${Number(license.version || 1)}">
        <div class="license-section-heading">
          <div>
            <p class="manage-pack-eyebrow">LICENCE DU PACK</p>
            <h2>Définir les droits accordés</h2>
            <p>${["midi", "daw"].includes(String(pack.contentType || "audio").toLowerCase()) ? "Cette licence s’applique au pack et à toutes les ressources qu’il contient." : "Cette licence s’applique au pack complet et à toutes ses tracks vendues séparément."}</p>
          </div>
          <button class="license-reset" type="button">
            <i data-lucide="rotate-ccw"></i>
            Licence Sonara par défaut
          </button>
        </div>

        ${isLocalV1Review ? '<div class="local-license-errors" data-local-license-errors data-i18n-whole-text role="alert" hidden></div>' : ""}
        <label class="license-name-field">
          <span>Nom de la licence</span>
          <input name="licenseName" maxlength="90" value="${managePackEscape(isLocalV1Review && license.name === "Licence standard Sonara" ? "" : license.name)}" ${isLocalV1Review ? 'placeholder="Licence standard Sonara"' : "required"}>
          <small>Nom affiché à l’acheteur avant le paiement.</small>
        </label>

        ${durationEnabled ? `<p class="manage-pack-license-notice">Les nouvelles durées s’appliquent aux futurs achats. Les licences déjà acquises gardent leurs conditions d’origine.</p>` : ""}
        ${durationEnabled ? window.SonaraLicenseDuration.fields({packTerm:pack.localV1LicenseTerms?.pack,tracks:(pack.tracks||[]).map(t=>({...t,term:pack.localV1LicenseTerms?.tracks?.[t.id]||'inherit'})),saveButton:true}) : ""}
        <fieldset class="license-fieldset">
          <legend>Utilisations autorisées</legend>
          <p>Active uniquement les usages que l’acheteur obtient réellement.</p>
          <div class="license-choice-grid">
            ${managePackCheckboxGroup(MANAGE_PACK_PERMISSIONS, license.permissions, "permission")}
          </div>
        </fieldset>

          ${isLocalV1Review && ["", "audio"].includes(String(pack.contentType||"audio").toLowerCase()) ? `<fieldset class="license-fieldset" data-license-platforms>
            <legend>Plateformes autorisées</legend>
            <p>Les changements ne concernent que les futures licences.</p>
            <div class="license-choice-grid">
              ${managePackCheckboxGroup(MANAGE_PACK_LICENSE_PLATFORMS, Object.fromEntries(MANAGE_PACK_LICENSE_PLATFORMS.map(([key]) => [key, license.allowedPlatforms?.includes(key) ?? true])), "platform")}
            </div>
          </fieldset>` : ""}
        <fieldset class="license-fieldset license-fieldset-danger">
          <legend>Utilisations interdites</legend>
          <p>Ces protections empêchent la redistribution ou l’appropriation des sons.</p>
          <div class="license-choice-grid">
            ${managePackCheckboxGroup(MANAGE_PACK_RESTRICTIONS, license.restrictions, "restriction")}
          </div>
        </fieldset>

        <label class="license-credit-field">
          <input type="checkbox" name="creditRequired" ${license.creditRequired ? "checked" : ""}>
          <span>
            <strong>Crédit de l’artiste obligatoire</strong>
            <small>L’acheteur devra mentionner l’artiste dans son projet publié.</small>
          </span>
        </label>

        <div class="license-custom-grid">
          <label>
            <span>Autorisations personnalisées</span>
            <textarea name="customPermissions" maxlength="2200" placeholder="Une autorisation par ligne">${managePackEscape(managePackLineList(license.customPermissions))}</textarea>
          </label>
          <label>
            <span>Interdictions personnalisées</span>
            <textarea name="customRestrictions" maxlength="2200" placeholder="Une interdiction par ligne">${managePackEscape(managePackLineList(license.customRestrictions))}</textarea>
          </label>
        </div>

        <label>
          <span>Conditions complémentaires</span>
          <textarea name="customTerms" maxlength="1600" placeholder="Précisions particulières visibles par l’acheteur" data-user-content>${managePackEscape(license.customTerms || "")}</textarea>
        </label>

        ${durationEnabled ? '<details class="license-fieldset" data-licensed-channels><summary>Chaînes autorisées</summary><p role="status" data-channels-status></p><ul data-channels-list></ul><div data-channels-help hidden></div></details>' : ""}
        <footer class="license-save-bar">
          <div>
            <strong data-license-review-state ${isLocalV1Review ? "data-i18n-whole-text" : ""}>${isLocalV1Review ? (pack.localV1LicenseReview?.status === "pending" ? "Licence personnalisée envoyée en modération." : "Les licences personnalisées sont soumises à modération.") : "Mise à jour immédiate, sans nouvelle modération."}</strong>
            <small>${isLocalV1Review ? "La licence actuelle reste active pendant la modération." : "Les anciens achats gardent leur version ; les futurs acheteurs voient la nouvelle."}</small>
            ${isLocalV1Review && !pack.localV1LicenseReview && pack.localV1LicenseReviewDecision?.status === "rejected" ? `<small data-user-content>${managePackEscape(pack.localV1LicenseReviewDecision.reason||"")}</small>` : ""}
          </div>
          <button class="license-save" type="submit">
            <i data-lucide="save"></i>
            Enregistrer la licence
          </button>
        </footer>
      </form>

      <aside class="license-preview-panel">
        <div class="license-preview-sticky">
          <p class="manage-pack-eyebrow">APERÇU ACHETEUR</p>
          <h2>Ce qui sera affiché</h2>
          <div class="license-live-preview"></div>
        </div>
      </aside>
    </section>
  `;

  managePackRoot.setAttribute("aria-busy", "false");
  loadManagePackModerationRequest(pack);
  if (window.lucide) lucide.createIcons();

  const form = managePackRoot.querySelector(".license-editor");
  updateManagePackLicensePreview(form, license.version);
  bindManagePackChoiceStates(form);
  bindManagePackChannels(form.querySelector("[data-licensed-channels]"), pack.id);
  form.querySelector('[data-save-license-duration]')?.addEventListener('click',async event=>{
    const button=event.currentTarget,status=form.querySelector('[data-duration-save-status]');
    button.disabled=true;
    try {
      const apiUrl=await managePackWaitForApi();
      const response=await fetch(`${apiUrl}/api/creator/packs/${encodeURIComponent(pack.id)}/license-duration`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({accountId:managePackAccountId(),terms:window.SonaraLicenseDuration.read(form,pack.tracks||[])})});
      const data=await managePackReadJson(response);if(!response.ok||!data.success)throw new Error(data.message||'Durée de licence invalide.');
      pack.localV1LicenseTerms=data.terms;status.textContent='Durées enregistrées pour les prochains achats.';
    } catch(error){status.textContent=error.message;}finally{button.disabled=false;window.SonaraI18n?.refresh?.();}
  });

  const showPanel = id => {
    if(id!=="preview") managePackRoot.querySelectorAll("audio[data-preview-audio]").forEach(a=>a.pause());
    managePackRoot.querySelectorAll("[data-manage-panel-content]").forEach(panel => {
      panel.hidden = panel.dataset.managePanelContent !== id;
    });
    managePackRoot.querySelectorAll("[data-manage-panel]").forEach(button => {
      button.classList.toggle("is-active", button.dataset.managePanel === id);
    });
    managePackRoot.querySelector(`[data-manage-panel-content="${id}"]`)?.scrollIntoView({behavior:"smooth",block:"start"});
  };
  managePackRoot.querySelectorAll("[data-manage-panel]").forEach(button => button.addEventListener("click", () => showPanel(button.dataset.managePanel)));
  if (durationEnabled && managePackParams.get("panel") === "license") {
    requestAnimationFrame(() => showPanel("license"));
  }
  const editForm = managePackRoot.querySelector(".manage-pack-edit-form");
  const situationPanel=managePackRoot.querySelector(".manage-situation");

  if (situationPanel) {
    const choices=[...situationPanel.querySelectorAll("[data-situation-choice]")];
    const rows=[...situationPanel.querySelectorAll("[data-track-situation-id]")];
    const attest=situationPanel.querySelector("[data-situation-attest]");
    const save=situationPanel.querySelector("[data-situation-save]");
    let choice=SONARA_MANAGE_USAGES.some(u=>u[0]===pack.creator_usage) ? pack.creator_usage : "";
    const trackChoices=new Map((Array.isArray(pack.creator_track_usages)?pack.creator_track_usages:[]).filter(item=>rows.some(row=>row.dataset.trackSituationId===String(item.trackId))&&SONARA_MANAGE_USAGES.some(u=>u[0]===item.usage)).map(item=>[String(item.trackId),item.usage]));
    let saving=false;
    const refresh=()=>{
      choices.forEach(b=>{
        b.setAttribute("aria-pressed",String(b.dataset.situationChoice===choice));
        b.disabled=saving;
      });
      rows.forEach(row=>{
        const current=trackChoices.get(row.dataset.trackSituationId)||"";
        row.querySelector("[data-track-situation-label]").textContent=SONARA_MANAGE_USAGES.find(u=>u[0]===current)?.[1]||"Situation du pack";
        row.querySelectorAll("[data-track-usage]").forEach(b=>{
          b.setAttribute("aria-pressed",String(b.dataset.trackUsage===current));
          b.disabled=saving;
        });
      });
      attest.disabled=saving;
      save.disabled=saving || !choice || !attest.checked;
    };
    choices.forEach(b=>b.addEventListener("click",()=>{choice=b.dataset.situationChoice;refresh();}));
    rows.forEach(row=>{
      const opener=row.querySelector("[data-track-situation-open]");
      const panel=row.querySelector("[data-track-situation-panel]");
      opener.addEventListener("click",()=>{
        const open=panel.hidden;
        rows.forEach(other=>{
          other.querySelector("[data-track-situation-panel]").hidden=true;
          other.querySelector("[data-track-situation-open]").setAttribute("aria-expanded","false");
        });
        panel.hidden=!open;opener.setAttribute("aria-expanded",String(open));
      });
      row.querySelectorAll("[data-track-usage]").forEach(b=>b.addEventListener("click",()=>{
        const id=row.dataset.trackSituationId;
        if(b.dataset.trackUsage)trackChoices.set(id,b.dataset.trackUsage);
        else trackChoices.delete(id);
        refresh();
      }));
    });
    attest.addEventListener("change",refresh);
    save.addEventListener("click",async()=>{
      if(save.disabled)return;
      const chosenUsage=choice;
      const creator_track_usages=[...trackChoices].map(([trackId,usage])=>({trackId,usage}));
      saving=true;refresh();
      try{
        const response=await fetch(API_URL+"/api/creator/packs/"+encodeURIComponent(pack.id)+"/situation",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({accountId:managePackAccountId(),creator_usage:chosenUsage,creator_attestation:attest.checked,creator_track_usages})});
        const data=await managePackReadJson(response);
        if(!response.ok)throw Error(data.message || "Enregistrement impossible.");
        pack.creator_usage=chosenUsage;
        pack.creator_attestation=true;
        pack.creator_track_usages=data.creator_track_usages||creator_track_usages;
        managePackToast("Situations du pack et des tracks enregistrées.");
      }catch(e){managePackToast(e.message,"error");}finally{saving=false;refresh();}
    });
    refresh();
  }

  const updateAudioRightsVisibility = () => {
    const hasNewAudio = [...editForm.querySelectorAll('input[type="file"][name^="trackAudio_"]')]
      .some(input => Array.from(input.files || []).some(file => file.size > 0));
    const confirmation = editForm.querySelector(".manage-audio-rights-confirmation");
    if (confirmation) confirmation.hidden = !hasNewAudio;
    if (!hasNewAudio && editForm.elements.rightsDeclarationAccepted) {
      editForm.elements.rightsDeclarationAccepted.checked = false;
    }
  };
  let editStep=0;
  if(editForm){
    const showEditStep=(step)=>{
      if(step>0 && !editForm.elements.title.value.trim()){editForm.elements.title.focus();managePackToast("Le titre du pack est obligatoire.","error");return;}
      if(step===2){
        const titles=Array.from(editForm.querySelectorAll("input[name^=trackTitle_]"));
        const missing=titles.find(input=>!input.value.trim());
        if(missing){managePackToast("Le titre de chaque morceau est obligatoire.","error");missing.closest(".manage-edit-item").querySelector("[data-edit-track]").click();return;}
        const summary=editForm.querySelector("[data-edit-summary]");
        summary.replaceChildren();
        const lines=[["Pack",editForm.elements.title.value],["Prix",editForm.elements.price.value.trim()||"Conservé"],...titles.map((input,i)=>["Morceau "+(i+1),input.value]),["Nouveaux fichiers",String([...editForm.querySelectorAll('input[type="file"]')].filter(input=>input.files?.length).length)]];
        lines.forEach(([key,value])=>{const row=document.createElement("div"), strong=document.createElement("strong"),small=document.createElement("span");strong.textContent=key;small.textContent=value;row.append(strong,small);summary.append(row);});
      }
      editStep=step;
      editForm.querySelectorAll("[data-edit-step]").forEach(panel=>panel.hidden=Number(panel.dataset.editStep)!==step);
      editForm.querySelectorAll("[data-edit-go]").forEach(b=>{if(Number(b.dataset.editGo)===step)b.setAttribute("aria-current","step");else b.removeAttribute("aria-current");});
      editForm.querySelector("[data-edit-back]").hidden=step===0;
      editForm.querySelector("[data-edit-next]").hidden=step===2;
      editForm.querySelector("[data-edit-finish]").hidden=step!==2;
      updateAudioRightsVisibility();
      editForm.scrollIntoView({behavior:"smooth",block:"nearest"});
    };
    editForm.querySelectorAll("[data-edit-go]").forEach(b=>b.addEventListener("click",()=>showEditStep(Number(b.dataset.editGo))));
    editForm.querySelector("[data-edit-next]").addEventListener("click",()=>showEditStep(Math.min(2,editStep+1)));
    editForm.querySelector("[data-edit-back]").addEventListener("click",()=>showEditStep(Math.max(0,editStep-1)));
    editForm.querySelectorAll("[data-edit-track]").forEach(b=>b.addEventListener("click",()=>{
      const open=b.getAttribute("aria-expanded")!=="true";
      editForm.querySelectorAll("[data-edit-track]").forEach(other=>{other.setAttribute("aria-expanded","false");other.nextElementSibling.hidden=true;});
      b.setAttribute("aria-expanded",String(open));b.nextElementSibling.hidden=!open;
    }));
    editForm.querySelectorAll("[data-edit-range]").forEach(zone=>{
      const i=zone.dataset.editRange,d=Number(zone.dataset.total)||0,a=zone.querySelector("[data-edit-start]"),z=zone.querySelector("[data-edit-end]");
      const sync=()=>{
        const end=Math.max(.1,Math.min(d,Number(z.value)||d)),start=Math.max(0,Math.min(end-.1,Number(a.value)||0));
        a.max=String(Math.max(0,end-.1));z.min=String(Math.min(d,start+.1));a.value=String(start);z.value=String(end);
        zone.querySelector("[data-edit-start-label]").textContent=start.toFixed(2)+" s";
        zone.querySelector("[data-edit-end-label]").textContent=end.toFixed(2)+" s";
        updateManageSonaraRange(a);updateManageSonaraRange(z);
        editForm.elements["listeningStart_"+i].value=String(start);editForm.elements["listeningEnd_"+i].value=end>=d?"":String(end);
      };
      updateManageSonaraRange(a);updateManageSonaraRange(z);
      a.addEventListener("input",sync);z.addEventListener("input",sync);
      zone.querySelector("[data-edit-reset]").addEventListener("click",()=>{a.value="0";z.value=String(d);sync();});
    });
    editForm.querySelectorAll("input.manage-flow-file").forEach(input=>input.addEventListener("change",()=>{
      const label=input.parentElement.querySelector("[data-edit-filename]");
      label.textContent=input.files?.[0]?.name||"Conserver le fichier actuel";
    }));
  }
  editForm?.addEventListener("change", updateAudioRightsVisibility);
  editForm?.addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    if(editStep!==2)return;
    const button = form.querySelector("[type=submit]");
    button.disabled = true;
    try {
      const values = new FormData(form);
      const payload = new FormData();
      payload.append("accountId", managePackAccountId() || "");
      payload.append("title", String(values.get("title") || "").trim());
      if (values.has("creator_usage")) {
        payload.append("creator_usage", String(values.get("creator_usage") || ""));
        payload.append("creator_attestation", String(values.get("creator_attestation") === "on"));
      }
      const price = String(values.get("price") || "").trim();
      if (price) payload.append("price", price);
      const tracks = Array.isArray(pack.tracks) ? pack.tracks : [];
      payload.append("tracksData", JSON.stringify(tracks.map((track,index)=>({
        id: track.id,
        title: String(values.get(`trackTitle_${index}`) || "").trim(),
        ...window.SonaraListeningEditor.read(values, track, index)
      }))));
      const replacingAudio = tracks.some((_, index) => {
        const file = values.get(`trackAudio_${index}`);
        return file instanceof File && file.size > 0;
      });
      if (replacingAudio && values.get("rightsDeclarationAccepted") !== "on") {
        throw new Error("Confirme les droits sur les nouveaux fichiers avant l'envoi.");
      }
      if (replacingAudio) payload.append("rightsDeclarationAccepted", "true");
      for (let index=0; index<tracks.length; index++) {
        const file = values.get(`trackAudio_${index}`);
        if (!(file instanceof File) || file.size <= 0) continue;
        const policy = window.SonaraAudioUploadPolicy;
        if (!policy?.isAllowedMp3Metadata?.(file) || file.size > Number(policy.MAX_MP3_FILE_SIZE_BYTES || 0)) {
          throw new Error("MP3 invalide ou trop volumineux.");
        }
        payload.append(`trackAudio_${index}`, file, file.name);
      }
      const response = await fetch(`${API_URL}/api/creator/packs/${encodeURIComponent(pack.id)}`, {method:"PATCH",body:payload});
      const data = await managePackReadJson(response);
      if (!response.ok) throw new Error(data.message || "Modification impossible.");
      managePackToast(data.moderationRequired ? "Pack modifié et envoyé en modération." : "Pack mis à jour.");
      window.location.reload();
    } catch(error) {managePackToast(error.message,"error");}
    finally {button.disabled=false;}
  });
  managePackRoot.querySelector("[data-manage-decline]")?.addEventListener("click",async e=>{
    const button=e.currentTarget;
    if(button.dataset.confirm!=="true"){button.dataset.confirm="true";button.querySelector("strong").textContent="Confirmer le retrait";button.querySelector("small").textContent="Renoncer à contester ce refus et retirer le pack.";return;}
    button.disabled=true;
    try{
      const response=await fetch(API_URL+"/api/creator/packs/"+encodeURIComponent(pack.id)+"/decline-rejection",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({accountId:managePackAccountId()})});
      const data=await managePackReadJson(response);
      if(!response.ok)throw Error(data.message||"Retrait impossible.");
      location.href="my-pack.html";
    }catch(error){managePackToast(error.message,"error");button.disabled=false;}
  });
  window.SonaraShareIcon?.apply(managePackRoot.querySelector("[data-manage-share]"));
  managePackRoot.querySelector("[data-manage-share]")?.addEventListener("click", async () => {
    const link = `${window.location.origin}/app/pages/catalog/pack.html?id=${encodeURIComponent(pack.id)}`;
    try {
      if (navigator.share) await navigator.share({title:pack.title || "Sonara Pack",url:link});
      else await navigator.clipboard.writeText(link);
      managePackToast("Lien du pack partagé.");
    } catch(error) { if (error.name !== "AbortError") managePackToast("Partage indisponible.","error"); }
  });
  managePackRoot.querySelector("[data-manage-publish]")?.addEventListener("click", async event => {
    const button = event.currentTarget;
    if (String(pack.contentType || "audio").toLowerCase() === "audio" && (!pack.creator_usage || pack.creator_attestation !== true)) {
      managePackRoot.querySelector('[data-manage-panel="situation"]')?.click();
      managePackRoot.querySelector('[data-situation-choice]')?.focus();
      managePackToast("Choisis un usage et confirme l’attestation, puis enregistre avant de republier.", "error");
      return;
    }
    button.disabled = true;
    try {
      const response = await fetch(`${API_URL}/api/creator/packs/bulk`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({accountId:managePackAccountId(),action:(pack.wasPublished || pack.publishedAt)?"republish":"publish",packIds:[pack.id]})});
      const data = await managePackReadJson(response);
      if (!response.ok) throw new Error(data.message || "Envoi impossible.");
      managePackToast("Pack envoyé à la modération.");
      window.location.reload();
    } catch(error) {managePackToast(error.message,"error");button.disabled=false;}
  });

  managePackRoot.querySelectorAll(".manage-preview-track").forEach(card => {
    const trackId = card.dataset.trackId;
    const duration = Number(card.dataset.duration) || 30;
    const max = Math.max(0, duration - Math.min(30,duration));
    const range = card.querySelector("[data-preview-range]");
    const number = card.querySelector("[data-preview-number]");
    const timeLabel = card.querySelector("[data-preview-time]");
    const panel = card.querySelector(".manage-preview-manual");
    const player = card.querySelector("[data-preview-audio]");
    const save = card.querySelector("[data-preview-save]");
    const expand=card.querySelector("[data-preview-expand]");
    const controls=card.querySelector(".manage-preview-controls");
    const toggle=card.querySelector("[data-preview-toggle]");
    const progress=card.querySelector("[data-preview-progress]");
    const elapsed=card.querySelector("[data-preview-elapsed]");
    const total=card.querySelector("[data-preview-total]");
    const clockText=n=>Math.floor((Number(n)||0)/60)+":"+String(Math.floor((Number(n)||0)%60)).padStart(2,"0");
    expand.addEventListener("click",()=>{
      const opening=controls.hidden;
      managePackRoot.querySelectorAll(".manage-preview-track").forEach(other=>{
        other.querySelector(".manage-preview-controls").hidden=true;
        other.querySelector("[data-preview-expand]").setAttribute("aria-expanded","false");
        other.querySelector("audio")?.pause();
      });
      controls.hidden=!opening;
      expand.setAttribute("aria-expanded",String(opening));
    });
    let audioObjectUrl = null, renderedStart = null, currentEdgeURL = null;
    const icon=()=>{toggle.classList.toggle("pause",!player.paused);toggle.innerHTML=player.paused ? '<i data-lucide="play"></i>' : '<span class="track-preview-time">'+Math.max(0,Math.ceil((player.duration||30)-player.currentTime))+'</span>';toggle.setAttribute("aria-label",player.paused?"Écouter les 30 secondes avec fondus":"Mettre en pause");window.lucide?.createIcons();};
    player.addEventListener("play",()=>{managePackRoot.querySelectorAll("audio[data-preview-audio]").forEach(a=>{if(a!==player)a.pause();});icon();});
    player.addEventListener("pause",icon);
    player.addEventListener("loadedmetadata",()=>{progress.max=Number.isFinite(player.duration)?player.duration:30;total.textContent=clockText(player.duration);});
    player.addEventListener("timeupdate",()=>{progress.value=player.currentTime;elapsed.textContent=clockText(player.currentTime);progress.style.setProperty("--range-fill",(100*player.currentTime/Math.max(1,player.duration||30))+"%");if(!player.paused)toggle.querySelector(".track-preview-time").textContent=String(Math.max(0,Math.ceil((player.duration||30)-player.currentTime)));});
    progress.addEventListener("input",()=>{if(Number.isFinite(player.duration))player.currentTime=Number(progress.value);});


    const syncStart = raw => {
      const numeric = Number(raw);
      const start = Math.round(Math.max(0, Math.min(max, Number.isFinite(numeric)?numeric:0))*10)/10;
      range.value = number.value = String(start);
      range.style.setProperty("--range-fill",(max ? 100*start/max : 0)+"%");
      if(renderedStart!==null && start!==renderedStart)player.pause();
      timeLabel.textContent = `${start.toFixed(1)} s → ${(start+Math.min(30,duration)).toFixed(1)} s`;
      return start;
    };
    card.querySelectorAll("input[type=radio]").forEach(radio => radio.addEventListener("change", () => {
      if (radio.checked) {panel.hidden = radio.value !== "manual"; player.pause();}
    }));
    range.addEventListener("input", () => syncStart(range.value));
    number.addEventListener("change", () => syncStart(number.value));
    syncStart(number.value);
    card.querySelectorAll("[data-start-step]").forEach(b=>b.addEventListener("click",()=>syncStart(Number(number.value)+Number(b.dataset.startStep))));
    toggle.addEventListener("click", async event => {
      const button=event.currentTarget;
      const start=syncStart(number.value);
      if(!player.paused){player.pause();return;}
      if(player.src && renderedStart===start && (!currentEdgeURL || Number(new URL(currentEdgeURL).searchParams.get("exp")) > Date.now()/1000+10)){if(player.ended)player.currentTime=0;await player.play().catch(e=>managePackToast(e.message,"error"));return;}
      button.disabled=true;
      button.classList.add("is-loading");
      try {
        player.pause();
        if (audioObjectUrl) {URL.revokeObjectURL(audioObjectUrl);audioObjectUrl=null;}
        const response = await fetch(`${API_URL}/api/creator/packs/${encodeURIComponent(pack.id)}/preview-listen`,{
          method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({accountId:managePackAccountId(),trackId,previewStart:syncStart(number.value),delivery:"worker"})
        });
        if (!response.ok) { const data=await managePackReadJson(response);throw new Error(data.message||"Impossible d'écouter cet extrait."); }
        currentEdgeURL=null;
        if ((response.headers.get("Content-Type")||"").includes("application/json")) {
          const data=await response.json();
          const u=new URL(data.previewUrl||"");
          if (u.origin!=="https://sonara-audio-main.luca-dida17.workers.dev" || !/^\/preview\/[a-f0-9]{64}$/.test(u.pathname) || !/^\d{10}$/.test(u.searchParams.get("exp")||"") || !/^[a-f0-9]{64}$/.test(u.searchParams.get("sig")||"")) throw Error("Adresse audio invalide.");
          currentEdgeURL=u.href;
          player.src=currentEdgeURL;
        } else {
          audioObjectUrl = URL.createObjectURL(await response.blob());
          player.src=audioObjectUrl;
        }
        renderedStart=start;
        player.onended = () => { icon(); };
        await player.play();
      } catch(error) {managePackToast(error.message,"error");}
      finally {button.disabled=false;button.classList.remove("is-loading");}
    });
    save.addEventListener("click", async () => {
      const mode = card.querySelector("input[type=radio]:checked")?.value || "auto";
      save.disabled = true;
      try {
        const response = await fetch(`${API_URL}/api/creator/packs/${encodeURIComponent(pack.id)}/preview`,{
          method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({accountId:managePackAccountId(),trackId,previewMode:mode,previewStart:syncStart(number.value)})
        });
        const data = await managePackReadJson(response);
        if (!response.ok) throw new Error(data.message||"Enregistrement impossible.");
        card.querySelector("[data-preview-status]").textContent = mode === "manual" ? "Choix artiste" : "Automatique";
        card.querySelector("[data-preview-help]").textContent = mode === "manual" ? "Choix personnel prioritaire sur la modération." : "Le modérateur peut ajuster le temps fort automatique.";
        managePackToast("Temps fort enregistré sans nouvelle modération.");
      } catch(error) {managePackToast(error.message,"error");}
      finally {save.disabled=false;}
    });
  });

  managePackRoot.querySelector(".manage-pack-back").addEventListener("click", () => {
    window.location.href = "my-pack.html";
  });

  managePackRoot.querySelector(".manage-pack-view")?.addEventListener("click", () => {
    window.open(`/app/pages/catalog/pack.html?id=${encodeURIComponent(pack.id)}`, "_blank", "noopener");
  });

  managePackRoot.querySelector(".license-reset").addEventListener("click", () => {
    const next = managePackCloneLicense(MANAGE_PACK_DEFAULT_LICENSE);
    form.licenseName.value = isLocalV1Review ? "" : next.name;
    form.creditRequired.checked = next.creditRequired;
    MANAGE_PACK_PERMISSIONS.forEach(([key]) => {
      form[`permission_${key}`].checked = next.permissions[key];
      form[`permission_${key}`].closest(".license-choice")?.classList.toggle("is-active", next.permissions[key]);
    });
    MANAGE_PACK_RESTRICTIONS.forEach(([key]) => {
      form[`restriction_${key}`].checked = next.restrictions[key];
      form[`restriction_${key}`].closest(".license-choice")?.classList.toggle("is-active", next.restrictions[key]);
    });
    form.querySelectorAll("[data-license-platforms] input").forEach(input => {
      input.checked = true;
      input.closest(".license-choice")?.classList.add("is-active");
    });
    form.customPermissions.value = "";
    form.customRestrictions.value = "";
    form.customTerms.value = "";
    updateManagePackLicensePreview(form, form.dataset.licenseVersion);
    managePackToast("Licence Sonara par défaut restaurée.");
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (isLocalV1Review) {
      const issues = window.SonaraLocalLicenseValidation.issues(managePackFormLicense(form));
      if (issues.length) { window.SonaraLocalLicenseValidation.show(form, issues, true); return; }
    }
    const button = form.querySelector(".license-save");
    const initial = button.innerHTML;

    try {
      button.disabled = true;
      button.innerHTML = `<i data-lucide="loader-circle"></i>Enregistrement…`;
      if (window.lucide) lucide.createIcons();

      const apiUrl = await managePackWaitForApi();
      const response = await fetch(
        `${apiUrl}/api/creator/packs/${encodeURIComponent(pack.id)}/license`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            accountId: managePackAccountId(),
            license: managePackFormLicense(form)
          })
        }
      );
      const data = await managePackReadJson(response);
      if (!response.ok && isLocalV1Review && data.code === "LICENSE_CONTRADICTION") {
        window.SonaraLocalLicenseValidation.show(form, data.issues?.length ? data.issues : [{code:"INVALID"}], true); return;
      }
      if (!response.ok) throw new Error(data.message || "Enregistrement impossible.");

      const updatedLicense = managePackCloneLicense((isLocalV1Review && data.pack?.localV1LicenseReview?.license) || data.pack?.license);
      form.dataset.licenseVersion = String(updatedLicense.version || form.dataset.licenseVersion || 1);
      document.querySelectorAll(".manage-pack-meta span")[2].innerHTML = `<i data-lucide="shield-check"></i>Licence v${Number(data.pack?.license?.version || updatedLicense.version || 1)}`;
      const reviewState = form.querySelector("[data-license-review-state]");
      if (isLocalV1Review && reviewState) reviewState.textContent = data.moderationRequired ? "Licence personnalisée envoyée en modération." : "Les licences personnalisées sont soumises à modération.";
      updateManagePackLicensePreview(form, updatedLicense.version);
      const message = data.message || "Licence enregistrée.";
      managePackToast(message, "success", isLocalV1Review);

    } catch (error) {
      managePackToast(error.message, "error", isLocalV1Review);
    } finally {
      if (button.isConnected) {
        button.disabled = false;
        button.innerHTML = initial;
        if (window.lucide) lucide.createIcons();
      }
    }
  });
}

async function initializeManagePack() {
  try {
    const accountId = managePackAccountId();
    if (!accountId) {
      window.location.href = "/app/pages/auth/inscription.html";
      return;
    }
    if (!managePackId) throw new Error("Pack introuvable.");

    const apiUrl = await managePackWaitForApi();
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), MANAGE_PACK_REQUEST_TIMEOUT);
    let response;
    try {
      response = await fetch(
        `${apiUrl}/api/creator/packs/${encodeURIComponent(accountId)}`,
        { headers: { Accept: "application/json" }, cache: "no-store", signal: controller.signal }
      );
    } finally {
      window.clearTimeout(timeoutId);
    }
    const data = await managePackReadJson(response);
    if (!response.ok) throw new Error(data.message || "Impossible de récupérer le pack.");

    const pack = (Array.isArray(data.packs) ? data.packs : [])
      .find((item) => String(item.id) === String(managePackId));
    if (!pack) throw new Error("Ce pack n’existe pas ou ne vous appartient pas.");

    await window.SonaraLoadingExperience?.waitMinimum?.(managePackLoadingStartedAt, MANAGE_PACK_MIN_LOADING_TIME);
    renderManagePack({...pack,localV1LicenseReviewEnabled:data.commercialState?.environment === "local" && data.commercialState?.mode === "COMMERCIAL"});
  } catch (error) {
    managePackRoot.innerHTML = `
      <section class="manage-pack-error">
        <i data-lucide="triangle-alert"></i>
        <h1>Impossible d’ouvrir le pack</h1>
        <p>${managePackEscape(error?.name === "AbortError" ? "Problème de chargement : le serveur met trop de temps à répondre." : error.message)}</p>
        <button type="button">Retour à Mes packs</button>
      </section>`;
    managePackRoot.setAttribute("aria-busy", "false");
    if (window.lucide) lucide.createIcons();
    managePackRoot.querySelector("button")?.addEventListener("click", () => {
      window.location.href = "my-pack.html";
    });
  }
}

initializeManagePack();
