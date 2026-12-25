(() => {
  const field = document.getElementById("key");
  const status = document.getElementById("status");
  const sections = ["reports", "appeals"];
  const labels = {
    UNAUTHORIZED_MUSIC_REPUBLICATION: "Republication non autorisée",
    UNAUTHORIZED_REDISTRIBUTION: "Redistribution non autorisée",
    FALSE_OWNERSHIP_CLAIM: "Revendication de propriété contestée",
    CONTENT_ID_CLAIM: "Revendication Content ID",
    CREATOR_PACK_POLICY_VIOLATION: "Format du pack non conforme",
    OTHER_RIGHTS_VIOLATION: "Autre signalement de droits",
    artist_rejection: "Refus artiste", pack_rejection: "Refus de pack",
    suspension: "Suspension", ban: "Bannissement",
    creator_access_removed: "Retrait de l’accès créateur", other: "Autre"
  };
  const form = document.getElementById("access");
  const api = "/api/founder-reader/v1/moderation";
  async function load({ key = "", remember = false, initial = false } = {}) {
    const buttons = Array.from(form.querySelectorAll("button"));
    buttons.forEach(button => { button.disabled = true; });
    for (const section of sections) document.getElementById(section).replaceChildren();
    status.textContent = "Chargement…";
    try {
      const headers = key ? { Authorization: "Bearer " + key } : {};
      key = "";
      if (remember) {
        const session = await fetch(api + "/session", {
          method: "POST", headers, cache: "no-store", credentials: "same-origin", redirect: "error"
        });
        if (!session.ok) throw new Error(session.status === 401
          ? "Clé de modération refusée." : "Impossible d’autoriser ce navigateur.");
        delete headers.Authorization;
      }
      const response = await fetch(api, {
        headers, cache: "no-store", credentials: headers.Authorization ? "omit" : "same-origin", redirect: "error"
      });
      if (response.status === 401 && initial) {
        status.textContent = "Autorisation requise.";
        return;
      }
      if (!response.ok) throw new Error(response.status === 401
        ? (remember ? "Le navigateur n’a pas conservé la session." : "Clé de modération refusée.")
        : "Dossiers indisponibles.");
      const result = await response.json();
      for (const section of sections) {
        const list = document.getElementById(section);
        const add = text => {
          const li = document.createElement("li");
          li.textContent = text;
          list.append(li);
        };
        for (const row of result[section]) {
          const date = row.at ? new Date(row.at).toLocaleString("fr-FR", { timeZone: "Europe/Paris" }) + " (Paris)" : "Date inconnue";
          add([labels[row.type], date, row.id].join(" · "));
        }
        if (!list.children.length) add("Aucun dossier en attente.");
      }
      status.textContent = result.truncated.reports || result.truncated.appeals
        ? "Liste limitée aux 100 dossiers les plus récents par catégorie. Liste complète dans Founder."
        : "Dossiers chargés.";
    } catch (error) {
      status.textContent = error.message || "Connexion impossible.";
    } finally {
      key = "";
      buttons.forEach(button => { button.disabled = false; });
    }
  }
  form.addEventListener("submit", event => {
    event.preventDefault();
    const key = field.value.trim();
    field.value = "";
    void load({ key, remember: event.submitter?.dataset.remember === "true" });
  });
  void load({ initial: true });
})();
