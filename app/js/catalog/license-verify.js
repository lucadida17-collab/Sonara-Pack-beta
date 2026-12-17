"use strict";

const form = document.getElementById("verify-form");
const input = document.getElementById("code");
const button = form.querySelector("button");
const feedback = document.getElementById("feedback");
const result = document.getElementById("result");
const details = document.getElementById("details");
const titles = document.getElementById("result-titles");
const channelSection = document.getElementById("verified-channels");
const channelList = document.getElementById("verified-channel-list");
const platforms = {youtube:"YouTube",tiktok:"TikTok",instagram:"Instagram",twitch:"Twitch"};
const local = ["localhost", "127.0.0.1"].includes(location.hostname);
const errors = {
  invalid: "Ce code n’a pas le bon format. Vérifiez le code sur votre certificat.",
  not_found: "Aucune licence trouvée pour ce code. Vérifiez les caractères saisis.",
  unavailable: "La vérification est indisponible pour le moment.",
  rate_limited: "Trop de tentatives. Réessayez dans une minute."
};
const statuses = {
  active: "Licence authentique · active",
  perpetual: "Licence authentique · durée illimitée",
  expired: "Licence authentique · expirée",
  legacy: "Licence vérifiée"
};
const durationLabels = Object.freeze({perpetual:"Illimitée", "1_year":"1 an", "3_years":"3 ans", "5_years":"5 ans", "10_years":"10 ans"});
const formatted = value => new Intl.DateTimeFormat("fr-FR", {
  dateStyle: "long", timeZone: "UTC"
}).format(new Date(value));

function field(name, value, target = details) {
  const title = document.createElement("dt");
  const text = document.createElement("dd");
  title.textContent = name;
  text.textContent = value;
  const group = document.createElement("div");
  group.append(title, text);
  target.append(group);
}

if (!local) {
  form.hidden = true;
  feedback.textContent = errors.unavailable;
} else {
  const code = location.hash.slice(1);
  if (/^SV1(?:-[0-9A-HJKMNP-TV-Z]{5}){4}$/.test(code)) input.value = code;
}

form.addEventListener("submit", async event => {
  event.preventDefault();
  if (button.disabled || !local) return;
  const code = input.value.trim();
  result.hidden = true;
  details.replaceChildren();
  titles.replaceChildren();
  channelList.replaceChildren();
  channelSection.hidden = true;
  if (!code) {
    feedback.textContent = errors.invalid;
    input.focus();
    return;
  }
  feedback.textContent = "Vérification en cours…";
  button.disabled = true;
  form.setAttribute("aria-busy", "true");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const response = await fetch(location.protocol + "//" + location.hostname + ":3001/api/licenses/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "omit",
      cache: "no-store",
      referrerPolicy: "no-referrer",
      signal: controller.signal,
      body: JSON.stringify({ code })
    });
    const data = await response.json();
    if (!response.ok || data.outcome !== "found" || !Object.hasOwn(statuses, data.certificate?.status)) {
      feedback.textContent = Object.hasOwn(errors, data.outcome) ? errors[data.outcome] : errors.unavailable;
      return;
    }
    const item = data.certificate;
    document.getElementById("result-title").textContent = statuses[item.status];
    field("Titre du pack", item.packTitle || "Nom non archivé", titles);
    if (item.scope === "track") field("Titre du morceau", item.trackTitle || "Titre non archivé", titles);
    field("Artiste", item.artistName || "Nom d’artiste non disponible");
    field("Licence", item.licenseName || "Intitulé non disponible pour cette acquisition");
    if (Object.hasOwn(durationLabels, item.term)) field("Durée", durationLabels[item.term]);
    if (item.creditRequired === true) field("Crédit artiste", item.artistName ? "Obligatoire : " + item.artistName : "Obligatoire");
    if (item.startsAt) field("Début de validité", formatted(item.startsAt));
    if (item.endsAt) field("Fin de validité", formatted(item.endsAt));
    details.hidden = !details.childElementCount;
    for (const channel of Array.isArray(item.channels) ? item.channels : []) {
      if (!Object.hasOwn(platforms, channel.platform)) continue;
      const li = document.createElement("li");
      li.textContent = platforms[channel.platform] + " · " + channel.url;
      channelList.append(li);
    }
    channelSection.hidden = !channelList.children.length;
    document.getElementById("result-note").textContent =
      item.status === "expired" ? "La période est terminée. Ce résultat atteste la licence pour sa période d’origine." :
      item.status === "legacy" ? "Ce pack a été acquis avant l’enregistrement des durées de licence. Les données de l’époque ne permettent pas de confirmer sa durée." :
      "Cette page confirme le certificat, pas l’autorisation d’un usage précis.";
    feedback.textContent = "";
    result.hidden = false;
    result.focus();
  } catch {
    feedback.textContent = errors.unavailable;
  } finally {
    clearTimeout(timer);
    form.removeAttribute("aria-busy");
    button.disabled = false;
  }
});
