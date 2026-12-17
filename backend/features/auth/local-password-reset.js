"use strict";

const crypto = require("node:crypto");
const { createRateLimiter } = require("../../security/api-hardening");
const { hashPassword, verifyPassword } = require("../../security/account-security");

const TTL = 10 * 60_000;
const COOLDOWN = 60_000;
const MAX_ATTEMPTS = 5;
const MAX_ENTRIES = 2000;
const START_MESSAGE = "Si cette adresse est associée à un compte éligible, un code y sera envoyé.";
const CODE_ERROR = "Code incorrect ou expiré. Demandez un nouveau code.";

const HISTORY_LIMIT = 3;
const STORED_HASH = /^scrypt-v1\$[a-f0-9]{32}\$[a-f0-9]{128}$/i;
const previousHashes = account => (Array.isArray(account.passwordHistory) ? account.passwordHistory : [])
  .slice(0, HISTORY_LIMIT).filter(value => typeof value === "string" && STORED_HASH.test(value));
function wasPasswordUsed(password, account) {
  return verifyPassword(password, account.password) || previousHashes(account).some(hash => verifyPassword(password, hash));
}
function changeLocalPassword(account, password) {
  const prior = account.password;
  const oldHash = typeof prior === "string" && prior ? (STORED_HASH.test(prior) ? prior : hashPassword(prior)) : null;
  account.passwordHistory = [oldHash, ...previousHashes(account)].filter(Boolean).slice(0, HISTORY_LIMIT);
  account.password = hashPassword(password);
}

function registerLocalPasswordReset(app, { readUsers, writeUsers, findUsers = readUsers, saveAccount = (_previous, _account, users) => writeUsers(users), sendCode, now = Date.now }) {
  const secret = crypto.randomBytes(32);
  const pending = new Map();
  const cooldowns = new Map();
  const startLimit = createRateLimiter({ limit: 6, windowMs: TTL });
  const finishLimit = createRateLimiter({ limit: 15, windowMs: TTL });
  const previewLimit = createRateLimiter({ limit: 24, windowMs: TTL });
  const normalize = (value) => typeof value === "string" ? value.trim().toLowerCase() : "";
  const mailFrom = (value) => {
    const mail = normalize(value);
    return mail.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail) ? mail : "";
  };
  const lookup = (users, mail) => {
    const matches = users.flatMap(root => Array.isArray(root.accounts) ? root.accounts : [])
      .filter(account => normalize(account?.mail) === mail);
    const account = matches.length === 1 ? matches[0] : null;
    return normalize(account?.status) === "approved" && account.password ? account : null;
  };
  const identity = account => String(account.accountId || account.id || "");
  const digest = (mail, code) => crypto.createHmac("sha256", secret).update(mail + ":" + code).digest();
  const failCode = res => res.status(400).json({ success: false, reason: "RESET_CODE_INVALID", message: CODE_ERROR });
  const noStore = (_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); };

  app.post("/api/auth/password-reset/start", noStore, startLimit, (req, res) => {
    const mail = mailFrom(req.body?.mail);
    if (!mail) return res.status(400).json({ success: false, message: "Vérifiez votre adresse e-mail." });
    const time = now();
    for (const [key, expiresAt] of cooldowns) if (expiresAt <= time) cooldowns.delete(key);
    for (const [key, item] of pending) if (item.expiresAt <= time) pending.delete(key);
    if (!cooldowns.has(mail) && cooldowns.size < MAX_ENTRIES) {
      cooldowns.set(mail, time + COOLDOWN);
      Promise.resolve().then(() => findUsers(mail)).then(users => {
        const account = lookup(users, mail);
        if (account && identity(account) && (pending.has(mail) || pending.size < MAX_ENTRIES)) {
          const code = String(crypto.randomInt(100000, 1000000));
          const challenge = {
            accountId: identity(account), passwordVersion: account.password,
            digest: digest(mail, code), expiresAt: time + TTL, attempts: 0,
          };
          pending.set(mail, challenge);
          // Keep the response identical whether or not an account is eligible.
          Promise.resolve().then(() => sendCode(mail, code)).catch(() => {
            if (pending.get(mail) === challenge) pending.delete(mail);
            console.warn("Échec d'envoi d'un e-mail de réinitialisation.");
          });
        }
      }).catch(() => {
        console.warn("Réinitialisation : lecture du compte indisponible.");
      });
    }
    return res.json({ success: true, message: START_MESSAGE });
  });

  async function checkCandidate(req, res, preview) {
    const mail = mailFrom(req.body?.mail);
    const { code, password } = req.body || {};
    if (!mail || typeof code !== "string" || !/^\d{6}$/.test(code)) return failCode(res);
    if (typeof password !== "string" || password.length < 8 || password.length > 128 ||
        !/\d/.test(password) || !password.trim()) {
      return res.status(400).json({ success: false, message: "Choisissez 8 à 128 caractères, dont au moins un chiffre." });
    }
    const challenge = pending.get(mail);
    if (!challenge || challenge.expiresAt <= now()) {
      pending.delete(mail);
      return failCode(res);
    }
    if (!preview) challenge.attempts++;
    if (!crypto.timingSafeEqual(challenge.digest, digest(mail, code))) {
      if (preview && challenge.lastInvalidPreview !== code) {
        challenge.lastInvalidPreview = code;
        challenge.attempts++;
      }
      if (challenge.attempts >= MAX_ATTEMPTS) pending.delete(mail);
      return failCode(res);
    }
    const users = await findUsers(mail);
    if (pending.get(mail) !== challenge || challenge.expiresAt <= now()) return failCode(res);
    const account = lookup(users, mail);
    if (!account || identity(account) !== challenge.accountId || account.password !== challenge.passwordVersion) {
      pending.delete(mail);
      return failCode(res);
    }
    if (preview) {
      challenge.previews = (challenge.previews || 0) + 1;
      if (challenge.previews > 16)
        return res.status(429).json({ success: false, reason: "PREVIEW_LIMIT", message: "Vérification automatique indisponible. Validez le formulaire pour continuer." });
    }
    if (wasPasswordUsed(password, account)) {
      if (challenge.attempts >= MAX_ATTEMPTS) pending.delete(mail);
      return res.status(400).json({ success: false, reason: "PASSWORD_REUSED", message: "Ce mot de passe a déjà été utilisé. Choisissez-en un nouveau." });
    }
    if (preview) return res.json({ success: true });
    pending.delete(mail);
    changeLocalPassword(account, password);
    account.authSessions = [];
    account.updatedAt = new Date(now()).toISOString();
    if ((await saveAccount(challenge.passwordVersion, account, users)) === false) return failCode(res);
    return res.json({ success: true, message: "Mot de passe réinitialisé. Vous pouvez vous reconnecter." });
  }
  app.post("/api/auth/password-reset/check", noStore, previewLimit, (req, res) => checkCandidate(req, res, true));
  app.post("/api/auth/password-reset/finish", noStore, finishLimit, (req, res) => checkCandidate(req, res, false));
}

module.exports = { registerLocalPasswordReset, wasPasswordUsed, changeLocalPassword };
