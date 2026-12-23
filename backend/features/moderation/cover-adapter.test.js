const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const source = fs.readFileSync("app/js/creator/packs/create-pack.js", "utf8");
const code = source.slice(source.indexOf("function validateImageFile(file)"), source.indexOf("function validateAudioFile(file)"));
const limit = 8 * 1024 * 1024;
function fixture(width, height, {type = "image/png", size = 1024, corrupt = false, outputSizes = [1024]} = {}) {
  const calls = [], revoked = [];
  let canvas;
  const file = { name: "cover.png", type, size, lastModified: 1 };
  class Image {
    set src(_) {
      this.naturalWidth = width;
      this.naturalHeight = height;
      queueMicrotask(() => corrupt ? this.onerror() : this.onload());
    }
  }
  const context = vm.createContext({
    Image, File, MAX_IMAGE_SIZE: limit, ALLOWED_IMAGE_TYPES: ["image/jpeg","image/png","image/webp"],
    URL: { createObjectURL: () => "blob:cover", revokeObjectURL: url => revoked.push(url) },
    document: { createElement: name => {
      assert.equal(name,"canvas");
      return canvas = { width:0, height:0, getContext:()=>({drawImage:(_,...args)=>calls.push(args)}),
        toBlob(cb, type) { cb(new Blob([new Uint8Array(outputSizes.shift() ?? 1024)], {type})); }
      };
    }}
  });
  vm.runInContext(code,context);
  return {file,calls,revoked,prepare:()=>context.prepareCoverImage(file),canvas:()=>canvas};
}
test("pochette carrée conservée sans réencodage", async () => {
  const f = fixture(1200,1200);
  assert.equal(await f.prepare(),f.file);
  assert.equal(f.calls.length,0);
  assert.deepEqual(f.revoked,["blob:cover"]);
});
test("paysage 1920 × 1080 recadré au centre, sans déformation", async () => {
  const f = fixture(1920,1080);
  const result = await f.prepare();
  assert.ok(result instanceof File);
  assert.equal(result.type,"image/png");
  assert.deepEqual(f.calls,[[420,0,1080,1080,0,0,1080,1080]]);
  assert.equal(f.canvas().width,1080);
  assert.equal(f.canvas().height,1080);
  assert.deepEqual(f.revoked,["blob:cover"]);
});
test("grand paysage adapté avec taille bornée et fichier inférieur à 8 Mo", async () => {
  const f = fixture(6000,4000,{outputSizes:[limit+1,1024]});
  const result=await f.prepare();
  assert.ok(result.size<=limit);
  assert.deepEqual(f.calls,[[1000,0,4000,4000,0,0,2048,2048],[1000,0,4000,4000,0,0,1638,1638]]);
});
test("portrait mobile refusé, pas de recadrage", async () => {
  const f = fixture(1080,1920);
  await assert.rejects(f.prepare(),/portrait ou mobile refusé/);
  assert.equal(f.calls.length,0);
  assert.deepEqual(f.revoked,["blob:cover"]);
});
test("taille minimale, taille maximale et format restent contrôlés", async () => {
  await assert.rejects(fixture(1000,500).prepare(),/600/);
  await assert.rejects(fixture(1000,1000,{size:limit+1}).prepare(),/8 Mo/);
  await assert.rejects(fixture(1000,1000,{type:"image/gif"}).prepare(),/Format refusé/);
});
test("image corrompue refusée et URL libérée", async () => {
  const f=fixture(1000,1000,{corrupt:true});
  await assert.rejects(f.prepare(),/ne peut pas être lue/);
  assert.deepEqual(f.revoked,["blob:cover"]);
});
test("l'aperçu et le fichier publié utilisent la pochette adaptée",()=>{
  assert.match(source,/const prepared = await prepareCoverImage\(file\);[\s\S]*?packData\.identity\.coverFile = snapshot/);
  assert.match(source,/formData\.append\("coverPack", packData\.identity\.coverFile\)/);
  assert.match(source,/syncInheritedTrackCovers\(\);\s*syncInheritedResourceCovers\(\);\s*clearFieldError\("identity-cover"\)/);
});
