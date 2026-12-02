'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs');const os=require('node:os');const path=require('node:path');
const {advanceBoard,tierFor,createLocalProgressStore}=require('./local-artist-progression');
const low=()=>0;
test('new artist: first publication, then three missions including followers',()=>{
 const intro=advanceBoard({}, {},low); assert.equal(intro.missions.length,1);assert.equal(intro.missions[0].targetValue,1);
 const real=advanceBoard(intro.board,{publishedPacks:1},low);assert.equal(real.completedCount,1);assert.equal(real.missions.length,3);assert.ok(real.missions.some(m=>m.unit==='followers'));
});
test('refresh never changes unfinished goals even if metrics change',()=>{
 const a=advanceBoard({}, {publishedPacks:1,followers:20},low); const b=advanceBoard(a.board,{publishedPacks:1,followers:19},()=>{throw Error('rerolled')});
 assert.deepEqual(a.board,b.board);assert.equal(b.missions.find(m=>m.unit==='followers').currentValue,19);
});
test('complete exactly once, preserve unfinished goals and replace the completed one',()=>{
 const a=advanceBoard({}, {publishedPacks:1,followers:30},low);const f=a.missions.find(m=>m.unit==='followers');
 const b=advanceBoard(a.board,{publishedPacks:1,followers:f.targetValue},low);assert.equal(b.completedCount,1);
 for(const m of a.missions.filter(m=>m.id!==f.id)) assert.ok(b.missions.some(n=>n.id===m.id));
 assert.equal(advanceBoard(b.board,{publishedPacks:1,followers:f.targetValue},low).completedCount,1);
});
test('audience affects difficulty and scale; completed tier cannot regress',()=>{
 assert.equal(tierFor({followers:1000}),3);assert.equal(tierFor({uniqueAudience:250}),2);
 const small=advanceBoard({}, {publishedPacks:1,followers:1},low); const big=advanceBoard({}, {publishedPacks:1,followers:1000},low);
 const delta=x=>{const f=x.missions.find(m=>m.unit==='followers');return f.targetValue-f.currentValue;};
 assert.ok(delta(big)>delta(small));assert.equal(advanceBoard(big.board,{publishedPacks:1},low).board.stage,3);
});
test('same metrics allow different randomly selected families and targets',()=>{
 const a=advanceBoard({}, {publishedPacks:1,followers:100},low);const b=advanceBoard({}, {publishedPacks:1,followers:100},n=>n-1);
 assert.notDeepEqual(a.board.active.map(m=>[m.family,m.target]),b.board.active.map(m=>[m.family,m.target]));
});
test('follow persistence, idempotency, unfollow, self-follow blocked and inactive roots excluded',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sonara-progress-'));try{
 const file=path.join(dir,'progress.json');const roots=new Set(['owner','fan']);const req={artistId:'artist',ownerRootId:'owner',rootId:'fan',eligibleRoots:roots};
 let store=createLocalProgressStore(file);assert.equal(store.follow({...req,following:true}).followers,1);assert.equal(store.follow({...req,following:true}).followers,1);
 assert.equal(store.follow({...req,rootId:'owner',following:true}).canFollow,false);
 store=createLocalProgressStore(file);assert.equal(store.follow(req).following,true);
 const a=store.missions({...req,metrics:{publishedPacks:1}});assert.equal(a.followers,1);assert.deepEqual(createLocalProgressStore(file).missions({...req,metrics:{publishedPacks:1}}).board,a.board);
 assert.equal(store.follow({...req,rootId:'owner',eligibleRoots:new Set(['owner'])}).followers,0);
 assert.equal(store.follow({...req,following:false}).followers,0);assert.equal(store.follow({...req,following:false}).followers,0);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('corrupt data fails closed instead of silently resetting',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sonara-progress-'));try{const file=path.join(dir,'x.json');fs.writeFileSync(file,'{broken');const store=createLocalProgressStore(file);assert.throws(()=>store.follow({artistId:'a',rootId:'b',ownerRootId:'c',eligibleRoots:new Set(['b'])}));}finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('publication inbox: historical baseline, new approved pack, read, persistence, isolation',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sonara-inbox-'));try{
 const file=path.join(dir,'state.json');let store=createLocalProgressStore(file);
 const roots=new Set(['owner','fan','other']);const artists=[{artistId:'artist',name:'Artist'}];
 const old={artistId:'artist',packId:'old',title:'Old',trackIds:['t1']};
 const newer={artistId:'artist',packId:'new',title:'New',trackIds:['t2']};
 const r={artistId:'artist',rootId:'fan',ownerRootId:'owner',eligibleRoots:roots};
 const inbox=(publications,extra={})=>store.inbox({rootId:'fan',eligibleRoots:roots,artists,publications,...extra});
 store.syncPublications([old]);store.follow({...r,following:true});assert.equal(inbox([old]).unread,0);
 store.syncPublications([old,newer]);assert.equal(inbox([old,newer]).unread,1);
 assert.equal(inbox([old,newer],{rootId:'other'}).unread,0);
 assert.equal(inbox([old,newer]).notifications[0].packId,'new');
 store=createLocalProgressStore(file);let result=inbox([old,newer]);assert.equal(result.unread,1);assert.equal(result.subscriptions.length,1);
 assert.equal(inbox([old,newer],{readThrough:result.latest}).unread,0);
 assert.equal(inbox([old]).notifications.length,0); // withdrawn pack not visible
 assert.equal(inbox([old,newer]).unread,0); // approval repeated no duplicate
 const updated={...newer,trackIds:['t2','t3']};result=inbox([old,updated]);assert.equal(result.unread,1);assert.equal(result.notifications[0].trackId,'t3');
 store.follow({...r,notificationsEnabled:false});assert.equal(inbox([old,updated]).notifications.length,0);
 const third={...newer,packId:'third',trackIds:['t4']};inbox([old,updated,third]);
 store.follow({...r,notificationsEnabled:true});assert.equal(inbox([old,updated,third]).unread,0);
 const fourth={...newer,packId:'fourth',trackIds:['t5']};assert.equal(inbox([old,updated,third,fourth]).unread,1);
 store.follow({...r,following:false});assert.equal(inbox([old,updated,third,fourth]).subscriptions.length,0);assert.equal(inbox([old,updated,third,fourth]).unread,0);
 assert.throws(()=>inbox([old],{rootId:'unknown'}));
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('legacy follows migrate without notifications for historical catalogue',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sonara-inbox-'));try{
 const file=path.join(dir,'state.json');fs.writeFileSync(file,JSON.stringify({follows:[{artistId:'a',rootId:'f'}],boards:{}}));
 const store=createLocalProgressStore(file);const args={rootId:'f',eligibleRoots:new Set(['f']),artists:[{artistId:'a',name:'A'}],publications:[{artistId:'a',packId:'p',title:'P',trackIds:[]}]};
 assert.equal(store.inbox(args).unread,0);assert.equal(store.inbox(args).subscriptions[0].notificationsEnabled,true);
 assert.equal(store.inbox({...args,publications:[...args.publications,{artistId:'a',packId:'q',title:'Q',trackIds:[]}]}).unread,1);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
