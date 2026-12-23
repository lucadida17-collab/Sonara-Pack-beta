"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const root=path.resolve(__dirname,"../../..");
const code=fs.readFileSync(path.join(root,"app/js/catalog/artist.js"),"utf8");
const css=fs.readFileSync(path.join(root,"app/css/catalog/artist.css"),"utf8");
function fixture(){
  const children=[],classes=new Set();
  function element(tag){
    return {tag,events:{},isConnected:true,append(el){this.child=el;},setAttribute(n,v){this[n]=v;},addEventListener(n,fn){this.events[n]=fn;},remove(){this.isConnected=false;const i=children.indexOf(this);if(i>=0)children.splice(i,1);}};
  }
  const section={querySelector:()=>children[0],prepend(el){children.unshift(el);},classList:{add:x=>classes.add(x),remove:x=>classes.delete(x)}};
  const apply=vm.runInNewContext(code.slice(code.indexOf("function applyArtistProfileBackdrop"),code.indexOf("function renderArtistPhoto"))+";applyArtistProfileBackdrop",{
    artistContent:{closest:()=>section},document:{createElement:element},artistFilePath:x=>x||""
  });
  return {apply,children,classes};
}
test("Le fond reutilise la photo actuelle, couvre la section et se replie sans image",()=>{
  const f=fixture();
  f.apply({avatar:"photo-actuelle.jpg",imageArtist:"ancienne.jpg"});
  const layer=f.children[0];
  assert.equal(layer.child.src,"photo-actuelle.jpg");
  assert.equal(layer["aria-hidden"],"true");
  assert.equal(f.classes.has("has-artist-backdrop"),false);
  layer.child.events.load();
  assert.equal(f.classes.has("has-artist-backdrop"),true);
  f.apply({avatar:"nouvelle.jpg"});
  assert.equal(f.children.length,1);
  assert.equal(f.children[0].child.src,"nouvelle.jpg");
  layer.child.events.load();
  assert.equal(f.classes.has("has-artist-backdrop"),false);
  f.children[0].child.events.error();
  assert.equal(f.children.length,0);
  f.apply({});
  assert.equal(f.children.length,0);
});
test("Le fond reste hors des interactions et adapte sa taille a mobile",()=>{
  assert.match(css,/\.artist-profile-backdrop\s*\{[^}]*position: absolute;[^}]*inset: 0;[^}]*pointer-events: none;/s);
  assert.match(css,/\.artist-profile-backdrop > img\s*\{[^}]*object-fit: cover;/s);
  assert.match(css,/@media \(max-width:899px\)\s*\{\s*body\.artist-public-page \.artist-profile-backdrop\s*\{[^}]*position: fixed;/s);
  assert.match(css,/\.has-artist-backdrop :is\([^}]*artist-public-play-all[^}]*\)\s*\{[^}]*background: rgba\(7,14,24,\.12\);[^}]*border:/s);
});
