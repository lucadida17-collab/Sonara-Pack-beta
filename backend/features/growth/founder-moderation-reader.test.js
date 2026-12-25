"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { registerFounderModerationReader } = require("./founder-moderation-reader");
const secret = "a".repeat(64), stats = "b".repeat(64), admin = "c".repeat(64);
const api = "/api/founder-reader/v1/moderation";
function fixture(options = {}) {
  const handlers = new Map(), calls = [];
  const at = "2026-12-17T19:00:00.000Z";
  const result = registerFounderModerationReader({
    app: {
      get: (name, handler) => handlers.set("GET " + name, handler),
      post: (name, handler) => handlers.set("POST " + name, handler)
    },
    token: secret, statsToken: stats, adminToken: admin,
    loadReports: async limit => {
      calls.push(limit);
      return [{ incidentId: "rights_incident_123_0123456789abcdef", createdAt: at,
        incidentType: "FALSE_OWNERSHIP_CLAIM", email: "private", evidence: ["private"], externalUrl: "private" }];
    },
    loadAppeals: async limit => {
      calls.push(limit);
      return [{ appealId: "appeal_123_01234567", submittedAt: at, decisionType: "ban",
        message: "private", accountId: "private" }];
    },
    ...options
  });
  async function request(method, name, headersIn = {}) {
    const headers = {};
    const res = {
      code: 200, set: (k, v) => { headers[k] = v; },
      removeHeader: k => { delete headers[k]; },
      status(n) { this.code = n; return this; },
      sendStatus(n) { this.code = n; },
      json(body) { this.body = body; },
      type() { return this; }, send(body) { this.body = body; }
    };
    await handlers.get(method + " " + name)({ get: header => headersIn[header] }, res);
    return { code: res.code, headers, body: res.body };
  }
  function get(name, key, cookie) {
    return request("GET", name, { authorization: key && "Bearer " + key, cookie });
  }
  function session(key, origin = "https://sonara.test") {
    return request("POST", api + "/session", {
      host: "sonara.test", origin, authorization: key && "Bearer " + key
    });
  }
  return { result, handlers, get, session, calls, at };
}
test("aucune route sans clé dédiée distincte", () => {
  for (const token of ["", "court", stats, admin.toUpperCase()]) {
    const f = fixture({ token });
    assert.equal(f.result, false);
    assert.equal(f.handlers.size, 0);
  }
});
test("la clé stats, la clé admin et les requêtes sans clé ne lisent pas les dossiers", async () => {
  const f = fixture();
  for (const key of [null, stats, admin]) assert.equal((await f.get(api, key)).code, 401);
  assert.deepEqual(f.calls, []);
});
test("la file ne contient que les champs autorisés, sans cache public", async () => {
  const f = fixture();
  const response = await f.get(api, secret);
  assert.equal(response.code, 200);
  assert.equal(response.headers["Cache-Control"], "private, no-store");
  assert.deepEqual(f.calls, [101, 101]);
  assert.deepEqual(response.body, {
    schemaVersion: 1, truncated: { reports: false, appeals: false },
    reports: [{ id: "rights_incident_123_0123456789abcdef", type: "FALSE_OWNERSHIP_CLAIM", at: f.at }],
    appeals: [{ id: "appeal_123_01234567", type: "ban", at: f.at }]
  });
});
test("une source indisponible ne ressemble pas à une file vide", async () => {
  const f = fixture({ loadReports: async () => { throw new Error("private"); } });
  const result = await f.get(api, secret);
  assert.equal(result.code, 503);
  assert.ok(!JSON.stringify(result.body).includes("private"));
});
test("la page ne contient ni clé ni dossier et son script a une politique dédiée", async () => {
  const f = fixture();
  const response = await f.get("/founder-reader/moderation");
  assert.match(response.body, /Signalements de droits/);
  assert.ok(!response.body.includes(secret));
  assert.match(response.headers["Content-Security-Policy"], /script-src 'sha256-/);
  assert.equal(response.headers["X-Robots-Tag"], "noindex, nofollow");
});

test("la session ne peut être ouverte qu’avec la clé de modération et depuis le site", async () => {
  const f = fixture();
  for (const key of [null, admin, stats]) assert.equal((await f.session(key)).code, 401);
  assert.equal((await f.session(secret, "https://autre.test")).code, 403);
  assert.equal((await f.session(secret, "")).code, 403);
  assert.deepEqual(f.calls, []);
});
test("la session ne garde pas la clé, expire et est révoquée par rotation", async () => {
  let time = Date.UTC(2026, 11, 18);
  const f = fixture({ now: () => time });
  const result = await f.session(secret);
  assert.equal(result.code, 204);
  assert.equal(result.headers["Cache-Control"], "private, no-store");
  const full = result.headers["Set-Cookie"];
  assert.ok(full.endsWith("; Path=" + api + "; Max-Age=2592000; Secure; HttpOnly; SameSite=Strict"));
  assert.ok(!full.includes(secret) && !full.includes("Domain="));
  const cookie = full.split(";")[0];
  assert.equal((await f.get(api, null, cookie)).code, 200);
  assert.equal((await f.get(api, null, cookie.slice(0, -1) + (cookie.endsWith("0") ? "1" : "0"))).code, 401);
  assert.equal((await f.get(api, null, cookie + "; " + cookie)).code, 401);
  const rotated = fixture({ token: "d".repeat(64), now: () => time });
  assert.equal((await rotated.get(api, null, cookie)).code, 401);
  time += 30 * 24 * 60 * 60 * 1000;
  assert.equal((await f.get(api, null, cookie)).code, 401);
});


test("le signalement Content ID arrive dans la vue de lecture seule sans justificatifs privés",async()=>{
 const id="rights_incident_123_0123456789abcdef";
 const f=fixture({loadReports:async()=>[{incidentId:id,incidentType:"CONTENT_ID_CLAIM",createdAt:"2026-12-17T19:00:00.000Z",evidence:["private"]}]});
 const r=await f.get(api,secret);
 assert.equal(r.code,200);
 assert.equal(r.body.reports[0].type,"CONTENT_ID_CLAIM");
 assert.ok(!JSON.stringify(r.body).includes("private"));
});
