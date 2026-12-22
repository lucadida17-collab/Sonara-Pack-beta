(() => {
  "use strict";
  const config = {
    cinematic_emotion: ["film", "Films, bandes-annonces et scènes fortes", "cinema"],
    vlog_lifestyle: ["video", "Vlogs, YouTube, voyage et quotidien", "vlog"],
    documentary_suspense: ["clapperboard", "Documentaires, reportages et tension", "documentary"],
    urban_energy: ["zap", "Shorts, TikTok, Reels et montages rythmés", "urban"],
    podcast_chill: ["mic", "Podcasts, interviews et fonds calmes", "podcast"],
    gaming_tech: ["gamepad-2", "Gaming, Twitch, streaming et tech", "gaming"],
    intro_transition: ["layers", "Intros, outros et transitions", "intro"],
  };
  const presets = {
    youtube: ["vlog_lifestyle", "cinematic_emotion", "documentary_suspense", "gaming_tech", "intro_transition", "urban_energy"],
    formats_courts: ["urban_energy", "intro_transition", "vlog_lifestyle"],
    videos_longues: ["vlog_lifestyle", "documentary_suspense", "cinematic_emotion", "podcast_chill", "intro_transition"],
    television: ["documentary_suspense", "intro_transition", "cinematic_emotion", "podcast_chill"],
    films: ["cinematic_emotion", "documentary_suspense", "intro_transition"],
  };
  // Explorer est ouvert en Pré-V1 sur LOCAL, TEST et MAIN.
  // Le filtre de rôle et le catalogue validé côté serveur restent en place.
  let profile;
  try { profile = JSON.parse(localStorage.getItem("sonaraProfile") || "null"); } catch { return; }
  if (!["user", "both"].includes(String(profile?.role || "").toLowerCase())) return;

  const url = new URL(location.href);
  const onExplorer = location.pathname === "/home.html" && url.searchParams.get("vue") === "explorer";
  const el = (tag, cls, value) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (value != null) node.textContent = value;
    return node;
  };
  const labelIcon = name => {
    const icon = el("i");
    icon.setAttribute("data-lucide", name);
    icon.setAttribute("aria-hidden", "true");
    return icon;
  };

  function addNav(selector, desktop) {
    const nav = document.querySelector(selector);
    if (!nav || nav.querySelector(".creator-explorer-nav")) return;
    if (onExplorer) nav.querySelectorAll(".active").forEach(node => {
      node.classList.remove("active");
      node.removeAttribute("aria-current");
    });
    const link = el("a", (desktop ? "desktop-nav-btn" : "nav-mobile-btn") + " creator-explorer-nav" + (onExplorer ? " active" : ""));
    link.href = "/home.html?vue=explorer";
    if (onExplorer) link.setAttribute("aria-current", "page");
    const label = el("span", "", desktop ? null : "Explorer");
    if (desktop) label.append(el("strong", "", "Explorer"), el("small", "", "Par situation"));
    link.append(labelIcon("compass"), label);
    const home = nav.querySelector("button, a");
    if (home) home.after(link);
    else nav.append(link);
  }

  addNav(".desktop-side-nav", true);
  addNav(".mobile-bottom-bar", false);
  window.lucide?.createIcons();
  if (!onExplorer) return;
  const home = document.querySelector(".home-content");
  if (!home) return;
  const explorer = el("section", "creator-explorer shell-content");
  home.hidden = true;
  home.after(explorer);

  const top = el("header", "creator-explorer-heading");
  top.append(el("span", "creator-explorer-badge", "VERSION BÊTA"), el("h1", "", "Explorer"));
  top.append(el("p", "", "Choisis ce que tu crées, puis trouve le bon style musical."));
  const notice = el("aside", "creator-explorer-notice", "Vous êtes dans l’Explorer, version bêta. Les nouveaux packs s’ajoutent après validation, selon l’usage choisi par l’artiste.");
  notice.setAttribute("aria-label", "Bienvenue dans l’Explorer");
  const cards = el("div", "creator-explorer-grid");
  const shortcuts = el("div", "creator-explorer-filters");
  const results = el("div", "pack-row creator-explorer-results");
  const status = el("p", "creator-explorer-status", "Chargement des situations…");
  status.setAttribute("role", "status");
  const resultTitle = el("h2", "", "Packs disponibles");
  resultTitle.tabIndex = -1;
  const resultStatus = el("p", "creator-explorer-status");
  resultStatus.setAttribute("role", "status");
  cards.id = "creator-explorer-categories";
  const categoryTitle = el("h2", "creator-explorer-category-title", "Catégories");
  categoryTitle.tabIndex = -1;
  const back = el("button", "creator-explorer-back");
  const backLabel = el("span", "", "Retour aux formats");
  const backIcon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  backIcon.setAttribute("viewBox", "0 0 24 24");
  backIcon.setAttribute("aria-hidden", "true");
  const chevron = document.createElementNS("http://www.w3.org/2000/svg", "path");
  chevron.setAttribute("d", "m15 6-6 6 6 6");
  backIcon.append(chevron);
  const backDisc = el("span", "creator-explorer-back-icon");
  backDisc.append(backIcon);
  back.append(backDisc, backLabel);
  back.type = "button";
  back.hidden = true;
  const catalogue = el("div", "creator-explorer-catalogue");
  catalogue.id = "creator-explorer-packs";
  catalogue.append(resultTitle, resultStatus, results);
  explorer.append(top, notice, shortcuts, back, status, categoryTitle, cards, catalogue);
  categoryTitle.hidden = cards.hidden = catalogue.hidden = true;

  const matchesSituation = (pack, id) => pack.creator_usage === id || (Array.isArray(pack.creator_usages) && pack.creator_usages.includes(id));
  function explorerPackLink(pack, usage) {
    if (pack.creator_usage === usage) return pack;
    const match = (pack.creator_track_usages || []).find(item => item.usage === usage && (pack.tracks || []).some(track => String(track.id) === item.trackId));
    if (!match) return pack;
    return { ...pack, packLink: "/app/pages/catalog/pack.html?id="+encodeURIComponent(pack.id)+"&trackId="+encodeURIComponent(match.trackId)+"&situation="+encodeURIComponent(usage) };
  }
  async function load() {
    const response = await fetch(API_URL + "/api/packs?surface=creator_explorer", { cache: "no-store" });
    if (!response.ok) throw new Error("Catalogue indisponible");
    const { packs, creatorUsages } = await response.json();
    if (!Array.isArray(packs) || !creatorUsages) throw new Error("Catalogue indisponible");
    const choices = Object.entries(config).filter(([id]) => typeof creatorUsages[id] === "string");
    let selection = "";
    let chosenFormat = null;
    const shortcutButtons = new Map(), cardButtons = new Map();
    function updateView(format, usage = "") {
      const target = new URL(location.href);
      if (format === null) target.searchParams.delete("format");
      else target.searchParams.set("format", format || "tous");
      if (usage) target.searchParams.set("situation", usage);
      else target.searchParams.delete("situation");
      if (target.href !== location.href) history.pushState(null, "", target);
      readView();
    }
    function readView() {
      const params = new URLSearchParams(location.search);
      const format = params.get("format");
      chosenFormat = format === "tous" ? "" : format && Object.hasOwn(presets, format) ? format : null;
      const usage = params.get("situation") || "";
      selection = chosenFormat !== null && cardButtons.has(usage) && (!presets[chosenFormat] || presets[chosenFormat].includes(usage)) ? usage : "";
      render();
    }
    back.addEventListener("click", () => {
      if (selection) {
        const lastCategory = selection;
        updateView(chosenFormat);
        cardButtons.get(lastCategory)?.focus();
        return;
      }
      const previous = chosenFormat;
      updateView(null);
      shortcutButtons.get(previous)?.focus();
    });
    for (const [key, title, icon, caption] of [
      ["", "Tous les usages", "grid-2x2", "Toutes les catégories"],
      ["youtube", "Vidéos YouTube", "monitor-play", "Vlogs, mini-films, gaming et intros"],
      ["formats_courts", "TikTok, Reels, Shorts", "smartphone", "Formats courts et rythmés"],
      ["videos_longues", "Vidéos longues", "video", "Essais vidéo, interviews et récits"],
      ["television", "Chaînes TV & émissions", "tv", "Reportages, émissions et habillage antenne"],
      ["films", "Films & productions", "clapperboard", "Courts-métrages, films et bandes-annonces"]
    ]) {
      const button = el("button", "creator-explorer-format format-" + (key || "all"));
      button.type = "button";
      button.setAttribute("aria-controls", cards.id);
      button.append(labelIcon(icon), el("strong", "", title), el("small", "", caption));
      button.addEventListener("click", () => {
        updateView(key);
        categoryTitle.focus();
      });
      shortcuts.append(button);
      shortcutButtons.set(key, button);
    }
    for (const [id, [icon, description, tone]] of choices) {
      const button = el("button", "creator-explorer-card tone-" + tone);
      button.type = "button";
      const count = packs.filter(pack => matchesSituation(pack, id)).length;
      const art = el("img", "creator-explorer-category-art");
      art.alt = "";
      art.src = "/assets/image/explorer/" + tone + ".jpg";
      button.append(art, labelIcon(icon), el("strong", "", creatorUsages[id]), el("span", "", description),
        el("small", "", count === 1 ? "1 pack" : count + " packs"));
      button.setAttribute("aria-controls", catalogue.id);
      button.addEventListener("click", () => {
        updateView(chosenFormat, id);
        back.focus({ preventScroll: true });
        back.scrollIntoView({ block: "start" });
      });
      cards.append(button);
      cardButtons.set(id, button);
    }
    function render() {
      for (const [key, button] of shortcutButtons) button.setAttribute("aria-pressed", String(key === chosenFormat));
      const formatChosen = chosenFormat !== null;
      shortcuts.hidden = formatChosen;
      back.hidden = !formatChosen;
      const categoryChosen = Boolean(selection);
      categoryTitle.hidden = cards.hidden = !formatChosen || categoryChosen;
      catalogue.hidden = !formatChosen || !categoryChosen;
      backLabel.textContent = categoryChosen ? "Retour aux catégories" : "Retour aux formats";
      status.hidden = formatChosen;
      if (!formatChosen) { status.textContent = "Sélectionne un format pour afficher ses catégories."; return; }
      const formatCategories = presets[chosenFormat] || null;
      const orderedIds = formatCategories || [...cardButtons.keys()];
      cards.replaceChildren(...orderedIds.map(id => cardButtons.get(id)).filter(Boolean));
      for (const [id, button] of cardButtons) button.setAttribute("aria-pressed", String(id === selection));
      categoryTitle.textContent = chosenFormat ? "Catégories pour " + shortcutButtons.get(chosenFormat).querySelector("strong").textContent : "Toutes les catégories";
      results.replaceChildren();
      if (!selection) return;
      const filtered = packs.filter(pack => matchesSituation(pack, selection)).map(pack => explorerPackLink(pack, selection));
      resultTitle.textContent = "Packs disponibles · " + creatorUsages[selection];
      resultStatus.textContent = filtered.length ? filtered.length + (filtered.length === 1 ? " pack" : " packs") : "Pas encore de pack pour cette sélection. D’autres arriveront après validation.";
      if (filtered.length) renderSectionCards(results, { kind: "packs", items: filtered }, { limit: Infinity });

    }
    window.addEventListener("popstate", readView);
    readView();
    window.lucide?.createIcons();
  }
  load().catch(() => {
    status.textContent = "Impossible de charger l’Explorer pour le moment.";
    const retry = el("button", "", "Réessayer");
    retry.addEventListener("click", () => location.reload());
    status.after(retry);
  });
})();
