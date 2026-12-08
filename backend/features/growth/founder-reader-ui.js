(() => {
  "use strict";
  const el = id => document.getElementById(id);
  const number = new Intl.NumberFormat("fr-FR");
  const fallback = v => v == null ? "Non disponible" : number.format(v);
  const stamp = x => x ? new Date(x).toLocaleString("fr-FR", {timeZone:"Europe/Paris"}) + " (Paris)" : "non disponible";
  const addPair = (parent, label, value) => {
    const box = document.createElement("div");
    for (const [tag, text] of [["dt",label],["dd",fallback(value)]]) {
      const node = document.createElement(tag); node.textContent = text; box.append(node);
    }
    parent.append(box);
  };
  const overview = "/api/founder-reader/v1/overview";
  const session = "/api/founder-reader/v1/session";
  const request = (url, opts = {}) => fetch(url, {cache:"no-store", credentials:"same-origin", redirect:"error", ...opts});
  const render = ({stats,seo}) => {
  const last = stats.days.at(-1)?.date;
  el("stamp").textContent = "Données du " + stamp(stats.generatedAt) + ". Le jour en cours est partiel.";
  el("totals").replaceChildren();
  for (const [label,value] of [["Comptes suivis",stats.trackedAccounts],["Packs obtenus",stats.downloads.packs],["Morceaux obtenus",stats.downloads.tracks],["Comptes ayant téléchargé",stats.downloads.uniqueAccounts]]) addPair(el("totals"),label,value);
  el("days").replaceChildren();
  for (const row of [...stats.days].reverse()) {
    const tr = document.createElement("tr");
    for (const v of [row.date + (row.date === last ? " · partiel" : ""),row.newUsers,row.newArtists,row.returningUsers,row.returningArtists]) {
      const td = document.createElement("td"); td.textContent = typeof v === "number" ? fallback(v) : v; tr.append(td);
    }
    el("days").append(tr);
  }
  el("seo").replaceChildren();
  el("seo-status").textContent = seo.available ? "Dernière inspection Google enregistrée : " + stamp(seo.lastInspectionAt) + "." : "Données Founder SEO indisponibles.";
  if (seo.available) for (const [k,label] of [["total","Pages suivies"],["indexed","Indexées"],["waitingCrawl","En attente de crawl"],["crawledNotIndexed","Explorées, non indexées"],["technicalErrors","Erreurs techniques"],["pendingChecks","À vérifier"]]) addPair(el("seo"),label,seo.pages[k]);
  const p = seo.searchConsole;
  el("performance").textContent = p ? "Search Console · " + (p.startDate || "?") + " au " + (p.endDate || "?") + " · " +
    fallback(p.clicks) + " clics · " + fallback(p.impressions) + " impressions · relevé du " + stamp(p.fetchedAt) + "."
    : "Performance Search Console non disponible.";
  el("report").hidden = false;
  el("status").textContent = "Données MAIN chargées.";
  };
  el("login").addEventListener("submit", async event => {
    event.preventDefault();
    let key = el("key").value.trim();
    el("key").value = "";
    el("report").hidden = true;
    if (!/^[\da-f]{64}$/i.test(key)) { el("status").textContent = "Clé invalide."; return; }
    el("status").textContent = "Chargement…";
    const button = event.currentTarget.querySelector("button");
    button.disabled = true;
    try {
      const auth = {Authorization:"Bearer " + key};
      key = "";
      const remember = el("remember").checked;
      const pending = request(remember ? session : overview, {headers:auth, ...(remember ? {method:"POST"} : {credentials:"omit"})});
      delete auth.Authorization;
      let response = await pending;
      if (remember && response.ok) response = await request(overview);
      if (!response.ok) throw Error(response.status === 401 ? "Clé refusée." : "Données temporairement indisponibles.");
      render(await response.json());
    } catch (error) {
      el("status").textContent = error.message || "Connexion impossible.";
    } finally { key = ""; button.disabled = false; }
  });
  void request(overview).then(async response => {
    if (response.ok && !el("login").querySelector("button").disabled) render(await response.json());
  }).catch(() => {});
})();
