"use strict";

const { randomUUID, randomBytes, createHash } = require("node:crypto");
const { expiry, RULE, TERMS } = require("./local-v1-license-terms");
const { buildCanonicalLicenseText } = require("./license-protection");
const { PERMISSION_KEYS, RESTRICTION_KEYS } = require("./pack-license");
const { publicChannels } = require("./local-v1-channel-link");

const CERTIFICATE = "LICENSE_VERIFY_CERTIFICATE";
const hash = text => createHash("sha256").update(text, "utf8").digest("hex");
const label = value => String(value ?? "").trim().slice(0, 240);


// Separate immutable signed record: an existing certificate and its private
// reference never change when we assign its public verification code.
const VERIFY_CODE = "LICENSE_VERIFY_PUBLIC_CODE";
const CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const CODE_PATTERN = /^SV1(?:-[0-9A-HJKMNP-TV-Z]{5}){4}$/;

function indexVerificationCodes(rows) {
  const codes = new Map();
  for (const row of rows) {
    if (row.recordType !== VERIFY_CODE || row.environment !== "local") continue;
    if (!CODE_PATTERN.test(row.code) || codes.has(row.code)) {
      throw new Error("Index de codes Sonara Verify incohérent.");
    }
    codes.set(row.code, row.id);
  }
  return codes;
}

function ensureVerificationCode(rows, byId, codes, certificate) {
  const id = certificate.id + ":public-code";
  const existing = byId.get(id);
  if (existing) {
    if (existing.recordType !== VERIFY_CODE || existing.environment !== "local" ||
        existing.certificateId !== certificate.id || existing.accountId !== certificate.accountId ||
        codes.get(existing.code) !== id) {
      throw new Error("Code Sonara Verify incohérent dans le registre.");
    }
    return existing.code;
  }

  for (let attempt = 0; attempt < 8; attempt++) {
    // 20 symbols at 5 bits each; no account or purchase data is encoded.
    const symbols = Array.from(randomBytes(20), byte => CODE_ALPHABET[byte & 31]).join("");
    const code = "SV1-" + symbols.match(/.{5}/g).join("-");
    if (codes.has(code)) continue;
    const record = {
      id, uniqueKey: id, recordType: VERIFY_CODE, environment: "local", version: 1,
      certificateId: certificate.id, accountId: certificate.accountId, code,
      issuedAt: new Date().toISOString()
    };
    rows.push(record);
    byId.set(id, record);
    codes.set(code, id);
    return code;
  }
  throw new Error("Impossible d’attribuer un code Sonara Verify unique.");
}


// Whitelist buyer-visible conditions from the signed snapshot, not today's pack.
// If an old snapshot lacks the structured terms, report them as unavailable.
function archivedRights(snapshot, grant = null) {
  const license = snapshot?.license;
  if (snapshot?.recordType !== "LICENSE_SNAPSHOT" ||
      !license?.permissions || !license?.restrictions ||
      typeof snapshot.licenseText !== "string" ||
      buildCanonicalLicenseText({license}) !== snapshot.licenseText) return null;
  if (grant) {
    const expected = snapshot.licenseText.replace(/^duration=.*$/m, `duration=${grant.term}`) +
      `\ndurationRule=${grant.rule}\ncoveredTrackIds=${JSON.stringify(grant.trackIds)}`;
    if (expected !== grant.effectiveLicenseText) return null;
  }

  const clauses = value => Array.isArray(value)
    ? value.filter(item => typeof item === "string" && item.trim()).slice(0, 12).map(item => item.slice(0, 180))
    : [];
  return {
    name: label(license.name),
    territory: license.territory === "worldwide" ? "worldwide" : null,
    creditRequired: typeof license.creditRequired === "boolean" ? license.creditRequired : null,
    transferable: typeof license.transferable === "boolean" ? license.transferable : null,
    exclusive: typeof license.exclusive === "boolean" ? license.exclusive : null,
    permissions: PERMISSION_KEYS.filter(key => license.permissions[key] === true),
    restrictions: RESTRICTION_KEYS.filter(key => license.restrictions[key] === true),
    customPermissions: clauses(license.customPermissions),
    customRestrictions: clauses(license.customRestrictions),
    customTerms: typeof license.customTerms === "string" ? license.customTerms.slice(0, 1600) : "",
    ...(Array.isArray(license.allowedPlatforms) ? {allowedPlatforms: [...license.allowedPlatforms]} : {})
  };
}

function historicalNames(rows, grant, acceptance, pack) {
  const receipt = rows.find(row => row.recordType === "LICENSE_RECEIPT" &&
    row.acceptanceId === grant.acceptanceId && row.accountId === grant.accountId &&
    row.packId === grant.packId && (row.trackId || null) === (grant.trackId || null));
  const declarations = rows.filter(row => row.recordType === "RIGHTS_DECLARATION" &&
    row.packId === grant.packId && row.artistId === acceptance.artistId &&
    Date.parse(row.createdAt) <= Date.parse(grant.paidAt));
  declarations.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const declaration = declarations[0];
  const publication = rows.filter(row => row.recordType === "PACK_PUBLICATION_EVIDENCE" &&
    row.packId === grant.packId && row.artistId === acceptance.artistId &&
    Date.parse(row.publishedAt) <= Date.parse(grant.paidAt))
    .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))[0];
  const packTitle = label(receipt?.packTitleSnapshot) || label(declaration?.packTitleSnapshot) ||
    label(publication?.packTitleSnapshot) || label(pack?.title) || label(pack?.name);
  const trackTitle = !grant.trackId ? "" : label(receipt?.trackTitleSnapshot) ||
    label(declaration?.trackDeclarations?.find(track => track.trackId === grant.trackId)?.title) ||
    label(pack?.tracks?.find(track => String(track.id) === grant.trackId)?.title);
  return {packTitle, trackTitle};
}


const LEGACY_CERTIFICATE = "LICENSE_VERIFY_LEGACY_CERTIFICATE";
const ARTIST_CREDIT = "LICENSE_VERIFY_ARTIST_CREDIT";
function publicText(value) {
  const clean = label(value).replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ").trim();
  return !clean.includes("@") && !/https?:\/\//i.test(clean) ? clean : "";
}
function artistCredit(rows, byId, cert, pack, ownerId, save = false) {
  const id = cert.id + ":artist-credit";
  const entry = byId.get(id);
  if (entry) {
    if (entry.recordType !== ARTIST_CREDIT || entry.environment !== "local" ||
        entry.certificateId !== cert.id || entry.packId !== cert.packId) throw new Error("Crédit Sonara Verify incohérent.");
    return publicText(entry.artistName);
  }
  if (!pack || String(pack.id) !== String(cert.packId)) return "";
  const publishedOwner = pack.accountId || pack.artistAccountId || pack.artistId;
  if (ownerId && String(publishedOwner || "") !== String(ownerId)) return "";
  const artistName = publicText(typeof pack.artist === "string" ? pack.artist : pack.artist?.name);
  if (artistName && save) {
    const credit = {id, uniqueKey:id, recordType:ARTIST_CREDIT, certificateId:cert.id, packId:cert.packId,
      environment:"local", artistName, issuedAt:new Date().toISOString()};
    rows.push(credit);
    byId.set(id, credit);
  }
  return artistName;
}
function legacyEvidence(rows, byId, scope, timedAcceptances) {
  const first = tracedDownloads(rows, scope, null, timedAcceptances)[0];
  const acceptance = first?.acceptanceId ? byId.get(first.acceptanceId) : null;
  const snapshot = acceptance ? byId.get(acceptance.licenseSnapshotId) : null;
  const linked = Boolean(acceptance?.recordType === "LICENSE_ACCEPTANCE" &&
    ["pre_v1_free", "stripe_checkout"].includes(acceptance.source) && sameScope(acceptance, scope) &&
    snapshot?.recordType === "LICENSE_SNAPSHOT" && snapshot.packId === scope.packId &&
    snapshot.licenseHash === acceptance.licenseHash && first.licenseHash === acceptance.licenseHash &&
    (!scope.licenseSnapshotId || (scope.licenseSnapshotId === snapshot.id && scope.licenseHash === snapshot.licenseHash)));
  return {first, acceptance:linked ? acceptance : null, snapshot:linked ? snapshot : null};
}
const sameScope = (row, scope) => row.accountId === scope.accountId &&
  String(row.packId) === String(scope.packId) &&
  String(row.trackId || "") === String(scope.trackId || "") && !row.resourceId;
const oldest = (a, b) => Date.parse(a.deliveredAt) - Date.parse(b.deliveredAt);

function tracedDownloads(rows, scope, grant = null, timedAcceptances = new Set()) {
  return rows.filter(row => row.environment === "local" && row.recordType === "LICENSE_RECEIPT" &&
    row.status === "DELIVERED" && Number.isFinite(Date.parse(row.deliveredAt)) && sameScope(row, scope) &&
    (grant ? row.paidGrantId === grant.id && Date.parse(row.deliveredAt) >= Date.parse(grant.paidAt)
      : !row.paidGrantId && !timedAcceptances.has(row.acceptanceId))).sort(oldest);
}

function legacyCertificates(rows, byId, account, accountId, packs, packId, grants) {
  if (!account || String(account.accountId || account.id || "") !== accountId || !packId) return [];
  const pack = packs.get(packId);
  if (pack && !["", "audio"].includes(String(pack.contentType || "audio").toLowerCase())) return [];
  const possibleTrackIds = new Set([
    ...(pack?.tracks || []).map(track => String(track.id)),
    ...rows.filter(row => row.accountId === accountId && row.packId === packId &&
      ["LICENSE_RECEIPT", "LEGACY_DOWNLOAD"].includes(row.recordType) && row.trackId && !row.resourceId)
      .map(row => String(row.trackId))
  ]);
  const owned = Array.isArray(account.downloadedTracks) ? account.downloadedTracks.map(String) : [];
  const scopes = owned.filter(id => id && possibleTrackIds.has(id));
  if (Array.isArray(account.downloadedPacks) && account.downloadedPacks.map(String).includes(packId)) scopes.unshift(null);
  const timedAcceptances = new Set(rows.filter(row => row.recordType === "LICENSE_TERM_OFFER")
    .map(row => row.acceptanceId));

  return [...new Set(scopes)].flatMap(trackId => {
    const scope = { accountId, packId, trackId };
    const exactGrants = grants.filter(grant => sameScope(grant, scope));
    if (exactGrants.length && !exactGrants.some(grant => grant.priorLegacyOwnership === true)) return [];
    const key = "verify-legacy:" + hash(JSON.stringify([accountId, packId, trackId]));
    const deliveries = tracedDownloads(rows, scope, null, timedAcceptances);
    const first = deliveries[0];
    const acceptance = first?.acceptanceId ? byId.get(first.acceptanceId) : null;
    const snapshot = acceptance ? byId.get(acceptance.licenseSnapshotId) : null;
    const legalTrace = Boolean(acceptance?.recordType === "LICENSE_ACCEPTANCE" &&
      ["pre_v1_free", "stripe_checkout"].includes(acceptance.source) && sameScope(acceptance, scope) &&
      snapshot?.recordType === "LICENSE_SNAPSHOT" && snapshot.packId === packId &&
      snapshot.licenseHash === acceptance.licenseHash && first.licenseHash === acceptance.licenseHash);
    let certificate = byId.get(key);
    if (certificate && (certificate.recordType !== LEGACY_CERTIFICATE || certificate.environment !== "local" ||
        !sameScope(certificate, scope))) throw new Error("Certificat historique incohérent dans le registre.");
    if (!certificate) {
      certificate = {
        ...scope, id: key, uniqueKey: key, recordType: LEGACY_CERTIFICATE, environment: "local", version: 1,
        reference: randomUUID(), scope: trackId ? "track" : "pack",
        packTitle: label(first?.packTitleSnapshot || pack?.title || pack?.name),
        trackTitle: trackId ? label(first?.trackTitleSnapshot || pack?.tracks?.find(track => String(track.id) === trackId)?.title) : "",
        paidAt: null, expiresAt: null, issuedAt: new Date().toISOString(),
        licenseVersion: legalTrace ? snapshot.packLicenseVersion : null,
        licenseSnapshotId: legalTrace ? snapshot.id : null,
        licenseHash: legalTrace ? snapshot.licenseHash : null
      };
      rows.push(certificate);
    }
    const archived = legacyEvidence(rows, byId, certificate, timedAcceptances);
    const rights = archivedRights(archived.snapshot);
    return [{ ...certificate, firstDownloadedAt: first?.deliveredAt || null,
      licenseVersion: certificate.licenseVersion || archived.snapshot?.packLicenseVersion || null,
      artistName: artistCredit(rows, byId, certificate, pack, archived.acceptance?.artistId || first?.artistId, true),
      term: rights && archived.snapshot.license.duration === "perpetual" ? "perpetual" : null, rights }];
  });
}


function listOrIssue(store, accountId, packs = new Map(), packId = null, account = null) {
  if (typeof accountId !== "string" || !accountId.trim()) throw new TypeError("Compte requis.");
  return store.transaction("INSERT", rows => {
    const byId = new Map(rows.map(row => [row.id, row]));
    const owned = rows.filter(row => row.environment === "local" &&
      row.recordType === "LICENSE_PAID_GRANT" && row.accountId === accountId && (packId === null || row.packId === packId));
    const certificates = owned.map(grant => {
      const offer = byId.get(grant.offerId);
      const acceptance = byId.get(grant.acceptanceId);
      const snapshot = byId.get(grant.licenseSnapshotId);
      if (!offer || offer.recordType !== "LICENSE_TERM_OFFER" ||
          !acceptance || acceptance.recordType !== "LICENSE_ACCEPTANCE" ||
          !snapshot || snapshot.recordType !== "LICENSE_SNAPSHOT" ||
          !TERMS.includes(grant.term) || grant.rule !== RULE ||
          !Number.isFinite(Date.parse(grant.paidAt)) || grant.expiresAt !== expiry(grant.paidAt, grant.term) ||
          offer.acceptanceId !== grant.acceptanceId ||
          [offer, acceptance].some(row => row.accountId !== accountId || row.packId !== grant.packId ||
            (row.trackId || null) !== (grant.trackId || null) || row.licenseSnapshotId !== snapshot.id ||
            row.licenseHash !== grant.licenseHash) ||
          snapshot.packId !== grant.packId || snapshot.licenseHash !== grant.licenseHash ||
          !Array.isArray(grant.trackIds) || JSON.stringify(grant.trackIds) !== JSON.stringify(offer.trackIds) ||
          offer.term !== grant.term || offer.rule !== grant.rule ||
          (grant.trackId && (grant.trackIds.length !== 1 || grant.trackIds[0] !== grant.trackId)) ||
          typeof grant.effectiveLicenseText !== "string" ||
          offer.effectiveLicenseHash !== grant.effectiveLicenseHash ||
          hash(grant.effectiveLicenseText) !== grant.effectiveLicenseHash) return null;

      const id = "verify:" + grant.id;
      let certificate = byId.get(id);
      if (certificate && (certificate.recordType !== CERTIFICATE || certificate.accountId !== accountId ||
          certificate.grantId !== grant.id || certificate.environment !== "local")) {
        throw new Error("Certificat incohérent dans le registre.");
      }
      const namesId = id + ":names";
      let certificateNames = byId.get(namesId);
      if (certificateNames && (certificateNames.recordType !== "LICENSE_VERIFY_CERTIFICATE_NAMES" ||
          certificateNames.certificateId !== id || certificateNames.accountId !== accountId ||
          certificateNames.environment !== "local")) throw new Error("Noms de certificat incohérents.");
      const names = (!certificate || (!certificate.packTitle && !certificateNames))
        ? historicalNames(rows, grant, acceptance, packs.get(grant.packId)) : {};
      if (!certificate) {
        certificate = {
          id, uniqueKey: id, recordType: CERTIFICATE, environment: "local", version: 1,
          reference: randomUUID(), grantId: grant.id, accountId,
          artistId: acceptance.artistId, packId: grant.packId, trackId: grant.trackId || null,
          trackIds: [...grant.trackIds], scope: grant.trackId ? "track" : "pack",
          packTitle: names.packTitle, title: grant.trackId ? names.trackTitle : names.packTitle,
          paidAt: grant.paidAt, expiresAt: grant.expiresAt, term: grant.term,
          rule: grant.rule, licenseSnapshotId: snapshot.id, licenseVersion: grant.packLicenseVersion,
          licenseHash: grant.effectiveLicenseHash, issuedAt: new Date().toISOString()
        };
        rows.push(certificate);
        byId.set(id, certificate);
      }
      // Add the name to earlier certificates without changing their signed record or reference.
      if (!certificate.packTitle && !certificateNames && names.packTitle) {
        certificateNames = {
          id: namesId, recordType: "LICENSE_VERIFY_CERTIFICATE_NAMES", environment: "local",
          certificateId: certificate.id, accountId, ...names, createdAt: new Date().toISOString()
        };
        rows.push(certificateNames);
        byId.set(namesId, certificateNames);
      }
      return { ...certificate, rights: archivedRights(snapshot, grant),
        artistName: artistCredit(rows, byId, certificate, packs.get(grant.packId), acceptance.artistId, true),
        firstDownloadedAt: tracedDownloads(rows, grant, grant)[0]?.deliveredAt || null, packTitle: certificate.packTitle || certificateNames?.packTitle || "",
        trackTitle: (certificate.trackId && certificate.title) || certificateNames?.trackTitle || names.trackTitle };
    }).filter(Boolean);
    const codes = indexVerificationCodes(rows);
    return [...certificates, ...legacyCertificates(rows, byId, account, accountId, packs, packId, owned)]
      .map(certificate => ({ ...certificate, verificationCode: ensureVerificationCode(rows, byId, codes, certificate) }))
      .sort((a,b) => (Date.parse(b.paidAt) || 0) - (Date.parse(a.paidAt) || 0));
  });
}

function libraryView(certificate, pack, now = Date.now()) {
  const { reference, verificationCode, scope, paidAt, expiresAt, term = null, licenseVersion, rights = null, firstDownloadedAt = null } = certificate;
  const packTitle = label(certificate.packTitle) || (scope === "pack" && label(certificate.title)) ||
    label(pack?.title) || label(pack?.name);
  const trackTitle = scope === "track" ? label(certificate.trackTitle || certificate.title) : "";
  return { reference, verificationCode, scope, packTitle, trackTitle, paidAt, expiresAt, term, licenseVersion, rights, firstDownloadedAt, artistName: certificate.artistName || "",
    status: certificate.recordType === LEGACY_CERTIFICATE ? "legacy" : !expiresAt ? "perpetual" : Date.parse(expiresAt) <= now ? "expired" : "active" };
}

function libraryCertificates(certificates, pack, now = Date.now()) {
  const groups = new Map();
  for (const certificate of certificates) {
    // Two tracks can have the same title; group by acquired scope, not the label.
    const scope = JSON.stringify([certificate.scope, certificate.trackId]);
    if (!groups.has(scope)) groups.set(scope, []);
    groups.get(scope).push(libraryView(certificate, pack, now));
  }

  return [...groups.values()].map(items => {
    const ordered = [...items].sort((a, b) => (Date.parse(b.paidAt) || Date.parse(b.firstDownloadedAt) || 0) -
      (Date.parse(a.paidAt) || Date.parse(a.firstDownloadedAt) || 0));
    const valid = ordered.findIndex(item => item.status === "active" || item.status === "perpetual");
    const legacy = ordered.findIndex(item => item.status === "legacy");
    const currentIndex = valid >= 0 ? valid : Math.max(legacy, 0);
    const history = ordered.filter((_, index) => index !== currentIndex)
      .map(({ reference, verificationCode, ...details }) => details);
    return { current: ordered[currentIndex], history };
  });
}



function publicVerification(store, value, now = Date.now(), findPack = () => null) {
  if (typeof value !== "string" || value.length > 64 || !/^[A-Za-z0-9\s-]+$/.test(value)) {
    return { outcome: "invalid" };
  }
  const compact = value.toUpperCase().replace(/[\s-]/g, "");
  if (!/^SV1[0-9A-HJKMNP-TV-Z]{20}$/.test(compact)) return { outcome: "invalid" };
  const code = "SV1-" + compact.slice(3).match(/.{5}/g).join("-");
  const rows = store.readLocal();
  const id = indexVerificationCodes(rows).get(code);
  if (!id) return { outcome: "not_found" };
  const byId = new Map(rows.map(row => [row.id, row]));
  const record = byId.get(id);
  const cert = byId.get(record?.certificateId);
  if (!cert || cert.environment !== "local" || cert.accountId !== record.accountId ||
      id !== cert.id + ":public-code" || !["pack", "track"].includes(cert.scope) ||
      (cert.scope === "track") !== Boolean(cert.trackId)) {
    throw new Error("Lien Sonara Verify incohérent.");
  }
  const names = byId.get(cert.id + ":names");
  if (names && (names.recordType !== "LICENSE_VERIFY_CERTIFICATE_NAMES" ||
      names.environment !== "local" || names.accountId !== cert.accountId ||
      names.certificateId !== cert.id)) throw new Error("Noms Sonara Verify incohérents.");

  let status, startsAt = null, endsAt = null, term = null, rights = null;
  let ownerId = cert.artistId;
  if (cert.recordType === LEGACY_CERTIFICATE) {
    const timed = new Set(rows.filter(row => row.recordType === "LICENSE_TERM_OFFER").map(row => row.acceptanceId));
    const archived = legacyEvidence(rows, byId, cert, timed);
    ownerId = archived.acceptance?.artistId || archived.first?.artistId;
    rights = archivedRights(archived.snapshot);
    term = rights && archived.snapshot.license.duration === "perpetual" ? "perpetual" : null;
    status = term === "perpetual" ? "perpetual" : "legacy";
  } else {
    const grant = byId.get(cert.grantId);
    if (cert.recordType !== CERTIFICATE || grant?.recordType !== "LICENSE_PAID_GRANT" ||
        grant.environment !== "local" || !sameScope(grant, cert) || cert.id !== "verify:" + grant.id ||
        cert.term !== grant.term || !TERMS.includes(cert.term) || cert.rule !== RULE || grant.rule !== RULE ||
        !Number.isFinite(Date.parse(grant.paidAt)) || cert.paidAt !== grant.paidAt ||
        cert.expiresAt !== grant.expiresAt || cert.expiresAt !== expiry(grant.paidAt, grant.term)) {
      throw new Error("Période Sonara Verify incohérente.");
    }
    const snapshot = byId.get(grant.licenseSnapshotId);
    if (snapshot?.packId === cert.packId && snapshot.licenseHash === grant.licenseHash) rights = archivedRights(snapshot, grant);
    term = grant.term;
    startsAt = new Date(cert.paidAt).toISOString();
    endsAt = cert.expiresAt ? new Date(cert.expiresAt).toISOString() : null;
    status = !endsAt ? "perpetual" : Date.parse(endsAt) <= now ? "expired" : "active";
  }
  return { outcome: "found", certificate: { scope: cert.scope,
    packTitle: publicText(cert.packTitle || names?.packTitle || (cert.scope === "pack" ? cert.title : "")),
    trackTitle: cert.scope === "track" ? publicText(cert.trackTitle || cert.title || names?.trackTitle) : "",
    artistName: artistCredit(rows, byId, cert, byId.has(cert.id + ":artist-credit") ? null : findPack(cert.packId), ownerId),
    licenseName: publicText(rights?.name), creditRequired: rights?.creditRequired ?? null,
    term, startsAt, endsAt, status, channels: publicChannels(rows, cert, now) } };
}

module.exports = { listOrIssue, libraryView, libraryCertificates, publicVerification };
