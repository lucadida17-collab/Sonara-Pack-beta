(() => {
  const markup = "<img src=\"/app/assets/badges/pionnier-sonara.svg\" alt=\"\" width=\"24\" height=\"24\"><span>Pionnier Sonara</span>";
  const eligible = (profile) => profile?.pioneerBadge?.id === "PRE_V1_SENIORITY";
  window.SonaraPioneer = {
    render(profile) {
      return '<div class="sonara-pioneer-badge" data-sonara-pioneer-badge' +
        (eligible(profile) ? ">" + markup : " hidden>") + '</div>';
    }
  };

  function updateAfterVerification() {
    window.SonaraAuth?.ready?.then((session) => {
      if (!session?.ok) return;
      for (const badge of document.querySelectorAll("[data-sonara-pioneer-badge]")) {
        badge.hidden = !eligible(session.profile);
        badge.innerHTML = badge.hidden ? "" : markup;
      }
    }).catch(() => {});
  }

  if (document.readyState === "loading") {
    window.addEventListener("DOMContentLoaded", updateAfterVerification, { once: true });
  } else {
    updateAfterVerification();
  }
})();
