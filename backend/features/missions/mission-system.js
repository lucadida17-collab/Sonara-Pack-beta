"use strict";

const { isV1Launched } = require("../../config/v2-mode");
const { buildCreatorAcquisitionAnalytics } = require("../creator/creator-analytics");

const MISSION_MODES = Object.freeze({
  PRE_V1_MANUAL: "PRE_V1_MANUAL",
  V1_DYNAMIC: "V1_DYNAMIC"
});

const MISSION_STATES = Object.freeze({
  IN_PROGRESS: "IN_PROGRESS",
  COMPLETED_WAITING_REWARD: "COMPLETED_WAITING_REWARD",
  REWARDED: "REWARDED"
});

const PRE_V1_MISSIONS = Object.freeze({
  seniority: Object.freeze({
    id: "pre_v1_seniority",
    category: "SPECIAL",
    target: 4,
    unit: "active_months",
    difficultyScore: 55,
    difficultyTier: "MEDIUM",
    rewardTier: "EXCEPTIONAL",
    rewardType: "FUTURE_REWARD"
  }),
  publishedPacks: Object.freeze({
    id: "pre_v1_catalog",
    category: "CREATION",
    target: 8,
    unit: "published_packs",
    difficultyScore: 62,
    difficultyTier: "MEDIUM",
    rewardTier: "MEDIUM",
    rewardType: "VISIBILITY_BOOST"
  })
});

// Clôture exceptionnelle des deux missions historiques Pre-V1.
// La progression factuelle (mois / packs) reste inchangée dans l'activité :
// seule la mission est clôturée et ses récompenses sont attribuées une fois.
const PRE_V1_MISSIONS_CLOSED = true;

const V1_DYNAMIC_CONFIG = Object.freeze({
  maxActiveMissions: 3,
  newArtistStartsWithIntroMission: true,
  families: Object.freeze([
    "CREATION",
    "AUDIENCE",
    "SALES",
    "REVENUE",
    "DOWNLOADS",
    "FANS",
    "GROWTH",
    "SPECIAL"
  ]),
  difficulties: Object.freeze(["EASY", "MEDIUM", "HARD", "EXCEPTIONAL"]),
  rewardTiers: Object.freeze(["NONE", "SMALL", "MEDIUM", "LARGE", "EXCEPTIONAL"]),
  rewardTypes: Object.freeze([
    "NONE",
    "VISIBILITY_BOOST",
    "FUTURE_REWARD"
  ])
});

function resolveMissionMode(value, { environment = "main" } = {}) {
  // Explicit internal modes remain available for historical tests. Runtime
  // routes use the same launch policy as the commercial configuration.
  if (value === MISSION_MODES.V1_DYNAMIC || value === MISSION_MODES.PRE_V1_MANUAL) return value;
  return isV1Launched(String(environment).trim().toLowerCase())
    ? MISSION_MODES.V1_DYNAMIC
    : MISSION_MODES.PRE_V1_MANUAL;
}

function clampProgress(currentValue, targetValue) {
  const current = Math.max(0, Number(currentValue || 0));
  const target = Math.max(1, Number(targetValue || 1));
  return Math.min(100, Math.round((current / target) * 100));
}

function missionState(currentValue, targetValue, rewarded = false) {
  if (rewarded) return MISSION_STATES.REWARDED;
  return Number(currentValue || 0) >= Number(targetValue || 0)
    ? MISSION_STATES.COMPLETED_WAITING_REWARD
    : MISSION_STATES.IN_PROGRESS;
}

function createMissionProgress(currentValue, targetValue) {
  const current = Math.max(0, Number(currentValue || 0));
  const target = Math.max(1, Number(targetValue || 1));
  return {
    currentValue: current,
    targetValue: target,
    progressPercent: clampProgress(current, target)
  };
}

function createPreV1ManualMissions(activity = {}) {
  const activeMonths = Number(activity.activeMonthsCount || 0);
  const publishedPacks = Number(activity.preV1PublishedPacks || 0);

  const seniority = createMissionProgress(activeMonths, PRE_V1_MISSIONS.seniority.target);
  const catalog = createMissionProgress(publishedPacks, PRE_V1_MISSIONS.publishedPacks.target);

  const missions = [
    {
      id: PRE_V1_MISSIONS.seniority.id,
      category: PRE_V1_MISSIONS.seniority.category,
      title: "Ancienneté Pre-V1",
      description: "Soyez actif pendant 4 mois différents de la Pre-V1.",
      unit: PRE_V1_MISSIONS.seniority.unit,
      difficultyScore: PRE_V1_MISSIONS.seniority.difficultyScore,
      difficultyTier: PRE_V1_MISSIONS.seniority.difficultyTier,
      rewardTier: PRE_V1_MISSIONS.seniority.rewardTier,
      rewardType: PRE_V1_MISSIONS.seniority.rewardType,
      ...seniority,
      state: missionState(seniority.currentValue, seniority.targetValue),
      reward: {
        defined: true,
        type: "BADGE_AND_TITLE",
        label: "Badge + titre Ancienneté Pre-V1",
        value: null,
        duration: null
      }
    },
    {
      id: PRE_V1_MISSIONS.publishedPacks.id,
      category: PRE_V1_MISSIONS.publishedPacks.category,
      title: "Construire votre catalogue",
      description: "Publiez 8 packs sur Sonara Pack pendant la Pre-V1.",
      unit: PRE_V1_MISSIONS.publishedPacks.unit,
      difficultyScore: PRE_V1_MISSIONS.publishedPacks.difficultyScore,
      difficultyTier: PRE_V1_MISSIONS.publishedPacks.difficultyTier,
      rewardTier: PRE_V1_MISSIONS.publishedPacks.rewardTier,
      rewardType: PRE_V1_MISSIONS.publishedPacks.rewardType,
      ...catalog,
      state: missionState(catalog.currentValue, catalog.targetValue),
      reward: {
        defined: true,
        type: "VISIBILITY_BOOST",
        label: "Boost de visibilité",
        value: null,
        duration: null
      }
    }
  ];

  return PRE_V1_MISSIONS_CLOSED
    ? missions.map((mission) => ({
        ...mission,
        actualProgressPercent: mission.progressPercent,
        progressPercent: 100,
        state: MISSION_STATES.COMPLETED_WAITING_REWARD,
        closeout: true
      }))
    : missions;
}

function resolveArtistDifficultyTier(metrics = {}) {
  const publishedPacks = Math.max(0, Number(metrics.publishedPacks || 0));
  const downloads = Math.max(0, Number(metrics.downloads || 0));
  const reputation = Math.max(0, Number(metrics.reputation || 0));

  if (reputation >= 85 || downloads >= 5000 || publishedPacks >= 40) return "EXCEPTIONAL";
  if (reputation >= 65 || downloads >= 1000 || publishedPacks >= 20) return "HARD";
  if (reputation >= 35 || downloads >= 100 || publishedPacks >= 8) return "MEDIUM";
  return "EASY";
}

function createRewardTemplate({ type = null, value = null, duration = null, tier = null } = {}) {
  return { type, value, duration, tier };
}

function count(value) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= 0 ? number : 0;
}

function selectPublishedArtistPacks(packs, account) {
  const ids = new Set([account?.id, account?.accountId].filter(Boolean).map(String));
  const seen = new Set();
  return (Array.isArray(packs) ? packs : []).filter(pack => {
    const id = String(pack?.id || "");
    const allowed = id && !seen.has(id) && pack.status === "approved" &&
      pack.moderationHidden !== true && String(pack.contentType || "audio").toLowerCase() === "audio" &&
      [pack.artistId, pack.accountId, pack.artistAccountId, pack.artistProfile?.accountId]
        .filter(Boolean).some(value => ids.has(String(value)));
    if (allowed) seen.add(id);
    return allowed;
  });
}

function missionAcquisitionQuery(packs) {
  const packIds = packs.map(pack => String(pack.id));
  const trackIds = packs.flatMap(pack => (Array.isArray(pack.tracks) ? pack.tracks : [])
    .map(track => String(track?.id || "")).filter(Boolean));
  const clauses = [];
  if (packIds.length) clauses.push({ "accounts.downloadedPacks": { $in: packIds } });
  if (trackIds.length) clauses.push({ "accounts.downloadedTracks": { $in: trackIds } });
  return clauses.length ? { $or: clauses } : null;
}

function buildV1MissionMetrics(packs, roots, artistResult) {
  // Exclude the artist's own root account, including its alternate accounts.
  const ownRootId = String(artistResult?.rootUser?.id || "");
  const ownIds = new Set([artistResult?.account?.id, artistResult?.account?.accountId]
    .filter(Boolean).map(String));
  const externalRoots = (Array.isArray(roots) ? roots : [])
    .filter(root => !ownRootId || String(root?.id || "") !== ownRootId)
    .map(root => ({ ...root, accounts: (Array.isArray(root?.accounts) ? root.accounts : [])
      .filter(account => ![account?.id, account?.accountId].filter(Boolean).some(id => ownIds.has(String(id)))) }));
  const { totals } = buildCreatorAcquisitionAnalytics(externalRoots, packs);
  return { publishedPacks: packs.length, downloads: totals.downloadCount, uniqueAudience: totals.uniqueAudienceCount };
}

// Cumulative milestones, stable until reached. No new reward entitlement:
// the existing Pre-V1 badge/boost remains independent of these objectives.
const V1_MILESTONES = Object.freeze({
  creation: Object.freeze([1, 3, 5, 8, 12, 20, 40]),
  downloads: Object.freeze([1, 5, 10, 25, 50, 100, 250, 500, 1000, 5000]),
  audience: Object.freeze([1, 3, 5, 10, 25, 50, 100, 250, 500, 1000])
});
function nextMilestone(value, milestones, step) {
  return milestones.find(target => target > value) || (Math.floor(value / step) + 1) * step;
}
function createV1Missions(metrics = {}) {
  const published = count(metrics.publishedPacks);
  const downloads = count(metrics.downloads);
  const audience = count(metrics.uniqueAudience);
  const difficultyTier = resolveArtistDifficultyTier({ publishedPacks: published, downloads });
  const score = { EASY: 20, MEDIUM: 55, HARD: 75, EXCEPTIONAL: 95 }[difficultyTier];
  const make = (family, category, title, description, unit, current, milestones, step) => {
    const target = nextMilestone(current, milestones, step);
    return {
      id: `v1_${family}_${target}`, category, title, description: description(target), unit,
      difficultyScore: score, difficultyTier, rewardTier: "NONE", rewardType: "NONE",
      ...createMissionProgress(current, target), state: missionState(current, target),
      reward: { defined: false, type: "NONE", value: null, duration: null }
    };
  };
  const creation = make("creation", "CREATION", published ? "Développer votre catalogue" : "Publier votre premier pack",
    target => `Atteignez ${target} pack(s) audio publié(s) et approuvé(s).`, "published_packs", published, V1_MILESTONES.creation, 20);
  if (!published && V1_DYNAMIC_CONFIG.newArtistStartsWithIntroMission) return [creation];
  return [creation,
    make("downloads", "DOWNLOADS", "Faire découvrir vos morceaux", target => `Atteignez ${target} acquisition(s) de vos packs ou morceaux.`, "acquisitions", downloads, V1_MILESTONES.downloads, 1000),
    make("audience", "AUDIENCE", "Développer votre audience", target => `Atteignez ${target} compte(s) ayant acquis vos contenus.`, "unique_audience", audience, V1_MILESTONES.audience, 500)
  ].slice(0, V1_DYNAMIC_CONFIG.maxActiveMissions);
}

function createV1DynamicArchitecture(metrics = {}) {
  const newArtist = count(metrics.publishedPacks) === 0;
  return {
    enabled: true,
    generatedMissions: createV1Missions(metrics),
    maxActiveMissions: V1_DYNAMIC_CONFIG.maxActiveMissions,
    introductionOnly: newArtist && V1_DYNAMIC_CONFIG.newArtistStartsWithIntroMission,
    difficulty: resolveArtistDifficultyTier(metrics),
    families: V1_DYNAMIC_CONFIG.families,
    rewardModel: {
      tiers: V1_DYNAMIC_CONFIG.rewardTiers,
      types: V1_DYNAMIC_CONFIG.rewardTypes,
      template: createRewardTemplate()
    }
  };
}

function buildMissionPayload({ activity = {}, mode, metrics = {}, environment } = {}) {
  const missionMode = resolveMissionMode(mode, { environment });
  if (missionMode === MISSION_MODES.PRE_V1_MANUAL) {
    return {
      mode: missionMode,
      dynamicEngineEnabled: false,
      maxActiveMissions: 2,
      missions: createPreV1ManualMissions(activity),
      dynamic: null
    };
  }
  const dynamic = createV1DynamicArchitecture(metrics);
  return {
    mode: missionMode,
    dynamicEngineEnabled: true,
    maxActiveMissions: V1_DYNAMIC_CONFIG.maxActiveMissions,
    missions: dynamic.generatedMissions,
    dynamic
  };
}

module.exports = {
  MISSION_MODES,
  MISSION_STATES,
  PRE_V1_MISSIONS,
  PRE_V1_MISSIONS_CLOSED,
  V1_DYNAMIC_CONFIG,
  resolveMissionMode,
  createMissionProgress,
  createPreV1ManualMissions,
  resolveArtistDifficultyTier,
  createRewardTemplate,
  createV1DynamicArchitecture,
  buildMissionPayload,
  createV1Missions,
  selectPublishedArtistPacks,
  missionAcquisitionQuery,
  buildV1MissionMetrics
};
