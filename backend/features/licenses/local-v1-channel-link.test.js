"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const os = require("node:os");
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { LocalV1EvidenceStore } = require("./local-v1-evidence-store");
const { normalizeChannel, declareChannel, listForCertificates, mountLocalChannelLink, confirmChannel, removeChannel } = require("./local-v1-channel-link");

const ref = "d98df90e-8629-479c-bccc-611cdc549dab";
const otherRef = "c1be639d-db4d-414f-bdbd-29fdfebd2eea";
const NOW = Date.parse("2026-12-16T00:00:00Z");
const profile = "https://www.youtube.com/@sonarademo";
const cert = (patch = {}) => ({ id: randomUUID(), recordType: "LICENSE_VERIFY_CERTIFICATE",
  accountId: "owner", reference: ref, expiresAt: null, ...patch });
const fixture = async (t, ...certificates) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "sonara-channel-link-"));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const store = new LocalV1EvidenceStore({ dataDir: temp });
  await store.init();
  for (const certificate of certificates) await store.insert(certificate);
  return { store, temp };
};

test("four platforms accept direct profile links and remove sharing metadata", () => {
  assert.deepEqual(normalizeChannel("youtube", "https://m.youtube.com/@SonaraDemo?si=share#hello"), { platform: "youtube", url: profile });
  assert.equal(normalizeChannel("youtube", "https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv").url,
    "https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv");
  assert.equal(normalizeChannel("tiktok", "https://tiktok.com/@SonaraDemo/").url, "https://www.tiktok.com/@sonarademo");
  assert.equal(normalizeChannel("instagram", "https://instagram.com/SonaraDemo/?igsh=share").url, "https://www.instagram.com/sonarademo");
  assert.equal(normalizeChannel("twitch", "https://twitch.tv/SonaraDemo").url, "https://www.twitch.tv/sonarademo");
});

test("reject links that are not direct profiles on the selected platform", () => {
  for (const [platform, link] of [
    ["youtube", "https://www.youtube.com/watch?v=demo"], ["youtube", "https://youtu.be/demo"],
    ["youtube", "http://www.youtube.com/@sonara"], ["youtube", "https://youtube.com.example.org/@sonara"],
    ["youtube", "https://demo@youtube.com/@sonara"], ["youtube", "https://www.youtube.com:444/@sonara"],
    ["youtube", "https://www.youtube.com/@sonara%2Fvideos"], ["tiktok", "https://www.tiktok.com/@sonara/video/123"],
    ["instagram", "https://instagram.com/reel/123"], ["instagram", "https://instagram.com/explore"],
    ["twitch", "https://www.twitch.tv/directory"], ["twitch", "https://www.twitch.tv/videos/12"],
    ["tiktok", profile], ["__proto__", profile], [["youtube"], profile]
  ]) assert.throws(() => normalizeChannel(platform, link), { code: "CHANNEL_URL_INVALID" });
});

test("only owner can declare; result persists, is deduplicated and stays certificate-specific", async t => {
  const { store, temp } = await fixture(t, cert(), cert({ reference: otherRef }));
  assert.throws(() => declareChannel(store, "stranger", ref, "youtube", profile, NOW), { code: "LICENSE_NOT_FOUND" });
  assert.throws(() => declareChannel(store, "owner", "SV1-ABCDE-ABCDE-ABCDE-ABCDE", "youtube", profile, NOW), { code: "LICENSE_NOT_FOUND" });
  assert.equal(declareChannel(store, "owner", ref, "youtube", profile, NOW).created, true);
  assert.equal(declareChannel(store, "owner", ref, "youtube", "https://youtube.com/@SonaraDemo/?a=1", NOW).created, false);
  assert.equal(declareChannel(store, "owner", ref, "twitch", "https://www.twitch.tv/sonarademo", NOW).channels.length, 2);
  const reopened = new LocalV1EvidenceStore({ dataDir: temp });
  const result = listForCertificates(reopened, "owner", [ref, otherRef]);
  assert.equal(result.size, 1);
  const { linkId, ...channel } = result.get(ref)[0];
  assert.match(linkId, /^channel-link:[0-9a-f]{64}$/);
  assert.deepEqual(channel, { platform: "youtube", url: profile, status: "declared", declaredAt: new Date(NOW).toISOString() });
  assert.equal(listForCertificates(reopened, "stranger", [ref]).size, 0);
});

test("platform terms are frozen per purchase and enforced before and during association", async t => {
  const snapshot = (id, license) => ({id, packId:"pack", recordType:"LICENSE_SNAPSHOT", license});
  const old = cert({packId:"pack", licenseSnapshotId:"snapshot-old"});
  const newer = cert({reference:otherRef, packId:"pack", licenseSnapshotId:"snapshot-new"});
  const {store} = await fixture(t, snapshot("snapshot-old", {}), snapshot("snapshot-new", {allowedPlatforms:["youtube"]}), old, newer);
  const tiktok = "https://www.tiktok.com/@sonarademo";
  assert.equal(declareChannel(store, "owner", ref, "tiktok", tiktok, NOW).created, true);
  assert.throws(() => declareChannel(store, "owner", otherRef, "tiktok", tiktok, NOW),
    {code:"LICENSE_PLATFORM_NOT_ALLOWED", status:403});
  assert.throws(() => declareChannel(store, "owner", otherRef, "youtube", tiktok, NOW),
    {code:"CHANNEL_URL_INVALID"});
  let handler;
  mountLocalChannelLink({post(_path, fn) {handler=fn;}}, store);
  const result = {};
  handler({sonaraIdentity:{accountId:"owner"},params:{reference:otherRef},body:{preview:true,platform:"tiktok",url:tiktok}},
    {set(){}, status(code){ result.status=code;return this; },json(data){result.data=data;}});
  assert.equal(result.status,403);
  assert.equal(result.data.code,"LICENSE_PLATFORM_NOT_ALLOWED");
  assert.match(result.data.message,/TikTok/);
  assert.equal(declareChannel(store, "owner", otherRef, "youtube", profile, NOW).channels.length,1);
});

test("each of the four platforms can be disabled independently", async t => {
  const links = {youtube:profile, tiktok:"https://www.tiktok.com/@sonarademo",
    instagram:"https://www.instagram.com/sonarademo", twitch:"https://www.twitch.tv/sonarademo"};
  const platforms = Object.keys(links);
  const {store} = await fixture(t);
  for (const denied of platforms) {
    const reference = randomUUID();
    await store.insert({id:"snapshot-"+denied, packId:"pack", recordType:"LICENSE_SNAPSHOT",
      license:{allowedPlatforms:platforms.filter(platform => platform !== denied)}});
    await store.insert(cert({reference,packId:"pack",licenseSnapshotId:"snapshot-"+denied}));
    for (const platform of platforms) {
      if (platform === denied) assert.throws(() => declareChannel(store, "owner", reference, platform,
        links[platform], NOW), {code:"LICENSE_PLATFORM_NOT_ALLOWED"});
      else assert.equal(declareChannel(store, "owner", reference, platform, links[platform], NOW).created,true);
    }
  }
});

test("optional platform terms change new canonical snapshots but not old licenses", () => {
  const { buildCanonicalLicenseText } = require("./license-protection");
  const { normalizePackLicense, packLicenseChanged } = require("./pack-license");
  const { assessLicense } = require("./local-v1-license-review");
  const legacy = buildCanonicalLicenseText({license:{}});
  assert.equal(legacy.includes("allowedPlatforms="),false);
  assert.match(buildCanonicalLicenseText({license:{allowedPlatforms:["twitch","youtube"]}}),/\nallowedPlatforms=youtube,twitch\n/);
  assert.match(buildCanonicalLicenseText({license:{allowedPlatforms:[]}}),/\nallowedPlatforms=\n/);
  assert.deepEqual(normalizePackLicense({allowedPlatforms:["twitch","youtube"]}).allowedPlatforms,["youtube","twitch"]);
  assert.equal(packLicenseChanged({allowedPlatforms:["youtube"]},{allowedPlatforms:[]}),true);
  assert.equal(assessLicense({allowedPlatforms:["bad-platform"]}).valid,false);
});

test("expired license rejects new declarations without deleting existing ones", async t => {
  const { store } = await fixture(t, cert({ expiresAt: new Date(NOW + 1000).toISOString() }));
  declareChannel(store, "owner", ref, "youtube", profile, NOW);
  assert.throws(() => declareChannel(store, "owner", ref, "twitch", "https://www.twitch.tv/sonarademo", NOW + 1000),
    { code: "LICENSE_EXPIRED" });
  assert.equal(listForCertificates(store, "owner", [ref]).get(ref).length, 1);
});

test("authenticated route returns private declaration and ignores any client-supplied verified status", async t => {
  const { store } = await fixture(t, cert({ recordType: "LICENSE_VERIFY_LEGACY_CERTIFICATE" }));
  const register = store => {
    let handler;
    mountLocalChannelLink({post(path, fn) { assert.equal(path, "/api/account/license-channels/:reference"); handler = fn; }}, store);
    return accountId => {
      const result = {};
      handler({ sonaraIdentity: accountId && { accountId }, params: { reference: ref },
        body: { platform: "youtube", url: profile, status: "verified", accountId: "owner" } }, {
        set(k, v) { result[k] = v; }, status(code) { result.status = code; return this; },
        json(data) { result.data = data; }
      });
      return result;
    };
  };
  assert.equal(register(null)("owner").status, 404);
  const call = register(store);
  assert.equal(call(null).status, 401);
  assert.equal(call("stranger").status, 404);
  const first = call("owner");
  assert.equal(first.status, 201);
  assert.equal(first["Cache-Control"], "private, no-store");
  assert.equal(first.data.channels[0].status, "declared");
  assert.equal(call("owner").status, 200);
});

test("removal is owner- and certificate-scoped, idempotent and keeps signed history", async t => {
  const { store, temp } = await fixture(t, cert(), cert({ reference: otherRef }));
  const initial = declareChannel(store, "owner", ref, "youtube", profile, NOW).channels[0];
  confirmChannel(store, "owner", ref, "youtube", profile, "provider-1", NOW);
  assert.throws(() => removeChannel(store, "stranger", ref, initial.linkId, NOW), { code: "LICENSE_NOT_FOUND" });
  assert.throws(() => removeChannel(store, "owner", otherRef, initial.linkId, NOW), { code: "CHANNEL_NOT_FOUND" });
  assert.deepEqual(removeChannel(store, "owner", ref, initial.linkId, NOW), []);
  assert.deepEqual(removeChannel(store, "owner", ref, initial.linkId, NOW), []);
  const reopened = new LocalV1EvidenceStore({ dataDir: temp });
  assert.equal(listForCertificates(reopened, "owner", [ref]).size, 0);
  assert.equal(reopened.readLocal().filter(r => r.recordType === "LICENSE_CHANNEL_REMOVAL").length, 1);
  assert.equal(reopened.readLocal().filter(r => r.recordType === "LICENSE_CHANNEL_PROOF").length, 1);
  const relink = declareChannel(reopened, "owner", ref, "youtube", profile, NOW).channels[0];
  assert.notEqual(relink.linkId, initial.linkId);
  assert.equal(relink.status, "declared");
  assert.throws(() => confirmChannel(reopened, "owner", ref, "youtube", profile, "provider-1", NOW, initial.linkId),
    { code: "CHANNEL_CHANGED" });
  assert.equal(removeChannel(reopened, "owner", ref, initial.linkId, NOW)[0].linkId, relink.linkId);
});

test("stable provider identity cannot verify on two accounts but can cover multiple licenses of one owner", async t => {
  const { store } = await fixture(t, cert(), cert({ reference: otherRef }), cert({ accountId: "second" }));
  const alias = "https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv";
  const first = declareChannel(store, "owner", ref, "youtube", profile, NOW).channels[0];
  const second = declareChannel(store, "owner", otherRef, "youtube", profile, NOW).channels[0];
  declareChannel(store, "second", ref, "youtube", alias, NOW);
  confirmChannel(store, "owner", ref, "youtube", profile, "provider-1", NOW);
  confirmChannel(store, "owner", otherRef, "youtube", profile, "provider-1", NOW);
  assert.throws(() => confirmChannel(store, "second", ref, "youtube", alias, "provider-1", NOW), { code: "CHANNEL_ALREADY_VERIFIED" });
  assert.equal(listForCertificates(store, "second", [ref]).get(ref)[0].status, "declared");
  removeChannel(store, "owner", ref, first.linkId, NOW);
  assert.throws(() => confirmChannel(store, "second", ref, "youtube", alias, "provider-1", NOW), { code: "CHANNEL_ALREADY_VERIFIED" });
  removeChannel(store, "owner", otherRef, second.linkId, NOW);
  confirmChannel(store, "second", ref, "youtube", alias, "provider-1", NOW);
  assert.equal(listForCertificates(store, "second", [ref]).get(ref)[0].status, "verified");
});
