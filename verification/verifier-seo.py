"""Contrôle local sans dépendances : python3 verification/verifier-seo.py."""
from collections import Counter
from html.parser import HTMLParser
from pathlib import Path
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
ORIGIN = "https://sonarapack.com"
LANGS = "fr en sq ar tr id es de it pt nl pl ro ru zh sw".split()
SLUGS = ["", "how-it-works", "for-creators", "for-artists", "licensing", "pre-v1"]
NS = {"s": "http://www.sitemaps.org/schemas/sitemap/0.9", "h": "http://www.w3.org/1999/xhtml"}


class Head(HTMLParser):
    def __init__(self, path):
        super().__init__()
        self.lang = ""
        self.links = []
        self.hrefs = []
        self.robots = []
        self.feed(path.read_text(encoding="utf-8"))

    def handle_starttag(self, tag, raw):
        attrs = dict(raw)
        if tag == "html":
            self.lang = attrs.get("lang")
        elif tag == "link":
            self.links.append(attrs)
        elif tag == "a":
            self.hrefs.append(attrs.get("href"))
        elif tag == "meta" and attrs.get("name", "").lower() == "robots":
            self.robots.append(attrs.get("content", "").lower())


def path_for(lang, slug):
    return "/" + ("" if lang == "fr" else f"{lang}/") + slug


def file_for(lang, slug):
    f = (slug or "index") + ".html"
    return ROOT / f if lang == "fr" else ROOT / "seo-languages" / lang / f


sitemap = ET.parse(ROOT / "sitemap-static.xml")
entries = {e.findtext("s:loc", namespaces=NS): e for e in sitemap.findall("s:url", NS)}
assert len(entries) == len(sitemap.findall("s:url", NS)), "URL dupliquée dans le sitemap statique"
def alternates(links):
    return Counter((a["hreflang"], a["href"]) for a in links if a.get("rel") == "alternate" and "hreflang" in a)


for slug in SLUGS:
    expected = Counter((lang, ORIGIN + path_for(lang, slug)) for lang in LANGS)
    expected[("x-default", ORIGIN + path_for("fr", slug))] = 1
    for lang in LANGS:
        path = file_for(lang, slug)
        head = Head(path)
        url = ORIGIN + path_for(lang, slug)
        assert head.lang == lang, (path, head.lang)
        assert [a.get("href") for a in head.links if a.get("rel") == "canonical"] == [url], path
        assert alternates(head.links) == expected, (path, "variantes HTML")
        assert not any("noindex" in rule for rule in head.robots), path
        assert url in entries, (url, "absente du sitemap")
        assert alternates([a.attrib for a in entries[url].findall("h:link", NS)]) == expected, (url, "variantes sitemap")
print("OK : 96 pages (6 groupes de 16 langues), URL canoniques et variantes HTML/sitemap cohérentes.")

discovery = Head(ROOT / "discover-en.html")
routes = {"/en/", *(path_for("en", slug) for slug in SLUGS if slug)}
assert routes <= set(discovery.hrefs), "liens anglais manquants"
assert not ({"/", *("/" + slug for slug in SLUGS if slug)} & set(discovery.hrefs)), "renvoi à une page marketing française"
assert "/catalog" in discovery.hrefs and "/discover" in discovery.hrefs, "catalogue ou changement volontaire de langue perdu"
assert [a.get("href") for a in discovery.links if a.get("rel") == "canonical"] == [ORIGIN + "/discover-en"]
assert all(file_for("en", slug).is_file() for slug in SLUGS)
redirects = (ROOT / "_redirects").read_text(encoding="utf-8")
rewrite_rows = {tuple(line.split()) for line in redirects.splitlines() if not line.startswith("#")}
assert ("/en/", "/seo-languages/en/index.html", "200") in rewrite_rows
for slug in SLUGS[1:]:
    assert (f"/:lang/{slug}", f"/seo-languages/:lang/{slug}.html", "200") in rewrite_rows
print("OK : les liens de la présentation anglaise ciblent les pages EN prévues par les routes ; le catalogue et le choix FR sont conservés.")
