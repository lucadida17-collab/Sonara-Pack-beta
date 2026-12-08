const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const { renderFacetPage, renderArtistPage } = require("../netlify/functions/_organic-seo");
const origin = "https://sonarapack.com";
const event = { headers: { host: "sonarapack.com" }, path: "/catalog" };
const catalog = { canonicalUrl: origin + "/catalog", label: "Catalogue public" };
const rows = Array.from({ length: 10 }, (_, i) => ({
  title: "Pack " + (i + 1), artist: "Luca Dida", coverUrl: origin + "/cover.png",
  canonicalUrl: origin + "/catalog/packs/p" + (i + 1), promoImageUrl: origin + "/promo.png",
}));
const count = (s) => (s.match(/class="public-catalog-list-card"/g) || []).length;
for (const n of [0, 1, 6, 7, 10]) {
  const page = renderFacetPage(event, origin, catalog, rows.slice(0, n));
  assert.equal(count(page), n);
  assert.match(page, /class="public-catalog-collection public-catalog-collection-root"/);
  const closed = page.split('<details class="public-catalog-more-packs">');
  assert.equal(count(closed[0]), Math.min(n, 6));
  if (n > 6) {
    assert.equal(count(closed[1]), n - 6);
    assert.ok(closed[1].includes("Voir plus") && closed[1].includes("Show more"));
    assert.equal((closed[1].match(/class="catalog-label catalog-label-/g) || []).length, 16);
  } else assert.equal(closed.length, 1);
  const data = JSON.parse(page.match(/<script type="application\/ld\+json">([\s\S]+?)<\/script>/)[1]);
  assert.equal(data.mainEntity.numberOfItems, n);
  assert.deepEqual(data.mainEntity.itemListElement.map((x) => x.url), rows.slice(0,n).map(x=>x.canonicalUrl));
}
for (const [renderer, route] of [[renderFacetPage, "/catalog/categories/cinematic"], [renderArtistPage, "/catalog/artists/luca"]]) {
  const page = renderer({ ...event, path: route }, origin, { ...catalog, canonicalUrl: origin + route }, rows);
  assert.equal(count(page), 10);
  assert.ok(!page.includes('<details class="public-catalog-more-packs">'));
}
const stage = renderFacetPage({ headers: { host: "preview.example" }, path: "/catalog" }, origin, catalog, rows);
assert.match(stage, /name="robots" content="noindex, nofollow"/);
assert.equal(count(stage.split('<details class="public-catalog-more-packs">')[0]), 6);
console.log("OK : 0/1/6/7/10 packs, six d’abord, tous les liens et données structurées restent présents, catégories et artistes inchangés.");

const slug = "/musiques-cinematiques";
const landing = read(slug.slice(1) + ".html");
const redirects = read("_redirects").split("\n").map(x=>x.trim().split(/\s+/));
assert.ok(redirects.some(([src,dst,code])=>src===slug&&dst===slug+".html"&&code==="200"));
assert.ok(redirects.some(([src,dst,code])=>src===slug+".html"&&dst===slug&&code==="301!"));
assert.ok(landing.includes('rel="canonical" href="' + origin+slug+'"'));
assert.ok(read("sitemap-static.xml").includes("<loc>"+origin+slug+"</loc>"));
for(const file of ["discover.html","for-creators.html"]) assert.ok(read(file).includes('href="'+slug+'"'));
for(const id of ["1791752233308","1788740058618"]) assert.ok(landing.includes('href="/catalog/packs/pack_'+id+'"'));
for(const file of Array.from(landing.matchAll(/(?:src|href)="\/(app\/(?:css|js)\/[^"?]+)\?/g),m=>m[1])) {
  if(file==="app/js/growth/organic-attribution.js") continue; // Fichier existant sur MAIN, non modifié.
  assert.ok(fs.existsSync(path.join(root,file)),file);
}
for (const hostname of ["sonarapack.com","preview.example"]) {
  const robots = {content:""};
  vm.runInNewContext(read("app/js/core/seo-environment.js"),{window:{location:{hostname}},document:{querySelector:()=>robots}});
  assert.equal(robots.content.startsWith("noindex"),hostname!=="sonarapack.com");
}
const fx=()=>({listeners:{}, attrs:{}, classList:{add(){},remove(){},toggle(){}},style:{setProperty(){}},clientWidth:320,setPointerCapture(){},setAttribute(k,v){this.attrs[k]=v},addEventListener(k,f){this.listeners[k]=f}});
const card=fx(), cover=fx(), mobile=fx(), desktop=fx(), toggle=fx(), mode=fx();mode.matches=true;
card.querySelector=x=>({'[data-sonara-stats-cover-surface]':cover,'.sonara-stats-cover-panel':mobile,'.sonara-stats-hero-panel':desktop,button:toggle}[x]);
const globals = {location:{hostname:"preview.example"}, window:{}, matchMedia:()=>mode,document:{querySelectorAll:()=>[card]}};
vm.runInNewContext(read("app/js/seo/cinematic-selection.js"),globals);
assert.equal(globals.window.SONARA_PUBLIC_API_URL,undefined);
const ev=(x,t)=>({pointerId:1,isPrimary:true,button:0,clientX:x,clientY:20,timeStamp:t});
function drag(x,x2) {cover.listeners.pointerdown(ev(x,0));cover.listeners.pointermove(ev(x2,150));cover.listeners.pointerup(ev(x2,200));}
drag(270,70);assert.equal(toggle.attrs['aria-expanded'],'true');drag(50,270);assert.equal(toggle.attrs['aria-expanded'],'false');toggle.listeners.click();assert.equal(toggle.attrs['aria-expanded'],'true');mode.matches=false;mode.listeners.change();assert.equal(desktop.hidden,false);
console.log("OK : route, canonical, sitemap, deux fiches, protections d’indexation hors MAIN et interaction Flow simulée.");
