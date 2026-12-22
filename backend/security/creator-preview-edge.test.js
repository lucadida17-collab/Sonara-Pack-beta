const assert=require("node:assert/strict");const test=require("node:test");const {creatorPreviewEdge}=require("./creator-preview-edge");
const args={track:{originalFileHash:"fixture"},source:"tracks/audio/fixture.mp3",start:24.5,duration:30};
test("worker MAIN reçoit uniquement le dérivé audio préparé, après stockage",async()=>{
 const actions=[];let hash;
 const result=await creatorPreviewEdge({...args,exists:async h=>{hash=h;actions.push("exists");return false;},generate:async()=>{actions.push("generate");return "derived.mp3";},upload:async(h,f)=>{assert.equal(h,hash);assert.equal(f,"derived.mp3");actions.push("upload");},sign:h=>{assert.equal(h,hash);actions.push("sign");return "https://worker.example/preview/"+h;}});
 assert.deepEqual(actions,["exists","generate","upload","sign"]);assert.equal(result.delivery,"worker");assert.match(result.previewUrl,/[a-f0-9]{64}$/);assert.equal(result.duration,30);
});
test("dérivé existant: aucun téléchargement ni traitement inutile",async()=>{
 const result=await creatorPreviewEdge({...args,exists:async()=>true,generate:()=>assert.fail("generation inattendue"),upload:()=>assert.fail("upload inattendu"),sign:h=>h});
 assert.match(result.previewUrl,/^[a-f0-9]{64}$/);
});
test("aucune signature si worker désactivé ou stockage échoué",async()=>{
 assert.equal(await creatorPreviewEdge({...args,sign:null}),null);
 let signed=false;
 await assert.rejects(creatorPreviewEdge({...args,exists:async()=>false,generate:async()=>"/tmp/a.mp3",upload:async()=>{throw Error("R2 hors service")},sign:()=>{signed=true}}));
 assert.equal(signed,false);
});
