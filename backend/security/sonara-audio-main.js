"use strict";
const crypto = require("node:crypto");
const WORKER_ORIGIN = "https://sonara-audio-main.luca-dida17.workers.dev";
function createMainPreviewSigner(env = process.env, clock = Date.now) {
  // Fail closed; MAIN only, explicit opt-in, no arbitrary redirect target.
  const secret = env.AUDIO_SONARA_SECRET;
  if (env.AUDIO_SONARA_ENABLED !== "true" || env.R2_BUCKET_NAME !== "sonara-pack" ||
      !/^[a-f0-9]{64}$/i.test(secret || "") ||
      String(env.AUDIO_SONARA_URL || "").replace(/\/$/, "") !== WORKER_ORIGIN) return null;
  return (hash) => {
    if (!/^[a-f0-9]{64}$/.test(hash)) return "";
    const exp = Math.floor(clock()/1000) + 240;
    const sig = crypto.createHmac("sha256", secret)
      .update(`sonara-main-preview-v1\n${hash}\n${exp}`).digest("hex");
    return `${WORKER_ORIGIN}/preview/${hash}?exp=${exp}&sig=${sig}`;
  };
}
module.exports = { createMainPreviewSigner };
