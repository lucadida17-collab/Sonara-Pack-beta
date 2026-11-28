"use strict";
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const code = fs.readFileSync(path.join(__dirname,'../../app/js/core/download-entry.js'),'utf8');
const origin='https://sonarapack.com', base=origin+'/app/pages/catalog/download.html?id=pack_a';
const file='/api/downloads/file/'+'a'.repeat(64), session='cs_test_abc123';
function fixture({responses=[],href=base,shared}={}) {
 const local=new Map([['sonaraProfile',JSON.stringify({accountId:'acc_a'})]]), saved=shared||new Map(), requests=[], location={href,origin,assign(url){this.href=url;}};
 const storage=m=>({getItem:k=>m.get(k)||null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)});
 const context={window:{},URL,location,localStorage:storage(local),sessionStorage:storage(saved),API_URL:'https://api.example.test',Date,fetch:async(url,init)=>{
  requests.push({url,body:JSON.parse(init.body)});const result=responses.shift();if(!result)throw new Error('Unexpected request');return {ok:result.ok!==false,json:async()=>result};
 }};vm.runInNewContext(code,context);
 return {api:context.window.SonaraDownloadEntry,location,requests,saved,local};
}
const allowed={success:true,fileUrl:file};
const paid={success:true,paymentStatus:'paid',packId:'pack_a',trackId:null,resourceId:null,acceptanceId:'license_a'};
const purchase={userId:'acc_a',packId:'pack_a'};
test('direct page with valid ID but no entry never calls API',async()=>{const f=fixture();await assert.rejects(f.api.take(),/refusé/);assert.equal(f.requests.length,0);});
test('free path obtains real file authorization before navigating; acceptance retained',async()=>{const f=fixture({responses:[allowed]});await f.api.navigate(base+'&free=true&acceptanceId=license_a');assert.equal(f.requests[0].body.acceptanceId,'license_a');assert.equal(await f.api.take(),file);await assert.rejects(f.api.take(),/refusé/);assert.equal(f.requests.length,1);});
test('library pack or track can navigate, then consume entry once',async()=>{for(const url of [base,base+'&trackId=track_a']){const f=fixture({responses:[allowed]});await f.api.navigate(url);assert.equal(await f.api.take(),file);await assert.rejects(f.api.take(),/refusé/);}});
test('unowned item cannot navigate or store permission',async()=>{const f=fixture({responses:[{ok:false,success:false,message:'Non acheté'}]});await assert.rejects(f.api.navigate(base),/Non acheté/);assert.equal(f.saved.size,0);});
test('entry cannot authorize a different pack, track, resource or account',async()=>{const f=fixture({responses:[allowed]});await f.api.navigate(base);for(const url of [base.replace('pack_a','pack_b'),base+'&trackId=track_a',base+'&resourceId=res_a'])await assert.rejects(f.api.take(url),/refusé/);f.local.set('sonaraProfile',JSON.stringify({accountId:'acc_b'}));await assert.rejects(f.api.take(),/refusé/);});
test('expired entry is denied',async()=>{const f=fixture({responses:[allowed]});await f.api.navigate(base);const k='sonaraDownloadEntryV1',p=JSON.parse(f.saved.get(k));p.at-=16*60*1000;f.saved.set(k,JSON.stringify(p));await assert.rejects(f.api.take(),/refusé/);});
test('foreign redirect or mixed target rejected before network',async()=>{const f=fixture();await assert.rejects(f.api.navigate('https://other.example/app/pages/catalog/download.html?id=pack_a'),/refusé/);await assert.rejects(f.api.navigate(base+'&trackId=t&resourceId=r'),/refusé/);assert.equal(f.requests.length,0);});
test('fake Stripe query without matching checkout is denied',async()=>{const f=fixture({href:base+'&session_id='+session});await assert.rejects(f.api.take(),/refusé/);assert.equal(f.requests.length,0);});
test('valid checkout requires paid confirmation before preparation',async()=>{const f=fixture({href:base+'&session_id='+session,responses:[paid,allowed]});f.api.setCheckout(purchase,session);assert.equal(await f.api.take(),file);assert.match(f.requests[0].url,/confirm-checkout-session$/);assert.match(f.requests[1].url,/downloads\/prepare$/);assert.equal(f.requests[1].body.acceptanceId,'license_a');await assert.rejects(f.api.take(),/refusé/);});
test('unpaid Stripe and mismatched confirmed purchase never prepare file',async()=>{for(const response of [{...paid,paymentStatus:'unpaid'},{...paid,packId:'pack_b'},{ok:false,success:false,message:'Paiement refusé'}]){const f=fixture({href:base+'&session_id='+session,responses:[response]});f.api.setCheckout(purchase,session);await assert.rejects(f.api.take());assert.equal(f.requests.length,1);}});
test('copied direct page in new tab without grant is denied',async()=>{const f=fixture({responses:[allowed]});await f.api.navigate(base);const other=fixture({href:f.location.href});await assert.rejects(other.api.take(),/refusé/);assert.equal(other.requests.length,0);});
test('invalid file URL from server is not trusted',async()=>{const f=fixture({responses:[{success:true,fileUrl:'https://other.example/file.zip'}]});await assert.rejects(f.api.navigate(base),/refusé/);assert.equal(f.saved.size,0);});

// Exercise the real MAIN/LOCAL route handlers with isolated dependencies.
function handler(source, route, deps) {
 const start=source.indexOf(`app.post("/api/${route}"`), end=source.indexOf('\napp.',start+5);
 assert.ok(start>=0&&end>start);
 let result;
 vm.runInNewContext(source.slice(start,end), {app:{post(_path,fn){result=fn;}},console:{error(){}},...deps});
 return result;
}
function reply(){return {statusCode:200,status(n){this.statusCode=n;return this;},json(data){this.data=data;return this;}};}
for(const filename of ['server.js','server-local.js']) {
 const source=fs.readFileSync(path.join(__dirname,'../..',filename),'utf8');
 const pack={id:'pack_a',status:'approved',tracks:[{id:'track_a'}]};
 const owned={accountId:'acc_a',downloadedPacks:[],downloadedTracks:[]};
 const env={findRootAndAccountById:async()=>({rootUser:{id:'root_a'},account:owned}),packsCollection:{findOne:async()=>pack},readJsonArray:()=>[pack],packsPath:'unused',commercialPolicy:{canAccessContentType:()=>true},licenseProtection:{prepareDownload:async()=>({receipt:{downloadId:'d',licenseReceiptId:'l'},token:'a'.repeat(64)})}};
 const baseReq={sonaraIdentity:{accountId:'acc_a'},body:{userId:'acc_a',packId:'pack_a'}};
 test(`${filename}: direct API cannot prepare unowned pack or impersonate account`,async()=>{
  const fn=handler(source,'downloads/prepare',env);let res=reply();await fn(baseReq,res);assert.equal(res.statusCode,403);assert.equal(res.data.code,'DOWNLOAD_NOT_OWNED');
  res=reply();await fn({...baseReq,sonaraIdentity:{accountId:'acc_b'}},res);assert.equal(res.statusCode,403);assert.equal(res.data.code,'ACCOUNT_FORBIDDEN');
 });
 test(`${filename}: previously acquired pack remains downloadable`,async()=>{
  const fn=handler(source,'downloads/prepare',{...env,findRootAndAccountById:async()=>({rootUser:{id:'root_a'},account:{...owned,downloadedPacks:['pack_a']}})});const res=reply();await fn(baseReq,res);assert.equal(res.statusCode,200);assert.equal(res.data.fileUrl,file);
 });
 test(`${filename}: unpaid and wrong-target Stripe sessions cannot grant rights`,async()=>{
  let fulfilled=0;
  for(const [metadata,payment_status,expected] of [[{userId:'acc_a',packId:'pack_a'},'unpaid','PAYMENT_REQUIRED'],[{userId:'acc_a',packId:'pack_b'},'paid','CHECKOUT_TARGET_MISMATCH']]){
   const fn=handler(source,'stripe/confirm-checkout-session',{stripe:{checkout:{sessions:{retrieve:async()=>({metadata,payment_status})}}},fulfillPaidStripeCheckout:async()=>{fulfilled++;}});
   const res=reply();await fn({...baseReq,body:{...baseReq.body,sessionId:session}},res);assert.equal(res.statusCode,403);assert.equal(res.data.code,expected);
  }
  assert.equal(fulfilled,0);
 });
}
