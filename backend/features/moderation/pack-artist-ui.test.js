const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
test("Situation autonome, cartes images et vrai lecteur sans contrôles natifs",()=>{
 const js=fs.readFileSync("app/js/creator/packs/manage-pack.js","utf8");
 assert.match(js,/data-manage-panel="situation"/);
 assert.doesNotMatch(js,/data-situation-track/);
 assert.match(js,/Situation du pack/);
 assert.match(js,/data-situation-choice/);
 assert.doesNotMatch(js,/trackId:chosenTrack/);
 assert.match(js,/assets\/image\/explorer/);
 assert.match(js,/data-preview-progress/);
 assert.match(js,/data-preview-audio hidden/);
 assert.doesNotMatch(js,/audio controls preload="none" data-preview-audio/);
});
test("refus archivé uniquement après choix explicite, sans supprimer les preuves",()=>{
 const js=fs.readFileSync("server-local.js","utf8");
 const route=js.split('app.post(["/api/appeals/:id/decline-pack"')[1].split('app.post("/api/appeals/:id/forfeit"')[0];
 assert.match(route,/req.sonaraIdentity/);
 assert.match(route,/appealSubmitted === true/);
 assert.match(route,/rejectionForfeitedAt/);
 assert.doesNotMatch(route,/unlink|removeFile|permanentlyDelete/);
 assert.match(js,/!pack.rejectionForfeitedAt/);
 const auth=fs.readFileSync("app/js/core/auth-guard.js","utf8");
 assert.match(auth,/Ne pas contester/);
 assert.match(auth,/Confirmer le retrait du pack/);
});

test("flow création: la pochette reste active entre étapes et libère les anciens liens",()=>{
 const vm=require("node:vm");
 const js=fs.readFileSync("app/js/creator/packs/create-pack.js","utf8");
 const segment=js.slice(js.indexOf("let createFlowCoverFile"),js.indexOf("function render()"));
 const cover={name:"cover.png"};
 const values=new Map(), revoked=[];
 let counter=0, active=false;
 const context={packData:{identity:{coverFile:cover}},window:{addEventListener(){}},
  URL:{createObjectURL(){return "blob:test/"+(++counter)},revokeObjectURL(url){revoked.push(url)}},
  document:{body:{classList:{toggle(_,value){active=value}},style:{setProperty(key,value){values.set(key,value)},removeProperty(key){values.delete(key)}}}}};
 vm.createContext(context);
 vm.runInContext(segment+"\nupdateCreateFlowBackground();",context);
 assert.equal(active,true);
 assert.match(values.get("--create-flow-cover"),/blob:test\/1/);
 vm.runInContext("updateCreateFlowBackground()",context);
 assert.equal(counter,1);
 context.packData.identity.coverFile={name:"other.png"};
 vm.runInContext("updateCreateFlowBackground()",context);
 assert.deepEqual(revoked,["blob:test/1"]);
 assert.match(values.get("--create-flow-cover"),/blob:test\/2/);
 context.packData.identity.coverFile=null;
 vm.runInContext("updateCreateFlowBackground()",context);
 assert.equal(active,false);
 assert.equal(values.has("--create-flow-cover"),false);
 assert.deepEqual(revoked,["blob:test/1","blob:test/2"]);
});

test("les étapes futures sont masquées jusqu'au remplissage de la précédente",()=>{
 const vm=require("node:vm");
 const js=fs.readFileSync("app/js/creator/packs/create-pack.js","utf8");
 const segment=js.slice(js.indexOf("function currentStepReadyForNext()"),js.indexOf("missionCard.addEventListener",js.indexOf("function currentStepReadyForNext()")));
 const identity={title:"",categorie:"",creatorUsage:"",coverFile:null};
 const packData={identity,tracks:[],globalPrice:"",globalIsFree:false};
 const steps=Array.from({length:6},()=>({hidden:false,classList:{toggle(){}},setAttribute(){},removeAttribute(){}}));
 const ctx=vm.createContext({currentStep:0,globalPricePending:false,createPackTestNavigation:false,packData,steps,creatorPackUsages:{cinema:"Cinématique"},isAudioContent:()=>true,createPackV2StoreEnabled:false,
  isPaidPrice:p=>Number(p)>=1&&Number(p)<=100,getEffectiveTrackCover:t=>t.cover||identity.coverFile,validateAudioFile:f=>f.valid?null:"invalid",isValidGlobalPrice:p=>Number(p)>0});
 vm.runInContext(segment,ctx);
 const visible=()=>{vm.runInContext("updateSteps()",ctx);return steps.map((step,i)=>step.hidden?null:i).filter(i=>i!==null)};
 assert.deepEqual(visible(),[0]);
 Object.assign(identity,{title:"Test",categorie:"cinema",creatorUsage:"cinema",coverFile:{}});
 assert.deepEqual(visible(),[0,1]);
 ctx.currentStep=1;
 assert.deepEqual(visible(),[0,1]);
 packData.tracks=[{title:"Track",price:"2",audioFile:{valid:true}}];
 assert.deepEqual(visible(),[0,1,2]);
 packData.tracks[0].price="";
 assert.deepEqual(visible(),[0,1]);
 ctx.currentStep=2;
 assert.deepEqual(visible(),[0,1,2]);
 packData.globalPrice="2";
 assert.deepEqual(visible(),[0,1,2,3]);
 ctx.currentStep=3;
 assert.deepEqual(visible(),[0,1,2,3]);
 ctx.currentStep=4;
 assert.deepEqual(visible(),[0,1,2,3,4]);
 packData.license={name:"Licence"};
 assert.deepEqual(visible(),[0,1,2,3,4,5]);
});

test("import groupé atomique : quantité, tarif et titres automatiques",async()=>{
 const vm=require("node:vm");
 const js=fs.readFileSync("app/js/creator/packs/create-pack.js","utf8");
 const segment=js.slice(js.indexOf("function availableBulkTrackSlots()"),js.indexOf("function renderTrackCard(track, index)"));
 const cover={name:"pack.png"};
 const existing={title:"existante",audioFile:{name:"old.mp3",size:9},price:"8.00"};
 const blank={title:"",audioFile:null};
 const packData={identity:{coverFile:cover},tracks:[existing,blank]};
 let saves=0;
 const ctx=vm.createContext({MAX_TRACKS:20,packData,isBlankTrack:t=>!t.title&&!t.audioFile,
  isPaidPrice:v=>Number(String(v).replace(",","."))>=1&&Number(String(v).replace(",","."))<=100,
  normalizePrice:v=>Number(String(v).replace(",",".")),validateAudioFile:f=>f.valid?null:"invalid",
  snapshotPackFile:async f=>{if(f.unreadable)throw Error("unreadable");return f},
  readAudioDuration:async()=>120,createEmptyTrack:()=>({}),titleFromAudioFile:f=>f.name.replace(/\.mp3$/,""),
  syncGlobalPriceFromTracks(){},renderTracks(){},saveDraftNow:async()=>{saves++;return true}});
 vm.runInContext(segment,ctx);
 const plan=vm.runInContext('getBulkTrackPlan(2,"paid","4,50",availableBulkTrackSlots())',ctx);
 assert.equal(plan.price,"4.50");
 assert.equal(vm.runInContext('getBulkTrackPlan(21,"free","",20).error',ctx)!=null,true);
 assert.equal(vm.runInContext('getBulkTrackPlan(2,"paid","0",20).error',ctx)!=null,true);
 assert.equal(vm.runInContext('getBulkTrackPlan(2,"free","",20).price',ctx),"0.00");
 ctx.plan=plan;
 ctx.files=[{name:"A.mp3",valid:true,size:1},{name:"B.mp3",valid:false,size:2}];
 assert.ok((await vm.runInContext("importMultipleTrackAudios(files,plan)",ctx)).error);
 assert.equal(packData.tracks.length,2);
 assert.equal(blank.title,"");
 ctx.files[1].valid=true;
 assert.equal((await vm.runInContext("importMultipleTrackAudios(files,plan)",ctx)).count,2);
 assert.equal(packData.tracks.length,3);
 assert.equal(existing.price,"8.00");
 assert.equal(blank.title,"A");assert.equal(blank.price,"4.50");
 assert.equal(packData.tracks[2].title,"B");assert.equal(packData.tracks[2].coverFile,cover);
 assert.equal(saves,1);
});
test("notice de prix Pré-V1 : affichage unique par compte et navigateur",()=>{
 const vm=require("node:vm");
 const js=fs.readFileSync("app/js/creator/packs/create-pack.js","utf8");
 const segment=js.slice(js.indexOf("function showPreV1PriceNoticeOnce()"),js.indexOf("function availableBulkTrackSlots()"));
 const storage=new Map();let appearances=0;
 const dialog={querySelector:()=>({addEventListener(){}}),addEventListener(){},showModal(){appearances++}};
 const ctx=vm.createContext({createPackPreV1Pricing:true,preV1NoticeShownHere:false,artistProfile:{accountId:"test"},
  localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},document:{createElement:()=>dialog,body:{appendChild(){}}}});
 vm.runInContext(segment+"\nshowPreV1PriceNoticeOnce();showPreV1PriceNoticeOnce();",ctx);
 assert.equal(appearances,1);
 ctx.preV1NoticeShownHere=false;vm.runInContext("showPreV1PriceNoticeOnce()",ctx);assert.equal(appearances,1);
 ctx.artistProfile.accountId="other";ctx.createPackPreV1Pricing=false;vm.runInContext("showPreV1PriceNoticeOnce()",ctx);assert.equal(appearances,1);
});

test("sélection progressive : conserve les MP3, déduplique et respecte la quantité",()=>{
 const vm=require("node:vm");
 const js=fs.readFileSync("app/js/creator/packs/create-pack.js","utf8");
 const segment=js.slice(js.indexOf("function mergeBulkTrackSelection("),js.indexOf("function openBulkTrackImport()"));
 const pending=[];
 const file=name=>({name,size:10,lastModified:1,valid:true});
 const ctx=vm.createContext({pending,files:[file("A.mp3")],validateAudioFile:f=>f.valid?null:"invalid",sameFileIdentity:(a,b)=>a.name===b.name&&a.size===b.size&&a.lastModified===b.lastModified});
 vm.runInContext(segment,ctx);
 const merge=()=>vm.runInContext("mergeBulkTrackSelection(pending,files,4)",ctx);
 assert.equal(merge().count,1);
 ctx.files=[file("B.mp3"),file("C.mp3")];assert.equal(merge().count,3);
 ctx.files=[file("B.mp3")];assert.ok(merge().error);assert.equal(pending.length,3);
 ctx.files=[file("D.mp3"),file("E.mp3")];assert.ok(merge().error);assert.equal(pending.length,3);
 ctx.files=[file("D.mp3")];assert.equal(merge().count,4);
 assert.deepEqual(pending.map(f=>f.name),["A.mp3","B.mp3","C.mp3","D.mp3"]);
});

test("un MP3 de la track 1 ne peut pas être réimporté même renommé",async()=>{
 const vm=require("node:vm");
 const js=fs.readFileSync("app/js/creator/packs/create-pack.js","utf8");
 const segment=js.slice(js.indexOf("const trackAudioFingerprints"),js.indexOf("function mergeBulkTrackSelection"));
 const file=(name,bytes)=>({name,size:bytes.length,arrayBuffer:async()=>Uint8Array.from(bytes).buffer});
 const original=file("A.mp3",[1,2,3]), renamed=file("Renamed.mp3",[1,2,3]), other=file("B.mp3",[1,2,4]), otherCopy=file("C.mp3",[1,2,4]);
 const ctx=vm.createContext({crypto:require("node:crypto").webcrypto,packData:{tracks:[{title:"Track 1",audioFile:original}]},renamed,other,otherCopy,validateAudioFile:()=>null});
 vm.runInContext(segment,ctx);
 assert.match(await vm.runInContext("findDuplicateTrackAudio(renamed)",ctx),/track 1/);
 assert.equal(await vm.runInContext("findDuplicateTrackAudio(renamed,0)",ctx),"");
 assert.equal(await vm.runInContext("findDuplicateTrackAudio(other)",ctx),"");
 const result=await vm.runInContext("screenBulkDuplicates([renamed,other,otherCopy],[])",ctx);
 assert.equal(result.valid.length,1);assert.equal(result.valid[0].name,"B.mp3");assert.equal(result.duplicates.length,2);
});

test("prix global : saisir 160 ne brouille jamais le retour à 150",()=>{
 const vm=require("node:vm");
 const js=fs.readFileSync("app/js/creator/packs/create-pack.js","utf8");
 const segment=js.slice(js.indexOf("function bindGlobalPriceEditor("),js.indexOf("function renderAudioPrice()"));
 const controls={};
 for(const key of [".global-price-input","[data-global-price-status]",".validate-global-price",".reset-global-price","+","-"]){
   controls[key]={value:"150.00",textContent:"",events:{},dataset:{priceStep:key==="+"?"1":"-1"},addEventListener(e,fn){this.events[e]=fn}};
 }
 const packData={globalPrice:"150.00",globalPriceCustomized:false,globalIsFree:false};
 let saves=0;
 const ctx=vm.createContext({packData,globalPricePending:false,PACK_MIN_PRICE:1,PACK_MAX_PRICE:2000,
 document:{querySelector:s=>controls[s],querySelectorAll:()=>[controls["+"],controls["-"]]},
 isValidGlobalPrice:v=>Number(v)>=1&&Number(v)<=2000,normalizePrice:Number,showFieldError(){},clearFieldError(){},updateSteps(){},
 saveDraftNow:()=>{saves++},syncPrice:()=>{packData.globalPrice="150.00"},renderEditor:()=>{controls[".global-price-input"].value=packData.globalPrice}});
 vm.runInContext(segment+"\nbindGlobalPriceEditor(150,syncPrice,renderEditor)",ctx);
 const input=controls[".global-price-input"];
 input.value="160";input.events.input();
 assert.equal(packData.globalPrice,"150.00");assert.equal(ctx.globalPricePending,true);assert.equal(input.events.blur,undefined);
 controls[".reset-global-price"].events.click();
 assert.equal(input.value,"150.00");assert.equal(packData.globalPriceCustomized,false);
 input.value="160";input.events.input();input.events.keydown({key:"Enter",preventDefault(){}});
 assert.equal(packData.globalPrice,"160.00");assert.equal(packData.globalPriceCustomized,true);
 input.value="175";input.events.input();controls[".validate-global-price"].events.click();
 assert.equal(packData.globalPrice,"175.00");
 input.value="n'importe quoi";input.events.input();controls[".reset-global-price"].events.click();
 assert.equal(packData.globalPrice,"150.00");assert.equal(input.value,"150.00");assert.equal(ctx.globalPricePending,false);
 controls["+"].events.click();assert.equal(packData.globalPrice,"151.00");
 controls[".reset-global-price"].events.click();assert.equal(packData.globalPrice,"150.00");assert.ok(saves>=4);
});

test("raccourcis Sonara : AZERTY, QWERTY, flèches et navigation spatiale",()=>{
 const keyboard=require("../../../app/js/core/sonara-keyboard-flow.js");
 for(const [key,code,direction] of [["z","KeyW","up"],["w","KeyW","up"],["q","KeyA","left"],["a","KeyA","left"],["s","KeyS","down"],["d","KeyD","right"],["ArrowRight","ArrowRight","right"]]){
   assert.equal(keyboard.directionFor({key,code}),direction);
 }
 const control=(name,left,top)=>({control:name,rect:{left,right:left+100,top,bottom:top+40},editable:true});
 const title=control("title",0,0),style=control("style",200,0),cover=control("cover",0,120),items=[title,style,cover];
 assert.equal(keyboard.chooseSpatialControl(items,title,"right"),style);
 assert.equal(keyboard.chooseSpatialControl(items,style,"left"),title);
 assert.equal(keyboard.chooseSpatialControl(items,title,"down"),cover);
 assert.equal(keyboard.isEditingControl({matches:s=>s.includes("input:not")}),true);
 assert.equal(keyboard.isEditingControl({matches:()=>false}),false);
});
test("raccourcis : Entrée continue sans champ actif, les lettres restent dans la saisie",()=>{
 const keyboard=require("../../../app/js/core/sonara-keyboard-flow.js");
 const originals={document:global.document,getComputedStyle:global.getComputedStyle,innerHeight:global.innerHeight};
 let clicks=0,focused=0,blurs=0;
 const listeners={};
 const el=(kind,left=0)=>{
   const node={kind,isConnected:true,disabled:false,hidden:false,type:kind==="input"?"text":undefined,
     getAttribute:()=>null,closest:()=>null,getClientRects:()=>[{}],getBoundingClientRect:()=>({left,right:left+100,top:0,bottom:40,width:100,height:40}),
     classList:{add(){},remove(){}},scrollIntoView(){},focus(){focused++;},blur(){blurs++;},click(){clicks++;},
     matches:s=>kind==="input"?s.includes("input:not"):kind==="button"?s.includes("button")&&!s.includes("input:not"):false};
   return node;
 };
 const body=el("body"),input=el("input"),next=el("button",200),scope=el("scope");
 scope.querySelectorAll=()=>[input,next];scope.contains=e=>e===input||e===next;
 global.document={body,documentElement:el("html"),querySelector:()=>null,addEventListener:(name,fn)=>{listeners[name]=fn}};
 global.getComputedStyle=()=>({visibility:"visible",display:"block"});global.innerHeight=500;
 try{
   keyboard.install({getRoot:()=>scope,getNext:()=>next});
   const key=(key,code,target=body)=>{const e={key,code,target,preventDefault(){this.defaultPrevented=true;}};listeners.keydown(e);return e;};
   key("q","KeyA");key("Enter","Enter");assert.equal(focused,1);
   const typing=key("z","KeyW",input);assert.equal(typing.defaultPrevented,undefined);assert.equal(clicks,0);
   key("Enter","Enter",input);assert.equal(blurs,1);
   key("Enter","Enter",body);assert.equal(clicks,1);
 }finally{
   for(const [key,value] of Object.entries(originals)){if(value===undefined)delete global[key];else global[key]=value;}
 }
});

test("licence : Entrée coche et conserve le repère bleu pour la flèche suivante",()=>{
 const keyboard=require("../../../app/js/core/sonara-keyboard-flow.js");
 const originals={document:global.document,getComputedStyle:global.getComputedStyle,innerHeight:global.innerHeight};
 const listeners={};
 function box(kind,left) {
   const node={kind,isConnected:true,disabled:false,hidden:false,classes:new Set(),checked:false,
     getAttribute:()=>null,closest:()=>null,getClientRects:()=>[{}],getBoundingClientRect:()=>({left,right:left+100,top:0,bottom:40,width:100,height:40}),scrollIntoView(){},
     matches:s=>kind==="checkbox"&&s.includes("input[type=checkbox]"),blur(){},focus(){}};
   node.classList={add:c=>node.classes.add(c),remove:c=>node.classes.delete(c)};
   node.click=()=>{node.checked=!node.checked;listeners.focusin?.();};
   return node;
 }
 const body=box("body",0),a=box("checkbox",0),b=box("checkbox",150),scope=box("scope",0);
 scope.querySelectorAll=()=>[a,b];scope.contains=e=>e===a||e===b;
 global.document={body,documentElement:box("html",0),querySelector:()=>null,addEventListener:(name,fn)=>{listeners[name]=fn}};
 global.getComputedStyle=()=>({visibility:"visible",display:"block"});global.innerHeight=500;
 try{
   keyboard.install({getRoot:()=>scope});
   const key=(key,code)=>listeners.keydown({key,code,target:body,preventDefault(){}});
   key("ArrowRight","ArrowRight");assert.ok(a.classes.has("sonara-key-selected"));
   key("Enter","Enter");assert.equal(a.checked,true);assert.ok(a.classes.has("sonara-key-selected"));
   key("ArrowRight","ArrowRight");assert.ok(b.classes.has("sonara-key-selected"));assert.ok(!a.classes.has("sonara-key-selected"));
   key("Enter","Enter");assert.equal(b.checked,true);assert.ok(b.classes.has("sonara-key-selected"));
 }finally{for(const [key,value] of Object.entries(originals)){if(value===undefined)delete global[key];else global[key]=value;}}
});


test("les étapes Create Pack restent séquentielles, sans accès temporaire",async()=>{
 const vm=require("node:vm");
 const src=fs.readFileSync("app/js/creator/packs/create-pack.js","utf8");
 const listener=src.slice(src.indexOf("steps.forEach((step) => {"),src.indexOf('window.addEventListener("beforeunload"'));
 const update=src.slice(src.indexOf("function updateSteps()"),src.indexOf('missionCard.addEventListener("input", updateSteps)'));
 const steps=Array.from({length:6},(_,i)=>({dataset:{step:String(i)},hidden:false,events:{},classList:{toggle(){}},addEventListener(e,fn){this.events[e]=fn},setAttribute(){},removeAttribute(){}}));
 let rendered=0,saved=0,next=0;
 const ctx=vm.createContext({steps,currentStep:0,isSubmitting:false,currentStepReadyForNext:()=>false,persistCurrentScreen:async()=>saved++,render:()=>rendered++,missionCard:{querySelector:()=>({click(){next++}})}});
 vm.runInContext(listener+update+";updateSteps()",ctx);
 assert.equal(steps[5].hidden,true);
 await steps[5].events.click();
 assert.equal(ctx.currentStep,0); assert.equal(rendered,0); assert.equal(saved,0); assert.equal(next,0);
 assert.doesNotMatch(src,/createPackTestNavigation|data-create-pack-test-navigation/);
 const notice=fs.readFileSync("app/js/home/pre-v1-notice.js","utf8");
 assert.doesNotMatch(notice,/installLocalNoticePreview|data-pre-v1-preview-button/);
 assert.match(notice,/hasSeenAnnouncement\(storageKey, announcement\)/);
});

test("sixième étape séparée : licence seule puis dossier des droits avant publication",()=>{
 const js=fs.readFileSync("app/js/creator/packs/create-pack.js","utf8");
 const licence=js.slice(js.indexOf("function renderLicense()"),js.indexOf("function rightsDocumentInput"));
 const rights=js.slice(js.indexOf("function renderRights()"),js.indexOf("function primaryAudienceLabel"));
 assert.match(licence,/ÉTAPE 5 SUR 6/);
 assert.match(licence,/Continuer vers les droits/);
 assert.doesNotMatch(licence,/creator-content-id-attestation|rightsDeclarationAccepted|submitPack\(/);
 assert.match(rights,/ÉTAPE 6 SUR 6/);
 assert.match(rights,/Justificatif Content ID obligatoire/);
 assert.match(rights,/Justificatif de droits tiers obligatoire/);
 assert.match(rights,/Justificatif privé de création \(facultatif\)/);
 assert.match(rights,/Envoyer à la modération/);
});

test("musique inédite : interface masque le justificatif Content ID et autorise l’envoi",()=>{
 const vm=require("node:vm");const src=fs.readFileSync("app/js/creator/packs/create-pack.js","utf8");
 const funcs=src.slice(src.indexOf("function privateEvidenceEntries()"),src.indexOf("function renderRights()"));const validation=src.slice(src.indexOf("function validateEverything()"),src.indexOf("function validateImageFile("));
 const packData={identity:{title:"Test",categorie:"cinematic",creatorUsage:"cinematic_emotion",coverFile:{}},tracks:[{title:"Test",isFree:true,audioFile:{},rightsInfo:{status:"controlled",management:"none"}}],globalIsFree:true,license:{name:"Licence"},rightsDeclarationAccepted:true,creatorAttestation:true,contentIdAttestation:true,contentIdProofMethod:"studio",contentIdEvidenceFiles:[],creationEvidenceFiles:[],rightsEvidenceFiles:[],creationProcess:{humanCreationConfirmed:true}};
 const contentProof={hidden:false};const help={textContent:""};const field={value:""};const status={textContent:""};
 const selector={value:"studio"};const form={elements:{rightsDeclarationAccepted:{checked:true},contentIdProofMethod:selector},querySelector(q){return ({"#creator-pack-attestation":{checked:true},"#creator-content-id-attestation":{checked:true},"[data-content-id-proof-help]":help,"[data-conditional-content-id-proof]":contentProof,"[data-rights-document=\"contentId\"]":field,"[data-rights-document-status=\"contentId\"]":status})[q]||null;}};
 const c=vm.createContext({packData,form,syncTrackRightsForm(){},syncHumanCreationForm(){},normalizeDraftTrackRightsInfo:r=>r,isAudioContent:()=>true,creatorPackUsages:{cinematic_emotion:"test"},createPackV2StoreEnabled:false,createPackLocalV1Review:false,getEffectiveTrackCover:()=>({})});
 vm.runInContext(funcs+validation+"\nsyncRightsStep(form)",c);assert.equal(contentProof.hidden,true);assert.match(help.textContent,/Aucun justificatif/);assert.equal(vm.runInContext("validateEverything().valid",c),true);assert.equal(vm.runInContext("privateEvidenceEntries().length",c),0);
 selector.value="distributor";vm.runInContext("syncRightsStep(form)",c);assert.equal(contentProof.hidden,false);assert.equal(vm.runInContext("validateEverything().valid",c),false);packData.contentIdEvidenceFiles=[{name:"preuve.pdf"}];assert.equal(vm.runInContext("validateEverything().valid",c),true);assert.equal(vm.runInContext("privateEvidenceEntries()[0].kind",c),"content_id_distributor");
 selector.value="studio";vm.runInContext("syncRightsStep(form)",c);assert.equal(contentProof.hidden,true);assert.equal(packData.contentIdEvidenceFiles.length,0);assert.equal(vm.runInContext("validateEverything().valid",c),true);
 packData.tracks[0].rightsInfo={status:"third_party",management:"none",kinds:["samples"],permissionsConfirmed:true};assert.equal(vm.runInContext("validateEverything().valid",c),false);
});
