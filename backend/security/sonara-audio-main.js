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
// Only keys coming from the entitled catalogue entry may be sealed. Never sign a client-supplied key.
function fullAudioKeyAllowed(key) {
  if (typeof key !== "string" || !key || key.length > 512 || key.includes("..") || /[\x00-\x1f?#\\]/.test(key)) return false;
  return /^derived\/listening-v1\/[a-f0-9]{64}\.mp3$/.test(key) ||
    /^(?:tracks\/audio\/)?[^/]+\.(?:mp3|wav|flac|ogg|m4a|aac|aiff?)$/i.test(key);
}
function createMainFullSigner(env = process.env, clock = Date.now) {
  if (!createMainPreviewSigner(env, clock) || env.AUDIO_SONARA_FULL_ENABLED !== "true") return null;
  const key = crypto.createHash("sha256").update("sonara-main-full-v1\0" + env.AUDIO_SONARA_SECRET).digest();
  return (objectKey) => {
    if (!fullAudioKeyAllowed(objectKey)) return "";
    const exp = Math.floor(clock()/1000) + 240;
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(Buffer.from(`sonara-main-full-v1\n${exp}`));
    const encrypted = Buffer.concat([cipher.update(objectKey,"utf8"),cipher.final()]);
    const token = Buffer.concat([iv, encrypted, cipher.getAuthTag()]).toString("base64url");
    return `${WORKER_ORIGIN}/full/${token}?exp=${exp}`;
  };
}
// New media routing is separately opt-in so Worker can be deployed first.
function edgeEnabled(env = process.env) {
  return !!createMainPreviewSigner(env) && env.AUDIO_SONARA_MEDIA_EDGE_ENABLED === "true";
}
function imageKeyAllowed(key) {
  return typeof key === "string" && key.length <= 512 && !key.includes("..") &&
    !/[\x00-\x1f?#\\]/.test(key) && /\.(?:png|jpe?g|webp|gif|avif)$/i.test(key) &&
    /^(?:(?:profiles|packs\/covers|tracks\/covers|resources\/covers)\/)?[^/.][^/]*$/i.test(key);
}
function zipKeyAllowed(key) {
  return typeof key === "string" && key.length <= 512 && !key.includes("..") &&
    !/[\x00-\x1f?#\\]/.test(key) && /^zips\/[^/]+(?:\/[^/]+)*\.zip$/i.test(key);
}
function edgeSignature(secret, purpose, value, expires) {
  return crypto.createHmac("sha256", secret).update(`sonara-main-${purpose}-v1\n${value}\n${expires}`).digest("hex");
}
function createMainMediaEdge(env = process.env, clock = Date.now) {
  if (!edgeEnabled(env)) return null;
  const secret = env.AUDIO_SONARA_SECRET;
  function sign(purpose, value) {
    const exp = Math.floor(clock()/1000) + 240;
    return `${WORKER_ORIGIN}/${purpose}/${value}?exp=${exp}&sig=${edgeSignature(secret,purpose,value,exp)}`;
  }
  return {
    image: key => imageKeyAllowed(key) ? sign("image",Buffer.from(key,"utf8").toString("base64url")) : "",
    download: token => /^[a-f0-9]{64}$/.test(token || "") ? sign("download",token) : "",
    verifyRedeem(token, expires, signature) {
      if (!/^[a-f0-9]{64}$/.test(token || "") || !/^\d{10}$/.test(expires || "") || !/^[a-f0-9]{64}$/.test(signature || "")) return false;
      const now = Math.floor(clock()/1000);
      if (Number(expires) <= now || Number(expires) > now+30) return false;
      return crypto.timingSafeEqual(Buffer.from(signature,"hex"),Buffer.from(edgeSignature(secret,"redeem",token,expires),"hex"));
    }
  };
}
module.exports = { createMainPreviewSigner, createMainFullSigner, fullAudioKeyAllowed, createMainMediaEdge, edgeEnabled, imageKeyAllowed, zipKeyAllowed };
