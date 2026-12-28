"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const crypto=require("node:crypto");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const {createMainMediaEdge,zipKeyAllowed}=require("./sonara-audio-main");
const {createLicenseProtection}=require("../features/licenses/license-protection");
const {createPrivateMedia}=require("./private-media");
const env={AUDIO_SONARA_ENABLED:"true",AUDIO_SONARA_MEDIA_EDGE_ENABLED:"true",AUDIO_SONARA_FULL_ENABLED:"true",R2_BUCKET_NAME:"sonara-pack",AUDIO_SONARA_SECRET:"a".repeat(64),AUDIO_SONARA_URL:"https://sonara-audio-main.luca-dida17.workers.dev"};
const token="b".repeat(64);
const key="zips/test.zip";
const imageKey="packs/covers/test.png";
const bytes=new Uint8Array([1,2,3,4]);
function hmac(purpose,value,exp) {return crypto.createHmac("sha256",env.AUDIO_SONARA_SECRET).update(`sonara-main-${purpose}-v1\n${value}\n${exp}`).digest("hex");}
function signed(purpose,value) {const exp=String(Math.floor(Date.now()/1000)+240);return `${env.AUDIO_SONARA_URL}/${purpose}/${value}?exp=${exp}&sig=${hmac(purpose,value,exp)}`;}
const edge=createMainMediaEdge(env);
async function worker() {
  const {default:w}=await import("../../cloudflare/sonara-audio-main-worker.mjs");
  const reads=[];
  const metadata={size:bytes.length,httpMetadata:{contentType:"image/png"},httpEtag:'"etag"'};
  const bucket={async head(k){reads.push(["head",k]);return k===imageKey?metadata:null;},
    async get(k){reads.push(["get",k]);return k===imageKey?{...metadata,body:bytes}:k===key?{size:bytes.length,body:bytes}:null;}};
  return {reads,bucket,fetch(u,init={},override={}){return w.fetch(new Request(u,init),{...env,"Audio-Sonara":bucket,...override});}};
}
test("new paths only opt in for MAIN with shared configured secret",()=>{
  for (const change of [{AUDIO_SONARA_MEDIA_EDGE_ENABLED:"false"},{R2_BUCKET_NAME:"sonara-pack-test"},{AUDIO_SONARA_SECRET:"bad"},{AUDIO_SONARA_URL:"https://example.test"}]) assert.equal(createMainMediaEdge({...env,...change}),null);
  for (const key of ["moderation/evidence/proof.png","feedback/x.png","tracks/audio/x.png","private/art.png","packs/covers/../x.png","packs/covers/.hidden.png","x.svg","x.png?test"]) assert.equal(edge.image(key),"");
  assert.ok(edge.image(imageKey));assert.ok(edge.download(token));assert.equal(edge.download("no"),"");
  assert.equal(zipKeyAllowed("private/secret.zip"),false);
});
test("cover request validates capability, type, supported key; no R2 read on tampering",async()=>{
  const w=await worker();
  const altered=new URL(edge.image(imageKey));altered.searchParams.set("sig","0".repeat(64));
  assert.equal((await w.fetch(altered)).status,403);
  const illegal=signed("image",Buffer.from("moderation/evidence/proof.png").toString("base64url"));
  assert.equal((await w.fetch(illegal)).status,403);assert.equal(w.reads.length,0);
  const u=edge.image(imageKey);
  const head=await w.fetch(u,{method:"HEAD",headers:{Origin:"null"}});
  assert.equal(head.status,200);assert.equal(await head.text(),"");
  const r=await w.fetch(u,{headers:{Origin:"https://sonarapack.com"}});
  assert.equal(r.status,200);assert.equal(r.headers.get("content-type"),"image/png");assert.equal(r.headers.get("access-control-allow-origin"),"*");
  assert.deepEqual(new Uint8Array(await r.arrayBuffer()),bytes);
  const wrong={...w.bucket,head:async()=>({size:4,httpMetadata:{contentType:"audio/mpeg"}})};
  assert.equal((await w.fetch(u,{},{"Audio-Sonara":wrong})).status,404);
  assert.equal((await w.fetch(u,{}, {AUDIO_SONARA_MEDIA_EDGE_ENABLED:"false"})).status,403);
});
test("download authenticates both edge and callback, no HEAD or Range redemption, only single-use grants",async t=>{
  const w=await worker();let callbacks=0;let consumed=false;
  t.mock.method(globalThis,"fetch",async(url,init)=>{
    callbacks++; assert.equal(url,"https://sonara-pack-beta.onrender.com/api/downloads/edge-redeem");assert.equal(init.method,"POST");
    const grant=JSON.parse(init.body);assert.equal(grant.token,token);assert.equal(edge.verifyRedeem(grant.token,grant.exp,grant.sig),true);
    if(consumed)return new Response(null,{status:410}); consumed=true;
    return Response.json({key,name:"test.zip",size:bytes.length});
  });
  const u=edge.download(token);
  const bad=new URL(u);bad.searchParams.set("sig","0".repeat(64));
  assert.equal((await w.fetch(bad)).status,403);
  assert.equal((await w.fetch(u,{method:"HEAD"})).status,405);
  assert.equal((await w.fetch(u,{headers:{Range:"bytes=0-1"}})).status,405);
  assert.equal((await w.fetch(u,{headers:{Origin:"https://bad.example"}})).status,403);
  assert.equal(callbacks,0);
  const first=await w.fetch(u);assert.equal(first.status,200);assert.equal(first.headers.get("content-disposition"),'attachment; filename="test.zip"');
  assert.equal(first.headers.get("cache-control"),"private, no-store");assert.deepEqual(new Uint8Array(await first.arrayBuffer()),bytes);
  assert.equal((await w.fetch(u)).status,410);
  assert.deepEqual(w.reads,[["get",key]]);
});
test("redeem signature cannot be substituted for browser signature, replay window 30s",()=>{
  const u=new URL(edge.download(token));
  assert.equal(edge.verifyRedeem(token,u.searchParams.get("exp"),u.searchParams.get("sig")),false);
  for(const delta of [-1,31]) {const exp=String(Math.floor(Date.now()/1000)+delta);assert.equal(edge.verifyRedeem(token,exp,hmac("redeem",token,exp)),false);}
});
function reply(){return {headers:{},statusCode:200,setHeader(k,v){this.headers[k]=v;},status(n){this.statusCode=n;return this;},json(data){this.data=data;return this;},redirect(code,target){this.statusCode=code;this.target=target;return this;},destroy(){throw Error("unexpected destroy");}};}
function routeFixture() {
  const code=fs.readFileSync(path.resolve(__dirname,"../../server.js"),"utf8");
  const start=code.indexOf("async function protectedMainDownload("),end=code.indexOf("async function fulfillPaidStripeCheckout",start);
  let inspections=0,consumptions=0,heads=0,gets=0;let used=false;
  const receipt={packId:"pack",trackId:"track"};
  const pack={id:"pack",title:"pack",contentType:"audio",tracks:[{id:"track",title:"test",downloadZip:key}]};
  const context={mainMediaEdge:edge,zipKeyAllowed,normalizePackR2Key:k=>k,process:{env},console:{error(){}},
      licenseProtection:{async inspectDownloadToken(t){inspections++;assert.equal(t,token);return used?{ok:false,code:"DOWNLOAD_TOKEN_USED"}:{ok:true,receipt};},
      async consumeDownloadToken(t){consumptions++;assert.equal(t,token);if(used)return {ok:false,code:"DOWNLOAD_TOKEN_USED"};used=true;return {ok:true};}},
      packsCollection:{async findOne(){return pack;}},commercialPolicy:{paymentsActive:false},
      HeadObjectCommand:class {constructor(input){this.input=input;}},GetObjectCommand:class {constructor(input){this.input=input;}},
      r2:{async send(c){if(c instanceof context.HeadObjectCommand){heads++;return {ContentLength:4};}gets++;throw Error("Render should not fetch bytes");}},
      pipeMainAudio(){throw Error("must not stream");}};
  vm.runInNewContext(code.slice(start,end),context);
  return {handler:context.protectedMainDownload,pack,receipt,getStats:()=>({inspections,consumptions,heads,gets})};
}
test("MAIN keeps the original file URL, returns redirect without consuming, signed callback consumes after HEAD",async()=>{
  const f=routeFixture();const res=reply();
  await f.handler({params:{token},headers:{}},res,false);assert.equal(res.statusCode,307);assert.match(res.target,/\/download\//);
  assert.deepEqual(f.getStats(),{inspections:1,consumptions:0,heads:0,gets:0});
  const bad=reply(); await f.handler({body:{token,exp:"0",sig:"0"}},bad,true);assert.equal(bad.statusCode,403);
  assert.equal(f.getStats().inspections,1);
  const exp=String(Math.floor(Date.now()/1000)+20),sig=hmac("redeem",token,exp);
  const done=reply();await f.handler({body:{token,exp,sig}},done,true);
  assert.equal(done.statusCode,200);assert.equal(done.data.key,key);assert.equal(done.data.name,"test.zip");assert.equal(done.data.size,4);
  const replay=reply();await f.handler({body:{token,exp,sig}},replay,true);assert.equal(replay.statusCode,410);
  assert.deepEqual(f.getStats(),{inspections:3,consumptions:1,heads:1,gets:0});
});
test("MAIN atomic Mongo compare-and-set permits precisely one redemption under concurrent requests",async()=>{
  const receipt={id:"receipt",recordType:"LICENSE_RECEIPT",tokenHash:crypto.createHash("sha256").update(token).digest("hex"),tokenExpiresAt:new Date(Date.now()+60000).toISOString(),deliveredAt:null,status:"PREPARED"};
  let mutations=0,audits=0;
  const collection={
    async findOne(){return {...receipt};},
    async updateOne(filter,change){assert.equal(filter.id,receipt.id);assert.equal(filter.deliveredAt,null);assert.ok(filter.tokenExpiresAt.$gte);assert.equal(filter.tokenHash,receipt.tokenHash);
      if(receipt.deliveredAt)return {modifiedCount:0};Object.assign(receipt,change.$set);mutations++;return {modifiedCount:1};},
    async insertOne(row){assert.equal(row.eventType,"DOWNLOAD_DELIVERED");audits++;}
  };
  const service=createLicenseProtection({environment:"main",collection});
  const results=await Promise.all(Array.from({length:32},()=>service.consumeDownloadToken(token)));
  assert.equal(results.filter(x=>x.ok).length,1);assert.equal(mutations,1);assert.equal(audits,1);
});
test("public preview checks approved status first, uses existing derivative route without master transfer",async()=>{
  const pack={id:"p",status:"approved",tracks:[{id:"t",audioName:"tracks/audio/test.mp3",previewStart:0}]};let calls=0;
  const media=createPrivateMedia({edgeRedirects:true,readPack:async()=>pack,getInput:async()=>{throw Error("no master transfer");},
    sendPreparedPreview:async(hash,req,res)=>{calls++;res.redirect(307,"https://edge.example/preview/"+hash);return true;}});
  const routes=new Map();media.mount({get(k,h){routes.set(k,h);},use(){}});
  const handler=routes.get("/api/media/preview/:packId/:trackId");const req={params:{packId:"p",trackId:"t"}};
  let res=reply();await handler(req,res);assert.equal(res.statusCode,307);assert.equal(calls,1);
  pack.moderationHidden=true;res=reply();await handler(req,res);assert.equal(res.statusCode,404);assert.equal(calls,1);
});

test("health exposes only the activation state, never a secret",async()=>{
  const w=await worker();
  const url=env.AUDIO_SONARA_URL+"/health";
  const r=await w.fetch(url);assert.equal(r.status,200);assert.deepEqual(await r.json(),{service:"sonara-audio-main",ready:true,mode:"signed-preview-and-full",mediaEdge:true});
  assert.equal((await (await w.fetch(url,{}, {AUDIO_SONARA_MEDIA_EDGE_ENABLED:"false"})).json()).mediaEdge,false);
});
