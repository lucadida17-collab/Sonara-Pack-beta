"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { createHash, randomUUID } = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { LocalV1EvidenceStore } = require("./local-v1-evidence-store");
const { declareChannel, listForCertificates } = require("./local-v1-channel-link");
const { mountChannelVerification } = require("./local-v1-channel-verification");

const reference = randomUUID();
const origin = "http://localhost:5500";
const platformUrls = {
  youtube: "https://www.youtube.com/@sonara",
  tiktok: "https://www.tiktok.com/@sonara",
  instagram: "https://www.instagram.com/sonara",
  twitch: "https://www.twitch.tv/sonara"
};
const youtubeId = "UCabcdefghijklmnopqrstuv";
const verifier = "a".repeat(64);
const challenge = createHash("sha256").update(verifier).digest("hex");

async function setup(t, platform, { configured = true, match = true, expiresAt = null } = {}) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "sonara-channel-proof-"));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const store = new LocalV1EvidenceStore({ dataDir: temp });
  await store.init();
  let time = Date.now();
  await store.insert({ id: "fake-cert", accountId: "owner", recordType: "LICENSE_VERIFY_CERTIFICATE", reference, expiresAt });
  const url = platformUrls[platform];
  declareChannel(store, "owner", reference, platform, url, time);
  const routes = new Map();
  const app = {
    post: (name, fn) => routes.set("POST " + name, fn),
    get: (name, fn) => routes.set("GET " + name, fn)
  };
  const env = {};
  if (configured) {
    const prefix = "SONARA_CHANNEL_" + platform.toUpperCase();
    env[prefix + "_CLIENT_ID"] = "mock-app";
    env[prefix + "_CLIENT_SECRET"] = "mock-secret";
    env[prefix + "_REDIRECT_URI"] = "http://localhost:3001/api/channel-verification/callback/" + platform;
  }
  const login = match ? "sonara" : "another-account";
  const calls = [];
  mountChannelVerification(app, store, {
    env, origins: [origin], now: () => time, fetcher: async (target, options) => {
      calls.push(target);
      assert.equal(options.redirect, "error");
      let data;
      if (options.method === "POST") {
        assert.equal(options.body.get("code"), "only-at-provider");
        assert.equal(options.body.get("client_secret"), "mock-secret");
        data = { access_token: "mock-access-token", open_id: "oauth-tiktok-id" };
      } else if (target.includes("forHandle")) data = { items: [{ id: youtubeId }] };
      else if (target.includes("mine=true")) data = { items: [{ id: match ? youtubeId : "UCZYXWVUTSRQPONMLKJIHGFE" }] };
      else if (target.includes("/validate")) data = { login, user_id: "823990", client_id: "mock-app" };
      else if (target.includes("open.tiktokapis.com")) data = { error: { code: "ok" }, data: { user: { username: login, open_id: "oauth-tiktok-id" } } };
      else if (target.includes("graph.instagram.com")) data = { user_id: "178414700000000000", username: login };
      else throw Error("Unexpected request");
      return { ok: true, json: async () => data };
    }
  });

  async function invoke(key, req) {
    const result = { status: 200 };
    const res = {
      set() {}, type() { return this; },
      status(code) { result.status = code; return this; },
      json(body) { result.body = body; },
      send(body) { result.body = body; },
      cookie(name, value, options) { result.cookie = name + "=" + value; result.cookieOptions = options; },
      clearCookie() {},
      redirect(code, dest) { result.status = code; result.location = dest; }
    };
    await routes.get(key)(req, res);
    return result;
  }
  return {
    store, url, calls, advance: ms => { time += ms; },
    start: (accountId = "owner") => invoke("POST /api/account/channel-verification/start", {
      sonaraIdentity: accountId && { accountId }, headers: { origin }, body: { reference, platform, url, challenge }
    }),
    callback: (state, cookie, extra = {}) => invoke("GET /api/channel-verification/callback/:platform", {
      params: { platform }, headers: { cookie }, query: { state, code: "only-at-provider", ...extra }
    }),
    finish: (state, options = {}) => invoke("POST /api/account/channel-verification/finish", {
      sonaraIdentity: { accountId: options.accountId || "owner" }, headers: { origin: options.origin || origin },
      body: { state, verifier: options.verifier || verifier, status: "verified", providerId: "forged" }
    })
  };
}

for (const platform of Object.keys(platformUrls)) {
  test(platform + " marks only the officially authenticated matching profile as verified", async t => {
    const f = await setup(t, platform);
    const start = await f.start();
    assert.equal(start.status, 200);
    assert.equal(start.cookieOptions.httpOnly, true);
    assert.equal(new URL(start.body.authorizationUrl).searchParams.get("state"), start.body.state);
    assert.equal((await f.callback(start.body.state, "")).status, 400);
    const callback = await f.callback(start.body.state, start.cookie);
    assert.equal(callback.status, 303);
    assert.equal(new URL(callback.location).origin, origin);
    assert.ok(!callback.location.includes("only-at-provider"));
    assert.equal((await f.finish(start.body.state, { accountId: "other" })).status, 400);
    assert.equal((await f.finish(start.body.state, { verifier: "b".repeat(64) })).status, 400);
    assert.equal((await f.finish(start.body.state, { origin: "https://elsewhere.example" })).status, 400);
    assert.equal(f.calls.length, 0);
    assert.equal((await f.finish(start.body.state)).body.verified, true);
    assert.equal((await f.finish(start.body.state)).status, 400);
    const channel = listForCertificates(f.store, "owner", [reference]).get(reference)[0];
    assert.equal(channel.status, "verified");
    assert.ok(channel.verifiedAt);
    assert.ok(!Object.hasOwn(channel, "providerId"));
    assert.equal(listForCertificates(f.store, "other", [reference]).size, 0);
    const proof = f.store.readLocal().find(row => row.recordType === "LICENSE_CHANNEL_PROOF");
    assert.ok(proof.providerId && proof.providerId !== "forged");
    assert.ok(!JSON.stringify(proof).includes("mock-access-token"));
    assert.equal(declareChannel(f.store, "owner", reference, platform, f.url).channels[0].status, "verified");
  });
}

test("mismatch, cancellation, expired state, and unconfigured OAuth never verify a chain", async t => {
  const f = await setup(t, "twitch", { match: false });
  const s = await f.start();
  assert.equal((await f.callback(s.body.state, s.cookie)).status, 303);
  assert.equal((await f.finish(s.body.state)).status, 409);
  assert.equal(listForCertificates(f.store, "owner", [reference]).get(reference)[0].status, "declared");
  const cancelled = await f.start();
  assert.equal((await f.callback(cancelled.body.state, cancelled.cookie, { error: "access_denied" })).status, 303);
  assert.equal((await f.finish(cancelled.body.state)).status, 409);
  const stale = await f.start();
  f.advance(10 * 60000);
  assert.equal((await f.callback(stale.body.state, stale.cookie)).status, 400);
  const absent = await setup(t, "instagram", { configured: false });
  assert.equal((await absent.start("")).status, 401);
  assert.equal((await absent.start("other")).status, 404);
  assert.equal((await absent.start()).status, 503);
  assert.equal(absent.calls.length, 0);
});
