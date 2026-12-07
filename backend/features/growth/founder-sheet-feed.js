"use strict";

const { timingSafeEqual } = require("node:crypto");
const dayPattern = /^\d{4}-\d{2}-\d{2}$/;
const tokenPattern = /^[a-f0-9]{64}$/i;
const metrics = ["newUsers", "newArtists", "returningUsers"];
const cleanId = value => String(value ?? "").trim();

function packDates(packs, internalIds, dayKey, timeZone, acceptedDays) {
  const found = new Map();
  for (const pack of packs ?? []) {
    if (!pack || pack.status !== "approved" || !pack.publishedAt) continue;
    const id = cleanId(pack.id ?? pack._id);
    const owners = [pack.accountId, pack.artistAccountId, pack.artistId].map(cleanId).filter(Boolean);
    if (!id || !owners.length || owners.some(owner => internalIds.has(owner))) continue;
    const day = dayKey(pack.publishedAt, timeZone);
    if (acceptedDays.has(day)) {
      if (!found.has(day)) found.set(day, new Set());
      found.get(day).add(id);
    }
  }
  return found;
}

function registerFounderSheetFeed({
  app, environment, internalIds, buildStats, getPacks, dayKey,
  timeZone, token = process.env.FOUNDER_STATS_SHEET_READ_TOKEN
}) {
  if (environment !== "main" || typeof token !== "string" || !tokenPattern.test(token)) return;
  const expected = Buffer.from(token, "hex");
  let cached = null;
  let pending = null;
  async function collect() {
    const now = new Date();
    const today = dayKey(now, timeZone);
    const packs = await getPacks();
    const report = await buildStats(now, packs);
    if (report.environment !== "main" || !Array.isArray(report.points)) throw new Error("Source non valide");
    const points = report.points.filter(p => dayPattern.test(p.date) && p.date < today);
    if (points.length !== 13) throw new Error("Période incomplète");
    const dates = packDates(packs, internalIds, dayKey, timeZone, new Set(points.map(p => p.date)));
    const days = points.map(p => {
      const row = { date: p.date };
      for (const k of metrics) {
        if (!Number.isSafeInteger(p[k]) || p[k] < 0) throw new Error("Compteur non valide");
        row[k] = p[k];
      }
      row.publishedPacks = dates.get(p.date)?.size ?? 0;
      return row;
    });
    return { schemaVersion: 1, environment: "main", timeZone, generatedAt: now.toISOString(), days };
  }
  app.get("/api/founder-monitoring/daily-totals", async (req, res) => {
    res.set("Cache-Control", "private, no-store");
    res.set("X-Robots-Tag", "noindex, nofollow");
    const match = /^Bearer ([a-f0-9]{64})$/i.exec(req.get("authorization") || "");
    if (!match || !timingSafeEqual(expected, Buffer.from(match[1], "hex"))) return res.sendStatus(401);
    try {
      if (cached && Date.now() - cached.at < 60_000) return res.json(cached.data);
      if (!pending) pending = collect().then(data => {
        cached = { at: Date.now(), data };
        return data;
      }).finally(() => { pending = null; });
      return res.json(await pending);
    } catch {
      return res.status(503).json({ error: "Données momentanément indisponibles." });
    }
  });
}

module.exports = { registerFounderSheetFeed };
