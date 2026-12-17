"use strict";
const crypto = require("node:crypto");

function privateAppealSummary(row) {
  const final = row.active === false && Boolean(row.decidedAt || row.finalDecision || row.finalResponse);
  const outcome = String(row.finalDecision || "").toLowerCase();
  return {
    state: !final ? "pending" : ["accept", "accepted", "approve", "approved"].includes(outcome) ? "accepted"
      : ["reject", "rejected", "deny", "denied", "refused"].includes(outcome) ? "rejected" : "decided",
    submittedAt: row.submittedAt || row.createdAt || null,
    message: typeof row.message === "string" ? row.message : "",
    response: final && typeof row.finalResponse === "string" ? row.finalResponse : ""
  };
}

function registerAppealHistory(app, { resolveIdentity, listForAccount }) {
  app.get("/api/appeals/mine", async (req, res) => {
    res.set("Cache-Control", "private, no-store");
    try {
      const id = String(await resolveIdentity(req) || "").trim();
      if (!id) return res.status(401).json({ success: false });
      const records = await listForAccount(id);
      const items = records.filter(row => row?.appealSubmitted === true && String(row.accountId) === id)
        .sort((a,b) => String(b.submittedAt || b.createdAt || "").localeCompare(String(a.submittedAt || a.createdAt || "")))
        .slice(0,100).map(privateAppealSummary);
      return res.json({ success: true, items });
    } catch {
      return res.status(500).json({ success: false });
    }
  });
}

// TEST predates the shared account gateway. This token is valid only for the history route.
function createTestAppealSessions(findAccount) {
  const sessions = new Map();
  const ttl = 60 * 60 * 1000;
  const digest = value => crypto.createHash("sha256").update(value).digest("hex");
  const accountId = account => String(account?.accountId || account?.id || "").trim();
  const approved = account => String(account?.status || "").toLowerCase() === "approved" &&
    !account.bannedAt && account.permanentlyBanned !== true && account.permanentBan !== true;
  const revision = account => digest(JSON.stringify([account.password, account.passwordHash, account.updatedAt, account.moderatedAt]));
  function tokenKey(req) {
    const raw = /^Bearer ([a-f0-9]{64})$/i.exec(String(req.headers.authorization || ""))?.[1];
    return raw ? digest(raw) : null;
  }
  return {
    issue(account) {
      const id = accountId(account);
      if (!id || !approved(account)) return undefined;
      const now = Date.now();
      if (sessions.size >= 4096) {
        for (const [key, record] of sessions) if (record.expiresAt <= now) sessions.delete(key);
        if (sessions.size >= 4096) sessions.delete(sessions.keys().next().value);
      }
      const token = crypto.randomBytes(32).toString("hex");
      sessions.set(digest(token), { id, revision: revision(account), expiresAt: now + ttl });
      return token;
    },
    async resolve(req) {
      const key = tokenKey(req);
      const entry = sessions.get(key);
      if (!entry || entry.expiresAt <= Date.now()) { sessions.delete(key); return null; }
      const account = (await findAccount(entry.id))?.account;
      if (!approved(account) || accountId(account) !== entry.id || revision(account) !== entry.revision) {
        sessions.delete(key);
        return null;
      }
      return entry.id;
    },
    revoke(req) { sessions.delete(tokenKey(req)); }
  };
}

module.exports = { registerAppealHistory, createTestAppealSessions };