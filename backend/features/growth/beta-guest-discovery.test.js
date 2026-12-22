const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const guest = require("../../../app/js/growth/beta-guest");
const repo = path.join(__dirname, "../../..");
const read = (file) => fs.readFileSync(path.join(repo, file), "utf8");

test("le mode découverte contient les cinq vues et le profil retourne à l'inscription", () => {
  const page = read("app/pages/growth/beta-guest.html");
  for (const id of ["accueil", "explorer", "artistes", "creer", "bibliotheque"]) {
    assert.match(page, new RegExp('href="#' + id + '"'));
    assert.match(page, new RegExp('id="' + id + '" data-beta-view'));
    assert.equal(guest.activeView("#" + id), id);
  }
  assert.equal(guest.activeView("#publier"), "accueil");
  assert.match(page, /class="beta-profile" href="\/app\/pages\/auth\/inscription\.html"/);
  assert.match(page, /Compte bêta/);
});

test("l’atelier ne publie pas et n’affiche ni prix ni paiement en Pré-V1", () => {
  const page = read("app/pages/growth/beta-guest.html");
  const script = read("app/js/growth/beta-guest.js");
  assert.doesNotMatch(page, /<form|type="submit"|auth-guard|config\.js|creator\/packs\/create-pack\.js/);
  assert.doesNotMatch(script, /sessionStorage|localStorage|Authorization|\/api\/downloads|method:\s*"POST"/);
  assert.doesNotMatch(script, /catalog\/index|founder\/beta-demo/);
  assert.match(script, /credentials:"omit"/);
  assert.match(page, /Rien n’est envoyé ni publié/);
  assert.doesNotMatch(page, /\b(vendre|paiement|prix|achat)\b/i);
  assert.equal((page.match(/data-beta-step="/g) || []).length, 4);
});

test("le header commun annonce toutes les limites du bêta", () => {
  const page = read("app/pages/growth/beta-guest.html");
  const heading = page.match(/<header class="beta-header">([\s\S]*?)<\/header>/)?.[1];
  assert.ok(heading);
  for (const text of ["Sans inscription", "Catalogue et Explorer accessibles", "téléchargements", "publications", "données personnelles"]) assert.ok(heading.includes(text));
});

test("l’Accueil garde l’extrait, la Bibliothèque peut lire le fichier intégral de démo", () => {
  const page = read("app/pages/growth/beta-guest.html");
  const source = '/app/media/beta/eternal-preview.mp3';
  assert.match(page, /id="beta-catalogue"/);
  for (const id of ["bibliotheque"]) {
    const view = page.split('id="' + id + '" data-beta-view')[1].split('</section>')[0];
    assert.equal(view.match(/<article\b/g)?.length, 1);
    assert.equal(view.match(/<audio\b/g)?.length, 1);
    assert.doesNotMatch(view, /<audio[^>]+src=/);
    assert.ok(read('app/js/growth/beta-guest.js').includes(source));
    assert.ok(read('app/js/growth/beta-guest.js').includes('/app/media/beta/eternal-cover.png'));
    assert.match(view, /preload="metadata"/);
    assert.doesNotMatch(view, /href="\/catalog|\sdownload(?:=|\s|>)/);
  }
  const stat = fs.statSync(path.join(repo, source.slice(1)));
  assert.ok(stat.size > 10000 && stat.size < 300000);
});

test("la Bibliothèque bêta suspend sa lecture quand la page est masquée ou quittée", () => {
  const script = read("app/js/growth/beta-guest.js");
  assert.match(script, /player\.src = full \? fullUrl : audioUrl/);
  assert.match(script, /visibilitychange.*if \(document\.hidden\) pauseDemoLibrary/);
  assert.match(script, /pagehide.*, pauseDemoLibrary/);
  assert.match(script, /byId\(shown\).*audio.*\.pause\(\)/);
  assert.equal(guest.guestApi({hostname:"sonara-pack-beta.onrender.com"}).origin, "https://sonara-pack-beta.onrender.com");
});

test("la notice de bienvenue s’ouvre automatiquement dans la démo et se ferme par la croix", () => {
  const page = read("app/pages/growth/beta-guest.html");
  const script = read("app/js/growth/beta-guest.js");
  assert.match(page, /css\/home\/pre-v1-notice.css/);
  const notice = page.match(/<dialog id="beta-welcome-notice"([\s\S]*?)<\/dialog>/)?.[1];
  assert.ok(notice);
  assert.match(notice, /Bienvenue dans Sonara Pack/);
  assert.match(notice, /catalogue réel/);
  assert.match(notice, /système de licences/);
  assert.match(notice, /aria-label="Fermer la notice"/);
  assert.match(script, /welcome\.showModal\(\)/);
  assert.match(script, /addEventListener\("click", \(\) => welcome\.close\(\)\)/);
});

test("le catalogue bêta reste public, filtré et limité aux extraits", () => {
  const b=require("../../../app/js/growth/beta-catalogue");
  const origin="http://localhost:3001",pack={id:"p1"},track={id:"t1"};
  assert.equal(b.safePreview(origin,pack,{...track,previewAudioUrl:origin+"/api/media/preview/p1/t1"}),origin+"/api/media/preview/p1/t1");
  for (const url of [origin+"/api/media/full/p1/t1",origin+"/downloads/a.zip","https://example.com/api/media/preview/p1/t1",origin+"/api/media/preview/p2/t1",origin+"/api/media/preview/p1/t1?full=true"]) assert.equal(b.safePreview(origin,pack,{...track,previewAudioUrl:url}),"");
  assert.equal(b.formats.length,6);
  assert.ok(b.formats.find(x=>x[0]==="youtube")[2].includes("cinematic_emotion"));
  const code=read("app/js/growth/beta-catalogue.js");
  assert.match(code,/credentials:"omit"/);
  assert.doesNotMatch(code,/localStorage|sessionStorage|Authorization|method:\s*"POST"/);
});
