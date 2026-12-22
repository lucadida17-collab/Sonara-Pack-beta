"use strict";

const USAGES = Object.freeze({
  cinematic_emotion: "Cinématique & Émotion",
  vlog_lifestyle: "Vlog & Lifestyle",
  documentary_suspense: "Documentaire & Suspense",
  urban_energy: "Urbain & Énergie",
  podcast_chill: "Podcast & Chill",
  gaming_tech: "Gaming & Tech",
  intro_transition: "Intro & Transition",
});
const CREATOR = "creator_pack";
const ARTIST_BEAT = "artist_beat";
const MESSAGE = "Sonara Pack est dédié aux packs musicaux et ambiances pour créateurs vidéo (sans tags vocaux ni format Type Beat). Renomme ton pack selon son univers ou son ambiance.";
const REPORT_LABEL = "Contient un tag vocal / Format Type Beat non adapté aux créateurs vidéo";

function textKey(value) {
  return String(value ?? "").normalize("NFKD").toLowerCase()
    .replace(/\p{M}|\p{Cf}/gu, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function contentViolation(pack) {
  const pattern = /(?:^| )(?:type beats?|instru rap|free for profit|lease beats?)(?: |$)/u;
  return [pack.title, pack.description].some(value => pattern.test(textKey(value)));
}

function validUsage(value) {
  return typeof value === "string" && Object.hasOwn(USAGES, value);
}

function publicationIssue(pack, { requireAttestation = true } = {}) {
  if ((pack.pack_destination ?? CREATOR) !== CREATOR)
    return { code: "PACK_DESTINATION_UNAVAILABLE", message: MESSAGE };
  if (contentViolation(pack)) return { code: "PACK_TYPE_BEAT", message: MESSAGE };
  if (!requireAttestation) return null;
  if (!validUsage(pack.creator_usage))
    return { code: "PACK_CREATOR_USAGE_REQUIRED", message: "Choisis une situation d’utilisation pour le pack." };
  if (pack.creator_attestation !== true)
    return { code: "PACK_CREATOR_ATTESTATION_REQUIRED", message: "Confirme que ce pack est conçu pour la création de contenu et sans tag vocal de producteur." };
  return null;
}

function isCreatorCataloguePack(pack) {
  return pack?.status === "approved" && String(pack.contentType || "audio").toLowerCase() === "audio" &&
    pack.pack_destination === CREATOR && !publicationIssue(pack);
}

function catalogueUsageIds(pack) {
  const base = pack?.creator_usage;
  const tracks = Array.isArray(pack?.tracks) ? pack.tracks : [];
  return [...new Set((tracks.length ? tracks.map(track => validUsage(track.creator_usage) ? track.creator_usage : base) : [base]).filter(validUsage))];
}
function setTrackSituation(pack, trackId, usage, attestation) {
  if (!validUsage(usage)) return { code:"PACK_CREATOR_USAGE_INVALID", message:"Choisis une situation valide." };
  const tracks = Array.isArray(pack.tracks) ? pack.tracks : [];
  const track = tracks.find(t => String(t.id) === String(trackId));
  if (!track) return { code:"TRACK_NOT_FOUND", message:"Morceau introuvable." };
  const candidate = {...pack, creator_usage: validUsage(pack.creator_usage) ? pack.creator_usage : usage, creator_attestation: attestation === true};
  const issue = publicationIssue(candidate);
  if (issue) return issue;
  pack.creator_usage = candidate.creator_usage;
  pack.creator_attestation = true;
  pack.pack_destination = CREATOR;
  track.creator_usage = usage;
  return null;
}
module.exports = { USAGES, CREATOR, ARTIST_BEAT, REPORT_LABEL, publicationIssue, isCreatorCataloguePack, validUsage, catalogueUsageIds, setTrackSituation };
