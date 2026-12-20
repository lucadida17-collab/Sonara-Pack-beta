"use strict";

const { PRE_V1_ACTIVITY_CONFIG } = require("./pre-v1-activity");

const ARTIST_REWARD_IDS = Object.freeze({
  PRE_V1_SENIORITY: "PRE_V1_SENIORITY"
});

const PRE_V1_SENIORITY_BADGE_IMAGE = "/app/assets/badges/pionnier-sonara.svg";

const LEGACY_BADGE_IMAGE_PATHS = new Set([
  "/app/assets/badges/pre-v1-seniority.png",
  "/app/assets/badges/pre-v1-seniority.jpeg",
  "/app/assets/badges/pre-v1-seniority.jpg",
  "/assets/image/badge-anciennete-pre-v1.png"
]);

const ARTIST_REWARD_DEFINITIONS = Object.freeze({
  [ARTIST_REWARD_IDS.PRE_V1_SENIORITY]: Object.freeze({
    id: ARTIST_REWARD_IDS.PRE_V1_SENIORITY,
    type: "BADGE_AND_TITLE",
    title: "Pionnier Sonara",
    badgeLabel: "Pionnier Sonara",
    badgeImage: PRE_V1_SENIORITY_BADGE_IMAGE,
    permanent: true
  })
});

function ensureArtistRewards(account = {}) {
  if (!account.artistRewards || typeof account.artistRewards !== "object" || Array.isArray(account.artistRewards)) {
    account.artistRewards = {};
  }
  return account.artistRewards;
}


function normalizeArtistRewardRecord(rewardId, record = {}) {
  const definition = ARTIST_REWARD_DEFINITIONS[String(rewardId || "")] || {};
  const normalized = { ...record };

  if (String(rewardId || "") === ARTIST_REWARD_IDS.PRE_V1_SENIORITY) {
    const rawBadgeImage = String(normalized.badgeImage || "").trim();
    if (!rawBadgeImage || LEGACY_BADGE_IMAGE_PATHS.has(rawBadgeImage)) {
      normalized.badgeImage = PRE_V1_SENIORITY_BADGE_IMAGE;
    }
    normalized.badgeLabel = definition.badgeLabel;
    normalized.title = definition.title;
    if (!normalized.type) normalized.type = definition.type || null;
    if (normalized.permanent == null) normalized.permanent = Boolean(definition.permanent);
  }

  return normalized;
}

function grantArtistRewardOnce(account = {}, rewardId, metadata = {}, now = new Date()) {
  const id = String(rewardId || "").trim();
  const definition = ARTIST_REWARD_DEFINITIONS[id];
  if (!definition) return { changed: false, record: null };
  const store = ensureArtistRewards(account);
  if (store[id]?.granted) {
    const normalizedExisting = normalizeArtistRewardRecord(id, store[id]);
    if (JSON.stringify(normalizedExisting) !== JSON.stringify(store[id])) {
      store[id] = normalizedExisting;
      return { changed: true, record: normalizedExisting };
    }
    return { changed: false, record: normalizedExisting };
  }

  const record = {
    id,
    granted: true,
    grantedAt: new Date(now).toISOString(),
    source: String(metadata.source || "MISSION"),
    sourceMissionId: metadata.sourceMissionId || null,
    title: definition.title,
    type: definition.type,
    badgeLabel: definition.badgeLabel,
    badgeImage: definition.badgeImage,
    permanent: Boolean(definition.permanent)
  };
  const normalizedRecord = normalizeArtistRewardRecord(id, record);
  store[id] = normalizedRecord;
  return { changed: true, record: normalizedRecord };
}

function maybeGrantPreV1SeniorityReward(account = {}, activity = {}, now = new Date()) {
  const ended = new Date(now).getTime() >= PRE_V1_ACTIVITY_CONFIG.endTimestamp;
  const eligible = Boolean(activity?.preV1BadgeEligible);
  if (!ended || !eligible) return { changed: false, record: null, waitingForPeriodEnd: eligible && !ended };
  return grantArtistRewardOnce(account, ARTIST_REWARD_IDS.PRE_V1_SENIORITY, {
    source: "PRE_V1_MISSION",
    sourceMissionId: "pre_v1_seniority"
  }, now);
}

function hasArtistReward(account = {}, rewardId) {
  const record = ensureArtistRewards(account)[String(rewardId || "")];
  return Boolean(record?.granted);
}

function getPioneerBadge(account = {}, now = Date.now()) {
  const role = String(account?.role || "").toLowerCase();
  const status = String(account?.status || "").toLowerCase();
  if (!["user", "artist", "both"].includes(role) || status !== "approved") return null;

  const id = ARTIST_REWARD_IDS.PRE_V1_SENIORITY;
  const previous = account.artistRewards?.[id];
  const created = Date.parse(account.createdAt);
  const knownDate = Number.isFinite(created) && created <= Number(now);
  const preV1Signup = account.registrationEra === "PRE_V1" ||
    (!account.registrationEra && knownDate && created < PRE_V1_ACTIVITY_CONFIG.endTimestamp);
  if (!previous?.granted && !(knownDate && preV1Signup)) return null;

  return {
    ...ARTIST_REWARD_DEFINITIONS[id],
    grantedAt: previous?.grantedAt || (knownDate ? new Date(created).toISOString() : null)
  };
}

function getPublicArtistRewards(account = {}) {
  const store = ensureArtistRewards(account);
  for (const [rewardId, rewardRecord] of Object.entries(store)) {
    const normalizedRecord = normalizeArtistRewardRecord(rewardId, rewardRecord);
    if (JSON.stringify(normalizedRecord) !== JSON.stringify(rewardRecord)) {
      store[rewardId] = normalizedRecord;
    }
  }
  const rewards = Object.values(store)
    .filter((record) => record && record.granted)
    .map((record) => {
      const definition = ARTIST_REWARD_DEFINITIONS[record.id] || {};
      return {
        id: record.id,
        type: record.type || definition.type || null,
        title: record.title || definition.title || null,
        badgeLabel: record.badgeLabel || definition.badgeLabel || null,
        badgeImage: record.badgeImage || definition.badgeImage || null,
        permanent: record.permanent ?? Boolean(definition.permanent),
        grantedAt: record.grantedAt || null
      };
    });
  const pioneer = getPioneerBadge(account);
  if (pioneer && !rewards.some((reward) => reward.id === pioneer.id)) rewards.unshift(pioneer);
  return rewards;
}

module.exports = {
  ARTIST_REWARD_IDS,
  ARTIST_REWARD_DEFINITIONS,
  ensureArtistRewards,
  grantArtistRewardOnce,
  maybeGrantPreV1SeniorityReward,
  hasArtistReward,
  getPublicArtistRewards,
  getPioneerBadge,
  normalizeArtistRewardRecord
};
