const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '../../..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');
const URL = 'https://sonarapack.com/marketplace-musicale-independante';
const LANGS = ['fr','en','sq','ar','tr','id','es','de','it','pt','nl','pl','ro','ru','zh','sw'];
const SLUGS = ['how-it-works','for-creators','for-artists','licensing','pre-v1'];
const tags = (source, name) => [...source.matchAll(new RegExp('<'+name+'\\b[^>]*>','gi'))].map(m=>m[0]);
const attr = (tag, name) => tag.match(new RegExp('(?:^|\\s)'+name+'="([^"]*)"','i'))?.[1] || '';
const meta = (s, n) => attr(tags(s,'meta').find(t=>attr(t,'name')===n) || '', 'content');
const canonical = s => attr(tags(s,'link').find(t=>attr(t,'rel')==='canonical') || '', 'href');
const htmlBody = s => s.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'');
test('Accueil : titre exact, nouvelle description, présentation statique après le choix de langue',()=>{
  const s=read('index.html');
  assert.match(s,/<title>Sonara Pack<\/title>/);
  assert.match(meta(s,'description'),/marketplace musicale ouverte.*Pré-V1 gratuite/);
  assert.match(meta(s,'description'),/Création humaine exigée/);
  const b=htmlBody(s);
  assert.match(b,/Choose your language<\/h2>\s*<p[^>]*>\s*Sonara Pack est une marketplace musicale ouverte/);
  assert.match(b,/Création 100 % humaine exigée, sans musique générée par IA/);
  assert.match(b,/Pré-V1 gratuite : les ventes et revenus artistes seront ouverts en V1/);
  assert.match(b,/href="\/marketplace-musicale-independante"/);
  assert.equal(canonical(s),'https://sonarapack.com/');
  assert.match(s,/id="sonaraLanguageChoiceGrid"/);
});
test('Page concept : HTML sans scripts, canonique, indexable, distinction claire du futur',()=>{
  const s=read('marketplace-musicale-independante.html');
  assert.match(s,/<title>Sonara Pack — La nouvelle marketplace musicale ouverte aux artistes et créateurs<\/title>/);
  assert.doesNotMatch(s,/<script\b|on(?:load|click)\s*=/i);
  assert.equal(canonical(s),URL);
  assert.match(meta(s,'robots'),/^index, follow/);
  assert.match(s,/Actuellement en Pré-V1 gratuite/);
  assert.match(s,/ne perçoivent pas encore de revenus/);
  assert.match(s,/80 à 85 %.*sous réserve des conditions commerciales définitives/);
  assert.match(s,/déclaration de composition humaine/);
  assert.match(s,/Une revendication externe peut néanmoins se produire/);
  assert.match(s,/href="\/catalog"/);
});
test('Sitemap : la nouvelle URL est unique, aucun changement de structure du sitemap index',()=>{
  const s=read('sitemap-static.xml'), i=read('sitemap.xml'), r=read('_redirects');
  assert.equal(s.split('<loc>'+URL+'</loc>').length-1,1);
  assert.match(s,/<loc>https:\/\/sonarapack\.com\/marketplace-musicale-independante<\/loc>\s*<lastmod>2027-01-01<\/lastmod>/);
  assert.match(i,/<sitemapindex[\s\S]*sitemap-static\.xml[\s\S]*sitemap-catalog\.xml/);
  assert.match(r,/^\/marketplace-musicale-independante\s+\/marketplace-musicale-independante\.html 200$/m);
  assert.match(r,/^\/marketplace-musicale-independante\.html\s+\/marketplace-musicale-independante 301!$/m);
  assert.doesNotMatch(s,/<loc>[^<]*\/home\.html/);
});
test('80 pages publiques : titre et description localisés, concept visible, liens et canoniques inchangés',()=>{
  for(const lang of LANGS){
    const d=JSON.parse(read('app/lang/'+lang+'.json'));
    for(const slug of SLUGS){
      const f=lang==='fr'?slug+'.html':'seo-languages/'+lang+'/'+slug+'.html';
      const s=read(f),source=read(slug+'.html'),t=source.match(/data-pillar-seo-title="([^"]+)"/)[1],desc=source.match(/data-pillar-seo-description="([^"]+)"/)[1];
      assert.ok(d[t]&&d[desc],f+' translations');
      assert.ok(meta(s,'description').length>50,f);
      assert.match(meta(s,'robots'),/^index, follow/,f);
      assert.equal(canonical(s),'https://sonarapack.com/'+(lang==='fr'?'':lang+'/')+slug,f);
      const b=htmlBody(s);
      assert.match(b,/href="\/marketplace-musicale-independante"/,f);
      assert.match(b,/href="\/index\.html"/,f);
      assert.match(b,/Pre-V1|Pré-V1/,f);
      assert.match(b,/<h1[\s>]/,f);
    }
  }
});
test('Découverte et radar incluent le concept sans changer la protection authentifiée',()=>{
 const fr=read('discover.html'),en=read('discover-en.html');
 assert.match(fr,/marketplace musicale ouverte/i);
 assert.match(en,/open music marketplace/i);
 for(const s of [fr,en]) assert.match(htmlBody(s),/href="\/marketplace-musicale-independante"/);
 assert.match(read('backend/features/growth/organic-visibility.js'),/path: "\/marketplace-musicale-independante"/);
 assert.match(read('netlify/functions/_organic-seo.js'),/href="\/marketplace-musicale-independante"/);
 assert.match(read('home.html'),/data-sonara-auth="required"/);
 assert.match(read('_headers'),/^\/home\.html\s*\r?\n  X-Robots-Tag: noindex, nofollow/m);
});
