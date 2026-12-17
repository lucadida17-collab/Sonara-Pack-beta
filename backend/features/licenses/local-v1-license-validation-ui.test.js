"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const {defaultPackLicense} = require("./pack-license");
const engine = require("./local-v1-license-review");
const {canRepeatTestPurchase} = require("../finance/local-v1-repeat-purchase");
const root = path.resolve(__dirname,"../../..");
const script = fs.readFileSync(path.join(root,"app/js/creator/packs/license-validation.js"),"utf8");
function browser(){
  const box={dataset:{},hidden:true,children:[],replaceChildren(...nodes){this.children=nodes},scrollIntoView(){this.scrolled=true}};
  const ctx=vm.createContext({document:{createElement:()=>({textContent:""})},SonaraI18n:{refresh(){}}});vm.runInContext(script,ctx);
  return {api:ctx.SonaraLocalLicenseValidation,box,form:{querySelector:()=>box}};
}
const clear = o => Object.fromEntries(Object.keys(o).map(k=>[k,false]));
test("server and browser reject zero structured permissions and restrictions",()=>{
  const {api}=browser();const valid=defaultPackLicense();
  for(const field of ["permissions","restrictions"]){const l={...valid,[field]:clear(valid[field])};const expected=field==="permissions"?"NO_PERMISSION":"NO_RESTRICTION";assert.equal(engine.assessLicense(l).valid,false);assert.ok(engine.assessLicense(l).issues.some(i=>i.code===expected));assert.ok(api.issues(l).some(i=>i.code===expected));}
  const l={...valid,permissions:clear(valid.permissions),restrictions:clear(valid.restrictions)};assert.deepEqual(engine.assessLicense(l).issues.map(i=>i.code),["NO_PERMISSION","NO_RESTRICTION"]);assert.equal(engine.assessLicense(valid).valid,true);
});
test("at least one permission and one restriction, without forcing individual switches",()=>{
  const l=defaultPackLicense();l.permissions={...clear(l.permissions),personalProjects:true};l.restrictions={...clear(l.restrictions),redistribution:true};assert.equal(engine.assessLicense(l).valid,true);
});
test("inline error is shown immediately, scrolls on submit and disappears when fixed",()=>{
  const {api,box,form}=browser();const l=defaultPackLicense();l.permissions.commercialProjects=false;api.show(form,api.issues(l));assert.equal(box.hidden,false);assert.equal(box.children.length,1);assert.match(box.children[0].textContent,/projets commerciaux/);api.show(form,api.issues(l),true);assert.equal(box.scrolled,true);l.permissions.commercialProjects=true;api.show(form,api.issues(l));assert.equal(box.hidden,true);assert.equal(box.children.length,0);
});
test("all sixteen dictionaries have exact strings, with complete English",()=>{
  const {api}=browser();const codes=["NO_PERMISSION","NO_RESTRICTION","COMMERCIAL_PERMISSION_CONFLICT","DUPLICATE_CUSTOM_CLAUSE","INVALID"];const keys=api.messageList(codes.map(code=>({code})));const languages=["fr","en","sq","ar","tr","id","es","de","it","pt","nl","pl","ro","ru","zh","sw"];
  for(const lang of languages){const d=JSON.parse(fs.readFileSync(path.join(root,"app/lang",lang+".json"),"utf8"));for(const key of keys)assert.ok(d[key],`${lang}: ${key}`);if(lang==="en"){assert.equal(d[keys[0]],"Select at least one permitted use.");assert.equal(d[keys[1]],"Select at least one prohibited use.");}}
});
test("repeated Stripe purchases require LOCAL COMMERCIAL, Stripe TEST key and explicit flag",()=>{
  const p={environment:"local",mode:"COMMERCIAL",stripeEnabled:true};const k="sk_test_fakeOnly123";
  assert.equal(canRepeatTestPurchase(p,k,"true"),true);for(const flag of [undefined,"false","1",""])assert.equal(canRepeatTestPurchase(p,k,flag),false);
  for(const environment of ["main","test"])assert.equal(canRepeatTestPurchase({...p,environment},k,"true"),false);assert.equal(canRepeatTestPurchase({...p,mode:"PRE_V1"},k,"true"),false);assert.equal(canRepeatTestPurchase({...p,stripeEnabled:false},k,"true"),false);for(const key of ["sk_live_fake", "", "pk_test_fake"])assert.equal(canRepeatTestPurchase(p,key,"true"),false);
  const s=fs.readFileSync(path.join(root,"server-local.js"),"utf8");assert.match(s,/if \(\(purchaseTerms \? \['perpetual','active'\]\.includes\(ownedTerm\.status\) : alreadyOwned\) && !repeatTestPurchase\)/);assert.match(s,/process\.env\.LOCAL_V1_REPEAT_PURCHASE_TEST/);
});
