"use strict";

const { createHash, createHmac, timingSafeEqual } = require("node:crypto");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const PAGE = "/founder-reader/moderation";
const API = "/api/founder-reader/v1/moderation";
const COOKIE = "__Secure-sonara-moderation-reader";
const SESSION_SECONDS = 30 * 24 * 60 * 60;
const KEY = /^[a-f0-9]{64}$/i;
const LIMIT = 100;
const incidentTypes = ["UNAUTHORIZED_MUSIC_REPUBLICATION", "UNAUTHORIZED_REDISTRIBUTION", "FALSE_OWNERSHIP_CLAIM", "CONTENT_ID_CLAIM", "CREATOR_PACK_POLICY_VIOLATION", "OTHER_RIGHTS_VIOLATION"];
const decisionTypes = ["artist_rejection", "pack_rejection", "suspension", "ban", "creator_access_removed", "other"];
const isoDate = value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(value) &&
  Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;

function rows(input, idField, pattern, types, fallback, toDate) {
  return input.slice(0, LIMIT).filter(row => typeof row?.[idField] === "string" && pattern.test(row[idField]))
    .map(row => ({
      id: row[idField],
      type: types.includes(row[fallback.field]) ? row[fallback.field] : fallback.value,
      at: isoDate(toDate(row))
    }));
}

function registerFounderModerationReader({
  app, loadReports, loadAppeals, token = process.env.FOUNDER_MODERATION_READER_TOKEN,
  statsToken = process.env.FOUNDER_READER_TOKEN, adminToken = process.env.FOUNDER_ACCESS_KEY,
  now = Date.now
}) {
  if (typeof token !== "string" || !KEY.test(token) ||
      [statsToken, adminToken].some(key => typeof key === "string" && key.trim().toLowerCase() === token.toLowerCase())) return false;
  const expected = Buffer.from(token, "hex");
  const authorizedKey = req => {
    const match = /^Bearer ([a-f0-9]{64})$/i.exec(req.get("authorization") || "");
    return !!match && timingSafeEqual(expected, Buffer.from(match[1], "hex"));
  };
  const signature = expires => createHmac("sha256", expected)
    .update("sonara-founder-moderation-reader:session:v1:" + expires).digest();
  const seconds = () => Math.floor(now() / 1000);
  const authorizedSession = req => {
    const cookies = (req.get("cookie") || "").split(/;\s*/)
      .filter(value => value.startsWith(COOKIE + "="));
    if (cookies.length !== 1) return false;
    const session = /^([0-9]{10})\.([a-f0-9]{64})$/.exec(cookies[0].slice(COOKIE.length + 1));
    if (!session) return false;
    const expires = Number(session[1]);
    const current = seconds();
    return expires > current && expires <= current + SESSION_SECONDS &&
      timingSafeEqual(signature(session[1]), Buffer.from(session[2], "hex"));
  };
  const script = readFileSync(path.join(__dirname, "founder-moderation-reader-ui.js"), "utf8");
  const hash = createHash("sha256").update(script).digest("base64");
  const html = readFileSync(path.join(__dirname, "founder-moderation-reader.html"), "utf8")
    .replace("<!-- INLINE_SCRIPT -->", () => "<script>" + script + "</script>");
  const secure = res => {
    res.set("Cache-Control", "private, no-store");
    res.set("X-Robots-Tag", "noindex, nofollow");
    res.set("X-Content-Type-Options", "nosniff");
    res.set("Referrer-Policy", "no-referrer");
    res.removeHeader("Access-Control-Allow-Origin");
    res.removeHeader("Access-Control-Allow-Credentials");
  };
  app.get(PAGE, (_req, res) => {
    secure(res);
    res.set("Content-Security-Policy", "default-src 'none'; script-src 'sha256-" + hash +
      "'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    return res.type("html").send(html);
  });
  app.post(API + "/session", (req, res) => {
    secure(res);
    const host = req.get("host");
    if (!host || req.get("origin") !== "https://" + host) return res.sendStatus(403);
    if (!authorizedKey(req)) return res.sendStatus(401);
    const expires = String(seconds() + SESSION_SECONDS);
    res.set("Set-Cookie", COOKIE + "=" + expires + "." + signature(expires).toString("hex") +
      "; Path=" + API + "; Max-Age=" + SESSION_SECONDS + "; Secure; HttpOnly; SameSite=Strict");
    return res.sendStatus(204);
  });
  let pending;
  app.get(API, async (req, res) => {
    secure(res);
    if (!authorizedKey(req) && !authorizedSession(req)) return res.sendStatus(401);
    try {
      if (!pending) pending = Promise.all([Promise.resolve().then(() => loadReports(LIMIT + 1)),
        Promise.resolve().then(() => loadAppeals(LIMIT + 1))]).then(([reports, appeals]) => ({
          schemaVersion: 1,
          truncated: { reports: reports.length > LIMIT, appeals: appeals.length > LIMIT },
          reports: rows(reports, "incidentId", /^rights_incident_\d+_[a-f0-9]{16}$/i, incidentTypes,
            { field: "incidentType", value: "OTHER_RIGHTS_VIOLATION" }, row => row.createdAt),
          appeals: rows(appeals, "appealId", /^appeal_\d+_[a-f0-9]{8}$/i, decisionTypes,
            { field: "decisionType", value: "other" }, row => row.submittedAt || row.createdAt)
        })).finally(() => { pending = null; });
      return res.json(await pending);
    } catch {
      return res.status(503).json({ error: "Dossiers de modération indisponibles." });
    }
  });
  return true;
}

module.exports = { registerFounderModerationReader };
