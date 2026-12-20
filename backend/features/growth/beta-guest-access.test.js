const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const { renderFacetPage, renderPackPage } = require("../../../netlify/functions/_organic-seo");
const repo = path.join(__dirname, "../../..");
const read = (file) => fs.readFileSync(path.join(repo, file), "utf8");

test("le bouton bêta affiche les limites avant d'ouvrir l'accueil de découverte", () => {
  const script = read("app/js/auth/inscription.js");
  const render = script.slice(script.indexOf("function renderChoicePage()"), script.indexOf("if (window.lucide) {", script.indexOf("function renderChoicePage()")));
  const chaosPage = {};
  vm.runInNewContext(`${render}} renderChoicePage();`, { chaosPage });
  const guest = chaosPage.innerHTML.match(/<dialog id="beta-entrance-notice"([\s\S]*?)<\/dialog>/)?.[1];
  assert.ok(guest);
  assert.match(chaosPage.innerHTML, /aria-haspopup="dialog" aria-controls="beta-entrance-notice">Compte bêta/);
  assert.match(guest, /Notice d’avertissement/);
  assert.match(guest, /aria-label="Fermer la notice"/);
  assert.match(guest, /ni télécharger ni publier de pack/);
  assert.match(guest, /fraude ou de signalement/);
  assert.match(guest, /système de licences/);
  assert.match(guest, /s’inspire de l’ancien Sonara Pack/);
  assert.match(guest, /href="\/app\/pages\/growth\/beta-guest\.html#accueil">Explorer Sonara Pack/);
  assert.match(guest, /Le mode bêta sera retiré au lancement de la V1 officielle/);
  assert.doesNotMatch(guest, /<form|data-role|api\/downloads/);
  assert.match(script, /openBetaEntrance\.addEventListener\("click", \(\) => betaEntrance\.showModal\(\)\)/);
  assert.match(read("app/css/auth/inscription.css"), /#beta-entrance-notice\[open\].*visibility:hidden/);
  assert.match(read("_redirects"), /^\/catalog\s+\/\.netlify\/functions\/catalog-index\s+200$/m);
});

test("le catalogue relie les pages publiques et n'offre pas de téléchargement anonyme", () => {
  const event = { headers: { host: "sonarapack.com" } };
  const origin = "https://sonarapack.com";
  const api = "https://sonara-pack-beta.onrender.com";
  const pack = {
    id: "p1",
    title: "Exemple",
    artist: "Artiste",
    canonicalUrl: `${origin}/catalog/packs/p1`,
    trackCount: 1,
    tracks: [{ id: "t1", title: "Son", previewAudioUrl: `${api}/api/media/preview/p1/t1` }]
  };
  const catalog = renderFacetPage(event, api, { label: "Catalogue", canonicalUrl: `${origin}/catalog` }, [pack]);
  const detail = renderPackPage(event, api, pack);
  assert.match(catalog, /href="https:\/\/sonarapack\.com\/catalog\/packs\/p1"/);
  assert.match(detail, /href="\/catalog">Retour au catalogue/);
  assert.match(detail, /\/api\/media\/preview\/p1\/t1/);
  assert.match(detail, /returnTo=%2Fapp%2Fpages%2Fcatalog%2Fpack.html%3Fid%3Dp1/);
  assert.match(detail, /Se connecter ou créer un compte pour télécharger/);
  assert.doesNotMatch(detail, /\/api\/downloads\//);
});
