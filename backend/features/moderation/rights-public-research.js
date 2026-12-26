"use strict";
const normal=x=>String(x??"").normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
const escape=x=>String(x).replace(/[\\"]/g,"\\$&").slice(0,120);
const wait=ms=>new Promise(r=>setTimeout(r,ms));
let last=0;
async function searchPublicMetadata(pack,{fetcher=globalThis.fetch,delay=wait}={}){
 if(pack?.creationProcess?.publicMetadataResearchConsent!==true)return {state:"not_authorized",sources:[]};
 const tracks=(Array.isArray(pack.tracks)?pack.tracks:[]).filter(t=>normal(t.title).length>=3).slice(0,5);
 const sources=[];let checked=0,failed=0;
 for(const t of tracks){
  const title=String(t.title||"").slice(0,120),artist=String(t.artist||pack.artist||"").slice(0,120);
  if(!artist||!title)continue;
  const params=new URLSearchParams({query:'recording:"'+escape(title)+'" AND artistname:"'+escape(artist)+'"',fmt:"json",limit:"5"});
  try{
   const pause=1100-(Date.now()-last);if(pause>0)await delay(pause);last=Date.now();
   const res=await fetcher("https://musicbrainz.org/ws/2/recording?"+params,{headers:{"User-Agent":"SonaraPackModeration/1.0 (https://sonarapack.com)","Accept":"application/json"},redirect:"error",signal:AbortSignal.timeout(6000)});
   if(!res.ok)throw Error("unavailable");
   const body=await res.json();checked++;
   for(const row of body.recordings||[]){
    if(!/^[a-f0-9-]{36}$/i.test(String(row.id||""))||normal(row.title)!==normal(title))continue;
    const match=(row["artist-credit"]||[]).some(a=>normal(a.name||a.artist?.name)===normal(artist));
    if(match&&!sources.some(x=>x.url.endsWith(row.id)))sources.push({type:"public_metadata_match",reference:"MusicBrainz · enregistrement correspondant",url:"https://musicbrainz.org/recording/"+row.id,detail:"Titre et artiste correspondent dans un catalogue public ; aucun droit ni statut Content ID n’est certifié."});
   }
  }catch{failed++;break;}
 }
 return {state:failed?(checked?"partial":"unavailable"):"searched",checkedTracks:checked,totalTracks:Array.isArray(pack.tracks)?pack.tracks.length:0,sources};
}
module.exports={searchPublicMetadata};
