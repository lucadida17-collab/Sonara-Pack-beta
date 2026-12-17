"use strict";

const { createHash, randomBytes, timingSafeEqual } = require("node:crypto");
const { findDeclaration, confirmChannel, normalizeChannel } = require("./local-v1-channel-link");

const CALLBACK = "/api/channel-verification/callback/";
const HEX = /^[0-9a-f]{64}$/;
const stringifyHash = input => createHash("sha256").update(input).digest("hex");
const proofError = (status, message) => Object.assign(new Error(message), { status });
const retryText = "La vérification n’a pas abouti. Réessaie depuis la bibliothèque.";

const providers = {
  youtube: {
    authorize: "https://accounts.google.com/o/oauth2/v2/auth",
    token: "https://oauth2.googleapis.com/token",
    scope: "https://www.googleapis.com/auth/youtube.readonly",
    extra: { access_type: "online", prompt: "select_account" }
  },
  tiktok: {
    authorize: "https://www.tiktok.com/v2/auth/authorize/",
    token: "https://open.tiktokapis.com/v2/oauth/token/",
    scope: "user.info.basic,user.info.profile",
    idField: "client_key"
  },
  instagram: {
    authorize: "https://www.instagram.com/oauth/authorize",
    token: "https://api.instagram.com/oauth/access_token",
    scope: "instagram_business_basic",
    extra: { enable_fb_login: "0", force_authentication: "1" }
  },
  twitch: {
    authorize: "https://id.twitch.tv/oauth2/authorize",
    token: "https://id.twitch.tv/oauth2/token",
    scope: "",
    extra: { force_verify: "true" }
  }
};

function providerConfig(platform, env) {
  if (!Object.hasOwn(providers, platform)) return null;
  const prefix = "SONARA_CHANNEL_" + platform.toUpperCase();
  const clientId = env[prefix + "_CLIENT_ID"]?.trim();
  const secret = env[prefix + "_CLIENT_SECRET"]?.trim();
  if (!clientId || !secret) return null;
  try {
    const uri = new URL(env[prefix + "_REDIRECT_URI"]);
    if (uri.pathname !== CALLBACK + platform || uri.username || uri.password || uri.search || uri.hash ||
        !(uri.protocol === "https:" || (uri.protocol === "http:" && ["localhost", "127.0.0.1"].includes(uri.hostname)))) return null;
    return { ...providers[platform], clientId, secret, redirect: uri.href };
  } catch { return null; }
}

function authorizationUrl(config, state) {
  const url = new URL(config.authorize);
  url.search = new URLSearchParams({
    [config.idField || "client_id"]: config.clientId,
    redirect_uri: config.redirect, response_type: "code", scope: config.scope, state,
    ...config.extra
  });
  return url.href;
}

async function providerProof(platform, config, code, declaredUrl, fetcher) {
  async function json(url, options) {
    const response = await fetcher(url, { ...options, redirect: "error", signal: AbortSignal.timeout(6000) });
    if (!response.ok) throw Error("Provider request rejected");
    return response.json();
  }
  const access = await json(config.token, {
    method: "POST",
    body: new URLSearchParams({
      [config.idField || "client_id"]: config.clientId, client_secret: config.secret,
      redirect_uri: config.redirect, grant_type: "authorization_code", code
    })
  });
  const token = access?.access_token ?? access?.data?.[0]?.access_token;
  if (typeof token !== "string" || !token || /[\r\n]/.test(token)) throw Error("Missing provider token");
  const bearer = { headers: { Authorization: "Bearer " + token } };
  const path = new URL(declaredUrl).pathname;
  const checkProfile = url => {
    try { return normalizeChannel(platform, url).url === declaredUrl; } catch { return false; }
  };
  if (platform === "youtube") {
    const list = "https://www.googleapis.com/youtube/v3/channels?part=id";
    if (!path.startsWith("/channel/")) {
      const byHandle = await json(list + "&forHandle=" + encodeURIComponent(decodeURIComponent(path.slice(1))), bearer);
      if (byHandle.items?.length !== 1) return null;
      const expected = byHandle.items[0]?.id;
      if (!/^UC[A-Za-z0-9_-]{22}$/.test(expected || "")) return null;
      const mine = await json(list + "&mine=true", bearer);
      return mine.items?.some(row => row?.id === expected) ? expected : null;
    }
    const expected = path.slice("/channel/".length);
    const mine = await json(list + "&mine=true", bearer);
    return mine.items?.some(row => row?.id === expected) ? expected : null;
  }
  if (platform === "twitch") {
    const identity = await json("https://id.twitch.tv/oauth2/validate", {
      headers: { Authorization: "OAuth " + token }
    });
    return identity.client_id === config.clientId && /^\d+$/.test(identity.user_id || "") &&
      checkProfile("https://www.twitch.tv/" + identity.login) ? identity.user_id : null;
  }
  if (platform === "tiktok") {
    const identity = await json("https://open.tiktokapis.com/v2/user/info/?fields=open_id,username", bearer);
    const user = identity.data?.user;
    return identity.error?.code === "ok" && typeof user?.open_id === "string" &&
      user.open_id && user.open_id === access.open_id && typeof user.username === "string" &&
      checkProfile("https://www.tiktok.com/@" + user.username) ? user.open_id : null;
  }
  if (platform === "instagram") {
    const identity = await json("https://graph.instagram.com/me?fields=user_id,username", bearer);
    // Meta can serialize a numeric ID outside JavaScript’s safe integer range; never round it.
    const rawId = identity.user_id;
    const id = typeof rawId === "string" ? rawId : Number.isSafeInteger(rawId) ? String(rawId) : "";
    return /^\d+$/.test(id) && typeof identity.username === "string" &&
      checkProfile("https://www.instagram.com/" + identity.username) ? id : null;
  }
  return null;
}

function mountChannelVerification(app, store, {
  origins = [], env = process.env, fetcher = globalThis.fetch, now = Date.now
} = {}) {
  const pending = new Map();
  function prune() {
    for (const [state, flow] of pending) if (flow.expiry <= now()) pending.delete(state);
  }
  function headers(res) {
    res.set("Cache-Control", "private, no-store");
    res.set("Referrer-Policy", "no-referrer");
  }
  function route(path, fn) {
    app.post("/api/account/channel-verification/" + path, async (req, res) => {
      headers(res);
      if (!store) return res.status(404).json({ success: false });
      const accountId = req.sonaraIdentity?.accountId;
      if (!accountId) return res.status(401).json({ success: false, message: "Connecte-toi pour vérifier la chaîne." });
      try { return res.json({ success: true, ...await fn(req, accountId, res) }); }
      catch (error) {
        return res.status(error.status || 503).json({ success: false, message: error.status ? error.message : retryText });
      }
    });
  }
  route("start", (req, accountId, res) => {
    prune();
    const origin = req.headers.origin;
    if (!origins.includes(origin)) throw proofError(403, retryText);
    const { reference, platform, url, challenge } = req.body || {};
    if (typeof challenge !== "string" || !HEX.test(challenge)) throw proofError(422, retryText);
    const link = findDeclaration(store, accountId, reference, platform, url, now());
    const config = providerConfig(platform, env);
    if (!config) throw proofError(503, platform === "instagram"
      ? "La vérification Instagram n’est pas encore disponible. Elle nécessite un compte professionnel."
      : "La vérification de cette plateforme n’est pas encore disponible.");
    if (pending.size >= 1000 || [...pending.values()].filter(flow => flow.accountId === accountId).length >= 5)
      throw proofError(429, "Trop de tentatives en cours. Réessaie dans quelques minutes.");
    const state = randomBytes(32).toString("hex");
    const browserNonce = randomBytes(32).toString("hex");
    const cookieOptions = { httpOnly: true, sameSite: "lax", secure: config.redirect.startsWith("https:"), path: CALLBACK + platform };
    res.cookie("sonara_channel_" + state, browserNonce, { ...cookieOptions, maxAge: 10 * 60_000 });
    pending.set(state, { accountId, reference, platform, url: link.url, linkId: link.id, challenge, origin, config, cookieOptions, browserHash: stringifyHash(browserNonce), expiry: now() + 10 * 60_000 });
    return { state, authorizationUrl: authorizationUrl(config, state) };
  });
  app.get(CALLBACK + ":platform", (req, res) => {
    headers(res);
    prune();
    const { state, code, error } = req.query || {};
    const flow = typeof state === "string" && HEX.test(state) && pending.get(state);
    if (!flow || flow.platform !== req.params.platform || flow.callback)
      return res.status(400).type("text/plain").send(retryText);
    const cookieName = "sonara_channel_" + state;
    const browserNonce = (req.headers.cookie || "").split(/;\s*/).find(cookie => cookie.startsWith(cookieName + "="))?.slice(cookieName.length + 1);
    if (!browserNonce || !HEX.test(browserNonce) ||
        !timingSafeEqual(Buffer.from(flow.browserHash, "hex"), Buffer.from(stringifyHash(browserNonce), "hex")))
      return res.status(400).type("text/plain").send(retryText);
    res.clearCookie(cookieName, flow.cookieOptions);
    flow.callback = { code: !error && typeof code === "string" && code.length > 0 && code.length <= 2048 ? code : null };
    const target = new URL("/app/pages/catalog/library.html", flow.origin);
    target.searchParams.set("channelVerification", state);
    return res.redirect(303, target.href);
  });
  route("finish", async (req, accountId) => {
    prune();
    const { state, verifier } = req.body || {};
    const flow = typeof state === "string" && HEX.test(state) && pending.get(state);
    if (!flow || flow.accountId !== accountId || flow.origin !== req.headers.origin || !flow.callback ||
        typeof verifier !== "string" || !HEX.test(verifier) ||
        !timingSafeEqual(Buffer.from(flow.challenge, "hex"), Buffer.from(stringifyHash(verifier), "hex")))
      throw proofError(400, retryText);
    pending.delete(state);
    if (!flow.callback.code) throw proofError(409, "Vérification annulée. La chaîne reste déclarée.");
    const id = await providerProof(flow.platform, flow.config, flow.callback.code, flow.url, fetcher);
    if (!id) throw proofError(409, "Le compte connecté ne correspond pas à la chaîne déclarée. Elle n’a pas été vérifiée.");
    confirmChannel(store, accountId, flow.reference, flow.platform, flow.url, id, now(), flow.linkId);
    return { verified: true };
  });
}

module.exports = { mountChannelVerification, providerConfig };
