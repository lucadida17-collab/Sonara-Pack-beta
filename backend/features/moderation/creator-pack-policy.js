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

const CONTENT_ID_ATTESTATION_VERSION = "2026-12-23-v1";
function recordContentIdAttestation(pack, now = new Date()) {
  // Never trust a client-supplied timestamp or policy version.
  delete pack.content_id_attestation_record;
  if (pack.content_id_attestation !== true)
    return { code: "PACK_CONTENT_ID_ATTESTATION_REQUIRED", message: "Confirme que les tracks ne sont pas inscrites à Content ID ni à un autre système de revendication automatique." };
  if (Array.isArray(pack.tracks) && pack.tracks.some(track => track?.rightsInfo?.management === "content_id"))
    return { code: "PACK_CONTENT_ID_CONFLICT", message: "Une track est déclarée sous gestion Content ID. Retire cette inscription avant de publier." };
  pack.content_id_attestation_record = { accepted: true, version: CONTENT_ID_ATTESTATION_VERSION, acceptedAt: now.toISOString() };
  return null;
}
function isCreatorCataloguePack(pack) {
  return pack?.status === "approved" && String(pack.contentType || "audio").toLowerCase() === "audio" &&
    pack.pack_destination === CREATOR && !publicationIssue(pack);
}


function catalogueTrackUsages(pack) {
  const available = new Set((Array.isArray(pack?.tracks) ? pack.tracks : []).map(t => String(t.id ?? "")));
  const seen = new Set();
  return (Array.isArray(pack?.creator_track_usages) ? pack.creator_track_usages : []).filter(item => {
    const id = typeof item?.trackId === "string" ? item.trackId : "";
    if (!id || !available.has(id) || seen.has(id) || !validUsage(item.usage)) return false;
    seen.add(id);
    return true;
  }).map(item => ({ trackId: item.trackId, usage: item.usage }));
}
function catalogueUsageIds(pack) {
  if (!validUsage(pack?.creator_usage)) return [];
  return [...new Set([pack.creator_usage, ...catalogueTrackUsages(pack).map(item => item.usage)])];
}
function setPackSituation(pack, usage, attestation, trackUsages) {
  if (!validUsage(usage)) return { code:"PACK_CREATOR_USAGE_INVALID", message:"Choisis une situation valide pour le pack." };
  const candidate = {...pack, creator_usage: usage, creator_attestation: attestation === true};
  const issue = publicationIssue(candidate);
  if (issue) return issue;
  if (trackUsages !== undefined) {
    if (!Array.isArray(trackUsages) || trackUsages.length > (pack.tracks || []).length ||
        catalogueTrackUsages({...pack, creator_track_usages: trackUsages}).length !== trackUsages.length) {
      return {code:"PACK_TRACK_USAGE_INVALID",message:"Une situation de track est invalide. Actualise le pack et réessaie."};
    }
    candidate.creator_track_usages = catalogueTrackUsages({...pack, creator_track_usages: trackUsages});
  }
  pack.creator_usage = usage;
  pack.creator_attestation = true;
  pack.pack_destination = CREATOR;
  if (trackUsages !== undefined) pack.creator_track_usages = candidate.creator_track_usages;
  return null;
}
module.exports = { recordContentIdAttestation, CONTENT_ID_ATTESTATION_VERSION, USAGES, CREATOR, ARTIST_BEAT, REPORT_LABEL, publicationIssue, isCreatorCataloguePack, validUsage, catalogueUsageIds, catalogueTrackUsages, setPackSituation };
