(() => {
  "use strict";
  if (!["localhost", "127.0.0.1"].includes(location.hostname)) return;
  const links = document.querySelectorAll("[data-local-v1-verify-link]");
  if (!links.length) return;
  const endpoint = location.protocol + "//" + location.hostname + ":3001/api/commercial-mode";
  fetch(endpoint, { credentials: "omit", cache: "no-store" })
    .then(response => response.ok ? response.json() : null)
    .then(state => {
      if (state?.environment !== "local" || state.mode !== "COMMERCIAL") return;
      for (const link of links) {
        link.href = "/app/pages/catalog/license-verify.html";
        link.style.removeProperty("display");
        link.hidden = false;
        if (link.parentElement.hasAttribute("data-local-v1-verify-footer")) link.parentElement.hidden = false;
      }
    })
    .catch(() => { /* Keep the link hidden if V1 LOCAL cannot be confirmed. */ });
})();
