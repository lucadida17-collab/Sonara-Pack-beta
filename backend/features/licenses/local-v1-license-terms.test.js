'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {LocalV1EvidenceStore}=require('./local-v1-evidence-store');
const {createLicenseProtection}=require('./license-protection');
const {defaultPackLicense}=require('./pack-license');
const T=require('./local-v1-license-terms');
const pack={id:'p',title:'Pack',contentType:'audio',license:defaultPackLicense(),tracks:[{id:'a',title:'A'},{id:'b',title:'B'}],localV1LicenseTerms:{pack:'perpetual',tracks:{a:'1_year',b:'3_years'}}};
const date='2026-12-14T12:00:00.000Z';
const account=()=>({id:'buyer',downloadedPacks:[],downloadedTracks:[]});
async function fixture(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sonara-terms-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const store=new LocalV1EvidenceStore({dataDir:dir});const protection=createLicenseProtection({environment:'local',store});await protection.init();return {store,protection,terms:T.createService(store)};}
async function offer(f,p=pack,trackId=null,a=account()){const acceptance=await f.protection.recordAcceptance({accountId:a.id,pack:p,trackId,source:T.TERM_SOURCE});const term=T.offer(p,trackId);await f.terms.recordOffer(acceptance,term);return {acceptance,term};}
async function checkout(f,p=pack,trackId=null,a=account(),sessionId='cs_test_1',paidAt=date,repeat=false){const {acceptance,term}=await offer(f,p,trackId,a);const reservation=f.terms.reserve(a.id,p.id,trackId,term.term,acceptance.acceptanceId,a,repeat);await f.terms.link(reservation.id,sessionId);const session={id:sessionId,livemode:false,payment_status:'paid',metadata:{sonaraEnvironment:'LOCAL',sonaraLicenseTerm:term.term,sonaraTermReservationId:reservation.id,licenseAcceptanceId:acceptance.acceptanceId,packId:p.id,trackId:trackId||''}};return {session,reservation,grant:f.terms.grant({session,account:a,paidAt}),acceptance};}
test('gated LOCAL V1 audio; no exclusive configuration',()=>{for(const environment of ['main','test','local'])assert.equal(T.enabled({environment,mode:'COMMERCIAL'},pack),environment==='local');assert.equal(T.enabled({environment:'local',mode:'PRE_V1'},pack),false);assert.equal(T.enabled({environment:'local',mode:'COMMERCIAL'},{contentType:'midi'}),false);assert.equal(pack.license.exclusive,false);});
test('pack duration overrides individual track duration when full pack purchased',()=>{assert.equal(T.offer(pack).term,'perpetual');assert.deepEqual(T.offer(pack).trackIds,['a','b']);assert.equal(T.offer(pack,'a').term,'1_year');assert.equal(T.offer(pack,'b').term,'3_years');assert.equal(T.offer({...pack,localV1LicenseTerms:{pack:'5_years',tracks:{}}},'a').term,'5_years');});
test('invalid duration and foreign track are rejected; legacy default is perpetual',()=>{assert.deepEqual(T.normalizeTerms(undefined,pack.tracks),{pack:'perpetual',tracks:{}});assert.throws(()=>T.normalizeTerms({pack:'0_years',tracks:{}},pack.tracks),{code:'LICENSE_DURATION_INVALID'});assert.throws(()=>T.normalizeTerms({pack:'1_year',tracks:{bad:'3_years'}},pack.tracks));assert.throws(()=>T.offer(pack,'bad'));});
test('expiry uses calendar UTC years, leap day clamped, exact instant expires',()=>{assert.equal(T.expiry('2024-02-29T13:00:00.000Z','1_year'),'2025-02-28T13:00:00.000Z');assert.equal(T.expiry(date,'3_years'),'2029-12-14T12:00:00.000Z');assert.equal(T.expiry(date,'perpetual'),null);});
test('acceptance before payment never grants rights; source not treated as legacy',async t=>{const f=await fixture(t);const {acceptance}=await offer(f,pack,'a');assert.equal(f.terms.status(account(),'p','a').status,'not_owned');assert.equal(f.terms.getGrantForAcceptance('buyer',acceptance.acceptanceId),null);assert.equal(f.terms.legacyAcceptance('buyer','p','a'),null);});
test('paid grant starts at payment date and is idempotent on webhook replay',async t=>{const f=await fixture(t),a=account();const r=await checkout(f,pack,'a',a);assert.equal(r.grant.paidAt,date);assert.equal(r.grant.expiresAt,'2027-12-14T12:00:00.000Z');assert.deepEqual(f.terms.grant({session:r.session,account:a,paidAt:'2035-01-01T00:00:00Z'}),r.grant);assert.equal(f.store.readLocal().filter(x=>x.recordType==='LICENSE_PAID_GRANT').length,1);});
test('unpaid, LIVE or mismatched scope cannot grant',async t=>{const f=await fixture(t),a=account();const {acceptance,term}=await offer(f,pack,'a',a);const reservation=f.terms.reserve(a.id,'p','a',term.term,acceptance.acceptanceId,a);const base={id:'cs_test_x',livemode:false,payment_status:'paid',metadata:{sonaraEnvironment:'LOCAL',sonaraLicenseTerm:'1_year',sonaraTermReservationId:reservation.id,licenseAcceptanceId:acceptance.acceptanceId,packId:'p',trackId:'b'}};assert.throws(()=>f.terms.grant({session:base,account:a,paidAt:date}));assert.throws(()=>f.terms.grant({session:{...base,livemode:true},account:a,paidAt:date}));assert.throws(()=>f.terms.grant({session:{...base,payment_status:'unpaid'},account:a,paidAt:date}));});
test('expiry allows new purchase without changing original grant or download entitlement',async t=>{const f=await fixture(t),a=account();const r=await checkout(f,pack,'a',a,'cs_test_first','2020-12-14T12:00:00.000Z');a.downloadedTracks.push('a');await f.terms.close(r.reservation.id,'paid');assert.equal(f.terms.status(a,'p','a',Date.parse('2021-12-14T11:59:59Z')).status,'active');assert.equal(f.terms.status(a,'p','a',Date.parse(r.grant.expiresAt)).status,'expired');assert.deepEqual(a.downloadedTracks,['a']);const r2=await checkout(f,pack,'a',a,'cs_test_2',date,false);assert.equal(r2.grant.expiresAt,'2027-12-14T12:00:00.000Z');assert.equal(f.terms.status(a,'p','a',Date.parse(date)).status,'active');assert.equal(f.terms.getGrantForAcceptance(a.id,r.acceptance.acceptanceId).expiresAt,r.grant.expiresAt);});
test('buying the full pack grants all tracks the full pack term',async t=>{const f=await fixture(t),a=account();const r=await checkout(f,pack,null,a);a.downloadedPacks.push('p');assert.equal(f.terms.status(a,'p','a').status,'perpetual');assert.equal(f.terms.status(a,'p','b').grant.id,r.grant.id);});
test('old acquisitions retain perpetual rights including repeat test purchases',async t=>{const f=await fixture(t),a={...account(),downloadedTracks:['a']};assert.equal(f.terms.status(a,'p','a').status,'perpetual');const r=await checkout(f,pack,'a',a,'cs_test_old',date,true);assert.equal(r.grant.priorLegacyOwnership,true);assert.equal(f.terms.status(a,'p','a',Date.parse('2030-01-01')).status,'perpetual');});
test('same account cannot start two concurrent checkouts for same pack; other users can',async t=>{const f=await fixture(t),a=account();const {acceptance,term}=await offer(f,pack,'a',a);const r=f.terms.reserve(a.id,'p','a',term.term,acceptance.acceptanceId,a);assert.throws(()=>f.terms.reserve(a.id,'p','b','3_years','other',a),{code:'LICENSE_CHECKOUT_PENDING'});assert.ok(f.terms.reserve('another','p','a','1_year','other',{id:'another'}));await f.terms.close(r.id,'stripe_expired');assert.ok(f.terms.reserve(a.id,'p','a',term.term,acceptance.acceptanceId,a));});
test('expired download keeps historical legal version, paid term and valid new token',async t=>{const f=await fixture(t),a=account();const r=await checkout(f,pack,'a',a,'cs_test_receipt','2020-01-01T00:00:00.000Z');const revised={...pack,license:{...defaultPackLicense(),version:2,customTerms:'NEW'}};const p=await f.protection.prepareDownload({accountId:a.id,pack:revised,trackId:'a',acceptanceId:r.acceptance.acceptanceId,paidGrant:r.grant});assert.equal(p.receipt.packLicenseVersion,1);assert.equal(p.receipt.purchaseDuration,'1_year');assert.equal(p.receipt.licenseExpiresAt,'2021-01-01T00:00:00.000Z');assert.match(p.receipt.effectiveLicenseText,/duration=1_year/);assert.equal(p.receipt.durationRule,T.RULE);assert.equal((await f.protection.consumeDownloadToken(p.token)).ok,true);});
test('changing current duration never alters existing paid offer or evidence',async t=>{const f=await fixture(t),a=account();const r=await checkout(f,pack,'a',a);const revised={...pack,localV1LicenseTerms:{pack:'10_years',tracks:{a:'5_years'}}};assert.equal(T.offer(revised,'a').term,'5_years');assert.equal(f.terms.getGrantForAcceptance(a.id,r.acceptance.acceptanceId).term,'1_year');await assert.rejects(()=>f.store.updateById(r.grant.id,{term:'perpetual'}),{code:'LICENSE_EVIDENCE_INTEGRITY'});});

test('paid session replay cannot return another account or another purchase scope',async t=>{const f=await fixture(t),a=account();const r=await checkout(f,pack,'a',a);assert.throws(()=>f.terms.grant({session:r.session,account:{id:'another'},paidAt:date}),{code:'LICENSE_PAYMENT_INVALID'});assert.throws(()=>f.terms.grant({session:{...r.session,metadata:{...r.session.metadata,trackId:'b'}},account:a,paidAt:date}),{code:'LICENSE_PAYMENT_INVALID'});});

test('LOCAL expiration simulation is reversible, leaves signed evidence untouched and permits a normal paid renewal',async t=>{
  const f=await fixture(t),a=account(),now=new Date().toISOString();
  const first=await checkout(f,pack,'a',a,'cs_test_sim_first',now);
  a.downloadedTracks.push('a'); await f.terms.close(first.reservation.id,'paid');
  const before=fs.readFileSync(f.store.filePath,'utf8');
  const sim=T.createService(f.store,{simulateExpiration:true});
  assert.equal(sim.startExpirationSimulation(),1);
  assert.equal(sim.status(a,'p','a').status,'expired');
  assert.equal(sim.status(a,'p','a').simulatedExpiration,true);
  assert.equal(sim.statuses(a,[pack])[0].simulatedExpiration,true);
  assert.equal(sim.actualStatus(a,'p','a').status,'active');
  assert.equal(sim.status(a,'p','a').expiresAt,first.grant.expiresAt);
  assert.equal(fs.readFileSync(f.store.filePath,'utf8'),before);
  assert.throws(()=>f.terms.reserve(a.id,'p','a','1_year','new',a),{code:'ALREADY_OWNED'});
  const second=await checkout({...f,terms:sim},pack,'a',a,'cs_test_sim_renew',new Date().toISOString(),false);
  await sim.close(second.reservation.id,'paid');
  assert.equal(sim.startExpirationSimulation(),1);
  assert.equal(sim.status(a,'p','a').status,'active');
  assert.equal(sim.status(a,'p','a').grant.id,second.grant.id);
  assert.equal(sim.status(a,'p','a').simulatedExpiration,undefined);
  assert.deepEqual(sim.getGrantForAcceptance(a.id,first.acceptance.acceptanceId),first.grant);
  assert.deepEqual(a.downloadedTracks,['a']);
  const disabled=T.createService(f.store);
  assert.equal(disabled.startExpirationSimulation(),0);
  assert.equal(disabled.status(a,'p','a').status,'active');
  assert.throws(()=>sim.reserve(a.id,'p','a','1_year','new',a),{code:'ALREADY_OWNED'});
});
test('simulation never expires legacy or perpetual rights and handles full-pack coverage',async t=>{
  const f=await fixture(t),a=account(),now=new Date().toISOString();
  const limited={...pack,localV1LicenseTerms:{pack:'3_years',tracks:{a:'1_year'}}};
  const first=await checkout(f,limited,null,a,'cs_test_sim_pack',now); a.downloadedPacks.push('p');await f.terms.close(first.reservation.id,'paid');
  const b={id:'permanent',downloadedTracks:[],downloadedPacks:[]};
  const permanent=await checkout(f,pack,null,b,'cs_test_sim_forever',now);b.downloadedPacks.push('p');await f.terms.close(permanent.reservation.id,'paid');
  const sim=T.createService(f.store,{simulateExpiration:true});assert.equal(sim.startExpirationSimulation(),1);
  assert.equal(sim.status(a,'p',null).status,'expired');assert.equal(sim.status(a,'p','a').status,'expired');
  assert.equal(sim.status(b,'p',null).status,'perpetual');assert.equal(sim.status(b,'p','a').status,'perpetual');
  assert.equal(sim.status({id:'legacy',downloadedTracks:['a']},'p','a').status,'perpetual');
  const second=await checkout({...f,terms:sim},limited,'a',a,'cs_test_sim_track',now); a.downloadedTracks.push('a');await sim.close(second.reservation.id,'paid');
  assert.equal(sim.status(a,'p','a').status,'active');assert.equal(sim.status(a,'p','a').grant.id,second.grant.id);
  assert.equal(sim.status(a,'p',null).status,'expired');
});
test('expiration simulation switch uses strict LOCAL V1 Stripe TEST gate',()=>{
  const {canRepeatTestPurchase}=require('../finance/local-v1-repeat-purchase');
  const policy={environment:'local',mode:'COMMERCIAL',stripeEnabled:true};
  assert.equal(canRepeatTestPurchase(policy,'sk_test_example','true'),true);
  for(const environment of ['main','test'])assert.equal(canRepeatTestPurchase({...policy,environment},'sk_test_example','true'),false);
  assert.equal(canRepeatTestPurchase({...policy,mode:'PRE_V1'},'sk_test_example','true'),false);
  assert.equal(canRepeatTestPurchase(policy,'sk_live_example','true'),false);
  assert.equal(canRepeatTestPurchase(policy,'sk_test_example','false'),false);
});

test('renewal availability follows current sale status and track existence',()=>{
  const policy={environment:'local',mode:'COMMERCIAL',paymentsActive:true};
  const p={...pack,status:'approved',price:'12€',tracks:[{id:'a',price:'5€'},{id:'b',price:'0€'},{id:'c',price:'3€',salePaused:true}]};
  assert.equal(T.renewalAvailability(p,'a',policy),true);
  assert.equal(T.renewalAvailability(p,null,policy),true);
  for(const id of ['missing','b','c'])assert.equal(T.renewalAvailability(p,id,policy),false);
  for(const change of [{status:'pending'},{moderationHidden:true},{deleted:true},{salePaused:true}])assert.equal(T.renewalAvailability({...p,...change},'a',policy),false);
  assert.equal(T.renewalAvailability(p,'a',{...policy,environment:'main'}),false);
});
test('deleted paid track remains in buyer history but cannot be renewed',async t=>{
  const f=await fixture(t),a=account(),p={...pack,status:'approved',price:'12€',tracks:[{id:'a',title:'A',price:'5€'},{id:'b',title:'B',price:'5€'}]};
  const r=await checkout(f,p,'a',a,'cs_test_deleted','2020-01-01T00:00:00Z');a.downloadedTracks.push('a');
  await f.protection.prepareDownload({accountId:a.id,pack:p,trackId:'a',acceptanceId:r.acceptance.acceptanceId,paidGrant:r.grant});
  const policy={environment:'local',mode:'COMMERCIAL',paymentsActive:true};
  const now=Date.parse('2022-01-01');
  assert.equal(f.terms.statuses(a,[p],now,policy)[0].renewalAvailable,true);
  for(const catalogue of [[],[{...p,tracks:[p.tracks[1]],localV1LicenseTerms:{pack:'perpetual',tracks:{}}}]]){
    const [item]=f.terms.statuses(a,catalogue,now,policy);
    assert.equal(item.status,'expired');assert.equal(item.renewalAvailable,false);assert.equal(item.catalogueAvailable,false);assert.equal(item.title,'A');
  }
  assert.deepEqual(f.terms.statuses({id:'stranger',downloadedTracks:[]},[],now,policy),[]);
  assert.equal(f.terms.statuses({...a,downloadedTracks:[]},[],now,policy)[0].renewalAvailable,false);
});

test('boolean unavailable simulation covers purchases in different packs without altering evidence',async t=>{
  const f=await fixture(t),a=account();
  const p={...pack,status:'approved',price:'12€',tracks:[{id:'a',title:'A',price:'5€'},{id:'b',title:'B',price:'5€'}]};
  const first=await checkout(f,p,'a',a,'cs_test_hide_a','2025-01-01T00:00:00Z');
  await f.terms.close(first.reservation.id,'paid');
  const other={...p,id:'other-pack',tracks:[{id:'b2',title:'B2',price:'5€'}],localV1LicenseTerms:{pack:'1_year',tracks:{}}};
  await checkout(f,other,'b2',a,'cs_test_other_pack','2025-01-01T00:00:00Z');
  a.downloadedTracks.push('a','b2');
  const policy={environment:'local',mode:'COMMERCIAL',paymentsActive:true}, now=Date.parse('2025-06-01');
  const original=f.store.readLocal(), sim=T.createService(f.store,{simulateUnavailableTracks:true});
  assert.equal(sim.startExpirationSimulation(),2);
  assert.equal(sim.isSimulatedUnavailableTrack(a,'p','a'),true);
  assert.equal(sim.isSimulatedUnavailableTrack(a,'other-pack','b2'),true);
  assert.equal(sim.isSimulatedUnavailableTrack(a,'p','b'),false);
  assert.equal(sim.isSimulatedUnavailableTrack(a,'p',null),false);
  assert.equal(sim.isSimulatedUnavailableTrack({id:'another'},'p','a'),false);
  const items=sim.statuses(a,[p,other],now,policy), track=id=>items.find(i=>i.trackId===id);
  assert.equal(track('a').status,'expired');
  assert.equal(track('a').renewalAvailable,false);
  assert.equal(track('a').title,'A');
  assert.equal(track('b2').status,'expired');
  assert.equal(track('b2').renewalAvailable,false);
  assert.deepEqual(sim.getGrantForAcceptance(a.id,first.acceptance.acceptanceId),first.grant);
  assert.deepEqual(f.store.readLocal(),original);
  assert.equal(f.terms.status(a,'p','a',now).status,'active');
});
