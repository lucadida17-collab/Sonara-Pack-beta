"use strict";

const { timingSafeEqual, createHash, createHmac, randomBytes } = require("node:crypto");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const API = "/api/founder-reader/v1/overview";
const SESSION = "/api/founder-reader/v1/session";
const COOKIE = "__Secure-founder-reader-v1";
const SESSION_SECONDS = 365 * 24 * 60 * 60;
const PAGE = "/founder-reader";
const HEX = /^[0-9a-f]{64}$/i;
const isoDay = x => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x);
const isoTime = x => typeof x === "string" && x.length <= 35 && /^\d{4}-\d\d-\d\dT/.test(x) && Number.isFinite(Date.parse(x)) ? new Date(x).toISOString() : null;
const int = x => Number.isSafeInteger(x) && x >= 0 ? x : null;
const num = x => Number.isFinite(x) && x >= 0 ? x : null;
const daily = ["newUsers", "newArtists", "returningUsers", "returningArtists"];
const seoFields = ["total", "indexed", "waitingCrawl", "crawledNotIndexed", "technicalErrors", "pendingChecks", "imagesSeoReady", "localSeoReady"];
const pickInts = (obj, keys) => Object.fromEntries(keys.map(k => [k, int(obj?.[k])]));

function statsView(report) {
  if (report?.environment !== "main" || !Array.isArray(report.points) ||
      report.points.length !== 14 || new Set(report.points.map(p => p?.date)).size !== 14 ||
      report.points.some(p => !isoDay(p?.date) || daily.some(k => int(p[k]) === null))) {
    throw new Error("Stats source mismatch");
  }
  return {
    generatedAt: isoTime(report.generatedAt),
    timeZone: report.timeZone === "Europe/Paris" ? "Europe/Paris" : null,
    trackedAccounts: int(report.trackedAccounts),
    downloads: pickInts(report.downloads, ["packs", "tracks", "uniqueAccounts"]),
    days: report.points.map(p => ({ date:p.date, ...pickInts(p, daily) })).sort((a,b) => a.date.localeCompare(b.date))
  };
}

function seoView(report) {
  if (report?.environment !== "main" || !report.summary || !report.summary.total) return { available: false };
  const p = report.performance;
  return { available: true, pages: pickInts(report.summary, seoFields),
    lastInspectionAt: isoTime(report.lastInspectionAt),
    searchConsole: p && isoTime(p.fetchedAt) ? {
      fetchedAt: isoTime(p.fetchedAt), startDate: isoDay(p.startDate) ? p.startDate : null,
      endDate: isoDay(p.endDate) ? p.endDate : null, clicks: int(p.clicks),
      impressions: int(p.impressions), ctr: num(p.ctr), position: num(p.position)
    } : null };
}

function registerFounderReader({ app, environment, loadStats, loadSeo, token = process.env.FOUNDER_READER_TOKEN }) {
  if (environment !== "main" || typeof token !== "string" || !HEX.test(token)) return false;
  const expected = Buffer.from(token, "hex");
  const script = readFileSync(path.join(__dirname, "founder-reader-ui.js"), "utf8");
  const hash = createHash("sha256").update(script).digest("base64");
  const html = readFileSync(path.join(__dirname, "founder-reader.html"), "utf8")
    .replace("<!-- INLINE_SCRIPT -->", () => "<script>" + script + "</script>");
  const headers = res => {
    res.set("Cache-Control", "private, no-store");
    res.set("X-Robots-Tag", "noindex, nofollow");
    res.set("X-Content-Type-Options", "nosniff");
    res.set("Referrer-Policy", "no-referrer");
    res.removeHeader("Access-Control-Allow-Origin");
    res.removeHeader("Access-Control-Allow-Credentials");
  };
  const bearerOK = req => {
    const m = /^Bearer ([0-9a-f]{64})$/i.exec(req.get("authorization") || "");
    return !!m && timingSafeEqual(expected, Buffer.from(m[1], "hex"));
  };
  const sign = payload => createHmac("sha256", expected)
    .update("sonara-founder-reader:browser:v1:" + payload).digest();
  const sessionOK = req => {
    const cookie = (req.get("cookie") || "").split(";").map(s => s.trim())
      .find(s => s.startsWith(COOKIE + "="))?.slice(COOKIE.length + 1) || "";
    const m = /^(\d{10})\.([0-9a-f]{32})\.([0-9a-f]{64})$/.exec(cookie);
    if (!m) return false;
    const now = Math.floor(Date.now() / 1000), expires = Number(m[1]);
    return expires > now && expires - now <= SESSION_SECONDS &&
      timingSafeEqual(sign(m[1] + "." + m[2]), Buffer.from(m[3], "hex"));
  };
  let cache, pending;
  async function collect() {
    const [stats, seo] = await Promise.allSettled([loadStats(),loadSeo()]);
    if (stats.status !== "fulfilled") throw new Error("Stats unavailable");
    return { schemaVersion: 1, environment: "main", stats: statsView(stats.value),
      seo: seo.status === "fulfilled" ? seoView(seo.value) : { available:false } };
  }
  app.get(PAGE, (req,res) => {
    headers(res);
    res.set("Content-Security-Policy", "default-src 'none'; script-src 'sha256-" + hash +
      "'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    return res.type("html").send(html);
  });
  app.post(SESSION, (req,res) => {
    headers(res);
    const site = req.get("sec-fetch-site");
    if (site && site !== "same-origin") return res.sendStatus(403);
    if (!bearerOK(req)) return res.sendStatus(401);
    const expires = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
    const payload = expires + "." + randomBytes(16).toString("hex");
    res.set("Set-Cookie", COOKIE + "=" + payload + "." + sign(payload).toString("hex") +
      "; Path=/api/founder-reader/v1/; Max-Age=" + SESSION_SECONDS + "; Secure; HttpOnly; SameSite=Strict");
    return res.sendStatus(204);
  });
  app.get(API, async (req,res) => {
    headers(res);
    if (!bearerOK(req) && !sessionOK(req)) return res.sendStatus(401);
    try {
      if (cache && Date.now() - cache.at < 60_000) return res.json(cache.value);
      if (!pending) pending = collect().then(value => {
        cache = { at: Date.now(), value };
        return value;
      }).finally(() => { pending = null; });
      return res.json(await pending);
    } catch { return res.status(503).json({ error: "Statistiques indisponibles." }); }
  });
  return true;
}

module.exports = { registerFounderReader };
