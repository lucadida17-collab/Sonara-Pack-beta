"use strict";
const test = require('node:test');
const assert = require('node:assert/strict');
const {createMainFullSigner,createMainPreviewSigner} = require('./sonara-audio-main');
const {createPrivateMedia} = require('./private-media');
const env = {AUDIO_SONARA_ENABLED:'true',AUDIO_SONARA_FULL_ENABLED:'true',R2_BUCKET_NAME:'sonara-pack',AUDIO_SONARA_SECRET:'a'.repeat(64),AUDIO_SONARA_URL:'https://sonara-audio-main.luca-dida17.workers.dev'};
const original = 'tracks/audio/song.mp3';
const derived = 'derived/listening-v1/'+'b'.repeat(64)+'.mp3';
const hash = 'c'.repeat(64);
const preview = 'derived/previews-v2/'+hash+'.mp3';
const bytes = Buffer.from('abcdefghij');
async function worker() {
 const {default:w} = await import('../../cloudflare/sonara-audio-main-worker.mjs');
 const reads=[];
 const bucket={async head(k){reads.push(k);return [original,derived,preview].includes(k)?{size:bytes.length}:null;},async get(k,options){reads.push(k);if(![original,derived,preview].includes(k))return null;const r=options?.range;return {size:bytes.length,body:r?bytes.subarray(r.offset,r.offset+r.length):bytes};}};
 const config={...env,'Audio-Sonara':bucket};
 return {reads,config,async fetch(url,init={},override={}){return w.fetch(new Request(url,init),{...config,...override});}};
}
test('full signer fail-closed in MAIN, never signs ZIP, preview, arbitrary directory or traversal',()=>{
 for(const override of [{AUDIO_SONARA_FULL_ENABLED:'false'},{R2_BUCKET_NAME:'sonara-pack-test'},{AUDIO_SONARA_URL:'https://other.invalid'},{AUDIO_SONARA_SECRET:'bad'}])assert.equal(createMainFullSigner({...env,...override}),null);
 const sign=createMainFullSigner(env);for(const k of ['../foo.mp3','zips/file.zip','private/evidence.mp3',preview,'tracks/audio/x?y.mp3'])assert.equal(sign(k),'');
 assert.ok(sign(original));assert.ok(sign(derived));assert.ok(!sign(original).includes('song.mp3'));
});
test('Worker decodes exact original and prepared derivative, GET HEAD Range, no cache',async()=>{
 const w=await worker(),sign=createMainFullSigner(env);
 for(const k of [original,derived]){
  const u=sign(k);const r=await w.fetch(u);assert.equal(r.status,200);assert.equal(await r.text(),'abcdefghij');assert.equal(r.headers.get('cache-control'),'private, no-store');
  const part=await w.fetch(u,{headers:{Range:'bytes=2-4',Origin:'https://sonarapack.com'}});assert.equal(part.status,206);assert.equal(part.headers.get('content-range'),'bytes 2-4/10');assert.equal(await part.text(),'cde');
  const head=await w.fetch(u,{method:'HEAD'});assert.equal(head.status,200);assert.equal(head.headers.get('content-length'),'10');assert.equal(await head.text(),'');
  assert.equal((await w.fetch(u,{headers:{Range:'bytes=20-30'}})).status,416);
 }
 assert.deepEqual(new Set(w.reads),new Set([original,derived]));
});
test('Worker rejects tampering, expiry, untrusted origin, missing token and disabled full route before R2',async()=>{
 const w=await worker(),sign=createMainFullSigner(env);const u=new URL(sign(original));const tampered=new URL(u);tampered.pathname=tampered.pathname.replace(/\/full\/(.)/,(_,a)=>'/full/'+(a==='A'?'B':'A'));const expiry=new URL(u);expiry.searchParams.set('exp',String(Number(expiry.searchParams.get('exp'))+1));
 for(const bad of [tampered,expiry,new URL(createMainFullSigner(env,()=>Date.now()-301000)(original)),new URL('/full/'+'a'.repeat(50),u)])assert.equal((await w.fetch(bad)).status,403);
 assert.equal((await w.fetch(u,{headers:{Origin:'https://bad.invalid'}})).status,403);
 assert.equal((await w.fetch(u,{}, {AUDIO_SONARA_FULL_ENABLED:'false'})).status,403);
 assert.equal(w.reads.length,0);
});
test('existing preview signature and path unchanged',async()=>{
 const w=await worker();const r=await w.fetch(createMainPreviewSigner(env)(hash),{headers:{Range:'bytes=0-1'}},{AUDIO_SONARA_FULL_ENABLED:'false'});assert.equal(r.status,206);assert.equal(await r.text(),'ab');assert.ok(w.reads.every(k=>k===preview));
});
const pack={id:'p',artistId:'artist',status:'approved',tracks:[{id:'one',audioName:original,sonaraFullUrl:'https://injected.invalid'},{id:'two',audioName:'tracks/audio/other.mp3'}]};
const req={query:{sonaraLibrary:'1'},get:()=> 'Bearer '+'a'.repeat(40)};
function media(account){return createPrivateMedia({readPacks:async()=>[pack],getAuthenticated:async()=>account?{account}:null,getAccountById:async()=>null,signFull:createMainFullSigner(env),chooseFullKey:async()=>derived});}
test('only owned library tracks receive a direct URL; separate tickets retained',async()=>{
 for(const [account,count] of [[null,0],[{id:'buyer',downloadedTracks:['one']},1],[{id:'buyer',downloadedPacks:['p']},2],[{id:'buyer',downloadedPacks:['p'],status:'banned'},0]]){
  const [p]=await media(account).catalogue(req,[pack]);assert.equal(p.tracks.filter(t=>t.sonaraFullUrl).length,count);assert.ok(p.tracks.every(t=>!t.sonaraFullUrl||/^\/api\/media\/full\//.test(t.audioName)));
 }
 const [p]=await media({id:'buyer',downloadedPacks:['p']}).catalogue({...req,query:{}},[pack]);assert.ok(p.tracks.every(t=>!t.sonaraFullUrl));
 const [hidden]=await media({id:'buyer',downloadedPacks:['p']}).catalogue(req,[{...pack,moderationHidden:true}]);assert.ok(hidden.tracks.every(t=>!t.sonaraFullUrl));
});
