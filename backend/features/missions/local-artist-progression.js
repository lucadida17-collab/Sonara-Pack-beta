"use strict";
const fs = require('node:fs');
const path = require('node:path');
const { randomInt, randomUUID } = require('node:crypto');
const { createMissionProgress } = require('./mission-system');

const FAMILIES = Object.freeze({
  creation: { metric:'publishedPacks', category:'CREATION', unit:'published_packs', title:'Développer votre catalogue', description:'Publiez des packs audio approuvés.' },
  downloads: { metric:'downloads', category:'DOWNLOADS', unit:'acquisitions', title:'Faire découvrir vos morceaux', description:'Obtenez de nouvelles acquisitions.' },
  audience: { metric:'uniqueAudience', category:'AUDIENCE', unit:'unique_audience', title:'Développer votre audience', description:'Atteignez de nouveaux acquéreurs.' },
  fans: { metric:'followers', category:'FANS', unit:'followers', title:'Développer votre communauté', description:'Attirez de nouveaux abonnés.' }
});
const count = n => Number.isSafeInteger(n) && n >= 0 ? n : 0;
function tierFor(m={}) {
  const audience = Math.max(count(m.followers),count(m.uniqueAudience));
  const downloads = count(m.downloads), packs = count(m.publishedPacks);
  if (audience >= 1000 || downloads >= 5000 || packs >= 40) return 3;
  if (audience >= 250 || downloads >= 1000 || packs >= 20) return 2;
  if (audience >= 25 || downloads >= 100 || packs >= 8) return 1;
  return 0;
}
function advanceBoard(previous={}, metrics={}, pick=randomInt) {
  const active = Array.isArray(previous.active) ? previous.active.filter(m=>FAMILIES[m.family] && Number.isSafeInteger(m.target) && m.target>0) : [];
  let completedCount = count(previous.completedCount);
  const finished = [];
  const floors = { ...(previous.floors || {}) };
  for (const m of active) {
    if(count(metrics[FAMILIES[m.family].metric]) >= m.target) {
      finished.push(m);
      floors[m.family] = Math.max(count(floors[m.family]),m.target);
      completedCount++;
    }
  }
  const remaining = active.filter(m=>!finished.includes(m));
  const stage = Math.max(Math.min(3,count(previous.stage)),tierFor(metrics));
  const introductory = !count(metrics.publishedPacks) && completedCount===0 && (remaining.length===0 || remaining.every(m=>m.intro));
  const desired = introductory ? 1 : 3;
  const make = (family,intro=false) => {
    const current=count(metrics[FAMILIES[family].metric]);
    const base=Math.max(current,count(floors[family]));
    // Proportional growth plus randomized variation. Publication goals grow more gently.
    const scale=family==='creation'? [0.1,0.12,0.15,0.2][stage]:[0.12,0.16,0.22,0.3][stage];
    const min=Math.max(1,Math.ceil(base*scale));
    const extra=pick(Math.max(1,Math.ceil(min*0.5)+1));
    return {id:`v1_${family}_${randomUUID()}`, family, target:intro?1:base+min+extra, stage, intro};
  };
  while(remaining.length<desired) {
    const unused=Object.keys(FAMILIES).filter(k=>!remaining.some(m=>m.family===k));
    if(!unused.length) break;
    // The first real board includes followers; future empty slots are randomized.
    const family=introductory?'creation':(!previous.active || previous.active.every(m=>m.intro)) && unused.includes('fans')?'fans':unused[pick(unused.length)];
    remaining.push(make(family,introductory));
  }
  const board={active:remaining,completedCount,floors,stage};
  const missions=remaining.map(m=>{
    const f=FAMILIES[m.family];
    const s=Math.min(3,count(m.stage));
    return {id:m.id,category:f.category,title:m.intro?'Publier votre premier pack':f.title,description:f.description,unit:f.unit,
      difficultyScore:[20,55,75,95][s],difficultyTier:['EASY','MEDIUM','HARD','EXCEPTIONAL'][s],rewardTier:'NONE',rewardType:'NONE',
      ...createMissionProgress(count(metrics[f.metric]),m.target),state:'IN_PROGRESS',reward:{defined:false,type:'NONE',value:null,duration:null}};
  });
  return {board,missions,completedCount};
}
function createLocalProgressStore(file) {
  function read() {
    try {
      const data=JSON.parse(fs.readFileSync(file,'utf8'));
      if(!data || !Array.isArray(data.follows) || !data.boards || typeof data.boards!=='object' || Array.isArray(data.boards)) throw Error('Invalid progression store');
      return data;
    } catch(e) { if(e.code==='ENOENT') return {follows:[],boards:{}}; throw e; }
  }
  function save(data) {
    fs.mkdirSync(path.dirname(file),{recursive:true});
    const tmp=`${file}.${randomUUID()}.tmp`;
    try {fs.writeFileSync(tmp,JSON.stringify(data),{mode:0o600});fs.renameSync(tmp,file);} finally {if(fs.existsSync(tmp))fs.unlinkSync(tmp);}
  }
  function stats(data,artistId,rootId,eligibleRoots) {
    const follows=data.follows.filter(f=>f.artistId===artistId && eligibleRoots.has(f.rootId));
    const own = follows.find(f=>f.rootId===rootId);
    return {followers:new Set(follows.map(f=>f.rootId)).size,following:!!own,notificationsEnabled:!!own && own.notificationsEnabled!==false};
  }
  function follow({artistId,rootId,ownerRootId,eligibleRoots,following,notificationsEnabled}) {
    if(!artistId||!rootId||!ownerRootId||!eligibleRoots.has(rootId)) throw Error('Invalid identity');
    const data=read();
    const canFollow=rootId!==ownerRootId;
    if(canFollow) {
      const index=data.follows.findIndex(f=>f.artistId===artistId&&f.rootId===rootId);
      if(following===true&&index===-1) {data.follows.push({artistId,rootId,notificationsEnabled:true,sinceSeq:data.publications?.seq||0});save(data);}
      if(following===false&&index!==-1) {data.follows=data.follows.filter(f=>f.artistId!==artistId||f.rootId!==rootId);save(data);}
      if(typeof notificationsEnabled==='boolean' && following===undefined && index!==-1) {
        const f=data.follows[index];
        if((f.notificationsEnabled!==false)!==notificationsEnabled) {
          f.notificationsEnabled=notificationsEnabled;
          f.sinceSeq=data.publications?.seq||0;
          save(data);
        }
      }
    }
    return {...stats(data,artistId,rootId,eligibleRoots),canFollow};
  }
  function missions({artistId,ownerRootId,eligibleRoots,metrics}) {
    const data=read();
    const followers=stats(data,artistId,ownerRootId,eligibleRoots).followers;
    const key='artist:'+artistId;
    const result=advanceBoard(data.boards[key],{...metrics,followers});
    if(JSON.stringify(data.boards[key])!==JSON.stringify(result.board)) {data.boards[key]=result.board;save(data);}
    return {...result,followers};
  }
  // Snapshot only approved public publications. Store immutable IDs, never media paths.
  // First observation establishes a baseline, so existing catalogues do not spam followers.
  function syncPublications(publications, now=new Date().toISOString()) {
    const data=read();
    const first=!data.publications;
    const state=data.publications||{seq:0,seen:{},events:[],readThrough:{}};
    let changed=first;
    for(const pub of publications) {
      const key='pack:'+pub.packId;
      const old=state.seen[key];
      const known=new Set(old||[]);
      const fresh=pub.trackIds.filter(id=>!known.has(id));
      if(!old||fresh.length) {
        state.seen[key]=[...new Set([...known,...pub.trackIds])];changed=true;
        if(!first) state.events.push({seq:++state.seq,artistId:pub.artistId,packId:pub.packId,trackIds:old?fresh:[],createdAt:now});
      }
    }
    if(first) for(const f of data.follows) f.sinceSeq=state.seq;
    data.publications=state;
    if(changed) save(data);
  }
  function inbox({rootId,eligibleRoots,artists,publications,readThrough}) {
    if(!eligibleRoots.has(rootId)) throw Error('Invalid identity');
    syncPublications(publications);
    const data=read(), state=data.publications;
    const artistMap=new Map(artists.map(a=>[a.artistId,a]));
    const packMap=new Map(publications.map(p=>[p.packId,p]));
    const follows=data.follows.filter(f=>f.rootId===rootId&&artistMap.has(f.artistId));
    const enabled=new Map(follows.filter(f=>f.notificationsEnabled!==false).map(f=>[f.artistId,f.sinceSeq||0]));
    const visible=state.events.filter(e=>enabled.has(e.artistId)&&e.seq>enabled.get(e.artistId)&&packMap.get(e.packId)?.artistId===e.artistId&&(!e.trackIds.length||e.trackIds.some(id=>packMap.get(e.packId).trackIds.includes(id))));
    const key='root:'+rootId;
    const latest=visible.reduce((max,e)=>Math.max(max,e.seq),0);
    if(Number.isSafeInteger(readThrough)&&readThrough>=0) {
      const next=Math.max(state.readThrough[key]||0,Math.min(readThrough,latest));
      if(next!==(state.readThrough[key]||0)) {state.readThrough[key]=next;save(data);}
    }
    const seen=state.readThrough[key]||0;
    return {latest,unread:visible.filter(e=>e.seq>seen).length,
      subscriptions:follows.map(f=>({...artistMap.get(f.artistId),notificationsEnabled:f.notificationsEnabled!==false})),
      notifications:visible.slice().reverse().slice(0,50).map(e=>({id:e.seq,artistId:e.artistId,artistName:artistMap.get(e.artistId).name,packId:e.packId,title:packMap.get(e.packId).title,trackId:e.trackIds.find(id=>packMap.get(e.packId).trackIds.includes(id))||null,createdAt:e.createdAt,read:e.seq<=seen}))};
  }
  return {follow,missions,syncPublications,inbox};
}
module.exports={advanceBoard,tierFor,createLocalProgressStore};
