"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { buildLicenseSnapshot } = require("./license-protection");
const { LocalV1EvidenceStore } = require("./local-v1-evidence-store");
const { createService, RULE } = require("./local-v1-license-terms");
const verify = require("./local-v1-license-verify");
const channelLink = require("./local-v1-channel-link");

test("signed grants receive permanent public codes, and renewal retains expired proof", async t => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "sonara-verify-"));
  t.after(() => {
    for (const name of fs.readdirSync(dataDir)) fs.unlinkSync(path.join(dataDir, name));
    fs.rmdirSync(dataDir);
  });
  const store = new LocalV1EvidenceStore({dataDir});
  await store.init();
  const terms = createService(store);
  const account = {id: "buyer"};
  const snapshot = await store.insert(buildLicenseSnapshot({ id:"pack", title:"Pack de test", license:{
    name:"Licence de l’achat initial", version:2, creditRequired:true,
    permissions:{advertising:false}, customRestrictions:["Pas de campagne politique"],
    customTerms:"Crédit au générique."
  }}));
  const {licenseHash} = snapshot;
  async function purchase(suffix, paidAt, trackId = "track") {
    const acceptance = await store.insert({id:"a" + suffix, acceptanceId:"a" + suffix,
      recordType:"LICENSE_ACCEPTANCE", accountId:account.id, packId:"pack", trackId,
      artistId:"artist", licenseSnapshotId:snapshot.id, licenseHash, packLicenseVersion:2, acceptedAt:paidAt});
    await terms.recordOffer(acceptance, {term:"1_year", rule:RULE, trackIds:trackId ? [trackId] : ["track", "other"]});
    const reservation = terms.reserve(account.id, "pack", trackId, "1_year", acceptance.id, account, true);
    const sessionId = "cs_test_" + suffix;
    await terms.link(reservation.id, sessionId);
    const result = terms.grant({session:{id:sessionId, livemode:false, payment_status:"paid",
      metadata:{sonaraEnvironment:"LOCAL", packId:"pack", trackId, licenseAcceptanceId:acceptance.id,
        sonaraLicenseTerm:"1_year", sonaraTermReservationId:reservation.id}}, account, paidAt});
    await terms.close(reservation.id,"paid");
    return result;
  }

  await store.insert({id:"legacy", recordType:"LICENSE_ACCEPTANCE", accountId:account.id});
  assert.deepEqual(verify.listOrIssue(store, account.id), []);
  const firstGrant = await purchase("first", "2024-01-02T00:00:00.000Z");
  assert.deepEqual(verify.listOrIssue(store, account.id, new Map(), "other-pack"), []);
  assert.equal(store.readLocal().filter(row => row.recordType === "LICENSE_VERIFY_CERTIFICATE").length, 0);
  const [first] = verify.listOrIssue(store, account.id, new Map(), "pack");
  assert.match(first.reference, /^[0-9a-f-]{36}$/);
  assert.match(first.verificationCode, /^SV1(?:-[0-9A-HJKMNP-TV-Z]{5}){4}$/);
  assert.equal(verify.libraryView(first).verificationCode, first.verificationCode);
  assert.equal(store.readLocal().find(row => row.id === first.id).verificationCode, undefined);
  assert.deepEqual(verify.listOrIssue(store, account.id), [first]);
  assert.deepEqual(verify.listOrIssue(store, "another"), []);
  assert.equal(verify.libraryView(first, undefined, Date.UTC(2025,0,2)).status, "expired");
  const catalogue = new Map([["pack", {title:"Le pack",tracks:[{id:"track",title:"2"}]}]]);
  catalogue.get("pack").license = {name:"Conditions actuelles", creditRequired:false, permissions:{advertising:true}};
  const [named] = verify.listOrIssue(store, account.id, catalogue);
  const archivedRights = verify.libraryView(named, catalogue.get("pack")).rights;
  assert.equal(archivedRights.name,"Licence de l’achat initial");
  assert.equal(archivedRights.creditRequired,true);
  assert.equal(archivedRights.permissions.includes("advertising"),false);
  assert.ok(archivedRights.permissions.includes("videoFilm"));
  assert.deepEqual(archivedRights.customRestrictions,["Pas de campagne politique"]);
  assert.equal(archivedRights.customTerms,"Crédit au générique.");
  assert.equal(verify.libraryView(named).term,"1_year");
  assert.doesNotMatch(JSON.stringify(archivedRights),/accountId|licenseHash|updatedBy/);
  assert.equal(named.reference, first.reference);
  assert.equal(verify.libraryView(named).packTitle, "Le pack");
  assert.equal(verify.libraryView(named).trackTitle, "2");
  assert.equal(verify.libraryView(verify.listOrIssue(store, account.id)[0]).packTitle, "Le pack");
  assert.equal(store.readLocal().find(row => row.id === first.id).packTitle, "");
  assert.deepEqual(Object.keys(verify.libraryView(first)).sort(),
    ["artistName","expiresAt","firstDownloadedAt","licenseVersion","packTitle","paidAt","reference","rights","scope","status","term","trackTitle","verificationCode"]);

  const termStart = Date.UTC(2024, 5, 1);
  const channel = {platform:"youtube", url:"https://www.youtube.com/@sonarademo"};
  const oldLink = channelLink.declareChannel(store, account.id, first.reference, channel.platform, channel.url, termStart).channels[0];
  assert.throws(() => channelLink.shareChannel(store, account.id, first.reference, oldLink.linkId, true, termStart),
    {code:"CHANNEL_NOT_VERIFIED"});
  channelLink.confirmChannel(store, account.id, first.reference, channel.platform, channel.url, "stable-youtube-id", termStart);
  assert.deepEqual(verify.publicVerification(store, first.verificationCode, termStart).certificate.channels, []);
  assert.throws(() => channelLink.shareChannel(store, "another", first.reference, oldLink.linkId, true, termStart),
    {code:"LICENSE_NOT_FOUND"});
  channelLink.shareChannel(store, account.id, first.reference, oldLink.linkId, true, termStart);
  assert.deepEqual(verify.publicVerification(store, first.verificationCode, termStart).certificate.channels, [channel]);
  assert.deepEqual(channelLink.artistChannels(store, "artist", "pack", termStart),
    [{...channel, scope:"track", trackTitle:"", expiresAt:first.expiresAt}]);
  assert.deepEqual(channelLink.artistChannels(store, "another", "pack", termStart), []);
  assert.deepEqual(channelLink.artistChannels(store, "artist", "other-pack", termStart), []);

  await purchase("renewal", "2025-01-03T00:00:00.000Z");
  await purchase("pack", "2025-01-04T00:00:00.000Z", null);
  const [pack, renewal, historical] = verify.listOrIssue(new LocalV1EvidenceStore({dataDir}), account.id, catalogue);
  assert.deepEqual(pack.trackIds, ["track","other"]);
  assert.notEqual(first.reference, renewal.reference);
  assert.equal(new Set([first.verificationCode, renewal.verificationCode, pack.verificationCode]).size, 3);
  assert.equal(historical.verificationCode, first.verificationCode);
  assert.equal(store.readLocal().filter(row => row.recordType === "LICENSE_VERIFY_PUBLIC_CODE").length, 3);
  assert.deepEqual(historical, named);

  const testNow = Date.UTC(2025, 6, 1);
  const oldPublic = verify.publicVerification(store, first.verificationCode.toLowerCase().replace(/-/g, " "), testNow);
  assert.deepEqual(oldPublic, {outcome:"found", certificate:{scope:"track", packTitle:"Le pack",
    trackTitle:"2", artistName:"", licenseName:"Licence de l’achat initial", creditRequired:true, term:"1_year", startsAt:"2024-01-02T00:00:00.000Z", endsAt:"2025-01-02T00:00:00.000Z", status:"expired", channels:[]}});
  assert.equal(verify.publicVerification(store, renewal.verificationCode, testNow).certificate.status,"active");
  assert.equal(verify.publicVerification(store, pack.verificationCode, testNow).certificate.scope,"pack");
  assert.deepEqual(verify.publicVerification(store, renewal.verificationCode, testNow).certificate.channels, []);
  assert.deepEqual(channelLink.artistChannels(store, "artist", "pack", testNow), []);
  const renewedLink = channelLink.declareChannel(store, account.id, renewal.reference, channel.platform, channel.url, testNow).channels[0];
  channelLink.confirmChannel(store, account.id, renewal.reference, channel.platform, channel.url, "stable-youtube-id", testNow);
  channelLink.shareChannel(store, account.id, renewal.reference, renewedLink.linkId, true, testNow);
  const renewalPublic = verify.publicVerification(store, renewal.verificationCode, testNow).certificate;
  assert.deepEqual(renewalPublic.channels, [channel]);
  assert.doesNotMatch(JSON.stringify(renewalPublic), /stable-youtube-id|linkId|accountId/);
  channelLink.shareChannel(store, account.id, renewal.reference, renewedLink.linkId, false, testNow);
  assert.deepEqual(verify.publicVerification(store, renewal.verificationCode, testNow).certificate.channels, []);
  channelLink.shareChannel(store, account.id, renewal.reference, renewedLink.linkId, true, testNow);
  channelLink.removeChannel(store, account.id, renewal.reference, renewedLink.linkId, testNow);
  assert.deepEqual(verify.publicVerification(store, renewal.verificationCode, testNow).certificate.channels, []);
  assert.deepEqual(channelLink.artistChannels(store, "artist", "pack", testNow), []);
  assert.equal(store.readLocal().filter(row => row.recordType === "LICENSE_CHANNEL_VISIBILITY").length, 4);
  assert.deepEqual(verify.publicVerification(store, "not-a-code"), {outcome:"invalid"});
  const absent = first.verificationCode.slice(0,-1) + (first.verificationCode.endsWith("0") ? "1" : "0");
  assert.deepEqual(verify.publicVerification(store, absent), {outcome:"not_found"});
  assert.throws(() => verify.publicVerification({readLocal:()=>{throw new Error("Chaîne altérée");}}, first.verificationCode));

  assert.deepEqual(store.readLocal().find(row => row.id === firstGrant.id), firstGrant);
  assert.equal(store.readLocal().filter(row => row.recordType === "LICENSE_VERIFY_CERTIFICATE").length, 3);

  await store.insert({...firstGrant,id:"invalid",uniqueKey:"invalid",licenseHash:"fake"});
  assert.equal(verify.listOrIssue(store, account.id).length, 3);
});

test("newest active certificate per acquired scope, no old reference in history", () => {
  const base = {scope:"track", trackId:"first", trackTitle:"Same", packTitle:"Pack", expiresAt:"2027-12-14T20:00:00Z"};
  const old = {...base, paidAt:"2026-12-14T19:00:00Z", reference:"old-reference",verificationCode:"old-check-code"};
  const next = {...base, paidAt:"2026-12-14T20:00:00Z", reference:"current-reference"};
  const other = {...base, trackId:"second", paidAt:next.paidAt, reference:"separate-track"};
  const whole = {...base, scope:"pack", trackId:null, expiresAt:null, paidAt:old.paidAt, reference:"full-pack"};
  const groups = verify.libraryCertificates([old, next, other, whole], undefined, Date.UTC(2026,11,15));
  assert.deepEqual(groups.map(group => group.current.reference), ["current-reference","separate-track","full-pack"]);
  assert.equal(groups[0].current.status, "active");
  assert.equal(groups[0].history.length, 1);
  assert.equal(groups[0].history[0].paidAt, old.paidAt);
  assert.doesNotMatch(JSON.stringify(groups), /old-reference|old-check-code/);
  const expired = {...next,expiresAt:"2026-12-14T21:00:00Z"};
  assert.equal(verify.libraryCertificates([old,expired], undefined, Date.UTC(2026,11,15))[0].current.reference,"old-reference");
});


test("legacy entitlement gets a stable certificate without inventing acquisition or expiry", async t => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(),"sonara-verify-legacy-"));
  t.after(() => { for(const name of fs.readdirSync(dataDir)) fs.unlinkSync(path.join(dataDir,name)); fs.rmdirSync(dataDir); });
  const store = new LocalV1EvidenceStore({dataDir});
  await store.init();
  const buyer={id:"buyer",downloadedPacks:["pack","unknown"],downloadedTracks:["track"]};
  const packs=new Map([["pack",{title:"Archive",tracks:[{id:"track",title:"Piste"}]}]]);
  await store.insert({id:"unconsumed",recordType:"LICENSE_RECEIPT",accountId:"buyer",packId:"pack",
    status:"PREPARED",deliveredAt:"2024-12-01T10:00:00Z"});
  await store.insert({id:"other-user",recordType:"LICENSE_RECEIPT",accountId:"other",packId:"pack",
    status:"DELIVERED",deliveredAt:"2024-12-01T09:00:00Z"});
  await store.insert({id:"first",recordType:"LICENSE_RECEIPT",accountId:"buyer",packId:"pack",
    status:"DELIVERED",deliveredAt:"2024-12-12T11:00:00Z"});
  await store.insert({id:"later",recordType:"LICENSE_RECEIPT",accountId:"buyer",packId:"pack",
    status:"DELIVERED",deliveredAt:"2025-03-10T09:00:00Z"});
  const [whole,track]=verify.listOrIssue(store,"buyer",packs,"pack",buyer);
  assert.equal(whole.firstDownloadedAt,"2024-12-12T11:00:00Z");
  assert.equal(whole.paidAt,null);
  assert.equal(whole.expiresAt,null);
  assert.equal(verify.libraryView(whole).status,"legacy");
  assert.equal(track.firstDownloadedAt,null);
  assert.equal(whole.rights,null);
  assert.equal(track.rights,null);
  const legacySnapshot = await store.insert(buildLicenseSnapshot({id:"pack", license:{name:"Licence historique v3", version:3, creditRequired:true}}));
  await store.insert({id:"legacy-track-acceptance", recordType:"LICENSE_ACCEPTANCE", accountId:"buyer", packId:"pack",
    trackId:"track", source:"pre_v1_free", licenseSnapshotId:legacySnapshot.id, licenseHash:legacySnapshot.licenseHash});
  await store.insert({id:"legacy-track-delivered", recordType:"LICENSE_RECEIPT", accountId:"buyer", packId:"pack",
    trackId:"track", acceptanceId:"legacy-track-acceptance", licenseHash:legacySnapshot.licenseHash,
    status:"DELIVERED", deliveredAt:"2024-12-12T11:00:00Z"});
  const archivedTrack = verify.listOrIssue(store,"buyer",packs,"pack",buyer).find(item=>item.scope==="track");
  assert.equal(archivedTrack.verificationCode,track.verificationCode);
  assert.equal(archivedTrack.rights.name,"Licence historique v3");
  assert.equal(archivedTrack.licenseVersion,3);
  assert.equal(archivedTrack.expiresAt,null);
  assert.equal(verify.libraryView(archivedTrack).term,"perpetual");
  const displayed = verify.publicVerification(store, archivedTrack.verificationCode, Date.now(),
    () => ({id:"pack",artist:"Nom de scène"})).certificate;
  assert.equal(displayed.status,"perpetual");
  assert.equal(displayed.term,"perpetual");
  assert.equal(displayed.licenseName,"Licence historique v3");
  assert.equal(displayed.artistName,"Nom de scène");
  assert.equal(displayed.creditRequired,true);
  const unknown = verify.publicVerification(store, whole.verificationCode, Date.now(),
    () => ({id:"pack",artist:"contact@example.com"})).certificate;
  assert.equal(unknown.status,"legacy");
  assert.equal(unknown.term,null);
  assert.equal(unknown.artistName,"");
  assert.equal(unknown.licenseName,"");
  assert.doesNotMatch(JSON.stringify(displayed),/accountId|licenseHash|customTerms|reference|buyer/);
  assert.notEqual(whole.verificationCode, track.verificationCode);
  assert.equal(verify.listOrIssue(store,"buyer",packs,"pack",buyer)[0].verificationCode, whole.verificationCode);
  assert.equal(verify.listOrIssue(store,"buyer",packs,"pack",buyer)[0].reference,whole.reference);
  assert.deepEqual(verify.listOrIssue(store,"other",packs,"pack",buyer),[]);
  assert.deepEqual(verify.listOrIssue(store,"buyer",packs,"not-owned",buyer),[]);
  assert.equal(verify.listOrIssue(store,"buyer",packs,"unknown",buyer)[0].firstDownloadedAt,null);
});
