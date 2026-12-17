"use strict";

const { createHash, randomUUID } = require("node:crypto");
const { LICENSE_PLATFORM_LABELS } = require("./pack-license");

const RECORD = "LICENSE_CHANNEL_LINK";
const PROOF = "LICENSE_CHANNEL_PROOF";
const REMOVAL = "LICENSE_CHANNEL_REMOVAL";
const VISIBILITY = "LICENSE_CHANNEL_VISIBILITY";
const LINK_ID = /^channel-link:[0-9a-f]{64}$/;
const CERTIFICATES = new Set(["LICENSE_VERIFY_CERTIFICATE", "LICENSE_VERIFY_LEGACY_CERTIFICATE"]);
const REFERENCE = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const MAX_CHANNELS = 24;
const platforms = {
  youtube: ["youtube.com", "www.youtube.com", "m.youtube.com"],
  tiktok: ["tiktok.com", "www.tiktok.com", "m.tiktok.com"],
  instagram: ["instagram.com", "www.instagram.com"],
  twitch: ["twitch.tv", "www.twitch.tv", "m.twitch.tv"]
};
const instagramReserved = new Set(["p", "reel", "reels", "tv", "stories", "accounts", "explore", "direct", "about", "developer", "challenge"]);
const twitchReserved = new Set(["directory", "videos", "downloads", "settings", "search", "subscriptions", "inventory", "wallet", "drops", "creatorcamp", "turbo"]);

function fail(status, code, message) {
  throw Object.assign(new Error(message), { status, code });
}

function normalizeChannel(platform, input) {
  const invalid = () => fail(422, "CHANNEL_URL_INVALID", "Utilise un lien HTTPS direct vers le profil de cette plateforme.");
  if (typeof platform !== "string" || !Object.hasOwn(platforms, platform) || typeof input !== "string" ||
      input.length > 512 || /[\u0000-\u001f\u007f\\]/u.test(input)) return invalid();
  const raw = input.trim();
  if (!/^https:\/\//i.test(raw)) return invalid();
  let url;
  try { url = new URL(raw); }
  catch { return invalid(); }
  if (url.protocol !== "https:" || url.port || url.username || url.password ||
      !platforms[platform].includes(url.hostname)) return invalid();
  const path = url.pathname.replace(/\/$/, "");
  let canonical;
  switch (platform) {
    case "youtube": {
      const id = /^\/channel\/(UC[A-Za-z0-9_-]{22})$/.exec(path);
      if (id) { canonical = "/channel/" + id[1]; break; }
      let handle;
      try { handle = decodeURIComponent(path); }
      catch { return invalid(); }
      if (!/^\/@[\p{L}\p{N}_.\-\u00b7]{2,30}$/u.test(handle)) return invalid();
      canonical = "/@" + encodeURIComponent(handle.slice(2).normalize("NFC").toLowerCase());
      break;
    }
    case "tiktok":
      if (!/^\/@[a-z\d_][a-z\d_.]{0,23}$/i.test(path) || path.endsWith(".")) return invalid();
      canonical = path.toLowerCase();
      break;
    case "instagram":
      if (!/^\/[a-z\d_.]{1,30}$/i.test(path) || !/[a-z\d_]/i.test(path) ||
          instagramReserved.has(path.slice(1).toLowerCase())) return invalid();
      canonical = path.toLowerCase();
      break;
    case "twitch":
      if (!/^\/[a-z\d_]{1,25}$/i.test(path) || twitchReserved.has(path.slice(1).toLowerCase())) return invalid();
      canonical = path.toLowerCase();
      break;
  }
  return { platform, url: "https://www." + platforms[platform][0] + canonical };
}

function removedLinks(rows) {
  return new Set(rows.filter(row => row.environment === "local" && row.recordType === REMOVAL)
    .map(row => row.linkId));
}

function publishedLinks(rows) {
  const links = new Map();
  for (const row of rows) {
    if (row.recordType === VISIBILITY && row.environment === "local") links.set(row.linkId, row);
  }
  return links;
}

function sharedChannels(rows, certificates, now = Date.now()) {
  const eligible = new Map(certificates.filter(cert => cert.environment === "local" &&
    CERTIFICATES.has(cert.recordType) && (cert.expiresAt === null || Date.parse(cert.expiresAt) > now))
    .map(cert => [cert.id, cert]));
  const removed = removedLinks(rows);
  const visibility = publishedLinks(rows);
  const proofs = new Map(rows.filter(row => row.environment === "local" && row.recordType === PROOF)
    .map(proof => [proof.linkId, proof]));
  const result = [];
  for (const link of rows) {
    if (link.environment !== "local" || link.recordType !== RECORD || removed.has(link.id)) continue;
    const cert = eligible.get(link.certificateId);
    const choice = visibility.get(link.id);
    const proof = proofs.get(link.id);
    if (!cert || cert.accountId !== link.accountId || choice?.shared !== true || choice.accountId !== link.accountId ||
        proof?.accountId !== link.accountId || proof.platform !== link.platform) continue;
    let normalized;
    try { normalized = normalizeChannel(link.platform, link.url); } catch { continue; }
    if (normalized.url !== link.url) continue;
    result.push({ cert, channel: normalized });
  }
  return result;
}

function publicChannels(rows, certificate, now) {
  return sharedChannels(rows, [certificate], now).map(({ channel }) => channel);
}

function artistChannels(store, artistId, packId, now = Date.now()) {
  const rows = store.readLocal();
  const certificates = rows.filter(cert => cert.packId === packId && cert.artistId === artistId);
  const unique = new Map();
  for (const { cert, channel } of sharedChannels(rows, certificates, now)) {
    const trackTitle = cert.scope === "track" ? String(cert.title || "").slice(0, 240) : "";
    const scope = cert.scope === "track" ? "track" : "pack";
    const key = JSON.stringify([channel.url, scope, cert.trackId || "", cert.expiresAt]);
    unique.set(key, { ...channel, scope, trackTitle, expiresAt: cert.expiresAt });
  }
  return [...unique.values()];
}

function channelViews(rows, accountId) {
  const proofs = new Map(rows.filter(row => row.recordType === PROOF && row.environment === "local" &&
    row.accountId === accountId).map(row => [row.linkId, row]));
  const visibility = publishedLinks(rows);
  return ({ id, platform, url, declaredAt }) => {
    const proof = proofs.get(id);
    return proof ? { linkId: id, platform, url, declaredAt, status: "verified", verifiedAt: proof.verifiedAt, shared: visibility.get(id)?.shared === true }
      : { linkId: id, platform, url, declaredAt, status: "declared" };
  };
}

function listForCertificates(store, accountId, references) {
  if (!references.length) return new Map();
  const current = new Set(references);
  const rows = store.readLocal();
  const byCertificate = new Map(rows.filter(row => row.environment === "local" &&
    CERTIFICATES.has(row.recordType) && row.accountId === accountId && current.has(row.reference))
    .map(row => [row.id, row.reference]));
  const result = new Map();
  const view = channelViews(rows, accountId);
  const removed = removedLinks(rows);
  for (const row of rows) {
    if (removed.has(row.id) || row.recordType !== RECORD || row.environment !== "local" || row.accountId !== accountId ||
        !byCertificate.has(row.certificateId)) continue;
    const reference = byCertificate.get(row.certificateId);
    if (!result.has(reference)) result.set(reference, []);
    result.get(reference).push(view(row));
  }
  return result;
}

function checkChannelLicense(rows, cert, platform) {
  // Existing purchases retain their archived terms. Never look at the current pack settings.
  if (!cert.licenseSnapshotId) return;
  const snapshot = rows.find(row => row.recordType === "LICENSE_SNAPSHOT" &&
    row.id === cert.licenseSnapshotId && row.packId === cert.packId);
  const allowed = snapshot?.license?.allowedPlatforms;
  if (Array.isArray(allowed) && !allowed.includes(platform))
    fail(403, "LICENSE_PLATFORM_NOT_ALLOWED", "Ta licence n’autorise pas l’utilisation de ce pack sur " +
      LICENSE_PLATFORM_LABELS[platform] + ".");
}

function declareChannel(store, accountId, reference, platform, input, now = Date.now()) {
  if (typeof reference !== "string" || !REFERENCE.test(reference))
    fail(404, "LICENSE_NOT_FOUND", "Certificat introuvable.");
  const channel = normalizeChannel(platform, input);
  return store.transaction("INSERT", rows => {
    const cert = rows.find(row => row.environment === "local" && row.accountId === accountId &&
      row.reference === reference && CERTIFICATES.has(row.recordType));
    if (!cert) fail(404, "LICENSE_NOT_FOUND", "Certificat introuvable.");
    if (cert.recordType === "LICENSE_VERIFY_CERTIFICATE" && cert.expiresAt !== null &&
        (!Number.isFinite(Date.parse(cert.expiresAt)) || Date.parse(cert.expiresAt) <= now))
      fail(409, "LICENSE_EXPIRED", "Cette licence a expiré. Aucune nouvelle chaîne ne peut y être ajoutée.");
    const removed = removedLinks(rows);
    const links = rows.filter(row => row.recordType === RECORD && row.environment === "local" &&
      row.certificateId === cert.id && row.accountId === accountId && !removed.has(row.id));
    checkChannelLicense(rows, cert, channel.platform);
    if (links.some(row => row.platform === channel.platform && row.url === channel.url))
      return { created: false, channels: links.map(channelViews(rows, accountId)) };
    if (links.length >= MAX_CHANNELS) fail(409, "LICENSE_CHANNEL_LIMIT", "Cette licence a atteint la limite de chaînes déclarées.");
    const id = "channel-link:" + createHash("sha256").update(JSON.stringify([cert.id, channel.url, randomUUID()])).digest("hex");
    const link = {
      ...channel, id, uniqueKey: id, recordType: RECORD, environment: "local", version: 1,
      certificateId: cert.id, accountId, declaredAt: new Date(now).toISOString()
    };
    rows.push(link);
    return { created: true, channels: [...links, link].map(channelViews(rows, accountId)) };
  });
}


function removeChannel(store, accountId, reference, linkId, now = Date.now()) {
  if (typeof linkId !== "string" || !LINK_ID.test(linkId))
    fail(404, "CHANNEL_NOT_FOUND", "Chaîne associée introuvable.");
  return store.transaction("INSERT", rows => {
    const cert = typeof reference === "string" && REFERENCE.test(reference) && rows.find(row =>
      row.environment === "local" && row.accountId === accountId && row.reference === reference && CERTIFICATES.has(row.recordType));
    if (!cert) fail(404, "LICENSE_NOT_FOUND", "Certificat introuvable.");
    const links = rows.filter(row => row.recordType === RECORD && row.environment === "local" &&
      row.certificateId === cert.id && row.accountId === accountId);
    if (!links.some(row => row.id === linkId))
      fail(404, "CHANNEL_NOT_FOUND", "Chaîne associée introuvable.");
    const removed = removedLinks(rows);
    if (!removed.has(linkId)) {
      const id = "channel-removal:" + createHash("sha256").update(linkId).digest("hex");
      rows.push({ id, uniqueKey: id, recordType: REMOVAL, environment: "local", version: 1,
        certificateId: cert.id, accountId, linkId, removedAt: new Date(now).toISOString() });
      removed.add(linkId);
    }
    return links.filter(row => !removed.has(row.id)).map(channelViews(rows, accountId));
  });
}

function shareChannel(store, accountId, reference, linkId, shared, now = Date.now()) {
  if (typeof shared !== "boolean") fail(422, "CHANNEL_VISIBILITY_INVALID", "Choix de visibilité invalide.");
  if (typeof linkId !== "string" || !LINK_ID.test(linkId))
    fail(404, "CHANNEL_NOT_FOUND", "Chaîne associée introuvable.");
  return store.transaction("INSERT", rows => {
    const cert = typeof reference === "string" && REFERENCE.test(reference) && rows.find(row =>
      row.environment === "local" && row.accountId === accountId && row.reference === reference && CERTIFICATES.has(row.recordType));
    if (!cert) fail(404, "LICENSE_NOT_FOUND", "Certificat introuvable.");
    const removed = removedLinks(rows);
    const links = rows.filter(row => row.recordType === RECORD && row.environment === "local" &&
      row.certificateId === cert.id && row.accountId === accountId && !removed.has(row.id));
    if (!links.some(row => row.id === linkId))
      fail(404, "CHANNEL_NOT_FOUND", "Chaîne associée introuvable.");
    if (!rows.some(row => row.recordType === PROOF && row.environment === "local" && row.linkId === linkId && row.accountId === accountId))
      fail(409, "CHANNEL_NOT_VERIFIED", "Vérifie cette chaîne avant de la partager.");
    if (shared && cert.expiresAt !== null && !(Date.parse(cert.expiresAt) > now))
      fail(409, "LICENSE_EXPIRED", "Cette licence a expiré.");
    if ((publishedLinks(rows).get(linkId)?.shared === true) !== shared) {
      const id = "channel-visibility:" + randomUUID();
      rows.push({ id, uniqueKey: id, recordType: VISIBILITY, environment: "local", version: 1,
        linkId, certificateId: cert.id, accountId, shared, changedAt: new Date(now).toISOString() });
    }
    return links.map(channelViews(rows, accountId));
  });
}

function getDeclaration(rows, accountId, reference, channel, now) {
  const cert = typeof reference === "string" && REFERENCE.test(reference) && rows.find(row =>
    row.environment === "local" && row.accountId === accountId && row.reference === reference && CERTIFICATES.has(row.recordType));
  if (!cert) fail(404, "LICENSE_NOT_FOUND", "Certificat introuvable.");
  if (cert.recordType === "LICENSE_VERIFY_CERTIFICATE" && cert.expiresAt !== null &&
      (!Number.isFinite(Date.parse(cert.expiresAt)) || Date.parse(cert.expiresAt) <= now))
    fail(409, "LICENSE_EXPIRED", "Cette licence a expiré. Aucune chaîne ne peut être vérifiée.");
  const removed = removedLinks(rows);
  const link = rows.find(row => row.recordType === RECORD && row.environment === "local" && !removed.has(row.id) &&
    row.accountId === accountId && row.certificateId === cert.id && row.platform === channel.platform && row.url === channel.url);
  if (!link) fail(404, "CHANNEL_NOT_FOUND", "Chaîne déclarée introuvable.");
  return link;
}

function findDeclaration(store, accountId, reference, platform, url, now) {
  return getDeclaration(store.readLocal(), accountId, reference, normalizeChannel(platform, url), now);
}

function confirmChannel(store, accountId, reference, platform, url, providerId, now, expectedLinkId) {
  if (typeof providerId !== "string" || !/^[\w.-]{1,160}$/.test(providerId))
    fail(422, "CHANNEL_ID_INVALID", "Impossible de confirmer cette chaîne.");
  return store.transaction("INSERT", rows => {
    const link = getDeclaration(rows, accountId, reference, normalizeChannel(platform, url), now);
    if (expectedLinkId !== undefined && link.id !== expectedLinkId)
      fail(409, "CHANNEL_CHANGED", "Cette association a changé. Relance la vérification.");
    const removed = removedLinks(rows);
    const active = new Set(rows.filter(row => row.environment === "local" && row.recordType === RECORD &&
      !removed.has(row.id)).map(row => row.id));
    if (rows.some(row => row.recordType === PROOF && row.environment === "local" && row.platform === platform &&
        row.providerId === providerId && row.accountId !== accountId && active.has(row.linkId)))
      fail(409, "CHANNEL_ALREADY_VERIFIED", "Cette chaîne est déjà vérifiée sur un autre compte Sonara Pack.");
    const previous = rows.find(row => row.recordType === PROOF && row.environment === "local" && row.linkId === link.id);
    if (previous) {
      if (previous.providerId !== providerId)
        fail(409, "CHANNEL_CHANGED", "Ce profil ne correspond plus à la chaîne vérifiée.");
      return;
    }
    const id = "channel-proof:" + createHash("sha256").update(link.id).digest("hex");
    rows.push({ id, uniqueKey: id, recordType: PROOF, environment: "local", version: 1,
      accountId, platform, linkId: link.id, providerId, verifiedAt: new Date(now).toISOString() });
  });
}

function mountLocalChannelLink(app, store) {
  app.post("/api/account/license-channels/:reference", (req, res) => {
    res.set("Cache-Control", "private, no-store");
    if (!store) return res.status(404).json({ success: false, code: "V1_FEATURE_LOCKED" });
    const accountId = req.sonaraIdentity?.accountId;
    if (!accountId) return res.status(401).json({ success: false, code: "AUTH_REQUIRED", message: "Connecte-toi pour associer une chaîne." });
    try {
      if (req.body?.action === "visibility") {
        const channels = shareChannel(store, accountId, req.params.reference, req.body.linkId, req.body.shared);
        return res.json({ success: true, channels });
      }
      if (req.body?.remove === true) {
        const channels = removeChannel(store, accountId, req.params.reference, req.body.linkId);
        return res.json({ success: true, channels });
      }
      if (req.body?.preview === true) {
        const channel = normalizeChannel(req.body.platform, req.body.url);
        const rows = store.readLocal();
        const cert = REFERENCE.test(req.params.reference) && rows.find(row =>
          row.environment === "local" && row.accountId === accountId &&
          row.reference === req.params.reference && CERTIFICATES.has(row.recordType));
        if (!cert) fail(404, "LICENSE_NOT_FOUND", "Certificat introuvable.");
        if (cert.recordType === "LICENSE_VERIFY_CERTIFICATE" && cert.expiresAt !== null &&
            (!Number.isFinite(Date.parse(cert.expiresAt)) || Date.parse(cert.expiresAt) <= Date.now()))
          fail(409, "LICENSE_EXPIRED", "Cette licence a expiré. Aucune nouvelle chaîne ne peut y être ajoutée.");
        checkChannelLicense(rows, cert, channel.platform);
        return res.json({ success: true, channel });
      }
      const result = declareChannel(store, accountId, req.params.reference, req.body?.platform, req.body?.url);
      return res.status(result.created ? 201 : 200).json({ success: true, ...result });
    } catch (error) {
      if (error.status) return res.status(error.status).json({ success: false, code: error.code, message: error.message });
      console.error("Sonara Channel Link :", error.message);
      return res.status(503).json({ success: false, code: "LICENSE_CHANNEL_UNAVAILABLE", message: "Impossible d’associer la chaîne pour le moment." });
    }
  });
}

module.exports = { normalizeChannel, declareChannel, listForCertificates, mountLocalChannelLink, findDeclaration, confirmChannel, removeChannel, shareChannel, publicChannels, artistChannels };
