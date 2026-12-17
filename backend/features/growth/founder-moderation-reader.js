"use strict";

const { createHash, timingSafeEqual } = require("node:crypto");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const PAGE = "/founder-reader/moderation";
const API = "/api/founder-reader/v1/moderation";
const KEY = /^[a-f0-9]{64}$/i;
const LIMIT = 100;
const incidentTypes = ["UNAUTHORIZED_MUSIC_REPUBLICATION", "UNAUTHORIZED_REDISTRIBUTION", "FALSE_OWNERSHIP_CLAIM", "OTHER_RIGHTS_VIOLATION"];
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
  statsToken = process.env.FOUNDER_READER_TOKEN, adminToken = process.env.FOUNDER_ACCESS_KEY
}) {
  if (typeof token !== "string" || !KEY.test(token) ||
      [statsToken, adminToken].some(key => typeof key === "string" && key.trim().toLowerCase() === token.toLowerCase())) return false;
  const expected = Buffer.from(token, "hex");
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
  let pending;
  app.get(API, async (req, res) => {
    secure(res);
    const match = /^Bearer ([a-f0-9]{64})$/i.exec(req.get("authorization") || "");
    if (!match || !timingSafeEqual(expected, Buffer.from(match[1], "hex"))) return res.sendStatus(401);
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
