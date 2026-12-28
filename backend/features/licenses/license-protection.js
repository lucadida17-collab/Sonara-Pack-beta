"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { normalizePackLicense } = require("./pack-license");

const CURRENT_LICENSE_VERSION = "SONARA_LICENSE_PRE_V1_1";
const RIGHTS_DECLARATION_VERSION = "SONARA_RIGHTS_PRE_V1_1";
const LEGAL_TEXT_REVIEW_REQUIRED = "LEGAL_TEXT_REVIEW_REQUIRED";
const FINGERPRINT_STATUS = "NOT_CONFIGURED";
const DOWNLOAD_TOKEN_TTL_MS = 15 * 60 * 1000;
// Informations déclaratives uniquement : elles ne constituent pas une certification de titularité.
const THIRD_PARTY_RIGHTS = Object.freeze([
  "collaborators", "samples", "remix_cover", "publisher_label",
  "master_coowners", "collective_management"
]);
const RIGHTS_MANAGEMENT = Object.freeze([
  "none", "content_id", "distributor", "label", "other", "unknown"
]);
const RIGHTS_DECLARATION_TEXT = "Je confirme disposer des droits nécessaires pour publier et licencier ce contenu sur Sonara Pack.";

function normalizeTrackRights(input) {
  // Les packs historiques sans cette propriété restent lisibles et publiables selon leurs règles initiales.
  if (input == null) return { valid: true, value: null, requiresReview: false };
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { valid: false, code: "TRACK_RIGHTS_INVALID", message: "Déclaration de droits invalide." };
  }
  const status = String(input.status || "").trim();
  if (!["controlled", "third_party"].includes(status)) {
    return { valid: false, code: "TRACK_RIGHTS_INVALID", message: "Précise qui contrôle les droits sur cette track." };
  }
  const management = String(input.management || "none").trim();
  if (!RIGHTS_MANAGEMENT.includes(management)) {
    return { valid: false, code: "TRACK_RIGHTS_INVALID", message: "Gestion des droits non reconnue." };
  }
  const kinds = status === "third_party"
    ? [...new Set((Array.isArray(input.kinds) ? input.kinds : []).filter(k => THIRD_PARTY_RIGHTS.includes(k)))].slice(0, 6)
    : [];
  if (status === "third_party" && !kinds.length) {
    return { valid: false, code: "TRACK_RIGHTS_DETAILS_REQUIRED", message: "Précise la nature des droits tiers sur cette track." };
  }
  if (status === "third_party" && input.permissionsConfirmed !== true) {
    return { valid: false, code: "TRACK_THIRD_PARTY_PERMISSION_REQUIRED", message: "Confirme les autorisations nécessaires des tiers avant de publier cette track." };
  }
  const value = {
    declarationVersion: 1,
    status,
    kinds,
    permissionsConfirmed: status === "third_party" && input.permissionsConfirmed === true,
    management,
    managerName: management === "none" ? "" : text(input.managerName, 140),
    notes: status === "third_party" ? text(input.notes, 500) : ""
  };
  // Même si des autorisations sont déclarées, une gestion externe exige un examen humain.
  return {
    valid: true, value,
    requiresReview: status === "third_party" || management !== "none"
  };
}

function packRequiresRightsReview(pack = {}) {
  return (Array.isArray(pack.tracks) ? pack.tracks : []).some(track => {
    const result = normalizeTrackRights(track?.rightsInfo);
    return !result.valid || result.requiresReview === true;
  });
}


const INCIDENT_STATUSES = Object.freeze([
  "PENDING",
  "UNDER_REVIEW",
  "CONFIRMED",
  "REJECTED",
  "RESOLVED"
]);

const SANCTION_LEVELS = Object.freeze([
  "WARNING",
  "DOWNLOAD_RESTRICTED",
  "TEMPORARY_SUSPENSION",
  "PERMANENT_BAN"
]);

const INCIDENT_TYPES = Object.freeze([
  "UNAUTHORIZED_MUSIC_REPUBLICATION",
  "UNAUTHORIZED_REDISTRIBUTION",
  "FALSE_OWNERSHIP_CLAIM",
  "CONTENT_ID_CLAIM",
  "CREATOR_PACK_POLICY_VIOLATION",
  "OTHER_RIGHTS_VIOLATION"
]);

function text(value, max = 4000) {
  return String(value ?? "").trim().slice(0, max);
}

function nowIso() {
  return new Date().toISOString();
}

function makeId(prefix) {
  return `${prefix}_${Date.now()}_${crypto.randomBytes(8).toString("hex")}`;
}

function sha256(value) {
  return crypto.createHash("sha256").update(String(value ?? ""), "utf8").digest("hex");
}

function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue);
  if (!value || typeof value !== "object") return value;
  return Object.keys(value)
    .sort()
    .reduce((acc, key) => {
      acc[key] = stableValue(value[key]);
      return acc;
    }, {});
}

function stableStringify(value) {
  return JSON.stringify(stableValue(value));
}

async function hashFileSha256(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash("sha256");
    const stream = fs.createReadStream(filePath);
    stream.on("error", reject);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("end", () => resolve(hash.digest("hex")));
  });
}

function buildCanonicalLicenseText(pack) {
  const license = normalizePackLicense(pack?.license);
  const enabledPermissions = Object.entries(license.permissions || {})
    .filter(([, enabled]) => enabled)
    .map(([key]) => key);
  const enabledRestrictions = Object.entries(license.restrictions || {})
    .filter(([, enabled]) => enabled)
    .map(([key]) => key);

  const lines = [
    `licenseName=${license.name}`,
    `template=${license.template}`,
    `packLicenseVersion=${license.version}`,
    `appliesTo=${license.appliesTo}`,
    `territory=${license.territory}`,
    `duration=${license.duration}`,
    `exclusive=${Boolean(license.exclusive)}`,
    `transferable=${Boolean(license.transferable)}`,
    `creditRequired=${Boolean(license.creditRequired)}`,
    `permissions=${enabledPermissions.join(",")}`,
    `restrictions=${enabledRestrictions.join(",")}`,
    `customPermissions=${(license.customPermissions || []).join(" | ")}`,
    `customRestrictions=${(license.customRestrictions || []).join(" | ")}`,
    ...(license.allowedPlatforms ? [`allowedPlatforms=${license.allowedPlatforms.join(",")}`] : []),
    `customTerms=${license.customTerms || ""}`
  ];

  return lines.join("\n");
}

function buildLicenseSnapshot(pack, createdAt = nowIso()) {
  const normalizedLicense = normalizePackLicense(pack?.license);
  const licenseText = buildCanonicalLicenseText(pack);
  const payload = {
    licenseVersion: CURRENT_LICENSE_VERSION,
    packId: text(pack?.id, 180),
    packLicenseId: text(pack?.license?.id || `${pack?.id || "pack"}:license:v${normalizedLicense.version}`, 240),
    packLicenseVersion: Number(normalizedLicense.version || 1),
    license: normalizedLicense,
    licenseText
  };

  return {
    recordType: "LICENSE_SNAPSHOT",
    id: makeId("license_snapshot"),
    uniqueKey: `license_snapshot:${payload.packId}:${payload.packLicenseId}:${sha256(stableStringify(payload))}`,
    ...payload,
    licenseHash: sha256(stableStringify(payload)),
    createdAt
  };
}

function fileEvidenceForItem(pack, trackId = null, resourceId = null) {
  const tracks = Array.isArray(pack?.tracks) ? pack.tracks : [];
  const resources = Array.isArray(pack?.resources) ? pack.resources : [];
  if (trackId) {
    const track = tracks.find((item) => String(item?.id || "") === String(trackId));
    if (!track) return [];
    return [{
      trackId: text(track.id, 180),
      titleSnapshot: text(track.title, 240),
      fileName: text(track.audioName || track.audio, 500),
      originalFileHash: text(track.originalFileHash, 128) || null,
      originalFileHashAlgorithm: track.originalFileHash ? "SHA-256" : null,
      fingerprintStatus: text(track.fingerprintStatus || FINGERPRINT_STATUS, 80)
    }];
  }
  if (resourceId) {
    const resource = resources.find((item) => String(item?.id || "") === String(resourceId));
    if (!resource) return [];
    return [{
      resourceId: text(resource.id, 180),
      titleSnapshot: text(resource.title || resource.originalName, 240),
      fileName: text(resource.fileKey || resource.originalName, 500),
      originalFileHash: text(resource.originalFileHash, 128) || null,
      originalFileHashAlgorithm: resource.originalFileHash ? "SHA-256" : null,
      fingerprintStatus: text(resource.fingerprintStatus || FINGERPRINT_STATUS, 80)
    }];
  }

  const trackEvidence = tracks.map((track) => ({
    trackId: text(track?.id, 180),
    titleSnapshot: text(track?.title, 240),
    fileName: text(track?.audioName || track?.audio, 500),
    originalFileHash: text(track?.originalFileHash, 128) || null,
    originalFileHashAlgorithm: track?.originalFileHash ? "SHA-256" : null,
    fingerprintStatus: text(track?.fingerprintStatus || FINGERPRINT_STATUS, 80)
  }));

  const resourceEvidence = resources.map((resource) => ({
    resourceId: text(resource?.id, 180),
    titleSnapshot: text(resource?.title || resource?.originalName, 240),
    fileName: text(resource?.fileKey || resource?.originalName, 500),
    originalFileHash: text(resource?.originalFileHash, 128) || null,
    originalFileHashAlgorithm: resource?.originalFileHash ? "SHA-256" : null,
    fingerprintStatus: text(resource?.fingerprintStatus || FINGERPRINT_STATUS, 80)
  }));

  return [...trackEvidence, ...resourceEvidence];
}
class EvidenceStore {
  constructor({ environment, dataDir, collection }) {
    this.environment = environment;
    this.collection = collection || null;
    this.filePath = dataDir ? path.join(dataDir, "license-evidence.json") : null;
  }

  async init() {
    if (this.collection) {
      await Promise.all([
        this.collection.createIndex({ uniqueKey: 1 }, { unique: true, sparse: true, name: "license_unique_key" }),
        this.collection.createIndex({ recordType: 1, accountId: 1, createdAt: -1 }, { name: "license_account_history" }),
        this.collection.createIndex({ recordType: 1, artistId: 1, createdAt: -1 }, { name: "license_artist_history" }),
        this.collection.createIndex({ downloadId: 1 }, { sparse: true, name: "license_download_id" }),
        this.collection.createIndex({ incidentId: 1 }, { sparse: true, name: "license_incident_id" }),
        this.collection.createIndex({ tokenHash: 1 }, { sparse: true, name: "license_download_token" })
      ]);
      return;
    }

    if (!this.filePath) return;
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    if (!fs.existsSync(this.filePath)) fs.writeFileSync(this.filePath, "[]\n", "utf8");
  }

  readLocal() {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.filePath, "utf8"));
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  writeLocal(records) {
    fs.writeFileSync(this.filePath, `${JSON.stringify(records, null, 2)}\n`, "utf8");
  }

  matches(record, filter = {}) {
    return Object.entries(filter).every(([key, value]) => {
      if (value && typeof value === "object" && !Array.isArray(value)) {
        if (Array.isArray(value.$in)) return value.$in.map(String).includes(String(record?.[key]));
        if (Object.prototype.hasOwnProperty.call(value, "$ne")) return String(record?.[key]) !== String(value.$ne);
      }
      return String(record?.[key] ?? "") === String(value ?? "");
    });
  }

  async insert(record) {
    const safe = { ...record, environment: this.environment };
    if (this.collection) {
      if (safe.uniqueKey) {
        await this.collection.updateOne(
          { uniqueKey: safe.uniqueKey },
          { $setOnInsert: safe },
          { upsert: true }
        );
        return this.collection.findOne({ uniqueKey: safe.uniqueKey });
      }
      await this.collection.insertOne(safe);
      return safe;
    }

    const records = this.readLocal();
    if (safe.uniqueKey) {
      const existing = records.find((item) => item.uniqueKey === safe.uniqueKey);
      if (existing) return existing;
    }
    records.push(safe);
    this.writeLocal(records);
    return safe;
  }

  async find(filter = {}, options = {}) {
    const limit = Math.max(1, Math.min(Number(options.limit || 100), 1000));
    if (this.collection) {
      return this.collection.find(filter).sort({ createdAt: -1 }).limit(limit).toArray();
    }
    return this.readLocal()
      .filter((item) => this.matches(item, filter))
      .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
      .slice(0, limit);
  }

  async findOne(filter = {}) {
    if (this.collection) return this.collection.findOne(filter, { sort: { createdAt: -1 } });
    return (await this.find(filter, { limit: 1 }))[0] || null;
  }

  async consumeTokenAtomically(receipt, deliveredAt) {
    const patch = {status:"DELIVERED", deliveredAt, accessCount:1};
    if (this.collection) {
      const match = await this.collection.updateOne({
        id:receipt.id, tokenHash:receipt.tokenHash, recordType:"LICENSE_RECEIPT",
        deliveredAt:null, tokenExpiresAt:{$gte:deliveredAt}
      }, {$set:patch});
      return match.modifiedCount === 1 ? {...receipt,...patch} : null;
    }
    const records=this.readLocal();
    const index=records.findIndex(item => item.id===receipt.id && item.tokenHash===receipt.tokenHash);
    if(index<0 || records[index].deliveredAt || String(records[index].tokenExpiresAt)<deliveredAt) return null;
    records[index]={...records[index],...patch};
    this.writeLocal(records);
    return records[index];
  }

  async updateById(id, patch = {}) {
    if (this.collection) {
      await this.collection.updateOne({ id }, { $set: patch });
      return this.collection.findOne({ id });
    }
    const records = this.readLocal();
    const index = records.findIndex((item) => String(item.id) === String(id));
    if (index < 0) return null;
    records[index] = { ...records[index], ...patch };
    this.writeLocal(records);
    return records[index];
  }
}

function createLicenseProtection(options = {}) {
  const environment = text(options.environment || "local", 20).toLowerCase();
  const store = (environment === "local" && options.store) || new EvidenceStore({
    environment,
    dataDir: options.dataDir,
    collection: options.collection
  });

  async function audit(eventType, data = {}) {
    return store.insert({
      recordType: "AUDIT_EVENT",
      id: makeId("license_audit"),
      eventType: text(eventType, 120),
      ...data,
      createdAt: data.createdAt || nowIso()
    });
  }

  async function archiveLicense(pack, at = nowIso()) {
    const snapshot = buildLicenseSnapshot(pack, at);
    const stored = await store.insert(snapshot);
    return stored;
  }

  async function recordRightsDeclaration({ rootUserId, artistId, pack, acceptedAt = nowIso() }) {
    if (pack?.rightsDeclarationAccepted !== true) {
      throw new Error("La déclaration de droits doit avoir été acceptée avant son archivage.");
    }
    const tracks = Array.isArray(pack?.tracks) ? pack.tracks : [];
    const trackDeclarations = tracks.map(track => {
      const normalized = normalizeTrackRights(track?.rightsInfo);
      if (!normalized.valid) throw new Error(normalized.message);
      return {
        trackId: text(track?.id, 180),
        title: text(track?.title, 240),
        rightsInfo: normalized.value
      };
    });
    const files = fileEvidenceForItem(pack, null);
    const declarationTextHash = sha256(RIGHTS_DECLARATION_TEXT);
    const declarationContentHash = sha256(stableStringify({
      declarationVersion: RIGHTS_DECLARATION_VERSION,
      declarationTextHash,
      trackDeclarations,
      files,
      license: normalizePackLicense(pack?.license)
    }));
    const previous = await store.findOne({
      recordType: "RIGHTS_DECLARATION", packId: text(pack?.id, 180)
    });
    if (previous?.declarationContentHash === declarationContentHash) return previous;
    const record = await store.insert({
      recordType: "RIGHTS_DECLARATION",
      id: makeId("rights_declaration"),
      rightsDeclarationId: makeId("rights"),
      // Le contenu, les fichiers et les choix de droits déterminent l'identité de cette déclaration.
      uniqueKey: `rights:${text(pack?.id, 180)}:${RIGHTS_DECLARATION_VERSION}:${declarationContentHash}`,
      declarationVersion: RIGHTS_DECLARATION_VERSION,
      declarationTextHash,
      declarationContentHash,
      previousRightsDeclarationId: previous?.declarationContentHash !== declarationContentHash
        ? previous?.rightsDeclarationId || null : null,
      legalTextStatus: LEGAL_TEXT_REVIEW_REQUIRED,
      declarationTextSnapshot: RIGHTS_DECLARATION_TEXT,
      // Pas de nouveau contrat fictif ; la version technique et le texte exact sont figés.
      artistContractVersion: RIGHTS_DECLARATION_VERSION,
      artistContractReviewStatus: LEGAL_TEXT_REVIEW_REQUIRED,
      trackDeclarations,
      userId: text(rootUserId, 180) || null,
      artistId: text(artistId, 180),
      packId: text(pack?.id, 180),
      packTitleSnapshot: text(pack?.title || pack?.name, 240),
      trackIds: tracks.map((track) => text(track?.id, 180)).filter(Boolean),
      resourceIds: (Array.isArray(pack?.resources) ? pack.resources : []).map((resource) => text(resource?.id, 180)).filter(Boolean),
      files,
      submittedAt: pack?.submittedAt || pack?.createdAt || null,
      acceptedAt,
      createdAt: acceptedAt
    });
    await audit("RIGHTS_DECLARATION_ACCEPTED", {
      userId: record.userId,
      artistId: record.artistId,
      packId: record.packId,
      rightsDeclarationId: record.rightsDeclarationId,
      createdAt: acceptedAt
    });
    return record;
  }

  async function recordPublication({ artistId, pack, publishedAt = nowIso() }) {
    const snapshot = await archiveLicense(pack, publishedAt);
    const record = await store.insert({
      recordType: "PACK_PUBLICATION_EVIDENCE",
      id: makeId("pack_publication"),
      uniqueKey: `publication:${text(pack?.id, 180)}:${text(publishedAt, 80)}`,
      artistId: text(artistId || pack?.accountId || pack?.artistAccountId || pack?.artistId, 180) || null,
      packId: text(pack?.id, 180),
      packTitleSnapshot: text(pack?.title || pack?.name, 240),
      publishedAt,
      originalPublishedAt: pack?.publishedAt || null,
      files: fileEvidenceForItem(pack, null),
      licenseSnapshotId: snapshot.id,
      licenseVersion: snapshot.licenseVersion,
      licenseHash: snapshot.licenseHash,
      fingerprintStatus: FINGERPRINT_STATUS,
      createdAt: publishedAt
    });
    await audit("PACK_PUBLISHED", {
      artistId: record.artistId,
      packId: record.packId,
      publicationEvidenceId: record.id,
      licenseSnapshotId: snapshot.id,
      createdAt: publishedAt
    });
    return record;
  }

  async function recordAcceptance({ rootUserId, accountId, pack, trackId = null, resourceId = null, source = "pre_v1_free", acceptedAt = nowIso() }) {
    const snapshot = await archiveLicense(pack, acceptedAt);
    const acceptanceId = makeId("license_acceptance");
    const record = await store.insert({
      recordType: "LICENSE_ACCEPTANCE",
      id: acceptanceId,
      acceptanceId,
      userId: text(rootUserId, 180) || null,
      accountId: text(accountId, 180),
      artistId: text(pack?.accountId || pack?.artistAccountId || pack?.artistId, 180) || null,
      packId: text(pack?.id, 180),
      trackId: text(trackId, 180) || null,
      resourceId: text(resourceId, 180) || null,
      licenseVersion: snapshot.licenseVersion,
      licenseSnapshotId: snapshot.id,
      licenseHash: snapshot.licenseHash,
      packLicenseId: snapshot.packLicenseId,
      packLicenseVersion: snapshot.packLicenseVersion,
      acceptedAt,
      source: text(source, 80),
      firstDownloadId: null,
      legacyLicenseRecord: false,
      createdAt: acceptedAt
    });
    await audit("LICENSE_ACCEPTED", {
      userId: record.userId,
      accountId: record.accountId,
      artistId: record.artistId,
      packId: record.packId,
      trackId: record.trackId,
      resourceId: record.resourceId,
      acceptanceId,
      licenseVersion: record.licenseVersion,
      licenseHash: record.licenseHash,
      createdAt: acceptedAt
    });
    return record;
  }

  async function findLatestAcceptance({ accountId, packId, trackId = null, resourceId = null }) {
    const records = await store.find({ recordType: "LICENSE_ACCEPTANCE", accountId: text(accountId, 180), packId: text(packId, 180) }, { limit: 100 });
    const exact = records.find((item) =>
      String(item.trackId || "") === String(trackId || "") &&
      String(item.resourceId || "") === String(resourceId || "")
    );
    if (exact) return exact;
    if (trackId || resourceId) {
      return records.find((item) => !item.trackId && !item.resourceId) || null;
    }
    return null;
  }

  async function ensureLegacyDownload({ rootUserId, accountId, pack, trackId = null, resourceId = null }) {
    const legacyKey = `legacy:${text(accountId, 180)}:${text(pack?.id, 180)}:${text(trackId, 180) || text(resourceId, 180) || "pack"}`;
    return store.insert({
      recordType: "LEGACY_DOWNLOAD",
      id: makeId("legacy_download"),
      uniqueKey: legacyKey,
      userId: text(rootUserId, 180) || null,
      accountId: text(accountId, 180),
      artistId: text(pack?.accountId || pack?.artistAccountId || pack?.artistId, 180) || null,
      packId: text(pack?.id, 180),
      trackId: text(trackId, 180) || null,
      resourceId: text(resourceId, 180) || null,
      acceptedAt: null,
      licenseVersion: null,
      licenseHash: null,
      downloadId: null,
      legacyLicenseRecord: true,
      migrationNote: "Téléchargement antérieur détecté sans preuve serveur suffisante. Aucune acceptation ni date historique n’a été inventée.",
      observedAt: nowIso(),
      createdAt: nowIso()
    });
  }

  async function prepareDownload({ rootUserId, accountId, pack, trackId = null, resourceId = null, acceptanceId = null, paidGrant = null, skipLatestAcceptance = false, source = "download_page" }) {
    let acceptance = acceptanceId
      ? await store.findOne({ recordType: "LICENSE_ACCEPTANCE", acceptanceId: text(acceptanceId, 220) })
      : (environment === "local" && skipLatestAcceptance ? null : await findLatestAcceptance({ accountId, packId: pack?.id, trackId, resourceId }));

    if (acceptanceId && !acceptance) {
      const error = new Error("Acceptation de licence introuvable.");
      error.code = "LICENSE_ACCEPTANCE_INVALID";
      throw error;
    }

    const acceptanceTrackId = String(acceptance?.trackId || "");
    const requestedTrackId = String(trackId || "");
    const trackAcceptanceMismatch = acceptance
      ? (requestedTrackId
        ? Boolean(acceptanceTrackId && acceptanceTrackId !== requestedTrackId)
        : Boolean(acceptanceTrackId))
      : false;
    const acceptanceResourceId = String(acceptance?.resourceId || "");
    const requestedResourceId = String(resourceId || "");
    const resourceAcceptanceMismatch = acceptance
      ? (requestedResourceId
        ? Boolean(acceptanceResourceId && acceptanceResourceId !== requestedResourceId)
        : Boolean(acceptanceResourceId))
      : false;

    if (acceptance && (
      String(acceptance.accountId || "") !== String(accountId || "") ||
      String(acceptance.packId || "") !== String(pack?.id || "") ||
      trackAcceptanceMismatch ||
      resourceAcceptanceMismatch
    )) {
      const error = new Error("Cette acceptation de licence ne correspond pas à ce téléchargement.");
      error.code = "LICENSE_ACCEPTANCE_MISMATCH";
      throw error;
    }

    // LOCAL V1 only: the offer/paid grant is additional evidence, not a rewrite of historical snapshots.
    if (environment === 'local' && paidGrant && (paidGrant.acceptanceId !== acceptance?.acceptanceId || paidGrant.accountId !== text(accountId,180) || paidGrant.packId !== text(pack?.id,180))) {
      const error = new Error('Droits acquis incohérents.'); error.code='LICENSE_PAYMENT_INVALID'; throw error;
    }
    const legacyLicenseRecord = !acceptance;
    if (!acceptance) {
      await ensureLegacyDownload({ rootUserId, accountId, pack, trackId, resourceId });
    }

    const snapshot = acceptance
      ? await store.findOne({ recordType: "LICENSE_SNAPSHOT", id: acceptance.licenseSnapshotId })
      : null;
    if (acceptance && !snapshot) {
      const error = new Error("La version historique de la licence est introuvable.");
      error.code = "LICENSE_SNAPSHOT_MISSING";
      throw error;
    }
    const downloadId = makeId("download");
    const licenseReceiptId = makeId("license_receipt");
    const rawToken = crypto.randomBytes(32).toString("hex");
    const tokenHash = sha256(rawToken);
    const createdAt = nowIso();
    const files = fileEvidenceForItem(pack, trackId, resourceId);

    const receipt = await store.insert({
      recordType: "LICENSE_RECEIPT",
      id: licenseReceiptId,
      licenseReceiptId,
      downloadId,
      userId: text(rootUserId, 180) || null,
      accountId: text(accountId, 180),
      artistId: text(pack?.accountId || pack?.artistAccountId || pack?.artistId, 180) || null,
      packId: text(pack?.id, 180),
      packTitleSnapshot: text(pack?.title || pack?.name, 240),
      trackId: text(trackId, 180) || null,
      resourceId: text(resourceId, 180) || null,
      resourceTitleSnapshot: resourceId
        ? text((pack?.resources || []).find((item) => String(item?.id || "") === String(resourceId))?.title || (pack?.resources || []).find((item) => String(item?.id || "") === String(resourceId))?.originalName, 240)
        : null,
      trackTitleSnapshot: trackId
        ? text((pack?.tracks || []).find((item) => String(item?.id || "") === String(trackId))?.title, 240)
        : null,
      acceptanceId: acceptance?.acceptanceId || null,
      licenseVersion: acceptance?.licenseVersion || null,
      packLicenseId: acceptance?.packLicenseId || snapshot?.packLicenseId || null,
      packLicenseVersion: acceptance?.packLicenseVersion || snapshot?.packLicenseVersion || null,
      licenseHash: acceptance?.licenseHash || null,
      licenseSnapshotId: acceptance?.licenseSnapshotId || null,
      licenseTextSnapshot: snapshot?.licenseText || null,
      ...(environment === 'local' && paidGrant ? {paidGrantId:paidGrant.id, purchaseDuration:paidGrant.term, licenseValidFrom:paidGrant.paidAt, licenseExpiresAt:paidGrant.expiresAt, durationRule:paidGrant.rule,effectiveLicenseText:paidGrant.effectiveLicenseText,effectiveLicenseHash:paidGrant.effectiveLicenseHash} : {}),
      files,
      originalFileHash: files.length === 1 ? files[0].originalFileHash : null,
      originalFileHashes: files,
      legacyLicenseRecord,
      source: text(source, 80),
      tokenHash,
      tokenExpiresAt: new Date(Date.now() + DOWNLOAD_TOKEN_TTL_MS).toISOString(),
      status: "PREPARED",
      preparedAt: createdAt,
      deliveredAt: null,
      createdAt
    });

    if (acceptance && !acceptance.firstDownloadId) {
      await store.updateById(acceptance.id, { firstDownloadId: downloadId });
    }

    await audit("DOWNLOAD_PREPARED", {
      userId: receipt.userId,
      accountId: receipt.accountId,
      artistId: receipt.artistId,
      packId: receipt.packId,
      trackId: receipt.trackId,
      resourceId: receipt.resourceId,
      downloadId,
      licenseReceiptId,
      acceptanceId: receipt.acceptanceId,
      legacyLicenseRecord,
      createdAt
    });

    return { receipt, token: rawToken };
  }

  async function inspectDownloadToken(rawToken) {
    const tokenHash = sha256(text(rawToken, 200));
    const receipt = await store.findOne({ recordType: "LICENSE_RECEIPT", tokenHash });
    if (!receipt) return { ok: false, code: "DOWNLOAD_TOKEN_INVALID" };
    if (new Date(receipt.tokenExpiresAt || 0).getTime() < Date.now()) {
      return { ok: false, code: "DOWNLOAD_TOKEN_EXPIRED", receipt };
    }
    if (receipt.deliveredAt) {
      return { ok: false, code: "DOWNLOAD_TOKEN_USED", receipt };
    }
    return { ok: true, receipt };
  }

  async function consumeDownloadToken(rawToken) {
    if (environment === "local" && typeof store.consumeToken === "function") return store.consumeToken(rawToken);
    const inspected = await inspectDownloadToken(rawToken);
    if (!inspected.ok) return inspected;
    const receipt = inspected.receipt;

    const deliveredAt = nowIso();
    const next = await store.consumeTokenAtomically(receipt, deliveredAt);
    if (!next) return {ok:false, code:"DOWNLOAD_TOKEN_USED"};
    await audit("DOWNLOAD_DELIVERED", {
      userId: receipt.userId,
      accountId: receipt.accountId,
      artistId: receipt.artistId,
      packId: receipt.packId,
      trackId: receipt.trackId,
      downloadId: receipt.downloadId,
      licenseReceiptId: receipt.licenseReceiptId,
      createdAt: deliveredAt
    });
    return { ok: true, receipt: next };
  }

  async function createIncident(input = {}) {
    const incidentId = makeId("rights_incident");
    const incidentType = INCIDENT_TYPES.includes(String(input.incidentType || ""))
      ? String(input.incidentType)
      : "UNAUTHORIZED_MUSIC_REPUBLICATION";
    const createdAt = nowIso();
    const externalUrl = text(input.externalUrl, 1200);
    if (externalUrl && !/^https?:\/\//i.test(externalUrl)) {
      throw new Error("L’URL externe doit commencer par http:// ou https://.");
    }
    const record = await store.insert({
      recordType: "RIGHTS_INCIDENT",
      id: incidentId,
      incidentId,
      incidentType,
      reportedUserId: text(input.reportedUserId, 180) || null,
      reportedAccountId: text(input.reportedAccountId, 180) || null,
      reporterUserId: text(input.reporterUserId, 180) || null,
      reporterAccountId: text(input.reporterAccountId, 180) || null,
      artistId: text(input.artistId, 180) || null,
      packId: text(input.packId, 180),
      trackId: text(input.trackId, 180) || null,
      downloadId: text(input.downloadId, 220) || null,
      externalPlatform: text(input.externalPlatform, 120),
      externalUrl,
      reason: text(input.reason, 1000),
      evidence: Array.isArray(input.evidence)
        ? input.evidence.map((item) => text(item, 1200)).filter(Boolean).slice(0, 20)
        : [text(input.evidence, 1200)].filter(Boolean),
      ...(environment === "local" && input.reportProof ? {reportProof:input.reportProof}:{}),
      status: "PENDING",
      createdAt,
      reviewedAt: null,
      reviewedBy: null,
      reviewNotes: ""
    });
    await audit("RIGHTS_INCIDENT_CREATED", {
      incidentId,
      reporterUserId: record.reporterUserId,
      reporterAccountId: record.reporterAccountId,
      artistId: record.artistId,
      packId: record.packId,
      trackId: record.trackId,
      createdAt
    });
    return record;
  }

  async function reviewIncident(incidentId, { status, reviewedBy, reviewNotes = "" }) {
    const targetStatus = text(status, 40).toUpperCase();
    if (!INCIDENT_STATUSES.includes(targetStatus) || targetStatus === "PENDING") {
      throw new Error("Statut d’incident invalide.");
    }
    const incident = await store.findOne({ recordType: "RIGHTS_INCIDENT", incidentId: text(incidentId, 220) });
    if (!incident) throw new Error("Incident introuvable.");
    const reviewedAt = nowIso();
    const updated = await store.updateById(incident.id, {
      status: targetStatus,
      reviewedAt,
      reviewedBy: text(reviewedBy, 180) || "founder",
      reviewNotes: text(reviewNotes, 1200)
    });
    await audit("RIGHTS_INCIDENT_REVIEWED", {
      incidentId: incident.incidentId,
      status: targetStatus,
      reviewedBy: updated.reviewedBy,
      createdAt: reviewedAt
    });
    return updated;
  }

  async function createSanction({ incidentId, accountId, userId = null, level, reason, appliedBy, durationDays = null }) {
    const safeLevel = text(level, 50).toUpperCase();
    if (!SANCTION_LEVELS.includes(safeLevel)) throw new Error("Niveau de sanction invalide.");
    const incident = await store.findOne({ recordType: "RIGHTS_INCIDENT", incidentId: text(incidentId, 220) });
    if (!incident) throw new Error("Incident introuvable.");
    if (incident.status !== "CONFIRMED") {
      throw new Error("Une sanction de licence exige un incident confirmé humainement.");
    }
    if (incident.reportedAccountId && String(incident.reportedAccountId) !== String(accountId || "")) {
      throw new Error("La sanction ne correspond pas au compte signalé par cet incident.");
    }
    const appliedAt = nowIso();
    const sanctionId = makeId("license_sanction");
    const record = await store.insert({
      recordType: "LICENSE_SANCTION",
      id: sanctionId,
      sanctionId,
      incidentId: incident.incidentId,
      accountId: text(accountId, 180),
      userId: text(userId, 180) || null,
      level: safeLevel,
      reason: text(reason, 1200),
      appliedAt,
      appliedBy: text(appliedBy, 180) || "founder",
      durationDays: safeLevel === "TEMPORARY_SUSPENSION" ? Number(durationDays || 7) : null,
      status: "ACTIVE",
      createdAt: appliedAt
    });
    await audit("LICENSE_SANCTION_APPLIED", {
      incidentId: incident.incidentId,
      sanctionId,
      accountId: record.accountId,
      level: safeLevel,
      appliedBy: record.appliedBy,
      createdAt: appliedAt
    });
    return record;
  }

  async function accountEvidence(accountId, userId = null) {
    const id = text(accountId, 180);
    const records = await store.find({ accountId: id }, { limit: 300 });
    const reporterRecords = await store.find({ reporterAccountId: id }, { limit: 100 });
    const reportedRecords = await store.find({ reportedAccountId: id }, { limit: 100 });
    const incidents = [...records, ...reporterRecords, ...reportedRecords]
      .filter((item, index, all) => item.recordType === "RIGHTS_INCIDENT" && all.findIndex((x) => x.id === item.id) === index)
      .slice(0, 50);
    return {
      currentLicenseVersion: CURRENT_LICENSE_VERSION,
      downloads: records.filter((item) => item.recordType === "LICENSE_RECEIPT").slice(0, 50),
      acceptances: records.filter((item) => item.recordType === "LICENSE_ACCEPTANCE").slice(0, 50),
      legacyDownloads: records.filter((item) => item.recordType === "LEGACY_DOWNLOAD").slice(0, 50),
      incidents,
      sanctions: records.filter((item) => item.recordType === "LICENSE_SANCTION").slice(0, 50),
      userId: text(userId, 180) || null
    };
  }

  async function acceptedLicensesForAccount(accountId) {
    const id = text(accountId, 180);
    if (!id) return [];
    const acceptances = await store.find({ recordType: "LICENSE_ACCEPTANCE", accountId: id }, { limit: 300 });
    return Promise.all(acceptances.map(async acceptance => {
      const snapshot = await store.findOne({ recordType: "LICENSE_SNAPSHOT", id: acceptance.licenseSnapshotId });
      return {
        acceptanceId: acceptance.acceptanceId,
        packId: acceptance.packId,
        trackId: acceptance.trackId,
        resourceId: acceptance.resourceId,
        acceptedAt: acceptance.acceptedAt,
        licenseHash: acceptance.licenseHash,
        packLicenseVersion: acceptance.packLicenseVersion,
        licenseTextSnapshot: snapshot?.licenseText || null,
        integrity: snapshot && snapshot.licenseHash === acceptance.licenseHash ? "OK" : "SNAPSHOT_MISSING_OR_MISMATCH"
      };
    }));
  }

  async function artistEvidence(artistId) {
    const id = text(artistId, 180);
    const records = await store.find({ artistId: id }, { limit: 500 });
    return {
      publications: records.filter((item) => item.recordType === "PACK_PUBLICATION_EVIDENCE"),
      rightsDeclarations: records.filter((item) => item.recordType === "RIGHTS_DECLARATION"),
      downloads: records.filter((item) => item.recordType === "LICENSE_RECEIPT"),
      incidents: records.filter((item) => item.recordType === "RIGHTS_INCIDENT"),
      audit: records.filter((item) => item.recordType === "AUDIT_EVENT")
    };
  }

  async function migrateLegacyDownloads({ rootUsers = [], packs = [] } = {}) {
    let observed = 0;
    for (const rootUser of Array.isArray(rootUsers) ? rootUsers : []) {
      for (const account of Array.isArray(rootUser?.accounts) ? rootUser.accounts : []) {
        const accountId = text(account?.accountId || account?.id, 180);
        if (!accountId) continue;
        for (const packId of Array.isArray(account?.downloadedPacks) ? account.downloadedPacks : []) {
          const pack = packs.find((item) => String(item?.id || "") === String(packId));
          if (!pack) continue;
          await ensureLegacyDownload({ rootUserId: rootUser?.id || rootUser?._id, accountId, pack, trackId: null });
          observed += 1;
        }
        for (const trackId of Array.isArray(account?.downloadedTracks) ? account.downloadedTracks : []) {
          const pack = packs.find((item) => Array.isArray(item?.tracks) && item.tracks.some((track) => String(track?.id || "") === String(trackId)));
          if (!pack) continue;
          await ensureLegacyDownload({ rootUserId: rootUser?.id || rootUser?._id, accountId, pack, trackId });
          observed += 1;
        }
      }
    }
    return { observed };
  }

  async function getIncident(incidentId) {
    return store.findOne({ recordType: "RIGHTS_INCIDENT", incidentId: text(incidentId, 220) });
  }

  async function findReceiptByDownloadId(downloadId) {
    return store.findOne({ recordType: "LICENSE_RECEIPT", downloadId: text(downloadId, 220) });
  }

  async function recordsByType(recordType, limit = 200, statuses = null) {
    const filter = { recordType };
    if (recordType === "RIGHTS_INCIDENT" && Array.isArray(statuses) && statuses.length) {
      filter.status = { $in: statuses.filter(status => INCIDENT_STATUSES.includes(status)) };
    }
    return store.find(filter, { limit });
  }

  return {
    constants: {
      CURRENT_LICENSE_VERSION,
      RIGHTS_DECLARATION_VERSION,
      LEGAL_TEXT_REVIEW_REQUIRED,
      FINGERPRINT_STATUS,
      THIRD_PARTY_RIGHTS,
      RIGHTS_MANAGEMENT,
      normalizeTrackRights,
      packRequiresRightsReview,
      INCIDENT_STATUSES,
      SANCTION_LEVELS,
      INCIDENT_TYPES
    },
    init: () => store.init(),
    archiveLicense,
    recordRightsDeclaration,
    recordPublication,
    recordAcceptance,
    findLatestAcceptance,
    ensureLegacyDownload,
    prepareDownload,
    inspectDownloadToken,
    consumeDownloadToken,
    createIncident,
    reviewIncident,
    createSanction,
    accountEvidence,
    acceptedLicensesForAccount,
    artistEvidence,
    migrateLegacyDownloads,
    getIncident,
    findReceiptByDownloadId,
    recordsByType,
    audit
  };
}

module.exports = {
  EvidenceStore,
  CURRENT_LICENSE_VERSION,
  RIGHTS_DECLARATION_VERSION,
  LEGAL_TEXT_REVIEW_REQUIRED,
  FINGERPRINT_STATUS,
  THIRD_PARTY_RIGHTS,
  RIGHTS_MANAGEMENT,
  normalizeTrackRights,
  packRequiresRightsReview,
  INCIDENT_STATUSES,
  SANCTION_LEVELS,
  INCIDENT_TYPES,
  buildCanonicalLicenseText,
  buildLicenseSnapshot,
  hashFileSha256,
  createLicenseProtection
};
