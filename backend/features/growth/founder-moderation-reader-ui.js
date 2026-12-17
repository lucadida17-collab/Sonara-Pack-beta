(() => {
  const field = document.getElementById("key");
  const status = document.getElementById("status");
  const sections = ["reports", "appeals"];
  const labels = {
    UNAUTHORIZED_MUSIC_REPUBLICATION: "Republication non autorisée",
    UNAUTHORIZED_REDISTRIBUTION: "Redistribution non autorisée",
    FALSE_OWNERSHIP_CLAIM: "Revendication de propriété contestée",
    OTHER_RIGHTS_VIOLATION: "Autre signalement de droits",
    artist_rejection: "Refus artiste", pack_rejection: "Refus de pack",
    suspension: "Suspension", ban: "Bannissement",
    creator_access_removed: "Retrait de l’accès créateur", other: "Autre"
  };
  document.getElementById("access").addEventListener("submit", async event => {
    event.preventDefault();
    let key = field.value.trim();
    field.value = "";
    const button = event.currentTarget.querySelector("button");
    button.disabled = true;
    for (const section of sections) document.getElementById(section).replaceChildren();
    status.textContent = "Chargement…";
    try {
      const pending = fetch("/api/founder-reader/v1/moderation", {
        headers: { Authorization: "Bearer " + key }, cache: "no-store",
        credentials: "omit", redirect: "error"
      });
      key = "";
      const response = await pending;
      if (!response.ok) throw new Error(response.status === 401 ? "Clé de modération refusée." : "Dossiers indisponibles.");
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
    } finally { key = ""; button.disabled = false; }
  });
})();
