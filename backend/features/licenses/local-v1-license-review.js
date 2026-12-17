"use strict";

// LOCAL V1 review. Optional platform terms leave historical license snapshots unchanged.
const crypto = require("node:crypto");
const { normalizePackLicense, packLicenseChanged, PERMISSION_KEYS, RESTRICTION_KEYS, validLicensePlatforms } = require("./pack-license");
const enabled = policy => policy?.environment === "local" && policy?.mode === "COMMERCIAL";
const validation = require("../../../app/js/creator/packs/license-validation");
const digest = value => crypto.createHash("sha256").update(JSON.stringify(normalizePackLicense(value))).digest("hex");
const REVIEW_ERROR = "Vérifiez les autorisations et interdictions de la licence : elles se contredisent.";
const REVIEW_PENDING = "Licence personnalisée envoyée en modération.";
const REVIEW_REQUIRED = "Cette licence doit être vérifiée par la modération avant validation.";
const REVIEW_STALE = "La licence a changé. Rechargez la demande de modération.";
const REVIEW_NOTE = "Indiquez le résultat de la vérification de la licence.";

function assessLicense(value) {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const license = normalizePackLicense(source);
  const issues = [];
  if (!value || typeof value !== "object" || Array.isArray(value)) issues.push({code:"INVALID_LICENSE"});
  if (source.customTerms !== undefined && typeof source.customTerms !== "string") issues.push({code:"INVALID_CUSTOM_TEXT",field:"customTerms"});
  for (const field of ["customPermissions","customRestrictions"]) {
    const v = source[field];
    if (v !== undefined && typeof v !== "string" && (!Array.isArray(v) || v.some(item => typeof item !== "string"))) issues.push({code:"INVALID_CUSTOM_TEXT",field});
  }
  for (const [field, keys] of [["permissions", PERMISSION_KEYS], ["restrictions", RESTRICTION_KEYS]]) {
    const map = source[field];
    if (map === undefined) continue;
    if (!map || typeof map !== "object" || Array.isArray(map)) { issues.push({code:"INVALID_BOOLEAN_MAP", field}); continue; }
    for (const key of keys) if (Object.hasOwn(map,key) && typeof map[key] !== "boolean") issues.push({code:"INVALID_BOOLEAN", field, key});
  }
  if (source.creditRequired !== undefined && typeof source.creditRequired !== "boolean") issues.push({code:"INVALID_BOOLEAN", field:"creditRequired"});
  if (source.allowedPlatforms !== undefined && !validLicensePlatforms(source.allowedPlatforms))
    issues.push({code:"INVALID_LICENSE_PLATFORMS", field:"allowedPlatforms"});
  const p = license.permissions;
  issues.push(...validation.issues(license));
  const hasCustomText = Boolean(license.customTerms || license.customPermissions.length || license.customRestrictions.length);
  // Ads may be commercial without direct monetization. Human review, not a false hard contradiction.
  const ambiguous = p.advertising && !p.monetization;
  return { valid: issues.length === 0, issues, requiresLicenseReview: hasCustomText || ambiguous, hasCustomText, ambiguous, license };
}
function makeReview(license, scope, now = new Date().toISOString()) {
  return { id: crypto.randomUUID(), scope, status:"pending", license:normalizePackLicense(license,{includeInternal:true}), hash:digest(license), requestedAt:now };
}
function reviewForPack(pack) {
  if (!pack || pack.moderationHidden === true) return null;
  const status = String(pack.status || "").toLowerCase();
  if (!["approved","pending"].includes(status)) return null;
  if (pack.localV1LicenseReview?.status === "pending") return pack.localV1LicenseReview;
  // Existing pending custom licenses must not bypass the new review. Existing published licenses are not retroactively changed.
  if (status === "pending" && assessLicense(pack.license).requiresLicenseReview &&
      !(pack.localV1LicenseReviewDecision?.status === "approved" && pack.localV1LicenseReviewDecision.hash === digest(pack.license))) {
    const hash = digest(pack.license);
    return { id:`legacy-${crypto.createHash("sha256").update(String(pack.id)+":"+hash+":"+String(pack.submittedAt||"")).digest("hex")}`, scope:"publication", status:"pending", license:normalizePackLicense(pack.license,{includeInternal:true}), hash, requestedAt:pack.submittedAt || null };
  }
  return null;
}
function decisionCheck(pack, body = {}, status) {
  if (!["approved","rejected"].includes(status)) return {ok:true,review:null};
  if (!pack || (pack.moderationHidden === true && status === "approved")) return {ok:false,code:"LICENSE_REVIEW_STALE",message:REVIEW_STALE};
  const review = reviewForPack(pack) || (status === "approved" && !["approved","pending"].includes(String(pack.status||"").toLowerCase()) ? reviewForPack({...pack,status:"pending"}) : null);
  if (!review) {
    if (body.licenseReviewId) return {ok:false,code:"LICENSE_REVIEW_STALE",message:REVIEW_STALE};
    // Contradictory old pending licenses must be corrected before approval.
    if (status === "approved" && !assessLicense(pack.license || normalizePackLicense(null)).valid) return {ok:false,code:"LICENSE_CONTRADICTION",message:REVIEW_ERROR};
    return {ok:true,review:null};
  }
  if (!body.licenseReviewId) return {ok:false,code:"LICENSE_REVIEW_REQUIRED",message:REVIEW_REQUIRED};
  if (body.licenseReviewId !== review.id || review.hash !== digest(review.license) ||
      (review.scope === "publication" && review.hash !== digest(pack.license))) return {ok:false,code:"LICENSE_REVIEW_STALE",message:REVIEW_STALE};
  if (String(body.reason || "").trim().length < 10) return {ok:false,code:"LICENSE_REVIEW_NOTE_REQUIRED",message:REVIEW_NOTE};
  if (status === "approved" && !assessLicense(review.license).valid) return {ok:false,code:"LICENSE_CONTRADICTION",message:REVIEW_ERROR};
  return {ok:true,review};
}
function stripReview(pack) {
  const result = {...pack};
  delete result.localV1LicenseReview;
  delete result.localV1LicenseReviewDecision;
  delete result.requiresLicenseReview;
  delete result.licenseReview;
  delete result.localV1LicenseReviewEnabled;
  return result;
}
module.exports = { enabled, sameTerms:(a,b)=>!packLicenseChanged(a,b), assessLicense, makeReview, reviewForPack, decisionCheck, digest, stripReview, REVIEW_ERROR, REVIEW_PENDING, REVIEW_REQUIRED, REVIEW_STALE };
