"use strict";
(async () => {
  const status = document.getElementById("appeals-status");
  const list = document.getElementById("appeals-list");
  const login = document.getElementById("appeals-login");
  const reconnect = () => {
    status.textContent = "Reconnectez-vous pour consulter vos contestations.";
    login.hidden = false;
  };
  const labels = { pending: "En cours d’examen", accepted: "Contestation acceptée", rejected: "Contestation refusée", decided: "Décision rendue" };
  function append(parent, tag, value) {
    const node = document.createElement(tag);
    node.textContent = value;
    parent.append(node);
    return node;
  }
  try {
    const token = window.SonaraSession?.getToken?.();
    if (!token) return reconnect();
    const response = await fetch(API_URL + "/api/appeals/mine", {
      cache: "no-store",
      headers: { Accept: "application/json", Authorization: "Bearer " + token }
    });
    if (response.status === 401 || response.status === 403) return reconnect();
    if (!response.ok) throw new Error("History unavailable");
    const { items } = await response.json();
    if (!Array.isArray(items)) throw new Error("Invalid history");
    status.textContent = items.length ? "" : "Vous n’avez envoyé aucune contestation.";
    for (const item of items) {
      const row = document.createElement("li");
      append(row, "h2", Object.hasOwn(labels, item.state) ? labels[item.state] : "Contestation");
      const date = new Date(item.submittedAt || NaN);
      if (Number.isFinite(date.getTime())) {
        append(row, "time", "Envoyée le " + new Intl.DateTimeFormat("fr-FR").format(date)).dateTime = date.toISOString();
      }
      if (item.message) append(row, "p", item.message);
      if (item.response) {
        append(row, "strong", "Réponse de la modération");
        append(row, "p", item.response);
      }
      list.append(row);
    }
  } catch {
    status.textContent = "Impossible de charger vos contestations. Actualisez la page pour réessayer.";
  }
})();