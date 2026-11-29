"use strict";

// Deployment switches accept only the literal boolean text true.
function launchFlag(value) {
  return String(value || "").trim() === "true";
}

function isV1Launched(environment) {
  // MAIN remains locked until the commercial release has been validated.
  return environment !== "main" && launchFlag(process.env.V1_LANCEMENT);
}

function createV2Policy({ environment } = {}) {
  const env = String(environment || "local")
    .trim()
    .toLowerCase();
  // IMPORTANT: this is the OFFICIAL V2 launch switch, not a preparation switch.
  // While false, PRE-V1 and V1 must not expose Sonara Sync or the Artist Store.
  const launched = isV1Launched(env) && launchFlag(process.env.V2_LANCEMENT);

  const state = Object.freeze({
    environment: env,
    enabled: launched,
    phase: launched ? "LAUNCHED" : "PREPARATION",
    version: launched ? "V2" : "PRE_V2",
    syncEnabled: launched,
    storeEnabled: launched,
  });

  function publicState() {
    return state;
  }

  return Object.freeze({
    ...state,
    publicState,
  });
}

module.exports = {
  createV2Policy,
  isV1Launched,
};
