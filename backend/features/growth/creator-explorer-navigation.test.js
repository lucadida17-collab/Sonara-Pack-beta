const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const root = path.join(__dirname, "../../..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");
const navScript = read("app/js/components/navigation/creator-explorer.js");
const headerScript = read("app/js/components/header/header.js");

function node(tag, className = "") {
  const n = {
    tag, className, children: [], attrs: {}, hidden: false,
    append(...children) { for (const child of children) { child.parent = this; this.children.push(child); } },
    after(child) { const i = this.parent.children.indexOf(this); this.parent.children.splice(i + 1, 0, child); child.parent = this.parent; },
    setAttribute(key, value) { this.attrs[key] = value; },
    removeAttribute(key) { delete this.attrs[key]; },
    querySelector(selector) { return selector === "button, a" ? this.children[0] : this.children.find(x => x.className.split(" ").includes(selector.slice(1))); },
    querySelectorAll(selector) { return this.children.filter(x => x.className.split(" ").includes(selector.slice(1))); },
    addEventListener() {},
    replaceChildren(...children) { this.children = []; this.append(...children); },
  };
  n.classList = { remove(value) { n.className = n.className.split(" ").filter(x => x !== value).join(" "); } };
  return n;
}
function setup(role, href, malformed = false) {
  const desktop = node("nav"), mobile = node("nav"), page = node("main");
  for (const nav of [desktop, mobile]) nav.append(node("button", "active"), node("button"), node("button"));
  const home = node("section", "home-content");
  page.append(home);
  const location = new URL(href);
  const document = { createElement: node, createElementNS: (_, tag) => node(tag),
    querySelector: selector => ({ ".desktop-side-nav": desktop, ".mobile-bottom-bar": mobile, ".home-content": home }[selector]) };
  let fetched = [];
  let icons = 0;
  const context = {
    document, location, URL, URLSearchParams, localStorage: { getItem: () => malformed ? "{" : JSON.stringify(role ? { role } : null) },
    API_URL: "https://sonara-pack-beta.onrender.com", window: { lucide: { createIcons() { icons++; } }, addEventListener() {} },
    fetch: url => { fetched.push(url); return Promise.resolve({ ok: true, json: async () => ({ packs: [], creatorUsages: { cinematic_emotion: "Cinématique & Émotion" } }) }); }
  };
  vm.runInNewContext(navScript, context);
  return { desktop, mobile, page, home, fetched, icons };
}
test("Explorer est visible sur MAIN, TEST et LOCAL pour les comptes créateurs", () => {
  for (const host of ["https://sonarapack.com", "https://www.sonarapack.com", "https://sonarapack-test.netlify.app", "http://localhost:5500"]) {
    for (const role of ["user", "both"]) {
      const { desktop, mobile, icons } = setup(role, host + "/home.html");
      for (const nav of [desktop, mobile]) {
        assert.equal(nav.children.length, 4);
        assert.equal(nav.children[1].href, "/home.html?vue=explorer");
        assert.match(nav.children[1].className, /creator-explorer-nav/);
      }
      assert.equal(icons, 1);
    }
  }
});
test("Explorer ne modifie pas les menus des comptes artiste seul et des visiteurs sans profil", () => {
  for (const [role, malformed] of [["artist", false], [null, false], ["user", true]]) {
    const { desktop, mobile } = setup(role, "https://sonarapack.com/home.html", malformed);
    assert.equal(desktop.children.length, 3);
    assert.equal(mobile.children.length, 3);
  }
});
test("un lien Explorer sur MAIN ouvre la vue correcte et le catalogue validé", async () => {
  const result = setup("both", "https://sonarapack.com/home.html?vue=explorer");
  assert.equal(result.home.hidden, true);
  assert.match(result.page.children[1].className, /creator-explorer/);
  assert.match(result.mobile.children[1].className, /active/);
  assert.doesNotMatch(result.mobile.children[0].className, /active/);
  assert.equal(result.mobile.children[1].attrs["aria-current"], "page");
  assert.deepEqual(result.fetched, ["https://sonara-pack-beta.onrender.com/api/packs?surface=creator_explorer"]);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(result.page.children[1].children.find(n => n.className === "creator-explorer-filters").children.length, 6);
});
test("le titre Explorer et la version du script sont cohérents sur le site public", () => {
  const fn = headerScript.slice(headerScript.indexOf("function getCurrentPageTitle()"), headerScript.indexOf("  if (pageName === \"dashboard\")"));
  const title = vm.runInNewContext(fn + 'return "Accueil"; } getCurrentPageTitle()', {
    window: { location: new URL("https://sonarapack.com/home.html?vue=explorer") },
    location: new URL("https://sonarapack.com/home.html?vue=explorer"), URLSearchParams
  });
  assert.equal(title, "Explorer · Version bêta");
  for (const page of ["home.html", "app/pages/catalog/artist.html", "app/pages/catalog/library.html", "app/pages/catalog/pack.html", "app/pages/creator/dashboard.html", "app/pages/user/library/index.html"]) {
    assert.match(read(page), /creator-explorer\.js\?v=pack-track-situations-v2/);
  }
});
