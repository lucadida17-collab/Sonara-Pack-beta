"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const {createMainPreviewSigner} = require("./sonara-audio-main");
const {createPrivateMedia} = require("./private-media");
const env = {AUDIO_SONARA_ENABLED:"true", R2_BUCKET_NAME:"sonara-pack", AUDIO_SONARA_SECRET:"a".repeat(64), AUDIO_SONARA_URL:"https://sonara-audio-main.luca-dida17.workers.dev"};
const now=1780000000000;
const hash="b".repeat(64);
test("opt-in and exact MAIN bucket/origin/secret required",()=>{
  assert.equal(createMainPreviewSigner({...env,AUDIO_SONARA_ENABLED:"false"}),null);
  assert.equal(createMainPreviewSigner({...env,R2_BUCKET_NAME:"sonara-pack-test"}),null);
  assert.equal(createMainPreviewSigner({...env,AUDIO_SONARA_URL:"https://example.com"}),null);
  assert.equal(createMainPreviewSigner({...env,AUDIO_SONARA_SECRET:"weak"}),null);
});
test("signature matches deployed Worker, 240-second expiry, strict hash",()=>{
  const signer=createMainPreviewSigner(env,()=>now);
  const u=new URL(signer(hash));
  const exp=u.searchParams.get("exp");
  assert.equal(Number(exp),now/1000+240);
  assert.equal(u.pathname,`/preview/${hash}`);
  assert.equal(u.searchParams.get("sig"),crypto.createHmac("sha256",env.AUDIO_SONARA_SECRET).update(`sonara-main-preview-v1\n${hash}\n${exp}`).digest("hex"));
  assert.equal(signer("../private.mp3"),"");
});
const pack={id:"p",status:"approved",artistId:"owner",tracks:[{id:"t",audioName:"tracks/audio/song.mp3",previewStart:71,previewDuration:30,originalFileHash:"original",sonaraPreviewUrl:"https://example.com/injected"}]};
function media(identity,signPreview){return createPrivateMedia({readPacks:async()=>[pack],getAuthenticated:async()=>identity,getAccountById:async()=>null,signPreview});}
test("only requested approved tracks signed; exact derivative key; legacy path retained",async()=>{
  const signer=createMainPreviewSigner(env,()=>now);
  const m=media(null,signer);
  const req={query:{packId:"p"}};
  const [p]=await m.catalogue(req,[pack]);
  const h=crypto.createHash("sha256").update(JSON.stringify(["tracks/audio/song.mp3","original",71,30,"5s-fade-v1-loudnorm-16"])).digest("hex");
  assert.equal(p.tracks[0].sonaraPreviewUrl,signer(h));
  assert.equal(p.tracks[0].audioName,"/api/media/preview/p/t");
  for(const [request,entry] of [[{},pack],[req,{...pack,status:"pending"}],[req,{...pack,moderationHidden:true}]]){
    const [out]=await m.catalogue(request,[entry]);
    assert.equal(out.tracks[0].sonaraPreviewUrl,undefined);
  }
});
test("buyer retains separate full ticket; disabled environment removes injected field",async()=>{
  const [p]=await media({account:{id:"buyer",downloadedPacks:["p"]}},createMainPreviewSigner(env,()=>now)).catalogue({query:{packId:"p"}},[pack]);
  assert.match(p.tracks[0].audioName,/^\/api\/media\/full\//);
  assert.match(p.tracks[0].sonaraPreviewUrl,/\/preview\//);
  const [disabled]=await media(null,null).catalogue({query:{packId:"p"}},[pack]);
  assert.equal(disabled.tracks[0].sonaraPreviewUrl,undefined);
});
