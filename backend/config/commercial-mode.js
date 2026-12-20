"use strict";

const COMMERCIAL_MODES = Object.freeze({
  PRE_V1: "PRE_V1",
  COMMERCIAL: "COMMERCIAL",
});

const { createV2Policy, isV1Launched } = require("./v2-mode");
const V2_STORE_CONTENT_TYPES = Object.freeze(new Set(["midi", "daw"]));
// Compatibility alias for existing callers. These formats now belong to V2.
const V1_CONTENT_TYPES = V2_STORE_CONTENT_TYPES;

function normalizeCommercialMode(value) {
  const normalized = String(value || "")
    .trim()
    .toUpperCase();
  return normalized === COMMERCIAL_MODES.COMMERCIAL
    ? COMMERCIAL_MODES.COMMERCIAL
    : COMMERCIAL_MODES.PRE_V1;
}

function createCommercialPolicy({ environment, paymentSwitch = true } = {}) {
  const env = String(environment || "local")
    .trim()
    .toLowerCase();
  // MAIN must remain PRE_V1 even when a deployment variable is misconfigured.
  const mode =
    isV1Launched(env)
      ? COMMERCIAL_MODES.COMMERCIAL
      : COMMERCIAL_MODES.PRE_V1;
  const commercialRequested = mode === COMMERCIAL_MODES.COMMERCIAL;
  const paymentsActive = Boolean(
    env !== "main" && commercialRequested && paymentSwitch,
  );

  const storeEnabled = paymentsActive && createV2Policy({ environment: env }).storeEnabled;

  const state = Object.freeze({
    environment: env,
    // Phase V1 post-lancement. La production Pré-V1 reste verrouillée.
    libraryContinuityEnabled: (env === "local" || (env === "test" && commercialRequested)) &&
      String(process.env.UPDATE_V1 || "").trim() === "true",
    mode,
    paymentsActive,
    bankAccessible: paymentsActive,
    stripeEnabled: paymentsActive,
    checkoutEnabled: paymentsActive,
    freeAcquisitionEnabled: mode === COMMERCIAL_MODES.PRE_V1,
    bankRequiredForPackCreation: paymentsActive,
    storeEnabled,
  });

  function isV1ContentType(contentType) {
    return V1_CONTENT_TYPES.has(
      String(contentType || "audio")
        .trim()
        .toLowerCase(),
    );
  }

  function canAccessContentType(contentType) {
    return state.storeEnabled || !isV1ContentType(contentType);
  }

  function publicState() {
    return {
      ...state,
      paymentRequired: paymentsActive,
    };
  }

  function blockStripeApi(_req, res, next) {
    if (state.stripeEnabled) return next();

    return res.status(503).json({
      success: false,
      code: "COMMERCIAL_MODE_BLOCKED",
      message: "Les paiements seront disponibles lors du lancement commercial.",
    });
  }

  return Object.freeze({
    ...state,
    publicState,
    blockStripeApi,
    isV1ContentType,
    canAccessContentType,
  });
}

module.exports = {
  COMMERCIAL_MODES,
  V1_CONTENT_TYPES,
  V2_STORE_CONTENT_TYPES,
  normalizeCommercialMode,
  createCommercialPolicy,
};
