"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { buildMissionPayload } = require("./mission-system");
const { grantArtistRewardOnce, ARTIST_REWARD_IDS } = require("../pre-v1/artist-rewards");
const { grantMissionRewardOnce, attachRewardState } = require("./mission-rewards");

test("Clôture exceptionnelle Pre-V1 : 2 missions à 100% sans falsifier l'activité", () => {
  const activity = { activeMonthsCount: 2, preV1PublishedPacks: 9 };
  const payload = buildMissionPayload({ mode: "PRE_V1_MANUAL", activity });
  assert.equal(payload.missions.length, 2);
  assert.deepEqual(payload.missions.map((m) => m.progressPercent), [100, 100]);
  assert.deepEqual(payload.missions.map((m) => m.closeout), [true, true]);
  assert.deepEqual(payload.missions.map((m) => m.currentValue), [2, 9]);
  assert.deepEqual(payload.missions.map((m) => m.actualProgressPercent), [50, 100]);
  assert.deepEqual(payload.missions.map((m) => m.state), ["COMPLETED_WAITING_REWARD", "COMPLETED_WAITING_REWARD"]);
});

test("Badge et boost attribués une seule fois; boost existant non réinitialisé", () => {
  const payload = buildMissionPayload({ mode: "PRE_V1_MANUAL", activity: { activeMonthsCount: 0, preV1PublishedPacks: 0 } });
  const account = {};
  const now = new Date("2026-10-09T00:00:00Z");
  const seniority = grantArtistRewardOnce(account, ARTIST_REWARD_IDS.PRE_V1_SENIORITY, { source: "PRE_V1_MISSION_CLOSEOUT" }, now);
  const boost = grantMissionRewardOnce(account, payload.missions[1], now);
  assert.equal(seniority.changed, true);
  assert.equal(boost.changed, true);
  assert.equal(boost.record.visibilityBonus, 7);
  assert.equal(boost.record.expiresAt, "2026-10-23T00:00:00.000Z");
  assert.equal(grantArtistRewardOnce(account, ARTIST_REWARD_IDS.PRE_V1_SENIORITY, {}, now).changed, false);
  assert.equal(grantMissionRewardOnce(account, payload.missions[1], new Date("2026-10-10T00:00:00Z")).changed, false);
  assert.equal(attachRewardState(payload.missions[1], account).state, "REWARDED");
  assert.equal(account.missionRewards.pre_v1_catalog.expiresAt, "2026-10-23T00:00:00.000Z");
});

test("Le mode V1 dynamique reste indépendant de la clôture Pre-V1", () => {
  const payload = buildMissionPayload({ mode: "V1_DYNAMIC", activity: {} });
  assert.equal(payload.missions.length, 1);
  assert.equal(payload.missions[0].id, "v1_creation_1");
  assert.equal(payload.missions[0].closeout, undefined);
  assert.equal(payload.dynamicEngineEnabled, true);
});

const { resolveMissionMode, createV1Missions, selectPublishedArtistPacks, missionAcquisitionQuery, buildV1MissionMetrics } = require('./mission-system');

test('Le lancement V1 remplace SONARA_MISSION_MODE, MAIN reste verrouillé', () => {
  const keys = ['V1_LANCEMENT', 'V2_LANCEMENT', 'SONARA_MISSION_MODE'];
  const before = keys.map(k => process.env[k]);
  try {
    process.env.SONARA_MISSION_MODE = 'V1_DYNAMIC';
    process.env.V2_LANCEMENT = 'true';
    process.env.V1_LANCEMENT = 'false';
    assert.equal(resolveMissionMode(undefined, { environment: 'local' }), 'PRE_V1_MANUAL');
    process.env.SONARA_MISSION_MODE = 'PRE_V1_MANUAL';
    process.env.V1_LANCEMENT = 'true';
    for (const environment of ['local','test']) {
      assert.equal(resolveMissionMode(undefined, { environment }), 'V1_DYNAMIC');
      assert.equal(buildMissionPayload({ environment, metrics: { publishedPacks: 1 } }).missions.length, 3);
    }
    assert.equal(resolveMissionMode(undefined, { environment: 'main' }), 'PRE_V1_MANUAL');
    assert.equal(buildMissionPayload({ environment: 'main' }).missions.length, 2);
    delete process.env.V1_LANCEMENT;
    assert.equal(resolveMissionMode(undefined, { environment: 'local' }), 'PRE_V1_MANUAL');
  } finally { keys.forEach((key,i) => before[i] === undefined ? delete process.env[key] : process.env[key] = before[i]); }
});

test('Un nouvel artiste reçoit une mission de publication, pas trois missions fictives', () => {
  const missions = createV1Missions({publishedPacks:0});
  assert.equal(missions.length,1);
  assert.equal(missions[0].targetValue,1);
  assert.equal(missions[0].currentValue,0);
  assert.equal(missions[0].progressPercent,0);
});

test('Artiste actif : trois missions réelles, stables entre deux consultations', () => {
  const metrics = {publishedPacks:1, downloads:2, uniqueAudience:1};
  const missions = createV1Missions(metrics);
  assert.equal(missions.length,3);
  assert.deepEqual(missions.map(m=>m.currentValue),[1,2,1]);
  assert.deepEqual(missions.map(m=>m.targetValue),[3,5,3]);
  assert.deepEqual(missions,createV1Missions(metrics));
  assert.deepEqual(missions.map(m=>m.rewardType),['NONE','NONE','NONE']);
});

test('Les prochains objectifs avancent automatiquement au seuil atteint', () => {
  const previous = createV1Missions({publishedPacks:2,downloads:4,uniqueAudience:2});
  const next = createV1Missions({publishedPacks:3,downloads:5,uniqueAudience:3});
  assert.deepEqual(previous.map(m=>m.targetValue),[3,5,3]);
  assert.deepEqual(next.map(m=>m.targetValue),[5,10,5]);
  assert.ok(next.every((m,i)=>m.id !== previous[i].id));
  assert.equal(createV1Missions({publishedPacks:80})[0].targetValue,100);
});

test('Les statistiques ignorent les brouillons, les packs cachés, MIDI et les autres artistes', () => {
  const account = {id:'artist',accountId:'artist'};
  const base = {id:'p1',artistId:'artist',status:'approved',tracks:[{id:'t1'}]};
  const packs = selectPublishedArtistPacks([base,base,{...base,id:'p2',status:'pending'},{...base,id:'p3',moderationHidden:true},{...base,id:'p4',contentType:'midi'},{...base,id:'p5',artistId:'other'}], account);
  assert.deepEqual(packs,[base]);
  assert.deepEqual(missionAcquisitionQuery(packs),{$or:[{'accounts.downloadedPacks':{$in:['p1']}},{'accounts.downloadedTracks':{$in:['t1']}}]});
  assert.equal(missionAcquisitionQuery([]),null);
  const roots = [{id:'owner',accounts:[{id:'artist',downloadedPacks:['p1']},{id:'alt',downloadedTracks:['t1']}]},{id:'buyer1',accounts:[{id:'buyer1',downloadedPacks:['p1','p1'],downloadedTracks:['t1','t1']}]},{id:'buyer2',accounts:[{id:'buyer2',downloadedPacks:['p2','unknown']}]},{id:'buyer3',accounts:[{id:'buyer3',downloadedTracks:['t1']}]}];
  assert.deepEqual(buildV1MissionMetrics(packs,roots,{rootUser:{id:'owner'},account}),{publishedPacks:1,downloads:3,uniqueAudience:2});
});
