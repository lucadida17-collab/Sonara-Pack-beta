"use strict";
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createV2Policy } = require('./v2-mode');
const { createCommercialPolicy } = require('./commercial-mode');
const { checkLocalV1SaleEligibility } = require('../features/finance/local-v1-checkout');
const root = path.resolve(__dirname, '../..');
const read = f => fs.readFileSync(path.join(root,f),'utf8');
function policies(flag, env='local', commercial='COMMERCIAL') {
  const old = [process.env.V2_LANCEMENT, process.env.V1_LANCEMENT];
  process.env.V2_LANCEMENT = flag;
  process.env.V1_LANCEMENT = String(commercial === "COMMERCIAL");
  try { return { v2: createV2Policy({environment:env}), commercial: createCommercialPolicy({environment:env}) }; }
  finally { for(const [i,k] of ['V2_LANCEMENT','V1_LANCEMENT'].entries()) { if(old[i]===undefined) delete process.env[k]; else process.env[k]=old[i]; } }
}
for(const enabled of [false,true]) test(`V2=${enabled}: Sync et Boutique suivent le même verrou, paiements V1 conservés`,()=>{
 const p=policies(String(enabled));
 assert.equal(p.v2.syncEnabled,enabled); assert.equal(p.v2.storeEnabled,enabled);
 assert.equal(p.commercial.storeEnabled,enabled);
 assert.equal(p.commercial.paymentsActive,true);assert.equal(p.commercial.bankRequiredForPackCreation,true);
 assert.equal(p.commercial.canAccessContentType('audio'),true);
 for(const type of ['midi','daw']) {
  assert.equal(p.commercial.canAccessContentType(type),enabled);
  assert.equal(checkLocalV1SaleEligibility({status:'approved',contentType:type},p.commercial).ok,enabled);
 }
 assert.equal(checkLocalV1SaleEligibility({status:'approved',contentType:'audio'},p.commercial).ok,true);
});
test('MAIN reste PRE_V1, sans paiements ni Boutique, même si V2 est activée par erreur',()=>{
 const p=policies('true','main');assert.equal(p.commercial.paymentsActive,false);assert.equal(p.commercial.storeEnabled,false);assert.equal(p.commercial.canAccessContentType('daw'),false);
});
test('PRE_V1 LOCAL garde son acquisition gratuite et ne permet pas la Boutique',()=>{
 const p=policies('false','local','PRE_V1');assert.equal(p.commercial.freeAcquisitionEnabled,true);assert.equal(p.commercial.storeEnabled,false);assert.equal(p.commercial.canAccessContentType('audio'),true);
});
const dashboard = read('app/js/creator/dashboard/creator.js');
const gate = dashboard.slice(dashboard.indexOf('async function syncCreatorV2StoreVisibility()'),dashboard.indexOf('\nsyncCreatorV2StoreVisibility();'));
for(const enabled of [false,true]) test(`Dashboard V2=${enabled}: affichage Boutique`,async()=>{
 let mounted=0,removed=0;const button={dataset:{},addEventListener(){}};
 const context={window:{SonaraCommercial:{ready:async()=>({mode:'COMMERCIAL',paymentsActive:true})},SonaraV2:{ready:async()=>({enabled,storeEnabled:enabled})}},document:{querySelector:()=>({remove(){removed++}})},mountCreatorBoutiqueButton:()=>{mounted++;return button;},creatorPurchasesButton:button};
 vm.createContext(context);vm.runInContext(gate,context);
 assert.equal(await context.syncCreatorV2StoreVisibility(),enabled);assert.equal(mounted,enabled?1:0);assert.equal(removed,enabled?0:1);
});
for(const enabled of [false,true]) test(`Accès direct page MIDI/DAW V2=${enabled}`,async()=>{
 const source=read('app/js/creator/shop/shop-pack.js');const code=source.slice(source.indexOf('async function loadShopPack()'),source.lastIndexOf('\nloadShopPack();'));
 let redirected=false,requested=false;const context={window:{SonaraCommercial:{ready:async()=>({paymentsActive:true})},SonaraV2:{ready:async()=>({enabled,storeEnabled:enabled})},location:{replace(){redirected=true}}},shopPackId:'p',shopPackType:'midi',API_URL:'http://local',fetch:async()=>{requested=true;return {json:async()=>[{id:'p',contentType:'midi'}]}},loadShopOwnership:async()=>{},loadShopResourcePreviews:async()=>{},renderShopPack:()=>{},shopPackRoot:{},shopT:x=>x,shopEscape:x=>x};
 vm.createContext(context);vm.runInContext(code,context);await context.loadShopPack();assert.equal(redirected,!enabled);assert.equal(requested,enabled);
});
test('Le verrou LOCAL refuse la préécoute MIDI avant tout accès au fichier',async()=>{
 const source=read('server-local.js');const start=source.indexOf('app.get("/api/packs/:id/resources/:resourceId/midi-preview"');const end=source.indexOf('\napp.',start+5);let handler;
 vm.runInNewContext(source.slice(start,end),{app:{get(_p,fn){handler=fn;}},commercialPolicy:policies('false').commercial});
 const res={status(n){this.code=n;return this;},json(v){this.body=v;return this;}};await handler({},res);assert.equal(res.code,403);assert.equal(res.body.code,'V2_FEATURE_LOCKED');
});
