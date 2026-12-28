const dns = require("dns");
dns.setDefaultResultOrder("ipv4first");

const express = require("express");
const {
  hashPassword,
  verifyPassword,
  createAccountGate,
  findSession,
} = require("./backend/security/account-security");
const { installApiHardening } = require("./backend/security/api-hardening");
const { createPrivateMedia } = require("./backend/security/private-media");
const { createMainPreviewSigner, createMainFullSigner, createMainMediaEdge, zipKeyAllowed } = require("./backend/security/sonara-audio-main");
const {
  registerArtistLegalIdentityRoutes,
  artistLegalSummary,
} = require("./backend/features/creator/artist-legal-identity");
const { publicMidiPreview } = require("./backend/security/public-previews");
const {
  migrateLocalPasswords,
  migrateMongoPasswords,
} = require("./backend/security/password-migration");
const cors = require("cors");

const multer = require("multer");

const path = require("path");
const crypto = require("crypto");
const { pipeline } = require("stream/promises");
const { registerSonaraSyncEngine } = require("./sync-engine");
const {
  installDataProtection,
  rejectUnsafeJsonKeys,
  sanitizeAccountSecrets,
} = require("./backend/security/data-protection");
const {
  registerFounderFinance,
} = require("./backend/features/finance/founder-finance");
const { registerFounderReader } = require("./backend/features/growth/founder-reader");
const { registerFounderModerationReader } = require("./backend/features/growth/founder-moderation-reader");
const {
  buildPlatformGrowth,
  registerPlatformGrowth,
  applyPlatformReturnActivity,
  dayKey: platformGrowthDayKey,
} = require("./backend/features/growth/platform-growth");
const {
  registerOrganicVisibility,
} = require("./backend/features/growth/organic-visibility");
const {
  defaultPackLicense,
  normalizePackLicense,
  buildUpdatedPackLicense,
  appendPackLicenseHistory,
  licenseMetadata,
  licenseModerationSummary,
} = require("./backend/features/licenses/pack-license");
const {
  createLicenseProtection,
  hashFileSha256,
  FINGERPRINT_STATUS,
} = require("./backend/features/licenses/license-protection");
const humanCreationModeration = require("./backend/features/moderation/human-creation");
const {prepareCreatorPackReport} = require("./backend/features/moderation/creator-pack-report");
const {
  registerHumanCreationReviewRoutes,
} = require("./backend/features/moderation/human-review-routes");
require("dotenv").config({
  path: path.resolve(__dirname, ".env.prod"),
});
const { createCommercialPolicy } = require("./backend/config/commercial-mode");
const { createV2Policy } = require("./backend/config/v2-mode");
const {
  analyzeAudioPreview,
  normalizeStoredPreview,
  ANALYSIS_VERSION: PREVIEW_ANALYSIS_VERSION,
} = require("./backend/features/audio/preview-selector");
const { applyCreatorPreview, applyModeratorPreviews, validatePreviewStart } = require("./backend/features/audio/preview-policy");
const {
  validateMp3Upload,
  MAX_MP3_FILE_SIZE_BYTES,
  MAX_MP3_FILE_SIZE_MB,
  MP3_MIME_TYPES,
  hasMp3Extension,
  hasAllowedMp3MimeType,
} = require("./backend/features/audio/mp3-validation");
const {
  createZipFromPaths,
} = require("./backend/features/audio/streaming-zip");
const {
  createPreviewWorkspace,
  renderAudioPreview,
  renderPromoVideo,
  previewDownloadName,
  coverDownloadName,
  promoVideoDownloadName,
} = require("./backend/features/audio/preview-export");
const {
  appendAcquisitionHistory,
  buildCreatorAcquisitionAnalytics,
} = require("./backend/features/creator/creator-analytics");
const {
  registerAutoPlaylistRoutes,
} = require("./backend/features/playlists/auto-playlist-routes");
const {
  PRE_V1_ACTIVITY_CONFIG,
  buildPreV1ActivityReport,
  backfillLocalPublishedAt,
  backfillMongoPublishedAt,
} = require("./backend/features/pre-v1/pre-v1-activity");
// Production MAIN is strictly PRE_V1. Do not enable LIVE payments via env alone.
const mainPaymentsSwitch = false;
const {
  buildMissionPayload,
  resolveMissionMode,
  selectPublishedArtistPacks,
  buildV1MissionMetrics,
  missionAcquisitionQuery,
} = require("./backend/features/missions/mission-system");
const {
  grantMissionRewardOnce,
  attachRewardState,
  getActiveVisibilityBoost,
} = require("./backend/features/missions/mission-rewards");
const {
  ARTIST_REWARD_IDS,
  maybeGrantPreV1SeniorityReward,
  grantArtistRewardOnce,
  hasArtistReward,
  getPublicArtistRewards,
  getPioneerBadge,
} = require("./backend/features/pre-v1/artist-rewards");
const commercialPolicy = createCommercialPolicy({
  environment: "main",
  paymentSwitch: mainPaymentsSwitch,
});
const Stripe = require("stripe");
const stripeSecretKey = String(process.env.STRIPE_SECRET_KEY || "").trim();
const v2Policy = createV2Policy({ environment: "main" });
const mainPaymentsEnabled = commercialPolicy.paymentsActive;
const stripeKeyIsLive = /^sk_live_/i.test(stripeSecretKey);

if (mainPaymentsEnabled && !stripeKeyIsLive) {
  throw new Error(
    "Sonara MAIN activé exige une clé Stripe LIVE distincte (sk_live_...).",
  );
}

if (!mainPaymentsEnabled) {
  console.warn(
    "Paiements Sonara MAIN désactivés : aucun argent réel ne sera accepté ni compté.",
  );
}

const stripe = Stripe(stripeSecretKey || "sk_test_pre_v1_disabled");
const stripeWebhookSecret = String(
  process.env.STRIPE_WEBHOOK_SECRET || "",
).trim();
const {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  DeleteObjectCommand,
} = require("@aws-sdk/client-s3");
const { Resend } = require("resend");
const { MongoClient } = require("mongodb");
const { profileEnd } = require("console");

const fs = require("fs");

const r2Endpoint = String(
  process.env.R2_ENDPOINT || process.env.POINT_DE_TERMINATION || "",
).trim();
const r2SecretAccessKey = String(
  process.env.R2_KEY_SECRET_ACCESS || process.env.R2_SECRET_ACCESS_KEY || "",
).trim();
const frontUrl = String(process.env.FRONT_URL || "https://sonarapack.com")
  .trim()
  .replace(/\/+$/, "");

if (!stripeWebhookSecret) {
  console.warn("Stripe webhook désactivé : STRIPE_WEBHOOK_SECRET absente.");
}

const r2 = new S3Client({
  region: "auto",
  endpoint: r2Endpoint,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID,
    secretAccessKey: r2SecretAccessKey,
  },
});

async function uploadToR2(file, folder) {
  const safeOriginal =
    path
      .basename(String(file.originalname || "upload"))
      .replace(/[^a-zA-Z0-9._-]/g, "_")
      .replace(/^\.+/, "")
      .slice(0, 90) || "upload";
  const key = `${folder}/${Date.now()}-${crypto.randomBytes(8).toString("hex")}-${safeOriginal}`;
  const bodyStream = fs.createReadStream(file.path);

  try {
    await r2.send(
      new PutObjectCommand({
        Bucket: process.env.R2_BUCKET_NAME,
        Key: key,
        Body: bodyStream,
        ContentType: file.mimetype,
      }),
    );
    return key;
  } finally {
    if (!bodyStream.destroyed) bodyStream.destroy();
  }
}

async function uploadLocalFileToR2(
  filePath,
  key,
  contentType = "application/zip",
) {
  const bodyStream = fs.createReadStream(filePath);

  try {
    await r2.send(
      new PutObjectCommand({
        Bucket: process.env.R2_BUCKET_NAME,
        Key: key,
        Body: bodyStream,
        ContentType: contentType,
      }),
    );
    return key;
  } finally {
    if (!bodyStream.destroyed) bodyStream.destroy();
  }
}

function normalizePackR2Key(value) {
  const key = String(value || "")
    .trim()
    .replace(/^\/+/, "");
  if (
    !key ||
    /^https?:\/\//i.test(key) ||
    key.startsWith("uploads/") ||
    key.includes("..")
  ) {
    return "";
  }
  return key;
}

async function downloadPackR2File(key, filePath) {
  const normalizedKey = normalizePackR2Key(key);
  if (!normalizedKey) throw new Error("Clé audio R2 invalide.");

  const object = await r2.send(
    new GetObjectCommand({
      Bucket: process.env.R2_BUCKET_NAME,
      Key: normalizedKey,
    }),
  );

  if (!object.Body || typeof object.Body.pipe !== "function") {
    throw new Error("Flux audio R2 introuvable.");
  }

  try {
    await pipeline(object.Body, fs.createWriteStream(filePath));
    return filePath;
  } catch (error) {
    await removeFileIfExists(filePath);
    throw error;
  }
}

async function deletePackR2KeysBestEffort(keys) {
  for (const key of [
    ...new Set(keys.map(normalizePackR2Key).filter(Boolean)),
  ]) {
    try {
      await r2.send(
        new DeleteObjectCommand({
          Bucket: process.env.R2_BUCKET_NAME,
          Key: key,
        }),
      );
    } catch (error) {
      console.error(`Suppression R2 impossible (${key}) :`, error.message);
    }
  }
}

function collectPackR2Keys(pack) {
  const keys = [pack?.coverPack, pack?.downloadZip];

  for (const track of Array.isArray(pack?.tracks) ? pack.tracks : []) {
    keys.push(track?.coverPack, track?.audioName, track?.downloadZip);
  }
  for (const resource of Array.isArray(pack?.resources) ? pack.resources : []) {
    keys.push(resource?.coverPack, resource?.fileKey, resource?.downloadZip);
  }

  return [
    ...new Set(
      keys
        .filter((value) => typeof value === "string" && value.trim())
        .map((value) => value.trim().replace(/^\/+/, ""))
        .filter(
          (value) =>
            !/^https?:\/\//i.test(value) && !value.startsWith("uploads/"),
        ),
    ),
  ];
}

async function deleteRejectedPackFromR2(pack) {
  const keys = collectPackR2Keys(pack);

  for (const key of keys) {
    await r2.send(
      new DeleteObjectCommand({
        Bucket: process.env.R2_BUCKET_NAME,
        Key: key,
      }),
    );
  }

  return keys;
}

async function permanentlyRejectMongoPack(packId) {
  const pack = await packsCollection.findOne({ id: packId });

  if (!pack) return null;

  const deletedR2Keys = await deleteRejectedPackFromR2(pack);
  await packsCollection.deleteOne({ id: packId });
  await founderNotificationsCollection.deleteMany({
    $or: [{ entityId: packId }, { packId }, { "metadata.entityId": packId }],
  });

  return { pack, deletedR2Keys };
}

const resend = new Resend(process.env.RESEND_API_KEY);

const AUTH_EMAIL_FROM = String(
  process.env.SONARA_AUTH_EMAIL_FROM ||
    "Sonara Pack <notifications@sonarapack.com>",
).trim();

async function sendAuthVerificationEmail({
  to,
  code,
  subject,
  title,
  from = AUTH_EMAIL_FROM,
}) {
  if (!String(process.env.RESEND_API_KEY || "").trim()) {
    const error = new Error("RESEND_API_KEY absente.");
    error.code = "EMAIL_PROVIDER_NOT_CONFIGURED";
    throw error;
  }

  const normalizedRecipient = normalizeMail(to);
  if (!normalizedRecipient) {
    const error = new Error("Adresse e-mail invalide.");
    error.code = "EMAIL_RECIPIENT_INVALID";
    throw error;
  }

  const safeTitle = String(title || "Vérification Sonara Pack").trim();
  const safeCode = String(code || "").trim();
  const delivery = await resend.emails.send({
    from,
    to: normalizedRecipient,
    subject,
    text: `${safeTitle}\n\nVotre code Sonara Pack est : ${safeCode}\n\nCe code expire dans 10 minutes.`,
    html: `<div style="font-family:Arial,sans-serif;background:#080b12;color:white;padding:30px;border-radius:16px"><h1 style="color:#7ddcff">${safeTitle}</h1><p>Votre code Sonara Pack est :</p><p style="font-size:34px;font-weight:700;letter-spacing:8px">${safeCode}</p><p>Ce code expire dans 10 minutes.</p></div>`,
  });

  // Le SDK Resend renvoie { data, error } : une erreur fournisseur ne lève pas
  // forcément une exception. Ne jamais annoncer « Code envoyé » si Resend l'a refusé.
  if (delivery?.error || !delivery?.data?.id) {
    const providerMessage = String(
      delivery?.error?.message || "E-mail non accepté par Resend.",
    );
    const error = new Error(providerMessage);
    error.code = "EMAIL_PROVIDER_REJECTED";
    error.providerStatusCode = delivery?.error?.statusCode || null;
    throw error;
  }

  console.log("AUTH EMAIL ACCEPTED", {
    messageId: delivery.data.id,
    recipientDomain: normalizedRecipient.split("@")[1] || "unknown",
  });

  return delivery.data.id;
}
const client = new MongoClient(process.env.MONGO_URI);

const db = client.db("sonara-pack-db");

const usersCollection = db.collection("users");
const packsCollection = db.collection("packs");

const moderationRightsReports = db.collection("moderation_rights_reports");
const automaticPackModeration = require("./backend/features/moderation/automatic-pack-moderation");
const autoModerationEnabled=()=>String(process.env.SONARA_AUTO_PACK_MODERATION_ENABLED||"true").toLowerCase()==="true";
const mainRightsAnalysis = require("./backend/features/moderation/rights-production-service").createProductionRightsService({
  scope:"MAIN",
  async readEvidence(key,expected,limit){
    const object=await r2.send(new GetObjectCommand({Bucket:process.env.R2_BUCKET_NAME,Key:key}),{abortSignal:AbortSignal.timeout(15000)});
    if(!object.Body||Number(object.ContentLength)!==expected||expected>limit){object.Body?.destroy?.();throw Error("Evidence size");}
    const pieces=[];let size=0;
    try{for await(const chunk of object.Body){size+=chunk.length;if(size>limit||size>expected)throw Error("Evidence size");pieces.push(Buffer.from(chunk));}}
    finally{object.Body.destroy?.();}
    if(size!==expected)throw Error("Evidence truncated");
    return Buffer.concat(pieces,size);
  },
  async findCatalogue(pack){
    const tracks=(Array.isArray(pack.tracks)?pack.tracks:[]).slice(0,20);
    const hashes=tracks.map(t=>t.originalFileHash).filter(x=>/^[a-f0-9]{64}$/i.test(String(x||"")));
    const titles=tracks.map(t=>String(t.title||"").trim().slice(0,120)).filter(x=>x.length>=4);
    const esc=s=>s.replace(/[.*+?^\$\{\}()|[\]\\]/g,"\\$&");
    const match=[];
    if(hashes.length)match.push({"tracks.originalFileHash":{$in:hashes}});
    if(titles.length)match.push({"tracks.title":{$in:titles.map(t=>new RegExp("^"+esc(t)+"$","i"))}});
    if(!match.length)return [];
    return packsCollection.find({id:{$ne:String(pack.id)},status:"approved",moderationHidden:{$ne:true},$or:match},{projection:{_id:0,id:1,status:1,artist:1,"tracks.title":1,"tracks.artist":1,"tracks.originalFileHash":1}}).limit(80).maxTimeMS(3000).toArray();
  },
  async loadReport(id){const x=await moderationRightsReports.findOne({id}).catch(()=>null);return x?.report||null;},
  async saveReport(id,report){await moderationRightsReports.updateOne({id},{$set:{id,report,updatedAt:new Date()}},{upsert:true});}
});

const verificationSecurityCollection = db.collection("verification_security");
const licenseEvidenceCollection = db.collection("license_evidence");
const licenseProtection = createLicenseProtection({
  environment: "main",
  collection: licenseEvidenceCollection,
});

let databaseReady = false;
let databaseStartupPromise = null;
let databaseReconnectTimer = null;
let databaseReconnectAttempt = 0;

function markDatabaseUnavailable() {
  databaseReady = false;
  databaseStartupPromise = null;
}

function scheduleDatabaseReconnect() {
  if (databaseReady || databaseReconnectTimer) return;

  databaseReconnectAttempt += 1;
  const delay = Math.min(
    2500,
    650 + Math.max(0, databaseReconnectAttempt - 1) * 350,
  );

  databaseReconnectTimer = setTimeout(async () => {
    databaseReconnectTimer = null;

    try {
      // Un ping/query peut échouer après une connexion précédemment valide.
      // On invalide alors l'ancien état avant chaque vraie tentative.
      markDatabaseUnavailable();
      await connectDB();
      databaseReconnectAttempt = 0;
    } catch (error) {
      console.warn(
        `MongoDB MAIN toujours indisponible — nouvelle tentative dans ${delay} ms :`,
        error.message || error,
      );
      scheduleDatabaseReconnect();
    }
  }, delay);

  databaseReconnectTimer.unref?.();
}

async function connectDB() {
  if (databaseReady) return true;
  if (databaseStartupPromise) return databaseStartupPromise;

  databaseStartupPromise = (async () => {
    await client.connect();
    await db.command({ ping: 1 });

    await verificationSecurityCollection.createIndex(
      { expiresAt: 1 },
      { expireAfterSeconds: 0, name: "verification_security_ttl" },
    );
    await licenseProtection.init();
    // Indexes for targeted media and ownership reads; no cached permissions.
    await Promise.all([
      packsCollection.createIndex({ id: 1 }),
      usersCollection.createIndex({ "accounts.id": 1 }),
      usersCollection.createIndex({ "accounts.accountId": 1 }),
      usersCollection.createIndex({ id: 1 }),
    ]).catch(error => console.warn("[MEDIA] Indexes:", error.message));

    const [legacyUsers, legacyPacks] = await Promise.all([
      usersCollection.find({}).toArray(),
      packsCollection.find({}).toArray(),
    ]);
    const legacyResult = await licenseProtection.migrateLegacyDownloads({
      rootUsers: legacyUsers,
      packs: legacyPacks,
    });

    databaseReady = true;
    console.log(
      `Traçabilité licences MAIN prête — ${legacyResult.observed} téléchargement(s) legacy observé(s).`,
    );
    console.log("MongoDB connecté 🔥");
    return true;
  })();

  try {
    return await databaseStartupPromise;
  } catch (error) {
    // Important sur Render : un premier réveil Mongo peut échouer pendant quelques
    // secondes. On libère la promesse afin que /api/health ou la requête suivante
    // puisse réellement retenter la connexion au lieu de garder un échec figé.
    markDatabaseUnavailable();
    scheduleDatabaseReconnect();
    throw error;
  }
}

void connectDB()
  .then(async () => {
    const migrated = await migrateMongoPasswords(usersCollection);
    if (migrated)
      console.info(`[SECURITY:MAIN] ${migrated} mot(s) de passe migré(s).`);
  })
  .catch((error) =>
    console.error("[SECURITY:MAIN] Migration différée :", error.message),
  );

void connectDB().catch((error) => {
  console.error(
    "Initialisation MongoDB MAIN différée :",
    error.message || error,
  );
  scheduleDatabaseReconnect();
});

const app = express();
installDataProtection(app, { environment: "main" });

const founderFinance = registerFounderFinance({
  app,
  stripe,
  environment: "main",
  db: db,
  dataDir: path.join(__dirname, "data"),
  enabled:
    mainPaymentsEnabled &&
    stripeKeyIsLive &&
    String(process.env.FOUNDER_FINANCE_LIVE_ENABLED || "").toLowerCase() ===
      "true",
});

const PORT = process.env.PORT || 3000;

const defaultAllowedOrigins = [
  "https://sonarapack.com",
  "https://www.sonarapack.com",
];

const configuredAllowedOrigins = String(process.env.ALLOWED_ORIGINS || "")
  .split(",")
  .map((origin) => origin.trim().replace(/\/+$/, ""))
  .filter(Boolean);

const allowedOrigins = new Set([
  ...defaultAllowedOrigins,
  ...configuredAllowedOrigins,
]);

function resolveFrontUrl(req) {
  const candidates = [req?.headers?.origin, req?.headers?.referer];

  for (const candidate of candidates) {
    if (!candidate) continue;

    try {
      const parsed = new URL(String(candidate));
      const origin = parsed.origin.replace(/\/+$/, "");

      if (origin === frontUrl || allowedOrigins.has(origin)) {
        return origin;
      }
    } catch {
      // Origine invalide : on conserve l'URL configurée pour l'environnement.
    }
  }

  return frontUrl;
}

app.use(
  cors({
    origin(origin, callback) {
      const normalizedOrigin = String(origin || "")
        .trim()
        .replace(/\/+$/, "");

      if (!origin || allowedOrigins.has(normalizedOrigin)) {
        return callback(null, true);
      }

      console.warn(`[CORS] Origine refusée : ${normalizedOrigin}`);
      return callback(new Error("Origine non autorisée par Sonara."));
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "x-founder-key",
      "x-founder-environment",
    ],
  }),
);
app.get("/api/commercial-mode", (_req, res) => {
  res.status(200).json(commercialPolicy.publicState());
});

app.get("/api/v2-mode", (_req, res) => {
  res.status(200).json(v2Policy.publicState());
});

app.use("/api/stripe", commercialPolicy.blockStripeApi);

app.post(
  "/api/stripe/webhook",
  express.raw({ type: "application/json" }),
  async (req, res) => {
    if (!stripeWebhookSecret) {
      return res.status(503).json({
        success: false,
        message: "STRIPE_WEBHOOK_SECRET absente.",
      });
    }

    let event;

    try {
      event = stripe.webhooks.constructEvent(
        req.body,
        req.headers["stripe-signature"],
        stripeWebhookSecret,
      );
    } catch (error) {
      console.error("Signature webhook Stripe invalide :", error.message);
      return res.status(400).send(`Webhook Error: ${error.message}`);
    }

    try {
      if (
        event.type === "checkout.session.completed" ||
        event.type === "checkout.session.async_payment_succeeded"
      ) {
        await founderFinance.assertCheckoutEnvironment(event.data.object);
        await fulfillPaidStripeCheckout(event.data.object);
      }

      const financeResult = await founderFinance.handleStripeEvent(event);
      return res.json({ received: true, finance: financeResult });
    } catch (error) {
      console.error("Traitement webhook Stripe impossible :", error);
      return res.status(500).json({
        success: false,
        message:
          "Le paiement a été reçu mais son accès n’a pas pu être enregistré.",
      });
    }
  },
);

app.use(express.json({ limit: "2mb" }));
app.use(rejectUnsafeJsonKeys);
installApiHardening(app);
const accountSecurity = createAccountGate({
  findTokenAccount: async (digest) => {
    await connectDB();
    const rootUser = await usersCollection.findOne({
      "accounts.authSessions.tokenHash": digest,
    });
    if (!rootUser) return null;
    const account = (rootUser.accounts || []).find((a) =>
      findSession(a, digest),
    );
    return account ? { rootUser, account } : null;
  },
  saveAccount: (rootUser, account) => saveAccountState(rootUser, account),
  findAccountById: (id) => findRootAndAccountById(id),
});
app.post("/api/auth/restore", (req, res) =>
  accountSecurity
    .restore(req, res)
    .catch(() => res.status(503).json({ success: false })),
);
app.post("/api/auth/logout", (req, res) =>
  accountSecurity
    .logout(req, res)
    .catch(() => res.status(503).json({ success: false })),
);
// Issue a new authenticated session only after an approved registration/login response.
app.use((req, res, next) => {
  const eligible = new Set([
    "/api/register",
    "/api/login",
    "/api/accounts/login",
    "/api/accounts/switch",
    "/api/accounts",
  ]);
  if (req.method !== "POST" || !eligible.has(req.path)) return next();
  const sendJson = res.json.bind(res);
  res.json = function (payload) {
    if (!payload?.success || ![200, 201].includes(res.statusCode))
      return sendJson(payload);
    const profile = payload.account || payload.profile;
    const accountId = String(profile?.accountId || profile?.id || "");
    if (!accountId) return sendJson(payload);
    (async () => {
      const match = await findRootAndAccountById(accountId);
      if (!match?.account) return sendJson(payload);
      const sessionToken = await accountSecurity.issue(
        match.rootUser,
        match.account,
      );
      return sendJson({ ...payload, sessionToken });
    })().catch((err) => {
      console.error("[SESSION] Échec émission:", err.message);
      if (!res.headersSent)
        res
          .status(503)
          .json({ success: false, code: "AUTH_SERVICE_UNAVAILABLE" });
    });
    return res;
  };
  next();
});
app.use(accountSecurity.middleware);
// V1 business identity API is intentionally absent on MAIN PRE_V1.
// It can be registered during a separately approved V1 launch after hosted document verification.

// Stop the upstream R2 audio stream as soon as the client disconnects.
// This also handles a disconnect while the R2 GetObject request was pending.
function pipeMainAudio(body, res) {
  if (!body?.pipe) throw new Error("Flux audio R2 indisponible");
  body.on("error", error => { if (!res.destroyed) res.destroy(error); });
  if (res.destroyed || res.writableEnded) {
    body.destroy?.();
    return;
  }
  res.once("close", () => body.destroy?.());
  body.pipe(res);
}

// Public previews are server-side 30-second exports. Full audio gets a short-lived
// capability URL only when the authenticated account has acquired that content.
// Choose a stable representation before issuing the URL. Bound R2 metadata work
// so a large library cannot delay opening the catalogue indefinitely.
const fullListeningHeads = new Map();
let fullListeningHeadsInFlight = 0;
async function chooseMainFullAudioKey(source, hash) {
  const prepared = `derived/listening-v1/${hash}.mp3`;
  const cached = fullListeningHeads.get(hash);
  if (cached && cached.until > Date.now()) return cached.exists ? prepared : source;
  if (fullListeningHeadsInFlight >= 8) return source;
  fullListeningHeadsInFlight++;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 900);
  try {
    await r2.send(new HeadObjectCommand({Bucket: process.env.R2_BUCKET_NAME, Key: prepared}), {abortSignal: controller.signal});
    if (fullListeningHeads.size >= 4096) fullListeningHeads.clear();
    fullListeningHeads.set(hash,{exists:true,until:Date.now()+120000});
    return prepared;
  } catch (error) {
    if (error.$metadata?.httpStatusCode === 404 || ["NotFound","NoSuchKey"].includes(error.name)) {
      if (fullListeningHeads.size >= 4096) fullListeningHeads.clear();
      fullListeningHeads.set(hash,{exists:false,until:Date.now()+30000});
    }
    return source;
  } finally { clearTimeout(timer); fullListeningHeadsInFlight--; }
}
const mainMediaEdge = createMainMediaEdge();
const edgePreviewSigner = mainMediaEdge && createMainPreviewSigner();
const edgeFullSigner = mainMediaEdge && createMainFullSigner();
const mediaSafety = createPrivateMedia({
  edgeRedirects: !!mainMediaEdge,
  signPreview: createMainPreviewSigner(),
  signFull: createMainFullSigner(),
  chooseFullKey: chooseMainFullAudioKey,
  readPacks: async () => packsCollection.find({}).toArray(),
  readPack: async (id) => packsCollection.findOne({ id: String(id) }),
  getInput: async (key, target) => downloadPackR2File(key, target),
  loadPreparedPreview: async (hash, target) => {
    try {
      await downloadPackR2File(`derived/previews-v2/${hash}.mp3`, target);
      return true;
    } catch (error) {
      if (["NoSuchKey", "NotFound", "NoSuchBucket"].includes(error.name) || error.$metadata?.httpStatusCode === 404) return false;
      throw error;
    }
  },
  savePreparedPreview: async (hash, file) =>
    uploadLocalFileToR2(file, `derived/previews-v2/${hash}.mp3`, "audio/mpeg"),
  savePreparedFull: async (hash, file) =>
    uploadLocalFileToR2(file, `derived/listening-v1/${hash}.mp3`, "audio/mpeg"),
  sendPreparedPreview: async (hash, req, res) => {
    if (edgePreviewSigner && !req.headers.origin) {
      try {
        await r2.send(new HeadObjectCommand({Bucket:process.env.R2_BUCKET_NAME,Key:`derived/previews-v2/${hash}.mp3`}));
        res.setHeader("Cache-Control","private, no-store");
        res.redirect(307,edgePreviewSigner(hash));
        return true;
      } catch(error) {
        if (![ "NoSuchKey","NotFound","NoSuchBucket" ].includes(error.name) && error.$metadata?.httpStatusCode !== 404) throw error;
        return false;
      }
    }
    let object;
    try {
      object = await r2.send(new GetObjectCommand({
        Bucket: process.env.R2_BUCKET_NAME,
        Key: `derived/previews-v2/${hash}.mp3`,
        ...(req.headers.range ? { Range: req.headers.range } : {}),
      }));
    } catch (error) {
      if (["NoSuchKey", "NotFound", "NoSuchBucket"].includes(error.name) || error.$metadata?.httpStatusCode === 404) return false;
      throw error;
    }
    res.setHeader("Content-Type", "audio/mpeg");
    if (object.ContentRange) { res.setHeader("Content-Range", object.ContentRange); res.status(206); }
    if (object.ContentLength != null) res.setHeader("Content-Length", String(object.ContentLength));
    res.setHeader("Accept-Ranges", "bytes");
    res.setHeader("Cache-Control", "private, no-store");
    pipeMainAudio(object.Body, res);
    return true;
  },
  sendPreparedFull: async (hash, req, res) => {
    if (edgeFullSigner && req.sonaraEdgeFullAllowed && !req.headers.origin) {
      try {
        const key=`derived/listening-v1/${hash}.mp3`;
        await r2.send(new HeadObjectCommand({Bucket:process.env.R2_BUCKET_NAME,Key:key}));
        res.setHeader("Cache-Control","private, no-store");
        res.redirect(307,edgeFullSigner(key));
        return true;
      } catch(error) {
        if (![ "NoSuchKey","NotFound","NoSuchBucket" ].includes(error.name) && error.$metadata?.httpStatusCode !== 404) throw error;
        return false;
      }
    }
    let object;
    try {
      object = await r2.send(new GetObjectCommand({
        Bucket: process.env.R2_BUCKET_NAME,
        Key: `derived/listening-v1/${hash}.mp3`,
        ...(req.headers.range ? { Range: req.headers.range } : {}),
      }));
    } catch (error) {
      if (["NoSuchKey", "NotFound", "NoSuchBucket"].includes(error.name) || error.$metadata?.httpStatusCode === 404) return false;
      throw error;
    }
    res.setHeader("Content-Type", "audio/mpeg");
    if (object.ContentRange) { res.setHeader("Content-Range", object.ContentRange); res.status(206); }
    if (object.ContentLength != null) res.setHeader("Content-Length", String(object.ContentLength));
    res.setHeader("Accept-Ranges", "bytes");
    pipeMainAudio(object.Body, res);
    return true;
  },
  sendOriginal: async (key, req, res) => {
    const edgeUrl = edgeFullSigner && req.sonaraEdgeFullAllowed && !req.headers.origin ? edgeFullSigner(key) : "";
    if (edgeUrl) {
      res.setHeader("Cache-Control","private, no-store");
      return res.redirect(307,edgeUrl);
    }
    const object = await r2.send(
      new GetObjectCommand({
        Bucket: process.env.R2_BUCKET_NAME,
        Key: normalizePackR2Key(key),
        ...(req.headers.range ? { Range: req.headers.range } : {}),
      }),
    );
    if (object.ContentType) res.setHeader("Content-Type", object.ContentType);
    else res.setHeader("Content-Type", "audio/mpeg");
    if (object.ContentRange) {
      res.setHeader("Content-Range", object.ContentRange);
      res.status(206);
    }
    if (object.ContentLength != null)
      res.setHeader("Content-Length", String(object.ContentLength));
    res.setHeader("Accept-Ranges", "bytes");
    pipeMainAudio(object.Body, res);
  },
  getAccountById: (id) => findRootAndAccountById(id),
  getAuthenticated: (req) => accountSecurity.authenticate(req),
});
mediaSafety.mount(app);

if (v2Policy.syncEnabled) {
  registerSonaraSyncEngine(app);
}
app.get("/api/health", async (_req, res) => {
  try {
    // MAIN n'est considéré prêt que lorsque MongoDB et les initialisations
    // critiques sont réellement disponibles. Cela empêche l'écran d'entrée
    // d'arriver à l'étape ID pendant le réveil de Render/Mongo.
    await connectDB();
    await db.command({ ping: 1 });

    return res.status(200).json({
      ok: true,
      service: "sonara-api",
      environment: "main",
      database: "ready",
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    markDatabaseUnavailable();
    scheduleDatabaseReconnect();
    console.warn("Health MAIN en attente de MongoDB :", error.message || error);
    return res.status(503).json({
      ok: false,
      service: "sonara-api",
      environment: "main",
      database: "starting",
      retryable: true,
      timestamp: new Date().toISOString(),
    });
  }
});

registerHumanCreationReviewRoutes({
  app,
  packsCollection,
  environment: "main",
  getRemoteObject: (key) =>
    r2.send(
      new GetObjectCommand({
        Bucket: process.env.R2_BUCKET_NAME,
        Key: String(key || ""),
      }),
    ),
});

registerAutoPlaylistRoutes(app, {
  getApprovedAudioPacks: async () =>
    (
      await packsCollection
        .find({
          status: "approved",
          moderationHidden: { $ne: true },
        })
        .toArray()
    ).filter((pack) =>
      ["", "audio"].includes(
        String(pack?.contentType || "audio")
          .trim()
          .toLowerCase(),
      ),
    ),
  findAccount: findRootAndAccountById,
  saveAccount: saveAccountState,
  commercialPolicy,
  licenseProtection,
  appendAcquisitionHistory,
});

const creatorPackPolicy = require("./backend/features/moderation/creator-pack-policy");
const creatorCatalogueFilter = () => String(process.env.SONARA_CREATOR_CATALOGUE || "").trim().toLowerCase() === "true";
const isAudioCreatorCandidate = pack => String(pack?.contentType || "audio").toLowerCase() === "audio";
registerOrganicVisibility({
  app,
  environment: "main",
  commercialPolicy,
  creatorCatalogueFilter,
  getPublicPacks: async () => {
    const [approvedPacks, catalogueContext] = await Promise.all([
      packsCollection
        .find({
          status: "approved",
          moderationHidden: { $ne: true },
        })
        .toArray(),
      buildPublicCatalogueContext(),
    ]);

    const visiblePacks = commercialPolicy.paymentsActive
      ? approvedPacks
      : approvedPacks.filter(
          (pack) =>
            String(pack?.contentType || "audio").toLowerCase() === "audio",
        );

    return visiblePacks.map((pack) =>
      enrichPublicCataloguePack(pack, catalogueContext),
    );
  },
  findAccount: findRootAndAccountById,
  requireFounderKey,
  db,
  dataDir: path.join(__dirname, "data"),
  publicOrigin: frontUrl,
});

/* =========================
   R2 FILE PROXY
   - LOCAL keeps /uploads as local static files.
   - TEST/MAIN read the same keys from their own R2 bucket.
========================= */
function getR2UploadKey(req) {
  const rawPath = String(req.params?.[0] || "");
  return rawPath.replace(/^\/+/, "");
}

// Route RegExp volontaire : elle évite toute ambiguïté de syntaxe wildcard
// entre Express 4 et Express 5 / path-to-regexp, tout en conservant les
// sous-dossiers R2 (profiles/, packs/covers/, tracks/audio/, etc.).
app.get(/^\/uploads\/(.+)$/, async (req, res) => {
  try {
    const key = getR2UploadKey(req);

    if (!key || key.includes("..")) {
      return res.status(400).json({
        success: false,
        message: "Chemin de fichier invalide.",
      });
    }

    if (key.startsWith("moderation/evidence/")) {
      return res
        .status(404)
        .json({ success: false, message: "Fichier introuvable." });
    }

    if (key.startsWith("zips/")) {
      return res.status(403).json({
        success: false,
        code: "PROTECTED_DOWNLOAD_REQUIRED",
        message: "Ce téléchargement doit passer par l’autorisation Sonara.",
      });
    }

    const coverUrl=mainMediaEdge?.image(key);
    if (coverUrl && !req.headers.range) {
      try {
        const metadata=await r2.send(new HeadObjectCommand({Bucket:process.env.R2_BUCKET_NAME,Key:key}));
        const mime=({png:"image/png",jpg:"image/jpeg",jpeg:"image/jpeg",webp:"image/webp",gif:"image/gif",avif:"image/avif"})[key.split(".").pop().toLowerCase()];
        if (mime && metadata.ContentType?.toLowerCase()===mime) {
          res.setHeader("Cache-Control","public, max-age=120");
          return res.redirect(307,coverUrl);
        }
      } catch(error) { /* preserve original proxy behavior for legacy artwork */ }
    }
    const command = new GetObjectCommand({
      Bucket: process.env.R2_BUCKET_NAME,
      Key: key,
      ...(req.headers.range ? { Range: req.headers.range } : {}),
    });

    const object = await r2.send(command);

    if (object.ContentType) res.setHeader("Content-Type", object.ContentType);
    if (object.ContentLength != null)
      res.setHeader("Content-Length", String(object.ContentLength));
    if (object.ContentRange)
      res.setHeader("Content-Range", object.ContentRange);
    if (object.AcceptRanges)
      res.setHeader("Accept-Ranges", object.AcceptRanges);
    else res.setHeader("Accept-Ranges", "bytes");
    if (object.CacheControl)
      res.setHeader("Cache-Control", object.CacheControl);
    else res.setHeader("Cache-Control", "public, max-age=3600");
    if (object.ETag) res.setHeader("ETag", object.ETag);
    if (object.LastModified)
      res.setHeader("Last-Modified", object.LastModified.toUTCString());
    if (object.ContentDisposition)
      res.setHeader("Content-Disposition", object.ContentDisposition);

    if (object.ContentRange) res.status(206);

    if (!object.Body || typeof object.Body.pipe !== "function") {
      throw new Error("Flux R2 introuvable.");
    }

    object.Body.on("error", (error) => {
      console.error(`[R2 FILE] Erreur de lecture ${key}:`, error);
      if (!res.headersSent) res.status(500).end();
      else res.destroy(error);
    });

    object.Body.pipe(res);
  } catch (error) {
    const status = error?.$metadata?.httpStatusCode;

    if (status === 404 || error?.name === "NoSuchKey") {
      return res.status(404).json({
        success: false,
        message: "Fichier introuvable.",
      });
    }

    console.error("Erreur GET /uploads/... depuis R2 :", error);
    return res.status(500).json({
      success: false,
      message: "Impossible de récupérer le fichier.",
    });
  }
});

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, "uploads/");
  },

  filename: (req, file, cb) => {
    const safeOriginal =
      path
        .basename(String(file.originalname || "upload"))
        .replace(/[^a-zA-Z0-9._-]/g, "_")
        .replace(/^\.+/, "")
        .slice(0, 90) || "upload";
    const uniqueName = `${Date.now()}-${crypto.randomBytes(8).toString("hex")}-${safeOriginal}`;

    cb(null, uniqueName);
  },
});

const upload = multer({
  storage,
  limits: {
    files: 1,
    fields: 30,
    fileSize: 8 * 1024 * 1024,
    fieldSize: 2 * 1024 * 1024,
  },
  fileFilter(_req, file, cb) {
    if (
      file.fieldname !== "imageProfile" ||
      !["image/png", "image/jpeg", "image/webp"].includes(
        String(file.mimetype || "").toLowerCase(),
      )
    ) {
      return cb(
        new multer.MulterError("LIMIT_UNEXPECTED_FILE", file.fieldname),
      );
    }
    cb(null, true);
  },
});

if (!fs.existsSync("uploads")) {
  fs.mkdirSync("uploads", { recursive: true });
}

const PACK_MAX_TRACKS = 20;
const PACK_MAX_IMAGE_SIZE = 8 * 1024 * 1024;
const PACK_MAX_AUDIO_SIZE = MAX_MP3_FILE_SIZE_BYTES;
const PACK_MAX_RESOURCES = 20;
const PACK_MAX_RESOURCE_SIZE = 250 * 1024 * 1024;
const PACK_MAX_EVIDENCE_FILES = 8;
const PACK_MAX_EVIDENCE_SIZE = 100 * 1024 * 1024;
const PACK_MAX_FILES =
  1 +
  Math.max(PACK_MAX_TRACKS * 2, PACK_MAX_RESOURCES) +
  PACK_MAX_EVIDENCE_FILES;

const PACK_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

const PACK_AUDIO_TYPES = new Set(MP3_MIME_TYPES);

function isPackImageField(fieldname) {
  return (
    fieldname === "coverPack" ||
    /^trackCover_\d+$/.test(fieldname) ||
    /^resourceCover_\d+$/.test(fieldname)
  );
}

function isPackAudioField(fieldname) {
  return /^trackAudio_\d+$/.test(fieldname);
}

function isPackResourceField(fieldname) {
  return /^resourceFile_\d+$/.test(fieldname);
}

function isPackEvidenceField(fieldname) {
  return /^creationEvidence_\d+$/.test(fieldname);
}

function isAllowedCreationEvidence(file) {
  const extension = path.extname(file?.originalname || "").toLowerCase();
  const blocked = new Set([
    ".exe",
    ".msi",
    ".bat",
    ".cmd",
    ".com",
    ".scr",
    ".js",
    ".mjs",
    ".cjs",
    ".php",
    ".py",
    ".sh",
    ".ps1",
  ]);
  return (
    Boolean(extension) &&
    !blocked.has(extension) &&
    Number(file?.size || 0) <= PACK_MAX_EVIDENCE_SIZE
  );
}

function packFileFilter(req, file, cb) {
  if (isPackImageField(file.fieldname)) {
    if (!PACK_IMAGE_TYPES.has(file.mimetype)) {
      return cb(
        new multer.MulterError("LIMIT_UNEXPECTED_FILE", file.fieldname),
      );
    }
    return cb(null, true);
  }

  if (isPackAudioField(file.fieldname)) {
    const validExtension = hasMp3Extension(file.originalname);
    const validMime =
      PACK_AUDIO_TYPES.has(String(file.mimetype || "").toLowerCase()) &&
      hasAllowedMp3MimeType(file.mimetype);

    if (!validExtension || !validMime) {
      return cb(
        new multer.MulterError("LIMIT_UNEXPECTED_FILE", file.fieldname),
      );
    }
    return cb(null, true);
  }

  if (isPackResourceField(file.fieldname)) {
    return cb(null, true);
  }

  if (isPackEvidenceField(file.fieldname) && isAllowedCreationEvidence(file)) {
    return cb(null, true);
  }

  return cb(new multer.MulterError("LIMIT_UNEXPECTED_FILE", file.fieldname));
}

const packUpload = multer({
  storage,
  limits: {
    files: PACK_MAX_FILES,
    fileSize: Math.max(
      PACK_MAX_AUDIO_SIZE,
      PACK_MAX_RESOURCE_SIZE,
      PACK_MAX_EVIDENCE_SIZE,
    ),
    fields: 4,
    fieldSize: 2 * 1024 * 1024,
  },
  fileFilter: packFileFilter,
});

function handlePackUpload(req, res, next) {
  packUpload.any()(req, res, (error) => {
    if (!error) return next();

    for (const file of Array.isArray(req.files) ? req.files : []) {
      removeFileIfExists(file.path);
    }

    const messages = {
      LIMIT_FILE_SIZE: "Un fichier dépasse la taille autorisée.",
      LIMIT_FILE_COUNT: "Le pack contient trop de fichiers.",
      LIMIT_UNEXPECTED_FILE: isPackAudioField(error.field)
        ? "Sonara Pack accepte actuellement uniquement les fichiers MP3."
        : "Le serveur a refusé un fichier du pack.",
      LIMIT_FIELD_VALUE: "Les informations du pack sont trop volumineuses.",
    };

    return res.status(400).json({
      success: false,
      code: error.code || "UPLOAD_ERROR",
      message:
        messages[error.code] || "Le serveur a refusé un fichier du pack.",
    });
  });
}

const packRevisionUpload = multer({
  storage,
  limits: {
    files: PACK_MAX_TRACKS,
    fileSize: PACK_MAX_AUDIO_SIZE,
    fields: 4,
    fieldSize: 2 * 1024 * 1024,
  },
  fileFilter(req, file, cb) {
    if (!isPackAudioField(file.fieldname)) {
      return cb(
        new multer.MulterError("LIMIT_UNEXPECTED_FILE", file.fieldname),
      );
    }

    return packFileFilter(req, file, cb);
  },
});

function handlePackRevisionUpload(req, res, next) {
  packRevisionUpload.any()(req, res, (error) => {
    if (!error) return next();

    for (const file of Array.isArray(req.files) ? req.files : []) {
      removeFileIfExists(file.path);
    }

    const messages = {
      LIMIT_FILE_SIZE: `Une nouvelle version MP3 dépasse ${MAX_MP3_FILE_SIZE_MB} Mo.`,
      LIMIT_FILE_COUNT: "Trop de versions audio ont été envoyées.",
      LIMIT_UNEXPECTED_FILE:
        "Sonara Pack accepte actuellement uniquement les fichiers MP3.",
      LIMIT_FIELD_VALUE:
        "Les informations de modification sont trop volumineuses.",
    };

    return res.status(400).json({
      success: false,
      code: error.code || "UPLOAD_ERROR",
      message:
        messages[error.code] ||
        "Le serveur a refusé la nouvelle version audio.",
    });
  });
}

function readMidiVariableLength(buffer, offset) {
  let value = 0;
  let cursor = offset;
  let count = 0;
  while (cursor < buffer.length && count < 4) {
    const byte = buffer[cursor++];
    value = (value << 7) | (byte & 0x7f);
    count += 1;
    if ((byte & 0x80) === 0) break;
  }
  return { value, offset: cursor };
}

function buildMidiPreviewFromFile(filePath, options = {}) {
  try {
    if (!filePath || !fs.existsSync(filePath)) return null;
    const buffer = fs.readFileSync(filePath);
    if (buffer.length < 14 || buffer.toString("ascii", 0, 4) !== "MThd")
      return null;
    const headerLength = buffer.readUInt32BE(4);
    const trackCount = buffer.readUInt16BE(10);
    const divisionRaw = buffer.readUInt16BE(12);
    const ticksPerQuarter =
      (divisionRaw & 0x8000) === 0 ? Math.max(1, divisionRaw) : 480;
    const full = options.full === true;
    const previewTickLimit = full
      ? Number.POSITIVE_INFINITY
      : ticksPerQuarter * 32;
    const maxPreviewNotes = full ? 12000 : 96;
    const notes = [];
    let cursor = 8 + headerLength;
    let totalTicks = 0;
    let truncated = false;

    for (
      let trackIndex = 0;
      trackIndex < trackCount && cursor + 8 <= buffer.length;
      trackIndex += 1
    ) {
      if (buffer.toString("ascii", cursor, cursor + 4) !== "MTrk") break;
      const trackLength = buffer.readUInt32BE(cursor + 4);
      cursor += 8;
      const trackEnd = Math.min(buffer.length, cursor + trackLength);
      let tick = 0;
      let runningStatus = 0;
      const activeNotes = new Map();

      while (cursor < trackEnd) {
        const delta = readMidiVariableLength(buffer, cursor);
        tick += delta.value;
        cursor = delta.offset;
        totalTicks = Math.max(totalTicks, tick);
        if (cursor >= trackEnd) break;

        let status = buffer[cursor];
        if (status >= 0x80) {
          cursor += 1;
          if (status < 0xf0) runningStatus = status;
        } else if (runningStatus) {
          status = runningStatus;
        } else {
          break;
        }

        if (status === 0xff) {
          if (cursor >= trackEnd) break;
          cursor += 1;
          const length = readMidiVariableLength(buffer, cursor);
          cursor = Math.min(trackEnd, length.offset + length.value);
          continue;
        }
        if (status === 0xf0 || status === 0xf7) {
          const length = readMidiVariableLength(buffer, cursor);
          cursor = Math.min(trackEnd, length.offset + length.value);
          continue;
        }
        if (status >= 0xf0) continue;

        const command = status & 0xf0;
        const channel = status & 0x0f;
        const dataLength = command === 0xc0 || command === 0xd0 ? 1 : 2;
        if (cursor + dataLength > trackEnd) break;
        const data1 = buffer[cursor++];
        const data2 = dataLength === 2 ? buffer[cursor++] : 0;

        if (command === 0x90 && data2 > 0) {
          const key = `${channel}:${data1}`;
          const active = activeNotes.get(key) || [];
          active.push({ start: tick, velocity: data2, note: data1 });
          activeNotes.set(key, active);
        } else if (command === 0x80 || (command === 0x90 && data2 === 0)) {
          const key = `${channel}:${data1}`;
          const active = activeNotes.get(key) || [];
          const started = active.shift();
          if (started && started.start <= previewTickLimit) {
            if (notes.length < maxPreviewNotes) {
              notes.push({
                note: started.note,
                start: started.start,
                duration: Math.max(1, tick - started.start),
                velocity: started.velocity,
              });
            } else {
              truncated = true;
            }
          }
          if (active.length) activeNotes.set(key, active);
          else activeNotes.delete(key);
        }
      }

      for (const active of activeNotes.values()) {
        for (const started of active) {
          if (started.start > previewTickLimit) continue;
          if (notes.length < maxPreviewNotes) {
            notes.push({
              note: started.note,
              start: started.start,
              duration: Math.max(1, tick - started.start),
              velocity: started.velocity,
            });
          } else {
            truncated = true;
          }
        }
      }
      cursor = trackEnd;
    }

    const previewTotal = full
      ? Math.max(totalTicks, ticksPerQuarter * 4)
      : Math.max(
          ticksPerQuarter * 4,
          Math.min(previewTickLimit, totalTicks || ticksPerQuarter * 4),
        );

    if (!notes.length) {
      return {
        kind: "midi",
        previewVersion: 2,
        fullPreview: full,
        ticksPerQuarter,
        totalTicks: previewTotal,
        notes: [],
        truncated,
      };
    }

    const lowestNote = Math.min(...notes.map((note) => note.note));
    const highestNote = Math.max(...notes.map((note) => note.note));
    const notesTotal = Math.max(
      ...notes.map((note) => note.start + note.duration),
    );
    return {
      kind: "midi",
      previewVersion: 2,
      fullPreview: full,
      ticksPerQuarter,
      totalTicks: full
        ? Math.max(previewTotal, notesTotal)
        : Math.max(ticksPerQuarter * 4, Math.min(previewTickLimit, notesTotal)),
      lowestNote,
      highestNote,
      notes,
      truncated,
    };
  } catch (error) {
    console.warn("Aperçu MIDI indisponible :", error.message);
    return null;
  }
}

function buildDawResourcePreview(resource = {}, pack = {}) {
  return {
    kind: "daw",
    dawName: String(resource.dawName || pack.dawName || ""),
    dawVersion: String(resource.dawVersion || pack.dawVersion || ""),
    dawPlugins: String(resource.dawPlugins || pack.dawPlugins || ""),
    extension: String(
      resource.extension || path.extname(resource.originalName || "") || "",
    ).toLowerCase(),
    originalName: String(resource.originalName || ""),
    size: Number(resource.size || 0),
  };
}

function removeFileIfExists(filePath) {
  if (!filePath) return;

  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch (error) {
    console.error("Nettoyage fichier impossible :", filePath, error);
  }
}

function normalizeListeningBounds(track, duration) {
  const start = track.listeningStart == null ? 0 : track.listeningStart;
  const end = track.listeningEnd == null ? null : track.listeningEnd;
  if (start === 0 && end === null) return { listeningStart: 0, listeningEnd: null };
  if (!Number.isFinite(duration) || duration <= 0 ||
      !Number.isFinite(start) || start < 0 ||
      (end !== null && (!Number.isFinite(end) || end > duration)) ||
      (end ?? duration) - start < 0.099) return null;
  return { listeningStart: start, listeningEnd: end };
}

async function validatePendingPackRequest(req) {
  if (!req.body?.packData) {
    return {
      valid: false,
      status: 400,
      message: "Les informations du pack sont absentes.",
    };
  }

  let pack;
  try {
    pack = JSON.parse(req.body.packData);
  } catch {
    return {
      valid: false,
      status: 400,
      message: "Les informations du pack sont invalides.",
    };
  }

  if (!pack || typeof pack !== "object") {
    return {
      valid: false,
      status: 400,
      message: "Le pack envoyé est invalide.",
    };
  }

  if (isAudioCreatorCandidate(pack)) {
    const issue = creatorPackPolicy.publicationIssue(pack);
    if (issue) return { valid:false, status:422, ...issue };
    const contentIdIssue = creatorPackPolicy.recordContentIdAttestation(pack);
    if (contentIdIssue) return { valid:false, status:422, ...contentIdIssue };
    pack.pack_destination = creatorPackPolicy.CREATOR;
  } else {
    delete pack.content_id_attestation;
    delete pack.content_id_attestation_record;
  }
  delete pack.description;
  delete pack.rightsCheckup;
  delete pack.moderationSimulation;
  delete pack.automaticModeration;
  delete pack.moderatedAt;
  delete pack.moderatedBy;
  delete pack.wasPublished;
  delete pack.publishedAt;
  delete pack.rejectedAt;
  delete pack.rejectionReason;
  delete pack.rejectionForfeitedAt;
  delete pack.moderationHidden;

  const title = String(pack.title || "").trim();
  const artistId = String(pack.artistId || "").trim();
  const normalizedContentType = String(pack.contentType || "audio")
    .trim()
    .toLowerCase();
  const normalizedAudience = String(pack.primaryAudience || "both")
    .trim()
    .toLowerCase();
  const allowedContentTypes = new Set(["audio", "midi", "daw"]);
  const allowedAudiences = new Set(["creators", "artists", "both"]);
  const allowedDaws = new Set([
    "fl-studio",
    "ableton-live",
    "logic-pro",
    "reaper",
    "cubase",
    "pro-tools",
    "studio-one",
    "other",
  ]);
  const tracks = Array.isArray(pack.tracks) ? pack.tracks : [];
  const resources = Array.isArray(pack.resources) ? pack.resources : [];
  const packIsFree =
    pack.isFree === true ||
    String(pack.price || "")
      .trim()
      .toLowerCase() === "gratuit";
  const packPrice = packIsFree
    ? 0
    : Number(
        String(pack.price || "")
          .replace("€", "")
          .replace(",", "."),
      );

  if (!title || title.length > 70) {
    return {
      valid: false,
      status: 400,
      message: "Le titre du pack est obligatoire et limité à 70 caractères.",
    };
  }
  if (!artistId) {
    return {
      valid: false,
      status: 400,
      message: "L’artiste du pack est introuvable.",
    };
  }
  if (!allowedContentTypes.has(normalizedContentType)) {
    return {
      valid: false,
      status: 400,
      message: "Le type de contenu du pack est invalide.",
    };
  }
  if (!allowedAudiences.has(normalizedAudience)) {
    return {
      valid: false,
      status: 400,
      message: "La cible principale du pack est invalide.",
    };
  }
  pack.contentType = normalizedContentType;
  pack.primaryAudience = normalizedAudience;

  if (normalizedContentType === "audio") {
    if (tracks.length < 1 || tracks.length > PACK_MAX_TRACKS) {
      return {
        valid: false,
        status: 400,
        message: `Un pack audio doit contenir entre 1 et ${PACK_MAX_TRACKS} tracks.`,
      };
    }
    pack.resources = [];
  } else {
    // MIDI et projets DAW appartiennent à la Boutique artiste : aucune diffusion Home audio.
    pack.primaryAudience = "artists";
    if (resources.length < 1 || resources.length > PACK_MAX_RESOURCES) {
      return {
        valid: false,
        status: 400,
        message: `Un pack de ressources doit contenir entre 1 et ${PACK_MAX_RESOURCES} fichiers.`,
      };
    }
    pack.tracks = [];
    if (normalizedContentType === "daw") {
      const dawName = String(pack.dawName || "")
        .trim()
        .toLowerCase();
      if (!allowedDaws.has(dawName)) {
        return {
          valid: false,
          status: 400,
          message: "Le logiciel DAW correspondant doit être indiqué.",
        };
      }
      pack.dawName = dawName;
      pack.dawVersion = String(pack.dawVersion || "")
        .trim()
        .slice(0, 40);
      pack.dawPlugins = String(pack.dawPlugins || "")
        .trim()
        .slice(0, 220);
    } else {
      pack.dawName = "";
      pack.dawVersion = "";
      pack.dawPlugins = "";
    }
  }

  if (!packIsFree && (!Number.isFinite(packPrice) || packPrice <= 0)) {
    return {
      valid: false,
      status: 400,
      message: "Le prix du pack est invalide.",
    };
  }
  pack.isFree = packIsFree;
  pack.price = packIsFree ? "Gratuit" : `${packPrice.toFixed(2)}€`;

  if (!pack.license || typeof pack.license !== "object") {
    return {
      valid: false,
      status: 400,
      message: "La licence d’utilisation du pack est obligatoire.",
    };
  }
  if (pack.rightsDeclarationAccepted !== true) {
    return {
      valid: false,
      status: 400,
      code: "RIGHTS_DECLARATION_REQUIRED",
      message: "La déclaration de droits est obligatoire avant publication.",
    };
  }
  const creationValidation = humanCreationModeration.validateCreationProcess(
    pack.creationProcess || {},
  );
  if (!creationValidation.valid) {
    return {
      valid: false,
      status: 400,
      code: creationValidation.code,
      message: creationValidation.message,
    };
  }
  pack.creationProcess = creationValidation.value;
  pack.creationEvidenceKinds = Array.isArray(pack.creationEvidenceKinds)
    ? pack.creationEvidenceKinds
        .map((value) =>
          String(value || "other")
            .trim()
            .slice(0, 40),
        )
        .slice(0, PACK_MAX_EVIDENCE_FILES)
    : [];
  pack.license = normalizePackLicense(pack.license);

  const files = Array.isArray(req.files) ? req.files : [];
  const fileByField = new Map(files.map((file) => [file.fieldname, file]));
  const coverPackFile = fileByField.get("coverPack");
  if (!coverPackFile)
    return {
      valid: false,
      status: 400,
      message: "La cover du pack est obligatoire.",
    };
  if (coverPackFile.size > PACK_MAX_IMAGE_SIZE)
    return {
      valid: false,
      status: 400,
      message: "La cover du pack dépasse 8 Mo.",
    };

  if (normalizedContentType === "audio") {
    for (let index = 0; index < tracks.length; index += 1) {
      const track = tracks[index];
      const trackTitle = String(track?.title || "").trim();
      const trackIsFree =
        track?.isFree === true ||
        String(track?.price || "")
          .trim()
          .toLowerCase() === "gratuit";
      const price = trackIsFree
        ? 0
        : Number(
            String(track?.price || "")
              .replace("€", "")
              .replace(",", "."),
          );
      const customCover = fileByField.get(`trackCover_${index}`);
      const usesPackCover = track?.coverMode !== "custom" || !customCover;
      const cover = usesPackCover ? coverPackFile : customCover;
      const audio = fileByField.get(`trackAudio_${index}`);

      if (!trackTitle || trackTitle.length > 70)
        return {
          valid: false,
          status: 400,
          message: `Le titre de la track ${index + 1} est invalide.`,
        };
      if (
        (!trackIsFree && (!Number.isFinite(price) || price <= 0)) ||
        (trackIsFree && price !== 0)
      ) {
        return {
          valid: false,
          status: 400,
          message: `Le prix de la track ${index + 1} est invalide.`,
        };
      }
      track.isFree = trackIsFree;
      track.price = trackIsFree ? "Gratuit" : `${price.toFixed(2)}€`;
      track.coverMode = usesPackCover ? "pack" : "custom";
      if (!cover)
        return {
          valid: false,
          status: 400,
          message: `La cover de la track ${index + 1} est obligatoire.`,
        };
      if (!usesPackCover && cover.size > PACK_MAX_IMAGE_SIZE)
        return {
          valid: false,
          status: 400,
          message: `La cover de la track ${index + 1} dépasse 8 Mo.`,
        };
      if (!audio)
        return {
          valid: false,
          status: 400,
          message: `Le fichier audio de la track ${index + 1} est obligatoire.`,
        };
      if (audio.size > PACK_MAX_AUDIO_SIZE)
        return {
          valid: false,
          status: 400,
          code: "MP3_TOO_LARGE",
          message: `Le fichier MP3 de la track ${index + 1} dépasse ${MAX_MP3_FILE_SIZE_MB} Mo.`,
        };
      const mp3Validation = await validateMp3Upload(audio);
      if (!mp3Validation.valid)
        return {
          valid: false,
          status: 400,
          code: mp3Validation.code,
          message: mp3Validation.message,
        };
    }
  } else {
    const blockedDawExtensions = new Set([
      ".exe",
      ".msi",
      ".bat",
      ".cmd",
      ".com",
      ".scr",
      ".js",
      ".mjs",
      ".cjs",
      ".html",
      ".htm",
      ".php",
      ".py",
      ".sh",
      ".ps1",
    ]);
    for (let index = 0; index < resources.length; index += 1) {
      const resource = resources[index] || {};
      const resourceFile = fileByField.get(`resourceFile_${index}`);
      const customCover = fileByField.get(`resourceCover_${index}`);
      const usesPackCover = resource?.coverMode !== "custom" || !customCover;
      const cover = usesPackCover ? coverPackFile : customCover;
      const resourceTitle = String(resource.title || "").trim();
      const resourceIsFree =
        resource?.isFree === true ||
        String(resource?.price || "")
          .trim()
          .toLowerCase() === "gratuit";
      const resourcePrice = resourceIsFree
        ? 0
        : Number(
            String(resource?.price || "")
              .replace("€", "")
              .replace(",", "."),
          );

      if (!resourceTitle || resourceTitle.length > 70)
        return {
          valid: false,
          status: 400,
          message: `Le titre de la ressource ${index + 1} est invalide.`,
        };
      if (
        !resourceIsFree &&
        (!Number.isFinite(resourcePrice) || resourcePrice <= 0)
      )
        return {
          valid: false,
          status: 400,
          message: `Le prix de la ressource ${index + 1} est invalide.`,
        };
      if (!cover)
        return {
          valid: false,
          status: 400,
          message: `La cover de la ressource ${index + 1} est obligatoire.`,
        };
      if (!usesPackCover && cover.size > PACK_MAX_IMAGE_SIZE)
        return {
          valid: false,
          status: 400,
          message: `La cover de la ressource ${index + 1} dépasse 8 Mo.`,
        };
      if (!resourceFile)
        return {
          valid: false,
          status: 400,
          message: `Le fichier de la ressource ${index + 1} est obligatoire.`,
        };
      if (resourceFile.size > PACK_MAX_RESOURCE_SIZE)
        return {
          valid: false,
          status: 400,
          message: `La ressource ${index + 1} dépasse 250 Mo.`,
        };

      const extension = path
        .extname(resourceFile.originalname || "")
        .toLowerCase();
      if (
        normalizedContentType === "midi" &&
        ![".mid", ".midi"].includes(extension)
      ) {
        return {
          valid: false,
          status: 400,
          message: `La ressource ${index + 1} doit être un fichier MIDI .mid ou .midi.`,
        };
      }
      if (
        normalizedContentType === "daw" &&
        (!extension || blockedDawExtensions.has(extension))
      ) {
        return {
          valid: false,
          status: 400,
          message: `Le fichier du projet DAW ${index + 1} n’est pas autorisé.`,
        };
      }

      resource.resourceType = normalizedContentType;
      resource.isFree = resourceIsFree;
      resource.price = resourceIsFree
        ? "Gratuit"
        : `${resourcePrice.toFixed(2)}€`;
      resource.coverMode = usesPackCover ? "pack" : "custom";
      resource.originalName = resourceFile.originalname;
      resource.extension = extension;
      resource.size = resourceFile.size;
      if (normalizedContentType === "daw") {
        resource.dawName = pack.dawName;
        resource.dawVersion = pack.dawVersion || "";
        resource.dawPlugins = pack.dawPlugins || "";
      }
    }
  }

  const expectedFields = new Set(["coverPack"]);
  if (normalizedContentType === "audio") {
    tracks.forEach((track, index) => {
      if (track?.coverMode === "custom")
        expectedFields.add(`trackCover_${index}`);
      expectedFields.add(`trackAudio_${index}`);
    });
  } else {
    resources.forEach((resource, index) => {
      if (resource?.coverMode === "custom")
        expectedFields.add(`resourceCover_${index}`);
      expectedFields.add(`resourceFile_${index}`);
    });
  }
  const evidenceFiles = files
    .filter((file) => isPackEvidenceField(file.fieldname))
    .sort(
      (a, b) =>
        Number(a.fieldname.split("_").pop()) -
        Number(b.fieldname.split("_").pop()),
    );
  if (evidenceFiles.length > PACK_MAX_EVIDENCE_FILES) {
    return {
      valid: false,
      status: 400,
      message: `Maximum ${PACK_MAX_EVIDENCE_FILES} justificatifs privés.`,
    };
  }
  for (const evidenceFile of evidenceFiles) {
    if (!isAllowedCreationEvidence(evidenceFile)) {
      return {
        valid: false,
        status: 400,
        message:
          "Un justificatif de création n’est pas autorisé ou dépasse 100 Mo.",
      };
    }
    expectedFields.add(evidenceFile.fieldname);
  }
  const rightsEvidenceValidation = humanCreationModeration.validateRightsEvidence(pack, evidenceFiles);
  if (!rightsEvidenceValidation.valid) return rightsEvidenceValidation;
  const unexpectedFile = files.find(
    (file) => !expectedFields.has(file.fieldname),
  );
  if (unexpectedFile)
    return {
      valid: false,
      status: 400,
      message: "Le pack contient un fichier inattendu.",
    };
  if (files.length !== expectedFields.size)
    return {
      valid: false,
      status: 400,
      message: "Le nombre de fichiers reçus ne correspond pas au pack.",
    };

  return { valid: true, pack, fileByField };
}
const downloadsPath = path.join(__dirname, "downloads");
const packsZipPath = path.join(downloadsPath, "packs");
const tracksZipPath = path.join(downloadsPath, "tracks");

[downloadsPath, packsZipPath, tracksZipPath].forEach((folder) => {
  if (!fs.existsSync(folder)) {
    fs.mkdirSync(folder, { recursive: true });
  }
});

// Les ZIP ne sont jamais servis statiquement : passage obligatoire par /api/downloads/prepare + token court.
app.use("/downloads", (_req, res) => {
  return res
    .status(404)
    .json({ success: false, code: "PROTECTED_DOWNLOAD_PATH" });
});

/* =========================
   HELPERS USERS / ACCOUNTS
========================= */

function acceptsLoginRole(account, role) {
  if (role === undefined) return true; // Older clients do not send a role.
  return ["user", "artist", "both"].includes(role) && String(account?.role || "").toLowerCase() === role;
}

function acceptsLoginPhone(account, phone) {
  const submitted = normalizeLoginPhone(phone);
  if (!String(phone ?? "").trim()) return String(account?.role || "").toLowerCase() === "user";
  return Boolean(submitted && submitted === normalizeLoginPhone(account?.phone));
}

function normalizeLoginPhone(value) {
  const digits = String(value || "").replace(/\D/g, "");
  if (digits.startsWith("0033") && digits.length === 13)
    return `0${digits.slice(4)}`;
  if (digits.startsWith("33") && digits.length === 11)
    return `0${digits.slice(2)}`;
  return digits;
}

function normalizeMail(mail) {
  return String(mail || "")
    .trim()
    .toLowerCase();
}

const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_LENGTH = 128;

function normalizePseudo(pseudo) {
  return String(pseudo || "")
    .trim()
    .toLowerCase();
}

function escapeRegex(value) {
  return String(value || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function validateNewAccountFields(profile) {
  const fieldErrors = {};
  const password = String(profile.password || "");
  const mail = String(profile.mail ?? "").trim();
  const phone = String(profile.phone ?? "");

  if (profile.password !== undefined) {
    if (password.length < PASSWORD_MIN_LENGTH) {
      fieldErrors.password = `Le mot de passe doit contenir au moins ${PASSWORD_MIN_LENGTH} caractères.`;
    } else if (password.length > PASSWORD_MAX_LENGTH) {
      fieldErrors.password = `Le mot de passe ne peut pas dépasser ${PASSWORD_MAX_LENGTH} caractères.`;
    } else if (!/[0-9]/.test(password)) {
      fieldErrors.password = "Le mot de passe doit contenir au moins un chiffre.";
    }
  }
  if (profile.mail !== undefined && !/^[^\s@]+@[^\s@]+$/.test(mail)) {
    fieldErrors.mail = "Saisis une adresse e-mail valide, avec un @.";
  }
  if (phone && !/^[0-9]+$/.test(phone)) {
    fieldErrors.phone = "Saisis uniquement des chiffres, sans espaces.";
  }
  return fieldErrors;
}

async function isPseudoAlreadyUsed(pseudo) {
  const normalizedPseudo = normalizePseudo(pseudo);

  if (!normalizedPseudo) {
    return false;
  }

  return Boolean(
    await usersCollection.findOne({
      accounts: {
        $elemMatch: {
          pseudo: {
            $regex: `^${escapeRegex(String(pseudo).trim())}$`,
            $options: "i",
          },
        },
      },
    }),
  );
}

function sanitizeAccount(account, rootUserId) {
  const normalized = {
    ...account,
    id: account?.id || account?.accountId,
    accountId: account?.accountId || account?.id,
  };
  return { ...sanitizeAccountSecrets(normalized, rootUserId), pioneerBadge: getPioneerBadge(account) };
}

async function findRootAndAccountById(id) {
  // Une page peut appeler directement une route de compte sans passer par
  // l'écran d'entrée. On garantit donc ici aussi que MAIN a fini son réveil Mongo.
  await connectDB();

  const requestedId = String(id || "").trim();

  if (!requestedId) {
    return null;
  }

  const rootUser = await usersCollection.findOne({
    $or: [
      { "accounts.id": requestedId },
      { "accounts.accountId": requestedId },
    ],
  });

  if (rootUser) {
    const account = (rootUser.accounts || []).find(
      (currentAccount) =>
        String(currentAccount.id) === requestedId ||
        String(currentAccount.accountId) === requestedId,
    );

    if (account) {
      return { rootUser, account };
    }
  }

  // Compatibilité historique conservée pour les anciennes routes internes.
  // IMPORTANT : cette compatibilité n'est PAS utilisée par la vérification
  // d'identité de /api/profile/:id, qui utilise le resolver strict ci-dessous.
  const legacyRootUser = await usersCollection.findOne({ id: requestedId });
  const legacyAccounts = Array.isArray(legacyRootUser?.accounts)
    ? legacyRootUser.accounts
    : [];

  if (legacyRootUser && legacyAccounts.length === 1) {
    return { rootUser: legacyRootUser, account: legacyAccounts[0] };
  }

  return null;
}

async function findRootAndAccountByAccountIdStrict(accountId) {
  await connectDB();

  const requestedAccountId = String(accountId || "").trim();
  if (!requestedAccountId) return null;

  const rootUser = await usersCollection.findOne({
    $or: [
      { "accounts.accountId": requestedAccountId },
      { "accounts.id": requestedAccountId },
    ],
  });

  if (!rootUser) return null;

  const account = (rootUser.accounts || []).find((currentAccount) => {
    const canonical = String(
      currentAccount.accountId || currentAccount.id || "",
    ).trim();
    return canonical === requestedAccountId;
  });

  if (!account) return null;

  const canonicalAccountId = String(
    account.accountId || account.id || "",
  ).trim();
  if (!canonicalAccountId || canonicalAccountId !== requestedAccountId) {
    return null;
  }

  return { rootUser, account };
}

async function saveAccountState(rootUser, account) {
  const now = new Date().toISOString();

  account.updatedAt = now;

  rootUser.updatedAt = now;

  await usersCollection.updateOne(
    { _id: rootUser._id },
    {
      $set: {
        accounts: rootUser.accounts,
        updatedAt: now,
      },
    },
  );
}

async function isMailAlreadyUsed(mail, excludedAccountId = null) {
  const normalizedMail = normalizeMail(mail);

  const documents = await usersCollection
    .find({
      "accounts.mail": normalizedMail,
    })
    .toArray();

  return documents.some((document) =>
    (document.accounts || []).some((account) => {
      const sameMail = normalizeMail(account.mail) === normalizedMail;

      const isExcluded =
        excludedAccountId &&
        (String(account.id) === String(excludedAccountId) ||
          String(account.accountId) === String(excludedAccountId));

      return sameMail && !isExcluded;
    }),
  );
}

async function findArtistAccountForPack(pack) {
  const artistIds = [pack?.accountId, pack?.artistAccountId, pack?.artistId]
    .map((value) => String(value || "").trim())
    .filter(Boolean);

  for (const artistId of [...new Set(artistIds)]) {
    const byId = await findRootAndAccountById(artistId);

    if (
      byId?.account &&
      (byId.account.role === "artist" || byId.account.role === "both")
    ) {
      return byId;
    }
  }

  const artistName = String(pack.artist || pack.pseudo || "").trim();

  if (!artistName) {
    return null;
  }

  const rootUser = await usersCollection.findOne({
    accounts: {
      $elemMatch: {
        role: { $in: ["artist", "both"] },
        pseudo: artistName,
      },
    },
  });

  if (rootUser) {
    const account = rootUser.accounts.find(
      (currentAccount) =>
        (currentAccount.role === "artist" || currentAccount.role === "both") &&
        String(currentAccount.pseudo) === artistName,
    );

    if (account) {
      return {
        rootUser,
        account,
      };
    }
  }

  return null;
}

const VERIFICATION_CODE_TTL_MS = 10 * 60 * 1000;
const VERIFIED_TOKEN_TTL_MS = 15 * 60 * 1000;

function createVerificationKey(mail, purpose, userId = "") {
  return `${purpose}:${String(userId || "")}:${normalizeMail(mail)}`;
}

function createVerificationCode() {
  return String(crypto.randomInt(100000, 1000000));
}

function createVerificationToken() {
  return crypto.randomBytes(32).toString("hex");
}

function hashVerificationValue(value) {
  return crypto
    .createHash("sha256")
    .update(String(value || ""))
    .digest("hex");
}

async function cleanupVerificationStores() {
  await verificationSecurityCollection.deleteMany({
    expiresAt: { $lte: new Date() },
  });
}

async function storeVerificationCode(key, code) {
  const now = new Date();
  await verificationSecurityCollection.updateOne(
    { _id: `code:${key}` },
    {
      $set: {
        kind: "code",
        key,
        codeHash: hashVerificationValue(code),
        attempts: 0,
        createdAt: now,
        expiresAt: new Date(now.getTime() + VERIFICATION_CODE_TTL_MS),
      },
    },
    { upsert: true },
  );
}

async function deleteStoredVerificationCode(key) {
  await verificationSecurityCollection.deleteOne({ _id: `code:${key}` });
}

async function consumeVerifiedToken({ token, mail, purpose, userId = "" }) {
  await cleanupVerificationStores();
  const expectedKey = createVerificationKey(mail, purpose, userId);
  const tokenId = `token:${hashVerificationValue(token)}`;
  const now = new Date();

  const result = await verificationSecurityCollection.deleteOne({
    _id: tokenId,
    kind: "token",
    key: expectedKey,
    expiresAt: { $gt: now },
  });

  return result.deletedCount === 1;
}

async function isPasswordAlreadyUsed(_password) {
  // Password equality is deliberately not queried/stored: hashes are salted.
  return false;
}

async function isPhoneAlreadyUsed(phone) {
  const normalizedPhone = normalizeLoginPhone(phone);
  if (!normalizedPhone) return false;

  const roots = await usersCollection
    .find(
      { "accounts.phone": { $exists: true, $ne: "" } },
      { projection: { "accounts.phone": 1 } },
    )
    .toArray();

  return roots.some((rootUser) =>
    (rootUser.accounts || []).some(
      (account) => normalizeLoginPhone(account.phone) === normalizedPhone,
    ),
  );
}

async function collectRemoteDuplicateErrors({ mail, pseudo, password, phone }) {
  const fieldErrors = validateNewAccountFields({ mail, password, phone });
  if (mail && (await isMailAlreadyUsed(mail)))
    fieldErrors.mail = "Cette adresse e-mail est déjà utilisée.";
  if (pseudo && (await isPseudoAlreadyUsed(pseudo)))
    fieldErrors.pseudo = "Ce pseudo est déjà utilisé.";
  if (password && (await isPasswordAlreadyUsed(password)))
    fieldErrors.password =
      "Ce mot de passe est déjà utilisé. Choisissez-en un autre.";
  if (phone && (await isPhoneAlreadyUsed(phone)))
    fieldErrors.phone = "Ce numéro de téléphone est déjà utilisé.";
  return fieldErrors;
}

app.post("/api/account-security/check", async (req, res) => {
  try {
    const payload = req.body || {};
    const fieldErrors = await collectRemoteDuplicateErrors(payload);

    console.log("ACCOUNT SECURITY CHECK MONGODB", {
      mail: Boolean(payload.mail),
      pseudo: Boolean(payload.pseudo),
      password: Boolean(payload.password),
      available: Object.keys(fieldErrors).length === 0,
    });

    return res.status(200).json({
      success: true,
      available: Object.keys(fieldErrors).length === 0,
      fieldErrors,
    });
  } catch (error) {
    console.error("Erreur vérification MongoDB des doublons :", error);
    return res.status(500).json({
      success: false,
      available: false,
      fieldErrors: {},
      message: "Vérification MongoDB impossible.",
    });
  }
});

app.post("/api/account-security/send-code", async (req, res) => {
  try {
    await cleanupVerificationStores();
    const {
      mail,
      pseudo,
      password,
      phone,
      purpose = "register",
      userId = "",
    } = req.body || {};
    const fieldErrors = await collectRemoteDuplicateErrors({
      mail,
      pseudo,
      password,
      phone,
    });
    if (Object.keys(fieldErrors).length > 0) {
      return res
        .status(409)
        .json({
          success: false,
          message: "Certaines informations sont déjà utilisées.",
          fieldErrors,
        });
    }

    const normalizedMail = normalizeMail(mail);
    if (!normalizedMail)
      return res
        .status(400)
        .json({
          success: false,
          fieldErrors: { mail: "Adresse e-mail obligatoire." },
        });

    const code = createVerificationCode();
    const key = createVerificationKey(normalizedMail, purpose, userId);
    await storeVerificationCode(key, code);

    try {
      await sendAuthVerificationEmail({
        to: normalizedMail,
        code,
        subject: "Votre code de vérification Sonara Pack",
        title: "Vérification de votre adresse e-mail",
      });
    } catch (deliveryError) {
      await deleteStoredVerificationCode(key).catch(() => {});
      throw deliveryError;
    }

    return res.json({ success: true, message: "Code envoyé." });
  } catch (error) {
    console.error("Erreur envoi code :", error);
    return res
      .status(500)
      .json({ success: false, message: "Impossible d'envoyer le code." });
  }
});

app.post("/api/account-security/verify-code", async (req, res) => {
  try {
    await cleanupVerificationStores();

    const { mail, code, purpose = "register", userId = "" } = req.body || {};
    const key = createVerificationKey(mail, purpose, userId);
    const documentId = `code:${key}`;
    const stored = await verificationSecurityCollection.findOne({
      _id: documentId,
    });
    const now = new Date();

    if (
      !stored ||
      !(stored.expiresAt instanceof Date) ||
      stored.expiresAt <= now
    ) {
      await verificationSecurityCollection.deleteOne({ _id: documentId });
      return res
        .status(400)
        .json({ success: false, message: "Code expiré ou introuvable." });
    }

    const codeMatches =
      hashVerificationValue(String(code || "").trim()) === stored.codeHash;

    if (!codeMatches) {
      const attempts = Number(stored.attempts || 0) + 1;

      if (attempts >= 5) {
        await verificationSecurityCollection.deleteOne({ _id: documentId });
        return res
          .status(429)
          .json({
            success: false,
            message: "Trop de tentatives. Demandez un nouveau code.",
          });
      }

      await verificationSecurityCollection.updateOne(
        { _id: documentId },
        { $set: { attempts } },
      );
      return res
        .status(400)
        .json({ success: false, message: "Code incorrect." });
    }

    await verificationSecurityCollection.deleteOne({ _id: documentId });

    const token = createVerificationToken();
    await verificationSecurityCollection.insertOne({
      _id: `token:${hashVerificationValue(token)}`,
      kind: "token",
      key,
      createdAt: now,
      expiresAt: new Date(now.getTime() + VERIFIED_TOKEN_TTL_MS),
    });

    return res.json({ success: true, verificationToken: token });
  } catch (error) {
    console.error("Erreur vérification du code :", error);
    return res
      .status(500)
      .json({ success: false, message: "Vérification du code impossible." });
  }
});

/* =========================
   REGISTER
========================= */

app.post("/api/register", upload.any(), async (req, res) => {
  try {
    const profile = req.body.profile ? JSON.parse(req.body.profile) : req.body;

    const imageProfileFile = req.files?.find(
      (file) => file.fieldname === "imageProfile",
    );

    if (
      !(await consumeVerifiedToken({
        token: req.body.verificationToken,
        mail: profile.mail,
        purpose: "register",
      }))
    ) {
      return res
        .status(403)
        .json({
          success: false,
          message: "Vérification e-mail requise ou expirée.",
        });
    }

    if (
      !profile.firstname ||
      !profile.lastname ||
      !profile.mail ||
      !profile.password ||
      !profile.pseudo ||
      !profile.role
    ) {
      return res.status(400).json({
        success: false,
        message: "Informations manquantes.",
      });
    }

    if (!["user", "artist", "both"].includes(profile.role)) {
      return res.status(400).json({
        success: false,
        message: "Rôle invalide.",
      });
    }

    const normalizedMail = normalizeMail(profile.mail);
    const fieldErrors = validateNewAccountFields({ ...profile, mail: profile.mail ?? '', password: profile.password ?? '' });

    if (await isMailAlreadyUsed(normalizedMail)) {
      fieldErrors.mail = "Vous avez déjà un compte avec cette adresse e-mail.";
    }

    if (await isPseudoAlreadyUsed(profile.pseudo)) {
      fieldErrors.pseudo =
        "Ce pseudo est déjà utilisé. Choisissez-en un autre.";
    }

    if (await isPasswordAlreadyUsed(profile.password)) {
      fieldErrors.password =
        "Ce mot de passe est déjà utilisé. Choisissez-en un autre.";
    }

    const normalizedPhone = normalizeLoginPhone(profile.phone);

    if (
      (profile.role === "artist" || profile.role === "both") &&
      !normalizedPhone
    ) {
      fieldErrors.phone = "Le numéro de téléphone est obligatoire.";
    }

    if (normalizedPhone && (await isPhoneAlreadyUsed(profile.phone))) {
      fieldErrors.phone = "Ce numéro de téléphone est déjà utilisé.";
    }

    if (Object.keys(fieldErrors).length > 0) {
      return res.status(409).json({
        success: false,
        message: "Certaines informations doivent être modifiées.",
        fieldErrors,
      });
    }

    let imageProfile = "";

    if (imageProfileFile) {
      imageProfile = await uploadToR2(imageProfileFile, "profiles");
    }

    const status = profile.role === "user" ? "approved" : "pending";

    const now = new Date().toISOString();
    const userId = String(Date.now());

    const accountId = `acc_${Date.now()}_${Math.random()
      .toString(36)
      .slice(2, 8)}`;

    const account = {
      id: accountId,
      accountId,

      firstname: profile.firstname?.trim() || "",

      lastname: profile.lastname?.trim() || "",

      date: profile.date || "",

      mail: normalizedMail,

      password: hashPassword(profile.password),
      registrationEra: commercialPolicy.mode,

      phone: profile.phone?.trim() || "",

      pseudo: profile.pseudo?.trim() || "",

      role: profile.role,

      status,

      imageProfile,

      downloadedPacks: profile.downloadedPacks || [],

      downloadedTracks: profile.downloadedTracks || [],

      createdAt: now,
      updatedAt: now,
    };

    const rootUser = {
      id: userId,
      accounts: [account],
      createdAt: now,
      updatedAt: now,
    };

    await usersCollection.insertOne(rootUser);

    if (status === "pending") {
      await createFounderNotification({
        type: "artist",
        title: "Nouvel artiste à modérer",
        message: `${account.pseudo || account.mail || "Nouvel artiste"} attend une validation.`,
        entityId: account.id || account.accountId,
        priority: "normal",
      });

      const adminUrl =
        process.env.ADMIN_URL || (frontUrl ? `${frontUrl}/admin.html` : "");

      resend.emails
        .send({
          from: "Sonara Pack <notifications@sonarapack.com>",
          to: "luca.dida17@gmail.com",
          subject: "Nouvelle demande artiste à modérer - Sonara Pack",
          html: `
          <div style="font-family: Arial, sans-serif; background:#080b12; color:white; padding:30px; border-radius:16px;">
            <h1 style="color:#7ddcff;">Nouvelle demande artiste</h1>

            <p>Un nouveau profil vient d’être créé sur <strong>Sonara Pack</strong> et attend une validation admin.</p>

            <div style="background:#111827; padding:20px; border-radius:14px; margin-top:20px;">
              <p><strong>Nom :</strong> ${account.firstname} ${account.lastname}</p>
              <p><strong>Email :</strong> ${account.mail}</p>
              <p><strong>Téléphone :</strong> ${account.phone || "Non renseigné"}</p>
              <p><strong>Rôle :</strong> ${account.role}</p>
              <p><strong>Pseudo :</strong> ${account.pseudo || "Non renseigné"}</p>
              <p><strong>Image :</strong> ${account.imageProfile || "Aucune image"}</p>
              <p><strong>Status :</strong> ${account.status}</p>
              <p><strong>Date :</strong> ${account.createdAt}</p>
            </div>

            ${
              adminUrl
                ? `
                  <div style="margin-top:30px;">
                    <a href="${adminUrl}"
                       style="display:inline-block; padding:14px 22px; background:#7ddcff; color:#000; text-decoration:none; border-radius:999px; font-weight:bold;">
                      Ouvrir Admin
                    </a>
                  </div>
                `
                : ""
            }
          </div>
        `,
        })
        .catch((error) => {
          console.error("Erreur mail register :", error);
        });
    }

    const returnedAccount = sanitizeAccount(account, rootUser.id);

    const redirectTo =
      account.role === "artist" || account.role === "both"
        ? "/app/pages/creator/dashboard.html"
        : "/home.html";

    return res.status(201).json({
      success: true,
      message: "Compte créé avec succès.",
      profile: returnedAccount,
      account: returnedAccount,

      redirectTo,
      stripeOnboardingUrl: null,
    });
  } catch (error) {
    console.error("Erreur POST /api/register :", error);

    return res.status(500).json({
      success: false,
      message: "Impossible de créer le compte.",
    });
  }
});

/* =========================
   AJOUTER UN COMPTE
========================= */

app.post("/api/accounts", upload.any(), async (req, res) => {
  try {
    const profile = req.body.profile ? JSON.parse(req.body.profile) : req.body;

    const userId = String(req.body.userId || "");
    if (!req.sonaraIdentity || req.sonaraIdentity.rootId !== userId)
      return res
        .status(403)
        .json({ success: false, code: "ACCOUNT_FORBIDDEN" });

    if (
      !(await consumeVerifiedToken({
        token: req.body.verificationToken,
        mail: profile.mail,
        purpose: "add-account",
        userId,
      }))
    ) {
      return res
        .status(403)
        .json({
          success: false,
          message: "Vérification e-mail requise ou expirée.",
        });
    }

    if (!userId) {
      return res.status(400).json({
        success: false,
        message: "Racine utilisateur introuvable.",
      });
    }

    if (
      !profile.firstname ||
      !profile.lastname ||
      !profile.mail ||
      !profile.password ||
      !profile.pseudo ||
      !profile.role
    ) {
      return res.status(400).json({
        success: false,
        message: "Informations manquantes.",
      });
    }

    if (!["user", "artist", "both"].includes(profile.role)) {
      return res.status(400).json({
        success: false,
        message: "Rôle invalide.",
      });
    }

    const rootUser = await usersCollection.findOne({
      id: userId,
    });

    if (!rootUser) {
      return res.status(404).json({
        success: false,
        message: "Racine utilisateur introuvable.",
      });
    }

    const normalizedMail = normalizeMail(profile.mail);
    const fieldErrors = validateNewAccountFields({ ...profile, mail: profile.mail ?? '', password: profile.password ?? '' });

    if (await isMailAlreadyUsed(normalizedMail)) {
      fieldErrors.mail = "Vous avez déjà un compte avec cette adresse e-mail.";
    }

    if (await isPseudoAlreadyUsed(profile.pseudo)) {
      fieldErrors.pseudo =
        "Ce pseudo est déjà utilisé. Choisissez-en un autre.";
    }

    if (await isPasswordAlreadyUsed(profile.password)) {
      fieldErrors.password =
        "Ce mot de passe est déjà utilisé. Choisissez-en un autre.";
    }

    if (Object.keys(fieldErrors).length > 0) {
      return res.status(409).json({
        success: false,
        message: "Certaines informations doivent être modifiées.",
        fieldErrors,
      });
    }

    const imageProfileFile = req.files?.find(
      (file) => file.fieldname === "imageProfile",
    );

    let imageProfile = "";

    if (imageProfileFile) {
      imageProfile = await uploadToR2(imageProfileFile, "profiles");
    }

    const now = new Date().toISOString();

    const accountId = `acc_${Date.now()}_${Math.random()
      .toString(36)
      .slice(2, 8)}`;

    const status = profile.role === "user" ? "approved" : "pending";

    const account = {
      id: accountId,
      accountId,

      firstname: profile.firstname?.trim() || "",

      lastname: profile.lastname?.trim() || "",

      date: profile.date || "",

      mail: normalizedMail,

      password: hashPassword(profile.password),
      registrationEra: commercialPolicy.mode,

      phone: profile.phone?.trim() || "",

      pseudo: profile.pseudo?.trim() || "",

      role: profile.role,

      status,

      imageProfile,

      downloadedPacks: [],
      downloadedTracks: [],

      createdAt: now,
      updatedAt: now,
    };

    await usersCollection.updateOne(
      { _id: rootUser._id },
      {
        $push: {
          accounts: account,
        },
        $set: {
          updatedAt: now,
        },
      },
    );

    if (status === "pending") {
      await createFounderNotification({
        type: "artist",
        title: "Nouvel artiste à modérer",
        message: `${account.pseudo || account.mail || "Nouvel artiste"} attend une validation.`,
        entityId: account.id || account.accountId,
        priority: "normal",
      });

      const adminUrl =
        process.env.ADMIN_URL || (frontUrl ? `${frontUrl}/admin.html` : "");

      resend.emails
        .send({
          from: "Sonara Pack <notifications@sonarapack.com>",
          to: "luca.dida17@gmail.com",
          subject: "Nouvelle demande artiste à modérer - Sonara Pack",
          html: `
          <div style="font-family: Arial, sans-serif; background:#080b12; color:white; padding:30px; border-radius:16px;">
            <h1 style="color:#7ddcff;">Nouvelle demande artiste</h1>

            <p>Un nouveau compte artiste a été ajouté sur <strong>Sonara Pack</strong> et attend une validation admin.</p>

            <div style="background:#111827; padding:20px; border-radius:14px; margin-top:20px;">
              <p><strong>Nom :</strong> ${account.firstname} ${account.lastname}</p>
              <p><strong>Email :</strong> ${account.mail}</p>
              <p><strong>Téléphone :</strong> ${account.phone || "Non renseigné"}</p>
              <p><strong>Rôle :</strong> ${account.role}</p>
              <p><strong>Pseudo :</strong> ${account.pseudo || "Non renseigné"}</p>
              <p><strong>Image :</strong> ${account.imageProfile || "Aucune image"}</p>
              <p><strong>Status :</strong> ${account.status}</p>
              <p><strong>Date :</strong> ${account.createdAt}</p>
            </div>

            ${
              adminUrl
                ? `
                  <div style="margin-top:30px;">
                    <a href="${adminUrl}"
                       style="display:inline-block; padding:14px 22px; background:#7ddcff; color:#000; text-decoration:none; border-radius:999px; font-weight:bold;">
                      Ouvrir Admin
                    </a>
                  </div>
                `
                : ""
            }
          </div>
        `,
        })
        .catch((error) => {
          console.error("Erreur mail ajout compte :", error);
        });
    }

    const returnedAccount = sanitizeAccount(account, rootUser.id);

    return res.status(201).json({
      success: true,
      message: "Compte ajouté avec succès.",
      profile: returnedAccount,
      account: returnedAccount,
    });
  } catch (error) {
    console.error("Erreur POST /api/accounts :", error);

    return res.status(500).json({
      success: false,
      message: "Impossible d'ajouter le compte.",
    });
  }
});

/* =========================
   PROFILE GET
========================= */

app.get("/api/profile/:id", async (req, res) => {
  try {
    const result = await findRootAndAccountByAccountIdStrict(req.params.id);

    if (!result?.account) {
      return res.status(404).json({
        success: false,
        error: "Profil introuvable",
      });
    }

    const legacyArtistBlocked =
      String(result.account.role || "").toLowerCase() === "both" &&
      ["rejected", "banned"].includes(
        String(result.account.status || "").toLowerCase(),
      );

    if (legacyArtistBlocked) {
      result.account.artistStatus =
        result.account.artistStatus || result.account.status;
      result.account.artistModeratedAt =
        result.account.artistModeratedAt ||
        result.account.moderatedAt ||
        new Date().toISOString();
      result.account.role = "user";
      result.account.status = "approved";
      result.account.updatedAt = new Date().toISOString();

      await saveAccountState(result.rootUser, result.account);
    }

    return res
      .status(200)
      .json(sanitizeAccount(result.account, result.rootUser.id));
  } catch (error) {
    console.error("Erreur GET /api/profile/:id :", error);

    markDatabaseUnavailable();
    scheduleDatabaseReconnect();
    return res.status(503).json({
      success: false,
      retryable: true,
      error: "Impossible de vérifier le profil pour le moment",
    });
  }
});

app.get("/api/profile/:id/announcements", async (req, res) => {
  try {
    const result = await findRootAndAccountById(req.params.id);

    if (!result?.account) {
      return res.status(404).json({
        success: false,
        message: "Compte introuvable.",
      });
    }

    return res.status(200).json({
      success: true,
      announcements: {
        lastSeenHomeAnnouncement:
          result.account.lastSeenHomeAnnouncement || null,
        lastSeenCreatorAnnouncement:
          result.account.lastSeenCreatorAnnouncement || null,
      },
    });
  } catch (error) {
    console.error("Lecture des annonces impossible :", error);
    return res.status(500).json({
      success: false,
      message: "Impossible de lire les annonces du compte.",
    });
  }
});

app.patch("/api/profile/:id/announcements", async (req, res) => {
  try {
    const seenFields = {
      user: "lastSeenHomeAnnouncement",
      artist: "lastSeenCreatorAnnouncement",
    };
    const audience = String(req.body?.audience || "").trim();
    const version = String(req.body?.version || "").trim();
    const seenField = seenFields[audience];

    if (!seenField || !/^PRE_V1_\d+$/.test(version)) {
      return res.status(400).json({
        success: false,
        message: "Annonce Pre-V1 invalide.",
      });
    }

    const result = await findRootAndAccountById(req.params.id);

    if (!result?.account) {
      return res.status(404).json({
        success: false,
        message: "Compte introuvable.",
      });
    }

    result.account[seenField] = version;
    await saveAccountState(result.rootUser, result.account);

    return res.status(200).json({
      success: true,
      announcements: {
        lastSeenHomeAnnouncement:
          result.account.lastSeenHomeAnnouncement || null,
        lastSeenCreatorAnnouncement:
          result.account.lastSeenCreatorAnnouncement || null,
      },
    });
  } catch (error) {
    console.error("Enregistrement de l'annonce impossible :", error);
    return res.status(500).json({
      success: false,
      message: "Impossible d'enregistrer l'annonce du compte.",
    });
  }
});

/* =========================
   LOGIN
========================= */

/* =========================
   VÉRIFICATION CONNEXION EN DIRECT
========================= */

const { registerLocalPasswordReset } = require("./backend/features/auth/local-password-reset");
registerLocalPasswordReset(app, {
  findUsers: (mail) => usersCollection.find({ "accounts.mail": mail }).limit(2).toArray(),
  saveAccount: async (oldPassword, account, roots) => {
    const accountId = account.accountId || account.id;
    const root = roots.find(item => item.accounts?.includes(account));
    if (!root || !accountId) return false;
    const result = await usersCollection.updateOne({ _id: root._id, accounts: { $elemMatch: {
      mail: account.mail, password: oldPassword, status: account.status,
      $or: [{ accountId }, { id: accountId }],
    } } }, { $set: {
      "accounts.$.password": account.password,
      "accounts.$.passwordHistory": account.passwordHistory,
      "accounts.$.authSessions": [],
      "accounts.$.updatedAt": account.updatedAt,
    } });
    return result.modifiedCount === 1;
  },
  sendCode: (to, code) => sendAuthVerificationEmail({
    to, code, subject: "Code de réinitialisation Sonara Pack", title: "Réinitialiser votre mot de passe",
  }),
});

app.post("/api/login/live-check", async (req, res) => {
  try {
    const { mail, password, phone, loginRole } = req.body || {};
    const normalizedMail = normalizeMail(mail);

    const rootUser = normalizedMail
      ? await usersCollection.findOne({ "accounts.mail": normalizedMail })
      : null;
    const matchedAccount =
      rootUser?.accounts?.find(
        (account) => normalizeMail(account.mail) === normalizedMail,
      ) || null;

    const passwordMatches = Boolean(matchedAccount && typeof password === "string" &&
      password.length >= 8 && verifyPassword(password, matchedAccount.password));
    return res.json({
      success: true,
      checks: {
        mail: Boolean(matchedAccount),
        phone: Boolean(matchedAccount && acceptsLoginPhone(matchedAccount, phone) &&
          (String(phone ?? "").trim() || passwordMatches)),
        password: passwordMatches,
        role: passwordMatches && acceptsLoginRole(matchedAccount, loginRole),
      },
    });
  } catch (error) {
    console.error("Erreur POST /api/login/live-check :", error);
    return res.status(500).json({
      success: false,
      checks: { mail: false, phone: false, password: false },
    });
  }
});

/* =========================
   CODE DE VÉRIFICATION CONNEXION
========================= */

app.post("/api/login/send-code", async (req, res) => {
  try {
    await cleanupVerificationStores();

    const { mail, password, phone, loginRole } = req.body || {};
    const normalizedMail = normalizeMail(mail);

    if (!normalizedMail || !password) {
      return res.status(400).json({
        success: false,
        error:
          "L'adresse e-mail et le mot de passe sont obligatoires.",
      });
    }

    const rootUser = await usersCollection.findOne({
      "accounts.mail": normalizedMail,
    });

    const accountExists = rootUser?.accounts?.some(
      (account) =>
        normalizeMail(account.mail) === normalizedMail &&
        verifyPassword(password, account.password) &&
        acceptsLoginRole(account, loginRole) &&
        acceptsLoginPhone(account, phone),
    );

    if (!accountExists) {
      return res.status(403).json({
        success: false,
        error: "Les informations de connexion sont incorrectes.",
      });
    }

    const code = createVerificationCode();
    const key = createVerificationKey(normalizedMail, "login");

    await storeVerificationCode(key, code);

    try {
      await sendAuthVerificationEmail({
        to: normalizedMail,
        code,
        subject: "Code de connexion Sonara Pack",
        title: "Connexion à votre compte",
      });
    } catch (deliveryError) {
      await deleteStoredVerificationCode(key).catch(() => {});
      throw deliveryError;
    }

    return res.json({ success: true, message: "Code envoyé." });
  } catch (error) {
    console.error("Erreur envoi code connexion :", error);
    return res.status(500).json({
      success: false,
      error: "Impossible d'envoyer le code.",
    });
  }
});

app.post("/api/login", async (req, res) => {
  try {
    const { mail, password, phone, loginRole, verificationToken } = req.body || {};
    const normalizedMail = normalizeMail(mail);

    if (
      !normalizedMail ||
      !password ||
      !verificationToken
    ) {
      return res.status(400).json({
        success: false,
        error: "Informations de connexion incomplètes.",
      });
    }

    if (
      !(await consumeVerifiedToken({
        token: verificationToken,
        mail: normalizedMail,
        purpose: "login",
      }))
    ) {
      return res.status(403).json({
        success: false,
        error: "Vérification e-mail obligatoire ou expirée.",
      });
    }

    let rootUser = await usersCollection.findOne({
      "accounts.mail": normalizedMail,
    });

    let account = null;

    if (rootUser) {
      account = rootUser.accounts.find(
        (currentAccount) =>
          normalizeMail(currentAccount.mail) === normalizedMail &&
          verifyPassword(password, currentAccount.password) &&
          acceptsLoginRole(currentAccount, loginRole) &&
          acceptsLoginPhone(currentAccount, phone),
      );
    }

    if (!account) {
      return res.status(401).json({
        success: false,
        error: "Les informations de connexion sont incorrectes.",
      });
    }

    const legacyArtistBlocked =
      String(account.role || "").toLowerCase() === "both" &&
      ["rejected", "banned"].includes(
        String(account.status || "").toLowerCase(),
      );

    if (legacyArtistBlocked) {
      account.artistStatus = account.artistStatus || account.status;
      account.artistModeratedAt =
        account.artistModeratedAt ||
        account.moderatedAt ||
        new Date().toISOString();
      account.role = "user";
      account.status = "approved";
      account.updatedAt = new Date().toISOString();

      await saveAccountState(rootUser, account);
    }

    let redirectTo = "/home.html";

    if (account.role === "artist" || account.role === "both") {
      redirectTo = "/app/pages/creator/dashboard.html";
    }

    const returnedAccount = sanitizeAccount(account, rootUser.id);

    return res.status(200).json({
      success: true,
      account: returnedAccount,
      redirectTo,
    });
  } catch (error) {
    console.error("Erreur POST /api/login :", error);

    return res.status(500).json({
      success: false,
      error: "Connexion impossible.",
    });
  }
});

/* =========================
   LISTE ET CHANGEMENT DE COMPTE
========================= */

app.post("/api/accounts/list", async (req, res) => {
  try {
    const { userId, currentAccountId } = req.body || {};
    const rootUser = await usersCollection.findOne({
      id: String(userId),
      "accounts.accountId": String(currentAccountId),
    });

    if (!rootUser) {
      return res
        .status(403)
        .json({ success: false, error: "Session non autorisée." });
    }

    const accounts = rootUser.accounts.map((item) =>
      sanitizeAccount(item, rootUser.id),
    );
    return res.json({ success: true, accounts });
  } catch (error) {
    console.error("Erreur POST /api/accounts/list :", error);
    return res
      .status(500)
      .json({ success: false, error: "Chargement des comptes impossible." });
  }
});

app.post("/api/accounts/switch", async (req, res) => {
  try {
    const { userId, currentAccountId, targetAccountId } = req.body || {};
    const rootUser = await usersCollection.findOne({
      id: String(userId),
      accounts: {
        $all: [
          { $elemMatch: { accountId: String(currentAccountId) } },
          { $elemMatch: { accountId: String(targetAccountId) } },
        ],
      },
    });

    const targetAccount = rootUser?.accounts?.find(
      (item) => String(item.accountId) === String(targetAccountId),
    );
    if (!rootUser || !targetAccount) {
      return res
        .status(403)
        .json({
          success: false,
          error: "Ce compte n'appartient pas à votre profil principal.",
        });
    }

    const profile = sanitizeAccount(targetAccount, rootUser.id);
    let redirectTo = "/home.html";
    if (targetAccount.status === "pending")
      redirectTo = "/app/pages/auth/pending.html";
    else if (targetAccount.role === "artist" || targetAccount.role === "both")
      redirectTo = "/app/pages/creator/dashboard.html";

    return res.json({ success: true, profile, account: profile, redirectTo });
  } catch (error) {
    console.error("Erreur POST /api/accounts/switch :", error);
    return res
      .status(500)
      .json({ success: false, error: "Changement de compte impossible." });
  }
});

app.post("/api/accounts/login/send-code", async (req, res) => {
  try {
    await cleanupVerificationStores();

    const { mail, password, phone, loginRole } = req.body || {};
    const normalizedMail = normalizeMail(mail);

    if (!normalizedMail || !password) {
      return res.status(400).json({
        success: false,
        error:
          "L'adresse e-mail et le mot de passe sont obligatoires.",
      });
    }

    const rootUser = await usersCollection.findOne({
      "accounts.mail": normalizedMail,
    });

    const targetAccount = rootUser?.accounts?.find(
      (item) =>
        normalizeMail(item.mail) === normalizedMail &&
        verifyPassword(password, item.password) &&
        acceptsLoginRole(item, loginRole) &&
        acceptsLoginPhone(item, phone),
    );

    if (!rootUser || !targetAccount) {
      return res.status(403).json({
        success: false,
        error: "Les informations de connexion sont incorrectes.",
      });
    }

    const code = createVerificationCode();
    const key = createVerificationKey(normalizedMail, "login-existing");

    await storeVerificationCode(key, code);

    try {
      await sendAuthVerificationEmail({
        to: normalizedMail,
        code,
        subject: "Code de connexion Sonara Pack",
        title: "Connexion à votre compte",
      });
    } catch (deliveryError) {
      await deleteStoredVerificationCode(key).catch(() => {});
      throw deliveryError;
    }

    return res.json({ success: true, message: "Code envoyé." });
  } catch (error) {
    console.error("Erreur envoi code connexion compte :", error);
    return res
      .status(500)
      .json({ success: false, error: "Impossible d'envoyer le code." });
  }
});

/* =========================
   CONNEXION À UN COMPTE EXISTANT
========================= */

app.post("/api/accounts/login", async (req, res) => {
  try {
    const { mail, password, phone, loginRole, verificationToken } = req.body || {};
    const normalizedMail = normalizeMail(mail);

    if (
      !normalizedMail ||
      !password ||
      !verificationToken
    ) {
      return res.status(400).json({
        success: false,
        error: "Informations de connexion incomplètes.",
      });
    }

    if (
      !(await consumeVerifiedToken({
        token: verificationToken,
        mail: normalizedMail,
        purpose: "login-existing",
      }))
    ) {
      return res.status(403).json({
        success: false,
        error: "Vérification e-mail obligatoire ou expirée.",
      });
    }

    const rootUser = await usersCollection.findOne({
      "accounts.mail": normalizedMail,
    });

    const account = rootUser?.accounts?.find(
      (item) =>
        normalizeMail(item.mail) === normalizedMail &&
        verifyPassword(password, item.password) &&
        acceptsLoginRole(item, loginRole) &&
        acceptsLoginPhone(item, phone),
    );

    if (!rootUser || !account) {
      return res.status(403).json({
        success: false,
        error: "Les informations de connexion sont incorrectes.",
      });
    }

    const returnedAccount = sanitizeAccount(account, rootUser.id);

    let redirectTo = "/home.html";
    if (account.status === "pending")
      redirectTo = "/app/pages/auth/pending.html";
    else if (account.role === "artist" || account.role === "both") {
      redirectTo = "/app/pages/creator/dashboard.html";
    }

    return res.status(200).json({
      success: true,
      profile: returnedAccount,
      account: returnedAccount,
      redirectTo,
    });
  } catch (error) {
    console.error("Erreur POST /api/accounts/login :", error);
    return res
      .status(500)
      .json({ success: false, error: "Connexion au compte impossible." });
  }
});

/* =========================
   STRIPE CONNECT
========================= */

app.post("/api/stripe/connect-account", async (req, res) => {
  try {
    const { artistId, email } = req.body;

    const result = await findRootAndAccountById(artistId);

    if (!result?.account) {
      return res.status(404).json({
        error: "Utilisateur introuvable.",
      });
    }

    const artist = result.account;

    if (artist.role !== "artist" && artist.role !== "both") {
      return res.status(403).json({
        error: "Seuls les artistes peuvent créer un compte Stripe.",
      });
    }

    if (artist.stripeAccountId) {
      const existingStripeAccount = await stripe.accounts.retrieve(
        artist.stripeAccountId,
      );

      const existingStatus =
        existingStripeAccount.charges_enabled &&
        existingStripeAccount.payouts_enabled
          ? "verified"
          : "onboarding_started";

      artist.stripeStatus = existingStatus;

      await saveAccountState(result.rootUser, artist);

      if (existingStatus === "verified") {
        const loginLink = await stripe.accounts.createLoginLink(
          artist.stripeAccountId,
        );

        return res.status(200).json({
          success: true,
          reused: true,
          accountId: artist.stripeAccountId,
          stripeStatus: existingStatus,
          url: loginLink.url,
        });
      }

      const existingAccountLink = await stripe.accountLinks.create({
        account: artist.stripeAccountId,
        refresh_url: `${resolveFrontUrl(req)}/app/pages/creator/management/bank.html`,
        return_url: `${resolveFrontUrl(req)}/app/pages/creator/management/bank.html?stripe=success`,
        type: "account_onboarding",
      });

      return res.status(200).json({
        success: true,
        reused: true,
        accountId: artist.stripeAccountId,
        stripeStatus: existingStatus,
        url: existingAccountLink.url,
      });
    }

    const stripeAccount = await stripe.accounts.create({
      type: "express",
      country: "FR",
      email: email || artist.mail,

      capabilities: {
        card_payments: {
          requested: true,
        },

        transfers: {
          requested: true,
        },
      },
    });

    artist.stripeAccountId = stripeAccount.id;

    artist.stripeStatus = "onboarding_started";

    await saveAccountState(result.rootUser, artist);

    const accountLink = await stripe.accountLinks.create({
      account: stripeAccount.id,

      refresh_url: `${resolveFrontUrl(req)}/app/pages/creator/management/bank.html`,

      return_url: `${resolveFrontUrl(req)}/app/pages/creator/management/bank.html?stripe=success`,

      type: "account_onboarding",
    });

    return res.status(200).json({
      success: true,
      accountId: stripeAccount.id,
      stripeStatus: artist.stripeStatus,
      url: accountLink.url,
    });
  } catch (error) {
    console.error("STRIPE CONNECT ERROR :", error);

    return res.status(500).json({
      error: error.message,
    });
  }
});

app.post("/api/stripe/continue-onboarding", async (req, res) => {
  try {
    const { artistId } = req.body;

    const result = await findRootAndAccountById(artistId);

    const artist = result?.account;

    if (!artist?.stripeAccountId) {
      return res.status(404).json({
        error: "Compte Stripe introuvable.",
      });
    }

    const accountLink = await stripe.accountLinks.create({
      account: artist.stripeAccountId,

      refresh_url: `${resolveFrontUrl(req)}/app/pages/creator/management/bank.html`,

      return_url: `${resolveFrontUrl(req)}/app/pages/creator/management/bank.html?stripe=success`,

      type: "account_onboarding",
    });

    return res.status(200).json({
      success: true,
      url: accountLink.url,
    });
  } catch (error) {
    console.error("STRIPE CONTINUE ONBOARDING ERROR :", error);

    return res.status(500).json({
      error: error.message,
    });
  }
});

app.post("/api/stripe/login-link", async (req, res) => {
  try {
    const { artistId } = req.body || {};

    const result = await findRootAndAccountById(artistId);

    const artist = result?.account;

    if (!artist?.stripeAccountId) {
      return res.status(404).json({
        success: false,
        error: "Compte Stripe introuvable.",
      });
    }

    const loginLink = await stripe.accounts.createLoginLink(
      artist.stripeAccountId,
    );

    return res.status(200).json({
      success: true,
      url: loginLink.url,
    });
  } catch (error) {
    console.error("STRIPE LOGIN LINK ERROR :", error);

    return res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

app.post("/api/stripe/account-status", async (req, res) => {
  try {
    const { artistId } = req.body;

    const result = await findRootAndAccountById(artistId);

    const artist = result?.account;

    if (!artist?.stripeAccountId) {
      return res.status(404).json({
        error: "Compte Stripe introuvable.",
      });
    }

    const stripeAccount = await stripe.accounts.retrieve(
      artist.stripeAccountId,
    );

    artist.stripeStatus =
      stripeAccount.charges_enabled && stripeAccount.payouts_enabled
        ? "verified"
        : "onboarding_started";

    await saveAccountState(result.rootUser, artist);

    return res.status(200).json({
      success: true,
      stripeStatus: artist.stripeStatus,
      stripeAccountId: artist.stripeAccountId,
      chargesEnabled: stripeAccount.charges_enabled,
      payoutsEnabled: stripeAccount.payouts_enabled,
      detailsSubmitted: stripeAccount.details_submitted,
      requirementsCurrentlyDue: stripeAccount.requirements?.currently_due || [],
    });
  } catch (error) {
    console.error("STRIPE ACCOUNT STATUS ERROR :", error);

    return res.status(500).json({
      error: error.message,
    });
  }
});

/* =========================
   DOWNLOADS ACCOUNT
========================= */

app.post("/api/add-downloaded-pack", (_req, res) => {
  return res.status(410).json({
    success: false,
    code: "LEGACY_DOWNLOAD_ROUTE_DISABLED",
    message:
      "Cette ancienne route de téléchargement est désactivée. Utilisez le parcours avec acceptation de licence.",
  });
});

app.post("/api/add-downloaded-track", (_req, res) => {
  return res.status(410).json({
    success: false,
    code: "LEGACY_DOWNLOAD_ROUTE_DISABLED",
    message:
      "Cette ancienne route de téléchargement est désactivée. Utilisez le parcours avec acceptation de licence.",
  });
});

app.get("/api/pending-users", requireFounderKey, async (req, res) => {
  try {
    const documents = await usersCollection.find({}).toArray();

    const pendingUsers = [];

    for (const document of documents) {
      if (Array.isArray(document.accounts)) {
        for (const account of document.accounts) {
          if (account.status === "pending") {
            pendingUsers.push(sanitizeAccount(account, document.id));
          }
        }
      }
    }

    return res.status(200).json(pendingUsers);
  } catch (error) {
    console.error("Erreur GET /api/pending-users :", error);

    return res.status(500).json({
      success: false,
      message: "Impossible de récupérer les utilisateurs en attente.",
    });
  }
});

app.get("/api/users/:id", async (req, res) => {
  try {
    const result = await findRootAndAccountById(req.params.id);

    if (!result?.account) {
      return res.status(404).json({
        success: false,
        message: "Utilisateur introuvable",
      });
    }

    const returnedAccount = sanitizeAccount(result.account, result.rootUser.id);

    return res.status(200).json({
      success: true,
      account: returnedAccount,
    });
  } catch (error) {
    console.error("Erreur GET /api/users/:id :", error);

    return res.status(500).json({
      success: false,
      message: "Impossible de récupérer l'utilisateur.",
    });
  }
});

app.patch("/api/users/:id/status", requireFounderKey, async (req, res) => {
  try {
    const { status } = req.body;

    const result = await findRootAndAccountById(req.params.id);

    if (!result?.account) {
      return res.status(404).json({
        success: false,
        message: "Utilisateur introuvable",
      });
    }

    const moderatedAt = new Date().toISOString();

    if (status === "rejected" && !result.account.originalRole) {
      result.account.originalRole = String(
        result.account.role || "user",
      ).toLowerCase();
    }

    if (
      status === "rejected" &&
      String(result.account.role || "").toLowerCase() === "both"
    ) {
      result.account.artistStatus = "rejected";
      result.account.artistModeratedAt = moderatedAt;
      result.account.role = "user";
      result.account.status = "approved";
    } else {
      result.account.status = status;
    }

    result.account.moderatedAt = moderatedAt;

    await saveAccountState(result.rootUser, result.account);

    if (status === "rejected") {
      await createModerationDecisionNotice({
        accountId: result.account.accountId || result.account.id,
        decisionType: "artist_rejection",
        reason: req.body?.reason,
        initialDecision: "rejected",
      });
    }

    const returnedAccount = sanitizeAccount(result.account, result.rootUser.id);

    return res.status(200).json({
      success: true,
      message: `Utilisateur ${status}`,
      account: returnedAccount,
    });
  } catch (error) {
    console.error("Erreur PATCH /api/users/:id/status :", error);

    return res.status(500).json({
      success: false,
      message: "Impossible de modifier le statut.",
    });
  }
});

/* =========================
   PROFILE PATCH
========================= */

app.patch("/api/profile", upload.single("imageProfile"), async (req, res) => {
  try {
    const id = String(req.body.id || "");
    if (!req.sonaraIdentity || String(req.sonaraIdentity.accountId) !== id)
      return res
        .status(403)
        .json({ success: false, code: "ACCOUNT_FORBIDDEN" });
    const pseudo = req.body.pseudo?.trim();

    const biography = String(req.body.biography || "").trim();

    if (!id) {
      return res.status(400).json({
        success: false,
        message: "Identifiant utilisateur introuvable.",
      });
    }

    if (!pseudo) {
      return res.status(400).json({
        success: false,
        message: "Le pseudo ne peut pas être vide.",
      });
    }

    if (pseudo.length > 30) {
      return res.status(400).json({
        success: false,
        message: "Le pseudo ne peut pas dépasser 30 caractères.",
      });
    }

    if (biography.length > 500) {
      return res.status(400).json({
        success: false,
        message: "La biographie ne peut pas dépasser 500 caractères.",
      });
    }

    const result = await findRootAndAccountById(id);

    if (!result?.account) {
      return res.status(404).json({
        success: false,
        message: "Utilisateur introuvable.",
      });
    }

    const account = result.account;

    account.pseudo = pseudo;

    if (req.file) {
      account.imageProfile = await uploadToR2(req.file, "profiles");
    }

    await saveAccountState(result.rootUser, account);

    return res.status(200).json({
      success: true,
      message: "Profil mis à jour avec succès.",
      profile: sanitizeAccount(account, result.rootUser.id),
    });
  } catch (error) {
    console.error("Erreur PATCH /api/profile :", error);

    return res.status(500).json({
      success: false,
      message: "Impossible de modifier le profil.",
    });
  }
});

/* =========================
   ACCOUNT SETTINGS
========================= */

/* =========================
   FOUNDER — ACCOUNT SYNC QUEUE
========================= */

const SONARA_FOUNDER_SYNC_ENVIRONMENT = "prod";

function createFounderAccountSyncSnapshot(account = {}, rootUser = {}) {
  return {
    id: String(account.id || account.accountId || ""),
    accountId: String(account.accountId || account.id || ""),
    userId: String(rootUser.id || rootUser.userId || account.userId || ""),
    firstname: String(account.firstname || ""),
    lastname: String(account.lastname || ""),
    date: String(account.date || ""),
    phone: String(account.phone || ""),
    mail: String(account.mail || account.email || ""),
    pseudo: String(account.pseudo || ""),
    artistname: String(account.artistname || ""),
    role: String(account.role || ""),
    status: String(account.status || ""),
    artistStatus: account.artistStatus || null,
    imageArtist: account.imageArtist || null,
    updatedAt: account.updatedAt || new Date().toISOString(),
  };
}

function getChangedFounderAccountFields(previousValues = {}, nextValues = {}) {
  return Object.keys(nextValues).filter(
    (field) =>
      String(previousValues[field] ?? "") !== String(nextValues[field] ?? ""),
  );
}

function queueFounderAccountSync({
  rootUser,
  account,
  changeType,
  changedFields = [],
  previousValues = {},
}) {
  const normalizedFields = [
    ...new Set(
      changedFields.map((field) => String(field || "").trim()).filter(Boolean),
    ),
  ];

  if (!normalizedFields.length) {
    return null;
  }

  const now = new Date().toISOString();
  const previousSync =
    account.founderSync && account.founderSync.pending === true
      ? account.founderSync
      : null;

  const previousChangeTypes = Array.isArray(previousSync?.changeTypes)
    ? previousSync.changeTypes
    : [];

  const previousChangedFields = Array.isArray(previousSync?.changedFields)
    ? previousSync.changedFields
    : [];

  const preservedPreviousValues = {
    ...previousValues,
    ...(previousSync?.previousValues || {}),
  };

  account.updatedAt = now;
  rootUser.updatedAt = now;

  account.founderSync = {
    pending: true,
    eventId: `account_change_${Date.now()}_${crypto
      .randomBytes(4)
      .toString("hex")}`,
    revision: Number(previousSync?.revision || 0) + 1,
    environment: SONARA_FOUNDER_SYNC_ENVIRONMENT,
    source: "sonara-pack",
    changeTypes: [
      ...new Set([...previousChangeTypes, String(changeType || "account")]),
    ],
    changedFields: [
      ...new Set([...previousChangedFields, ...normalizedFields]),
    ],
    previousValues: preservedPreviousValues,
    account: createFounderAccountSyncSnapshot(account, rootUser),
    queuedAt: previousSync?.queuedAt || now,
    updatedAt: now,
    containsPassword: false,
  };

  return account.founderSync;
}

function createFounderSyncResponse(sync) {
  return sync
    ? {
        queued: true,
        eventId: sync.eventId,
        revision: sync.revision,
      }
    : {
        queued: false,
        reason: "no_change",
      };
}

app.patch("/api/account/password", async (req, res) => {
  try {
    const id = String(req.body.id || "");
    const currentPassword = req.body.currentPassword;
    const newPassword = req.body.newPassword;

    if (!id || !currentPassword || !newPassword) {
      return res.status(400).json({
        success: false,
        message: "Informations manquantes.",
      });
    }

    const result = await findRootAndAccountById(id);

    if (!result?.account) {
      return res.status(404).json({
        success: false,
        message: "Utilisateur introuvable.",
      });
    }

    const account = result.account;

    if (!verifyPassword(currentPassword, account.password)) {
      return res.status(401).json({
        success: false,
        message: "Mot de passe actuel incorrect.",
      });
    }

    if (newPassword.length > 128)
      return res
        .status(400)
        .json({
          success: false,
          message: "Mot de passe trop long (128 caractères maximum).",
        });
    if (newPassword.length < 8) {
      return res.status(400).json({
        success: false,
        message: "Le nouveau mot de passe doit contenir au moins 8 caractères.",
      });
    }

    account.password = hashPassword(newPassword);
    account.authSessions = [];

    const founderSync = queueFounderAccountSync({
      rootUser: result.rootUser,
      account,
      changeType: "password",
      changedFields: ["password"],
    });

    await saveAccountState(result.rootUser, account);

    return res.status(200).json({
      success: true,
      message: "Mot de passe modifié.",
      founderSync: createFounderSyncResponse(founderSync),
    });
  } catch (error) {
    console.error("Erreur PATCH /api/account/password :", error);

    return res.status(500).json({
      success: false,
      message: "Impossible de modifier le mot de passe.",
    });
  }
});

app.patch("/api/account/informations", async (req, res) => {
  try {
    const id = String(req.body.id || "");

    const firstname = req.body.firstname?.trim();

    const lastname = req.body.lastname?.trim();

    const date = req.body.date || "";

    const phone = req.body.phone?.trim() || "";

    if (!id) {
      return res.status(400).json({
        success: false,
        message: "Identifiant utilisateur introuvable.",
      });
    }

    if (!firstname || !lastname) {
      return res.status(400).json({
        success: false,
        message: "Le prénom et le nom sont obligatoires.",
      });
    }

    const result = await findRootAndAccountById(id);

    if (!result?.account) {
      return res.status(404).json({
        success: false,
        message: "Utilisateur introuvable.",
      });
    }

    const account = result.account;

    const previousValues = {
      firstname: account.firstname || "",
      lastname: account.lastname || "",
      date: account.date || "",
      phone: account.phone || "",
    };

    const nextValues = {
      firstname,
      lastname,
      date,
      phone,
    };

    const changedFields = getChangedFounderAccountFields(
      previousValues,
      nextValues,
    );

    account.firstname = firstname;
    account.lastname = lastname;
    account.date = date;
    account.phone = phone;

    const founderSync = queueFounderAccountSync({
      rootUser: result.rootUser,
      account,
      changeType: "informations",
      changedFields,
      previousValues,
    });

    await saveAccountState(result.rootUser, account);

    const updatedAccount = sanitizeAccount(account, result.rootUser.id);

    delete updatedAccount.founderSync;

    return res.status(200).json({
      success: true,
      message: "Informations du compte modifiées.",
      account: updatedAccount,
      founderSync: createFounderSyncResponse(founderSync),
    });
  } catch (error) {
    console.error("Erreur PATCH /api/account/informations :", error);

    return res.status(500).json({
      success: false,
      message: "Impossible de modifier les informations du compte.",
    });
  }
});

app.patch("/api/account/email", async (req, res) => {
  try {
    const id = String(req.body.id || "");

    const newMail = normalizeMail(req.body.newMail);

    const currentPassword = req.body.currentPassword;

    if (!id) {
      return res.status(400).json({
        success: false,
        message: "Identifiant utilisateur introuvable.",
      });
    }

    if (!newMail || !currentPassword) {
      return res.status(400).json({
        success: false,
        message: "Veuillez remplir tous les champs.",
      });
    }

    const result = await findRootAndAccountById(id);

    if (!result?.account) {
      return res.status(404).json({
        success: false,
        message: "Utilisateur introuvable.",
      });
    }

    const account = result.account;

    if (!verifyPassword(currentPassword, account.password)) {
      return res.status(401).json({
        success: false,
        message: "Mot de passe incorrect.",
      });
    }

    const currentAccountId = account.accountId || account.id;

    if (await isMailAlreadyUsed(newMail, currentAccountId)) {
      return res.status(409).json({
        success: false,
        message: "Cette adresse e-mail est déjà utilisée.",
      });
    }

    const previousValues = {
      mail: account.mail || "",
    };

    const changedFields = getChangedFounderAccountFields(previousValues, {
      mail: newMail,
    });

    account.mail = newMail;

    const founderSync = queueFounderAccountSync({
      rootUser: result.rootUser,
      account,
      changeType: "email",
      changedFields,
      previousValues,
    });

    await saveAccountState(result.rootUser, account);

    const updatedAccount = sanitizeAccount(account, result.rootUser.id);

    delete updatedAccount.founderSync;

    return res.status(200).json({
      success: true,
      message: "Adresse e-mail modifiée.",
      account: updatedAccount,
      founderSync: createFounderSyncResponse(founderSync),
    });
  } catch (error) {
    console.error("Erreur PATCH /api/account/email :", error);

    return res.status(500).json({
      success: false,
      message: "Impossible de modifier l'adresse e-mail.",
    });
  }
});

/* =========================
   CREATOR — MES PACKS
========================= */

function creatorPackPrice(value) {
  const parsed = Number(
    String(value ?? 0)
      .replace("€", "")
      .replace(",", ".")
      .trim(),
  );
  return Number.isFinite(parsed) ? parsed : 0;
}

function creatorPackBelongsTo(pack, accountId) {
  return [pack?.artistId, pack?.accountId, pack?.artistAccountId]
    .filter(Boolean)
    .some((value) => String(value) === String(accountId));
}

function isPackHiddenByModeration(pack) {
  return Boolean(
    pack?.moderationHidden === true ||
    String(pack?.status || "").toLowerCase() === "moderation_hidden",
  );
}

function isCreatorAccountActive(account) {
  const role = String(account?.role || "").toLowerCase();
  const status = String(account?.status || "").toLowerCase();
  const artistStatus = String(account?.artistStatus || "").toLowerCase();

  return (
    ["artist", "both"].includes(role) &&
    status === "approved" &&
    !["banned", "suspended", "rejected"].includes(artistStatus)
  );
}

function creatorPackWasPublished(pack) {
  return Boolean(
    pack?.wasPublished ||
    pack?.publishedAt ||
    String(pack?.status || "").toLowerCase() === "approved",
  );
}

async function fetchCreatorStripeSales(artistIds) {
  if (!commercialPolicy.stripeEnabled) return [];
  const acceptedArtistIds = new Set(
    (Array.isArray(artistIds) ? artistIds : [artistIds])
      .filter(Boolean)
      .map((value) => String(value)),
  );
  const sales = [];
  let startingAfter;

  do {
    const page = await stripe.checkout.sessions.list({
      limit: 100,
      ...(startingAfter ? { starting_after: startingAfter } : {}),
      expand: ["data.payment_intent"],
    });

    for (const session of page.data) {
      const metadata = session.metadata || {};
      if (
        session.mode !== "payment" ||
        session.payment_status !== "paid" ||
        !acceptedArtistIds.has(String(metadata.artistId || ""))
      ) {
        continue;
      }

      let paymentIntent = session.payment_intent;
      if (typeof paymentIntent === "string") {
        paymentIntent = await stripe.paymentIntents.retrieve(paymentIntent);
      }

      const amountTotal = Number(
        session.amount_total ?? paymentIntent?.amount_received ?? 0,
      );
      const applicationFee = Number(paymentIntent?.application_fee_amount ?? 0);
      const artistRevenue = Math.max(0, amountTotal - applicationFee);
      const buyerId = String(
        metadata.userId ||
          session.customer_details?.email ||
          session.customer_email ||
          session.customer ||
          session.id,
      );

      sales.push({
        sessionId: session.id,
        packId: String(metadata.packId || ""),
        trackId: String(metadata.trackId || ""),
        buyerId,
        amountTotal,
        applicationFee,
        artistRevenue,
        paidAt: session.created
          ? new Date(session.created * 1000).toISOString()
          : null,
      });
    }

    startingAfter =
      page.has_more && page.data.length
        ? page.data[page.data.length - 1].id
        : null;
  } while (startingAfter);

  return sales;
}

async function buildCreatorPackOverview(accountId, artistIds = [accountId]) {
  const packs = await packsCollection.find({}).toArray();
  const creatorPacks = packs.filter(
    (pack) =>
      creatorPackBelongsTo(pack, accountId) &&
      !pack.rejectionForfeitedAt &&
      !isPackHiddenByModeration(pack) &&
      commercialPolicy.canAccessContentType(pack?.contentType),
  );
  const creatorPackIds = creatorPacks
    .map((pack) => String(pack?.id || "").trim())
    .filter(Boolean);
  const creatorTrackIds = creatorPacks.flatMap((pack) =>
    (Array.isArray(pack?.tracks) ? pack.tracks : [])
      .map((track) => String(track?.id || "").trim())
      .filter(Boolean),
  );
  const acquisitionRoots =
    creatorPackIds.length || creatorTrackIds.length
      ? await usersCollection
          .find({
            $or: [
              ...(creatorPackIds.length
                ? [
                    { "accounts.downloadedPacks": { $in: creatorPackIds } },
                    {
                      "accounts.downloadHistory.packId": {
                        $in: creatorPackIds,
                      },
                    },
                  ]
                : []),
              ...(creatorTrackIds.length
                ? [{ "accounts.downloadedTracks": { $in: creatorTrackIds } }]
                : []),
            ],
          })
          .toArray()
      : [];
  const acquisitionAnalytics = buildCreatorAcquisitionAnalytics(
    acquisitionRoots,
    creatorPacks,
  );
  let stripeSales = [];
  let stripeStatsAvailable = true;

  try {
    stripeSales = await fetchCreatorStripeSales(artistIds);
  } catch (error) {
    stripeStatsAvailable = false;
    console.error("Erreur statistiques Stripe Creator :", error);
  }

  const enriched = creatorPacks.map((pack) => {
    const packSales = stripeSales.filter(
      (sale) => String(sale.packId) === String(pack.id),
    );
    const buyers = new Set(packSales.map((sale) => sale.buyerId));
    const revenueCents = packSales.reduce(
      (sum, sale) => sum + sale.artistRevenue,
      0,
    );
    const downloads = acquisitionAnalytics.byPack[String(pack.id)] || {
      downloadCount: 0,
      packDownloadCount: 0,
      trackDownloadCount: 0,
      uniqueDownloaders: 0,
    };
    const { _id, ...publicPack } = pack;

    return {
      ...publicPack,
      license: normalizePackLicense(pack.license),
      licenseSummary: licenseModerationSummary(pack),
      trackCount: Array.isArray(pack.tracks) ? pack.tracks.length : 0,
      resourceCount: Array.isArray(pack.resources) ? pack.resources.length : 0,
      ...downloads,
      salesCount: packSales.length,
      buyerCount: buyers.size,
      revenue: Number((revenueCents / 100).toFixed(2)),
    };
  });

  return {
    packs: enriched.sort(
      (a, b) =>
        new Date(b.updatedAt || b.createdAt || 0) -
        new Date(a.updatedAt || a.createdAt || 0),
    ),
    stats: {
      packCount: enriched.length,
      publishedCount: enriched.filter((pack) => pack.status === "approved")
        .length,
      ...acquisitionAnalytics.totals,
      salesCount: stripeSales.length,
      buyerCount: new Set(stripeSales.map((sale) => sale.buyerId)).size,
      revenue: Number(
        (
          stripeSales.reduce((sum, sale) => sum + sale.artistRevenue, 0) / 100
        ).toFixed(2),
      ),
      stripeStatsAvailable,
    },
    recentAcquisitions: acquisitionAnalytics.recentAcquisitions,
    commercialState: commercialPolicy.publicState(),
  };
}

app.get("/api/creator/packs/:accountId", async (req, res) => {
  try {
    const accountId = String(req.params.accountId || "").trim();
    if (!accountId)
      return res
        .status(400)
        .json({ success: false, message: "Compte artiste manquant." });
    const result = await findRootAndAccountById(accountId);
    if (!result?.account || !isCreatorAccountActive(result.account)) {
      return res
        .status(403)
        .json({
          success: false,
          message: "Compte artiste indisponible ou sanctionné.",
        });
    }
    const artistIds = [
      result.account.accountId,
      result.account.id,
      result.rootUser?.id,
      accountId,
    ].filter(Boolean);
    return res.json({
      success: true,
      ...(await buildCreatorPackOverview(accountId, artistIds)),
    });
  } catch (error) {
    console.error("Erreur GET /api/creator/packs/:accountId :", error);
    return res
      .status(500)
      .json({
        success: false,
        message: "Impossible de récupérer les packs de l’artiste.",
      });
  }
});

// Pre-V1 — update preview metadata without resubmitting published audio.
app.patch("/api/creator/packs/:id/situation", async (req,res)=>{
  try {
    const accountId=String(req.body?.accountId || "");
    if (!accountId || String(req.sonaraIdentity?.accountId || "")!==accountId) return res.status(403).json({success:false,code:"ACCOUNT_FORBIDDEN"});
    const pack=await packsCollection.findOne({id:String(req.params.id), moderationHidden:{$ne:true}, rejectionForfeitedAt:{$exists:false}});
    if(!pack || !creatorPackBelongsTo(pack,accountId)) return res.status(404).json({success:false,message:"Pack introuvable."});
    if(!isAudioCreatorCandidate(pack)) return res.status(422).json({success:false,message:"Cette situation est réservée aux packs musicaux."});
    if(req.body?.trackId != null)return res.status(422).json({success:false,code:"PACK_SITUATION_ONLY",message:"Actualise la page pour gérer les situations du pack et de ses tracks."});
    const issue=creatorPackPolicy.setPackSituation(pack,req.body?.creator_usage,req.body?.creator_attestation===true,req.body?.creator_track_usages);
    if(issue) return res.status(422).json({success:false,...issue});
    const filter={_id:pack._id, moderationHidden:{$ne:true}, rejectionForfeitedAt:{$exists:false}};
    const result=await packsCollection.updateOne(filter,{$set:{creator_usage:pack.creator_usage,creator_attestation:true,pack_destination:creatorPackPolicy.CREATOR,...(req.body?.creator_track_usages!==undefined?{creator_track_usages:creatorPackPolicy.catalogueTrackUsages(pack)}:{}),updatedAt:new Date().toISOString()}});
    if(!result.matchedCount)return res.status(409).json({success:false,message:"Le pack a changé. Actualise la page."});
    return res.json({success:true,creator_usage:pack.creator_usage,creator_track_usages:creatorPackPolicy.catalogueTrackUsages(pack),creator_usages:creatorPackPolicy.catalogueUsageIds(pack)});
  } catch(error){ return res.status(500).json({success:false,message:"Impossible de modifier la situation."}); }
});
app.patch("/api/creator/packs/:id/preview", async (req, res) => {
  try {
    const accountId = String(req.body?.accountId || "");
    if (!req.sonaraIdentity || req.sonaraIdentity.accountId !== accountId) return res.status(403).json({success:false,code:"ACCOUNT_FORBIDDEN"});
    const pack = await packsCollection.findOne({id:String(req.params.id), moderationHidden:{$ne:true},rejectionForfeitedAt:{$exists:false}});
    if (!pack || !creatorPackBelongsTo(pack, accountId)) return res.status(404).json({success:false,message:"Pack introuvable."});
    if (String(pack.contentType || "audio").toLowerCase() !== "audio") return res.status(400).json({success:false,message:"Ce pack n'est pas audio."});
    const tracks = Array.isArray(pack.tracks) ? pack.tracks : [];
    const track = tracks.find(t => String(t.id) === String(req.body?.trackId));
    if (!track) return res.status(404).json({success:false,message:"Son introuvable."});
    const mode = String(req.body?.previewMode || "");
    if (!["auto", "manual"].includes(mode)) return res.status(400).json({success:false,message:"Mode de preview invalide."});
    if (mode === "manual") {
      track.previewStart = validatePreviewStart(req.body?.previewStart, track.audioDuration || track.duration);
      track.previewChosenBy = "artist";
    } else {
      track.previewStart = Math.max(0, Number(track.previewAutoStart ?? track.previewStart) || 0);
      track.previewChosenBy = "system";
    }
    track.previewMode = mode;
    track.previewDuration = Math.min(30, Math.max(1, Number(track.audioDuration || track.duration) || 30));
    track.previewFadeIn = 5;
    track.previewFadeOut = 5;
    track.previewUpdatedAt = new Date().toISOString();
    await packsCollection.updateOne({_id:pack._id},{$set:{tracks, updatedAt:track.previewUpdatedAt}});
    return res.json({success:true,preview:{id:track.id,previewStart:track.previewStart,previewDuration:track.previewDuration,previewMode:mode,previewChosenBy:track.previewChosenBy},moderationRequired:false});
  } catch (err) {
    return res.status(err instanceof RangeError ? 400 : 500).json({success:false,message:err instanceof RangeError ? err.message : "Impossible de sauvegarder la preview."});
  }
});

const { creatorPreviewEdge } = require("./backend/security/creator-preview-edge");
app.post("/api/creator/packs/:id/preview-listen", async (req,res) => {
  let workspace;
  try {
    const accountId = String(req.body?.accountId || "");
    if (!req.sonaraIdentity || req.sonaraIdentity.accountId !== accountId) return res.status(403).json({success:false});
    const pack = await packsCollection.findOne({id:String(req.params.id), moderationHidden:{$ne:true},rejectionForfeitedAt:{$exists:false}});
    if (!pack || !creatorPackBelongsTo(pack,accountId)) return res.status(404).json({success:false});
    const track = (pack.tracks||[]).find(t=>String(t.id)===String(req.body?.trackId));
    if (!track?.audioName) return res.status(404).json({success:false});
    const start = validatePreviewStart(req.body?.previewStart,track.audioDuration||track.duration);
    const duration=Math.min(30,Math.max(1,Number(track.audioDuration||track.duration)||30));
    const source=normalizePackR2Key(track.audioName);
    if(!source)return res.status(404).json({success:false,message:"Audio introuvable."});
    let generated;
    const generate=async()=>{
      if(generated)return generated;
      workspace=createPreviewWorkspace();
      await downloadPackR2File(source,workspace.inputPath);
      await renderAudioPreview({inputPath:workspace.inputPath,outputPath:workspace.outputPath,start,duration});
      generated=workspace.outputPath;
      return generated;
    };
    res.setHeader("Cache-Control","private, no-store");
    if (req.body?.delivery === "worker") {
      const signer=createMainPreviewSigner();
      if(signer) {
        try {
          const delivery=await creatorPreviewEdge({
            track,source,start,duration,sign:signer,
            exists:async hash=>{
              try {await r2.send(new HeadObjectCommand({Bucket:process.env.R2_BUCKET_NAME,Key:"derived/previews-v2/"+hash+".mp3"}));return true;}
              catch(err){if(err.$metadata?.httpStatusCode===404||["NotFound","NoSuchKey"].includes(err.name))return false;throw err;}
            },
            generate,
            upload:(hash,file)=>uploadLocalFileToR2(file,"derived/previews-v2/"+hash+".mp3","audio/mpeg")
          });
          if(delivery){workspace?.cleanup();return res.json({success:true,...delivery});}
        }catch(error){console.warn("[ARTIST PREVIEW] Worker indisponible, repli protégé.");}
      }
    }
    const file=await generate();
    return res.sendFile(file,error=>{workspace?.cleanup();if(error&&!res.headersSent)res.status(500).end();});
  } catch (err) {
    workspace?.cleanup();
    return res.status(err instanceof RangeError?400:503).json({success:false,message:err instanceof RangeError?err.message:"Extrait d'écoute indisponible."});
  }
});


app.patch("/api/creator/packs/:id/license", async (req, res) => {
  try {
    const packId = String(req.params.id || "").trim();
    const accountId = String(req.body?.accountId || "").trim();
    const submittedLicense = req.body?.license;

    if (
      !packId ||
      !accountId ||
      !submittedLicense ||
      typeof submittedLicense !== "object"
    ) {
      return res.status(400).json({
        success: false,
        message: "Pack, compte artiste ou licence manquant.",
      });
    }

    const pack = await packsCollection.findOne({ id: packId });
    if (!pack) {
      return res
        .status(404)
        .json({ success: false, message: "Pack introuvable." });
    }

    if (isPackHiddenByModeration(pack)) {
      return res.status(403).json({
        success: false,
        message: "Ce pack est masqué par une décision de modération.",
      });
    }

    if (!creatorPackBelongsTo(pack, accountId)) {
      return res.status(403).json({
        success: false,
        message: "Ce pack ne vous appartient pas.",
      });
    }

    if (!commercialPolicy.canAccessContentType(pack?.contentType)) {
      return res.status(403).json({
        success: false,
        code: "V1_FEATURE_LOCKED",
        message: "Cette ressource sera disponible lors du lancement de la V1.",
      });
    }

    const now = new Date().toISOString();
    const hadStoredLicense = Boolean(
      pack.license && typeof pack.license === "object",
    );
    const update = buildUpdatedPackLicense(pack.license, submittedLicense, {
      hasCurrent: hadStoredLicense,
      packId,
      accountId,
      now,
    });

    if (!update.changed) {
      const { _id, ...publicPack } = pack;
      return res.json({
        success: true,
        changed: false,
        moderationRequired: false,
        message: "La licence est déjà à jour.",
        pack: {
          ...publicPack,
          license: normalizePackLicense(pack.license),
        },
      });
    }

    if (hadStoredLicense) {
      await licenseProtection.archiveLicense(
        { ...pack, license: pack.license },
        now,
      );
    }

    const updates = {
      license: update.license,
      licenseUpdatedAt: now,
      updatedAt: now,
    };

    if (hadStoredLicense) {
      updates.licenseHistory = appendPackLicenseHistory(
        pack.licenseHistory,
        pack.license,
        { archivedAt: now, reason: "creator_license_update" },
      );
    } else if (!Array.isArray(pack.licenseHistory)) {
      updates.licenseHistory = [];
    }

    // Aucun changement de statut : une licence modifiée depuis My Packs
    // est immédiatement active pour les futurs acheteurs.
    const result = await packsCollection.findOneAndUpdate(
      { id: packId },
      { $set: updates },
      { returnDocument: "after" },
    );
    const updated = result?.value || result;
    if (!updated)
      throw new Error(
        "Le pack n’a pas été retrouvé après la mise à jour de sa licence.",
      );

    const { _id, ...publicPack } = updated;
    const newLicenseSnapshot = await licenseProtection.archiveLicense(
      publicPack,
      now,
    );
    await licenseProtection.audit("LICENSE_VERSION_UPDATED", {
      artistId: accountId,
      packId,
      licenseSnapshotId: newLicenseSnapshot.id,
      licenseVersion: newLicenseSnapshot.licenseVersion,
      licenseHash: newLicenseSnapshot.licenseHash,
      createdAt: now,
    });
    return res.json({
      success: true,
      changed: true,
      moderationRequired: false,
      message: "Licence enregistrée et mise à jour côté acheteur.",
      pack: {
        ...publicPack,
        license: normalizePackLicense(publicPack.license),
        licenseSummary: licenseModerationSummary(publicPack),
      },
    });
  } catch (error) {
    console.error("Erreur PATCH /api/creator/packs/:id/license :", error);
    return res.status(500).json({
      success: false,
      message: "Impossible d’enregistrer la licence du pack.",
    });
  }
});

app.patch(
  "/api/creator/packs/:id",
  handlePackRevisionUpload,
  async (req, res) => {
    const uploadedTemporaryFiles = Array.isArray(req.files)
      ? req.files.map((file) => file.path)
      : [];
    const downloadedTemporaryFiles = [];
    const temporaryZips = [];
    const newR2Keys = [];
    let revisionCommitted = false;

    try {
      const packId = String(req.params.id || "");
      const accountId = String(req.body?.accountId || "");
      // Le body multipart arrive APRES le middleware global : vérifier aussi ici.
      if (!req.sonaraIdentity || accountId !== req.sonaraIdentity.accountId) {
        return res
          .status(403)
          .json({ success: false, code: "ACCOUNT_FORBIDDEN" });
      }
      const pack = await packsCollection.findOne({ id: packId });

      if (!pack) {
        return res
          .status(404)
          .json({ success: false, message: "Pack introuvable." });
      }

      if (isPackHiddenByModeration(pack) || pack.rejectionForfeitedAt) {
        return res
          .status(403)
          .json({
            success: false,
            message: "Ce pack est masqué par une décision de modération.",
          });
      }

      if (!creatorPackBelongsTo(pack, accountId)) {
        return res
          .status(403)
          .json({ success: false, message: "Ce pack ne vous appartient pas." });
      }

      if (!commercialPolicy.canAccessContentType(pack?.contentType)) {
        return res.status(403).json({
          success: false,
          code: "V1_FEATURE_LOCKED",
          message:
            "Cette ressource sera disponible lors du lancement de la V1.",
        });
      }

      const tracks = (Array.isArray(pack.tracks) ? pack.tracks : []).map(
        (track) => ({ ...track }),
      );
      const updates = {};
      const now = new Date().toISOString();
      let requestedTracks = null;
      let audioVersionsUpdated = 0;

      if (req.body?.tracksData !== undefined) {
        try {
          requestedTracks = JSON.parse(String(req.body.tracksData || "[]"));
        } catch {
          return res
            .status(400)
            .json({
              success: false,
              message: "Les informations des sons sont invalides.",
            });
        }

        if (
          !Array.isArray(requestedTracks) ||
          requestedTracks.length !== tracks.length
        ) {
          return res
            .status(400)
            .json({
              success: false,
              message: "La liste des sons ne correspond pas au pack.",
            });
        }
      }

      if (isAudioCreatorCandidate(pack) && typeof req.body?.title === "string") {
        const issue=creatorPackPolicy.publicationIssue({...pack,title:req.body.title},{requireAttestation:false});
        if(issue) return res.status(422).json({success:false,...issue});
      }
      if (typeof req.body?.title === "string") {
        const title = req.body.title.trim();
        if (!title || title.length > 70) {
          return res
            .status(400)
            .json({
              success: false,
              message: "Le titre du pack est invalide.",
            });
        }
        updates.title = title;
      }

      if (req.body?.price !== undefined) {
        const price = creatorPackPrice(req.body.price);
        if (price < 1 || price > 100000) {
          return res
            .status(400)
            .json({ success: false, message: "Prix invalide." });
        }
        updates.price = `${price.toFixed(2)}€`;
      }

      if (requestedTracks) {
        requestedTracks.forEach((requestedTrack, trackIndex) => {
          const track = tracks[trackIndex];
          const requestedId = String(requestedTrack?.id || "");
          const currentId = String(track?.id || "");
          const title = String(requestedTrack?.title || "").trim();

          if (requestedId !== currentId || !title || title.length > 70) {
            throw Object.assign(
              new Error(
                `Les informations du son ${trackIndex + 1} sont invalides.`,
              ),
              {
                statusCode: 400,
              },
            );
          }

          track.title = title;
          if (!Object.hasOwn(requestedTrack, "listeningStart") && !Object.hasOwn(requestedTrack, "listeningEnd")) return;
          const replacing = Array.isArray(req.files) && req.files.some(file => file.fieldname === "trackAudio_" + trackIndex);
          if (replacing) return; // A new MP3 clears the old timeline.
          const duration = Number(track.audioDuration) || Number(track.duration);
          const listening = normalizeListeningBounds(requestedTrack, duration);
          if (!listening) throw Object.assign(new Error(
            "Le début et la fin de l’écoute intégrale sont invalides pour le morceau " + (trackIndex + 1) + "."
          ), { statusCode: 422 });
          Object.assign(track, listening);
        });
      }

      const fileByField = new Map();
      for (const file of Array.isArray(req.files) ? req.files : []) {
        if (fileByField.has(file.fieldname)) {
          return res
            .status(400)
            .json({
              success: false,
              message: "Une version audio a été envoyée plusieurs fois.",
            });
        }
        fileByField.set(file.fieldname, file);
      }

      const replacements = [];
      for (const [fieldname, file] of fileByField.entries()) {
        const match = /^trackAudio_(\d+)$/.exec(fieldname);
        const trackIndex = match ? Number(match[1]) : -1;

        if (
          !Number.isInteger(trackIndex) ||
          trackIndex < 0 ||
          trackIndex >= tracks.length
        ) {
          return res
            .status(400)
            .json({
              success: false,
              message: "La version audio ne correspond à aucun son du pack.",
            });
        }

        const mp3Validation = await validateMp3Upload(file);
        if (!mp3Validation.valid) {
          return res.status(400).json({
            success: false,
            code: mp3Validation.code,
            message: mp3Validation.message,
          });
        }

        const track = tracks[trackIndex];
        const previousAudioName = track.audioName;
        const previousDownloadZip = track.downloadZip;
        const audioKey = await uploadToR2(file, "tracks/audio");
        const originalFileHash = await hashFileSha256(file.path);
        const preview = applyCreatorPreview({ previewMode: "auto" }, await analyzeAudioPreview(file.path), track.duration);
        newR2Keys.push(audioKey);
        track.audioName = audioKey;
        track.audioVersion =
          Math.max(1, Number.parseInt(track.audioVersion, 10) || 1) + 1;
        track.audioUpdatedAt = now;
        track.originalFileHash = originalFileHash;
        track.originalFileHashAlgorithm = "SHA-256";
        track.originalFileHashComputedAt = now;
        track.fingerprintStatus = FINGERPRINT_STATUS;
        Object.assign(track, preview, { listeningStart: 0, listeningEnd: null });
        replacements.push({
          index: trackIndex,
          file,
          previousAudioName,
          previousDownloadZip,
        });
        audioVersionsUpdated += 1;
      }

      const oldR2Keys = [];
      if (audioVersionsUpdated > 0) {
        const revisionId = `${Date.now()}-${crypto.randomBytes(3).toString("hex")}`;
        const localAudioPaths = [];

        for (let trackIndex = 0; trackIndex < tracks.length; trackIndex += 1) {
          const replacement = replacements.find(
            (item) => item.index === trackIndex,
          );
          if (replacement) {
            localAudioPaths.push(replacement.file.path);
            continue;
          }

          const extension =
            path.extname(String(tracks[trackIndex].audioName || "")) ||
            ".audio";
          const temporaryAudioPath = path.join(
            __dirname,
            "uploads",
            `${pack.id}-${trackIndex}-${revisionId}${extension}`,
          );
          await downloadPackR2File(
            tracks[trackIndex].audioName,
            temporaryAudioPath,
          );
          downloadedTemporaryFiles.push(temporaryAudioPath);
          localAudioPaths.push(temporaryAudioPath);
        }

        const packZipPath = path.join(
          packsZipPath,
          `${pack.id}-${revisionId}.zip`,
        );
        await createZipFromPaths(packZipPath, localAudioPaths);
        temporaryZips.push(packZipPath);
        const packZipKey = `zips/packs/${pack.id}-${revisionId}.zip`;
        await uploadLocalFileToR2(packZipPath, packZipKey);
        newR2Keys.push(packZipKey);
        updates.downloadZip = packZipKey;
        oldR2Keys.push(pack.downloadZip);

        for (const replacement of replacements) {
          const track = tracks[replacement.index];
          const trackId = track.id || `${pack.id}-${replacement.index}`;
          const trackZipPath = path.join(
            tracksZipPath,
            `${trackId}-${revisionId}.zip`,
          );
          await createZipFromPaths(trackZipPath, [replacement.file.path]);
          temporaryZips.push(trackZipPath);
          const trackZipKey = `zips/tracks/${trackId}-${revisionId}.zip`;
          await uploadLocalFileToR2(trackZipPath, trackZipKey);
          newR2Keys.push(trackZipKey);
          track.downloadZip = trackZipKey;
          oldR2Keys.push(
            replacement.previousAudioName,
            replacement.previousDownloadZip,
          );
        }
      }

      updates.tracks = tracks;
      updates.updatedAt = now;
      const previousStatus = String(pack.status || "draft").toLowerCase();
      const moderationRequired =
        audioVersionsUpdated > 0 && ["approved", "pending"].includes(previousStatus);

      if (moderationRequired) {
        if (previousStatus === "approved") {
          updates.wasPublished = true;
          updates.publishedAt = pack.publishedAt || pack.moderatedAt || now;
        }
        updates.status = "pending";
        updates.submissionType = creatorPackWasPublished({
          ...pack,
          ...updates,
        })
          ? "republish"
          : "publish";
        updates.submittedAt = now;
        updates.automaticModeration = null;
      }

      const unset = { description: "" };
      if (moderationRequired) {
        unset.rejectionReason = "";
        unset.rejectedAt = "";
        unset.moderatedAt = "";
        unset.moderatedBy = "";
      }

      const result = await packsCollection.findOneAndUpdate(
        { id: packId },
        { $set: updates, $unset: unset },
        { returnDocument: "after" },
      );
      const updated = result?.value || result;
      if (!updated)
        throw new Error("Le pack n’a pas été retrouvé après sa modification.");
      revisionCommitted = true;

      await deletePackR2KeysBestEffort(oldR2Keys);

      const { _id, ...publicPack } = updated;
      if (moderationRequired) {
        try {
          await founderNotificationsCollection.deleteMany({
            $or: [
              { entityId: packId },
              { packId },
              { "metadata.entityId": packId },
            ],
          });
          await createFounderNotification({
            type: "pack",
            title: "Pack modifié à revérifier",
            message: `${publicPack.title || "Un pack"} a été modifié et attend une validation.`,
            entityId: publicPack.id,
            entityType: "pack",
            environment: "main",
            priority: "normal",
          });
        } catch (notificationError) {
          console.error(
            "Notification Founder de révision non créée :",
            notificationError,
          );
        }
        await queueAutomaticPack(publicPack).catch(error=>console.error("Auto modération: mise en file impossible",error.message));
      }

      return res.json({
        success: true,
        pack: publicPack,
        audioVersionsUpdated,
        moderationRequired,
      });
    } catch (error) {
      if (!revisionCommitted) await deletePackR2KeysBestEffort(newR2Keys);
      console.error("Erreur PATCH /api/creator/packs/:id :", error);
      return res.status(error.statusCode || 500).json({
        success: false,
        message: error.statusCode
          ? error.message
          : "Impossible de modifier ce pack.",
      });
    } finally {
      uploadedTemporaryFiles.forEach(removeFileIfExists);
      downloadedTemporaryFiles.forEach(removeFileIfExists);
      temporaryZips.forEach(removeFileIfExists);
    }
  },
);

app.post("/api/creator/packs/bulk", async (req, res) => {
  try {
    const accountId = String(req.body?.accountId || "");
    const action = String(req.body?.action || "");
    const packIds = [
      ...new Set(
        (Array.isArray(req.body?.packIds) ? req.body.packIds : []).map(String),
      ),
    ];
    const allowedActions = ["delete", "draft", "publish", "republish"];

    if (!accountId || !packIds.length || !allowedActions.includes(action)) {
      return res
        .status(400)
        .json({ success: false, message: "Action ou sélection invalide." });
    }

    const packs = await packsCollection
      .find({ id: { $in: packIds } })
      .toArray();
    const owned = packs.filter((pack) => creatorPackBelongsTo(pack, accountId));
    if (owned.some(pack=>isPackHiddenByModeration(pack)||pack.rejectionForfeitedAt)) {
      return res
        .status(403)
        .json({
          success: false,
          message: "Un ou plusieurs packs sont masqués par la modération.",
        });
    }
    if (owned.length !== packIds.length) {
      return res
        .status(403)
        .json({
          success: false,
          message: "Un ou plusieurs packs ne vous appartiennent pas.",
        });
    }

    if (
      action !== "delete" &&
      owned.some(
        (pack) => !commercialPolicy.canAccessContentType(pack?.contentType),
      )
    ) {
      return res.status(403).json({
        success: false,
        code: "V1_FEATURE_LOCKED",
        message:
          "Les contenus MIDI et DAW restent verrouillés jusqu’au lancement de la V1.",
      });
    }

    const now = new Date().toISOString();

    if (action === "draft") {
      for (const pack of owned) {
        const updates = {
          status: "draft",
          draftAt: now,
          updatedAt: now,
        };
        if (String(pack.status || "").toLowerCase() === "approved") {
          updates.wasPublished = true;
          updates.publishedAt = pack.publishedAt || pack.moderatedAt || now;
        }
        await packsCollection.updateOne({ id: pack.id }, { $set: updates });
      }

      await founderNotificationsCollection.deleteMany({
        $or: [
          { entityId: { $in: packIds } },
          { packId: { $in: packIds } },
          { "metadata.entityId": { $in: packIds } },
        ],
      });
      return res.json({
        success: true,
        message: `${packIds.length} pack(s) placé(s) en brouillon.`,
      });
    }

    if (action === "publish" || action === "republish") {
      for(const pack of owned.filter(isAudioCreatorCandidate)){
        const issue=creatorPackPolicy.publicationIssue(pack);
        if(issue)return res.status(422).json({success:false,...issue,packId:pack.id});
      }
      const invalidStatus = owned.some(
        (pack) =>
          !["draft", "rejected"].includes(
            String(pack.status || "draft").toLowerCase(),
          ),
      );
      const invalidHistory = owned.some((pack) =>
        action === "publish"
          ? creatorPackWasPublished(pack)
          : !creatorPackWasPublished(pack),
      );

      if (invalidStatus || invalidHistory) {
        return res.status(409).json({
          success: false,
          message:
            action === "publish"
              ? "Seuls les brouillons jamais publiés peuvent être publiés."
              : "Seuls les anciens packs publiés peuvent être republiés.",
        });
      }

      const updates = {
        status: "pending",
        submissionType: action,
        submittedAt: now,
        updatedAt: now,
        automaticModeration: null,
        ...(action === "republish" ? { republishedAt: now } : {}),
      };

      await packsCollection.updateMany(
        { id: { $in: packIds } },
        {
          $set: updates,
          $unset: {
            rejectionReason: "",
            rejectedAt: "",
            moderatedAt: "",
            moderatedBy: "",
          },
        },
      );
      await founderNotificationsCollection.deleteMany({
        $or: [
          { entityId: { $in: packIds } },
          { packId: { $in: packIds } },
          { "metadata.entityId": { $in: packIds } },
        ],
      });

      for (const pack of owned) {
        mainRightsAnalysis.enqueue({...pack,...updates});
        try {
          await createFounderNotification({
            type: "pack",
            title:
              action === "publish"
                ? "Nouveau pack à publier"
                : "Pack republié à modérer",
            message: `${pack.title || "Un pack"} attend une validation avant publication.`,
            entityId: pack.id,
            entityType: "pack",
            environment: "main",
            priority: "normal",
          });
        } catch (notificationError) {
          console.error(
            "Notification Founder de publication non créée :",
            notificationError,
          );
        }
        await queueAutomaticPack({...pack,...updates}).catch(error=>console.error("Auto modération: mise en file impossible",error.message));
      }

      return res.json({
        success: true,
        message:
          action === "publish"
            ? `${packIds.length} pack(s) envoyé(s) en modération pour publication.`
            : `${packIds.length} pack(s) envoyé(s) en modération pour republication.`,
      });
    }

    for (const pack of owned) {
      await deleteRejectedPackFromR2(pack);
    }
    await packsCollection.deleteMany({ id: { $in: packIds } });
    await founderNotificationsCollection.deleteMany({
      $or: [
        { entityId: { $in: packIds } },
        { packId: { $in: packIds } },
        { "metadata.entityId": { $in: packIds } },
      ],
    });
    return res.json({
      success: true,
      message: `${packIds.length} pack(s) supprimé(s).`,
    });
  } catch (error) {
    console.error("Erreur POST /api/creator/packs/bulk :", error);
    return res
      .status(500)
      .json({
        success: false,
        message: "Impossible d’appliquer cette action.",
      });
  }
});

async function buildPublicCatalogueContext() {
  const documents = await usersCollection
    .find(
      {},
      {
        projection: {
          id: 1,
          accounts: 1,
        },
      },
    )
    .toArray();

  const artistsById = new Map();
  const artistsByName = new Map();
  const downloadCounts = new Map();

  documents.forEach((rootUser) => {
    (Array.isArray(rootUser?.accounts) ? rootUser.accounts : []).forEach(
      (account) => {
        const downloadedPacks = Array.isArray(account?.downloadedPacks)
          ? account.downloadedPacks
          : [];

        downloadedPacks.forEach((packId) => {
          const key = String(packId || "").trim();
          if (!key) return;
          downloadCounts.set(key, (downloadCounts.get(key) || 0) + 1);
        });

        if (!isCreatorAccountActive(account)) return;

        const accountId = String(account.accountId || account.id || "").trim();
        if (!accountId) return;

        const publicProfile = {
          accountId,
          userId: String(rootUser?.id || "").trim(),
          name: String(
            account.pseudo ||
              account.artistname ||
              account.username ||
              account.firstname ||
              "Artiste Sonara",
          ).trim(),
          imageArtist: account.imageArtist || null,
          imageProfile: account.imageProfile || null,
          avatar: account.imageProfile || account.imageArtist || null,
          biography: String(account.biography || "").trim(),
          artistRewards: getPublicArtistRewards(account),
          missionVisibilityBoost: (() => {
            const boost = getActiveVisibilityBoost(account);
            return boost
              ? {
                  bonus: Number(boost.visibilityBonus || 0),
                  expiresAt: boost.expiresAt,
                }
              : null;
          })(),
        };

        [account.accountId, account.id].filter(Boolean).forEach((value) => {
          artistsById.set(String(value), publicProfile);
        });

        if (publicProfile.name) {
          artistsByName.set(publicProfile.name.toLowerCase(), publicProfile);
        }
      },
    );
  });

  return { artistsById, artistsByName, downloadCounts };
}

function enrichPublicCataloguePack(pack, context) {
  const identifiers = [pack?.accountId, pack?.artistAccountId, pack?.artistId]
    .map((value) => String(value || "").trim())
    .filter(Boolean);

  let artistProfile = null;

  for (const identifier of identifiers) {
    artistProfile = context.artistsById.get(identifier) || null;
    if (artistProfile) break;
  }

  if (!artistProfile) {
    const legacyName = String(pack?.artist || pack?.pseudo || "")
      .trim()
      .toLowerCase();

    if (legacyName) {
      artistProfile = context.artistsByName.get(legacyName) || null;
    }
  }

  const publicResources = (
    Array.isArray(pack?.resources) ? pack.resources : []
  ).map((resource) => {
    const {
      fileKey,
      downloadZip,
      originalFileHash,
      originalFileHashAlgorithm,
      originalFileHashComputedAt,
      ...publicResource
    } = resource || {};
    if (
      !publicResource.preview &&
      String(pack?.contentType || "audio").toLowerCase() === "daw"
    ) {
      publicResource.preview = buildDawResourcePreview(resource, pack);
    }
    if (String(pack?.contentType || "audio").toLowerCase() === "midi") {
      publicResource.preview = publicMidiPreview(publicResource.preview);
    }
    return publicResource;
  });

  return {
    ...humanCreationModeration.publicPackWithoutPrivateEvidence(pack),
    resources: publicResources,
    artistProfile,
    metrics: {
      ...(pack?.metrics && typeof pack.metrics === "object"
        ? pack.metrics
        : {}),
      downloadCount: context.downloadCounts.get(String(pack?.id || "")) || 0,
    },
    license: normalizePackLicense(pack.license),
  };
}

app.get("/api/packs/pending", async (req, res) => {
  try {
    let identity = null;
    if (req.get("x-founder-key")) {
      let accepted = false;
      await new Promise((resolve) => {
        res.once("finish", resolve);
        requireFounderKey(req, res, () => {
          accepted = true;
          res.removeListener("finish", resolve);
          resolve();
        });
      });
      if (!accepted) return;
    } else {
      identity = await accountSecurity.authenticate(req);
      if (!identity)
        return res.status(401).json({ success: false, code: "AUTH_REQUIRED" });
    }
    const requestedId = String(req.query?.packId || "").trim();
    const packs = await packsCollection
      .find({
        moderationHidden: { $ne: true },
        status: { $ne: "moderation_hidden" },
        ...(requestedId ? { id: requestedId } : {}),
      })
      .toArray();
    const own = identity
      ? packs.filter((pack) =>
          [pack.artistId, pack.accountId, pack.artistAccountId]
            .filter(Boolean)
            .some(
              (id) =>
                String(id) ===
                String(identity.account.accountId || identity.account.id),
            ),
        )
      : packs;
    res.json(
      own.map(({ _id, ...pack }) => ({
        ...humanCreationModeration.publicPackWithoutPrivateEvidence(pack),
        license: normalizePackLicense(pack.license),
      })),
    );
  } catch (error) {
    console.error("Liste des packs en attente indisponible :", error.message);
    if (!res.headersSent) res.status(500).json({ error: "Erreur serveur" });
  }
});

app.get("/api/packs", async (req, res) => {
  try {
    if (req.query.sonaraLibrary === "1" || (req.query.packId && process.env.AUDIO_SONARA_ENABLED === "true")) res.setHeader("Cache-Control", "private, no-store");
    const [approvedPacks, catalogueContext] = await Promise.all([
      packsCollection
        .find({
          status: "approved",
          moderationHidden: { $ne: true },
        })
        .toArray(),
      buildPublicCatalogueContext(),
    ]);

    const visiblePacks = commercialPolicy.paymentsActive
      ? approvedPacks
      : approvedPacks.filter(
          (pack) =>
            String(pack?.contentType || "audio").toLowerCase() === "audio",
        );

    if (req.query?.surface === "creator_explorer" || (req.query?.surface === "creator_home" && creatorCatalogueFilter())) {
      const filtered = visiblePacks.filter(creatorPackPolicy.isCreatorCataloguePack).map(({_id,...pack})=>({...enrichPublicCataloguePack(pack,catalogueContext),creator_track_usages:creatorPackPolicy.catalogueTrackUsages(pack),creator_usages:creatorPackPolicy.catalogueUsageIds(pack)}));
      return res.json({packs:await mediaSafety.catalogue(req,filtered),creatorUsages:creatorPackPolicy.USAGES});
    }
    res.json(
      await mediaSafety.catalogue(
        req,
        visiblePacks.map(({ _id, ...pack }) =>
          enrichPublicCataloguePack(pack, catalogueContext),
        ),
      ),
    );
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

app.get(
  "/api/packs/:id/resources/:resourceId/midi-preview",
  async (req, res) => {
    if (!commercialPolicy.paymentsActive) {
      return res.status(403).json({
        success: false,
        code: "V1_FEATURE_LOCKED",
        message:
          "Cette fonctionnalité sera disponible lors du lancement de la V1.",
      });
    }

    let temporaryMidiPath = "";
    try {
      const packId = String(req.params.id || "").trim();
      const resourceId = String(req.params.resourceId || "").trim();
      const pack = await packsCollection.findOne({
        id: packId,
        status: "approved",
        moderationHidden: { $ne: true },
      });
      if (!pack || String(pack.contentType || "").toLowerCase() !== "midi") {
        return res
          .status(404)
          .json({ success: false, message: "Pack MIDI introuvable." });
      }
      const resource = (
        Array.isArray(pack.resources) ? pack.resources : []
      ).find((item) => String(item?.id || "") === resourceId);
      const fileKey = normalizePackR2Key(resource?.fileKey);
      if (!fileKey) {
        return res
          .status(404)
          .json({ success: false, message: "Fichier MIDI introuvable." });
      }
      temporaryMidiPath = path.join(
        downloadsPath,
        `midi-preview-${crypto.randomUUID()}.mid`,
      );
      await downloadPackR2File(fileKey, temporaryMidiPath);
      const preview = buildMidiPreviewFromFile(temporaryMidiPath, {
        full: false,
      });
      if (!preview)
        return res
          .status(404)
          .json({ success: false, message: "Aperçu MIDI indisponible." });
      res.setHeader("Cache-Control", "private, max-age=300");
      return res.json({ success: true, packId, resourceId, preview });
    } catch (error) {
      console.error("Aperçu MIDI complet :", error);
      return res
        .status(500)
        .json({ success: false, message: "Aperçu MIDI indisponible." });
    } finally {
      if (temporaryMidiPath) removeFileIfExists(temporaryMidiPath);
    }
  },
);

app.post("/api/packs/:id/preview-analysis", async (req, res) => {
  const temporaryFiles = [];

  try {
    const packId = String(req.params.id || "").trim();
    const pack = await packsCollection.findOne({
      id: packId,
      status: "approved",
      moderationHidden: { $ne: true },
    });

    if (!pack) {
      return res
        .status(404)
        .json({ success: false, message: "Pack introuvable." });
    }

    if (String(pack.contentType || "audio").toLowerCase() !== "audio") {
      return res.json({
        success: true,
        packId,
        tracks: [],
        skipped: true,
        reason: "NON_AUDIO_RESOURCE",
      });
    }

    const tracks = Array.isArray(pack.tracks) ? pack.tracks : [];
    let changed = false;

    for (let index = 0; index < tracks.length; index += 1) {
      const track = tracks[index];
      const previewReady =
        ["artist", "moderator"].includes(String(track.previewChosenBy || "")) ||
        Number.isFinite(Number(track.previewStart)) &&
        Number(track.previewAnalysisVersion || 0) >= PREVIEW_ANALYSIS_VERSION;

      if (previewReady) continue;

      const audioKey = String(track.audioName || track.audio || "").trim();
      if (!audioKey) {
        Object.assign(track, await analyzeAudioPreview(""));
        changed = true;
        continue;
      }

      const extension = path.extname(audioKey) || ".audio";
      const temporaryAudioPath = path.join(
        __dirname,
        "uploads",
        `preview-${packId}-${index}-${Date.now()}-${crypto.randomBytes(3).toString("hex")}${extension}`,
      );

      await downloadPackR2File(audioKey, temporaryAudioPath);
      temporaryFiles.push(temporaryAudioPath);
      Object.assign(track, await analyzeAudioPreview(temporaryAudioPath));
      changed = true;
    }

    if (changed) {
      await packsCollection.updateOne(
        { _id: pack._id },
        {
          $set: {
            tracks,
            previewAnalysisUpdatedAt: new Date().toISOString(),
          },
        },
      );
    }

    return res.json({
      success: true,
      packId,
      tracks: tracks.map((track) => ({
        id: track.id,
        previewStart: Number(track.previewStart || 0),
        previewDuration: Number(track.previewDuration || 30),
        previewAnalysisVersion: Number(track.previewAnalysisVersion || 0),
      })),
    });
  } catch (error) {
    console.error("Erreur analyse preview pack :", error);
    return res
      .status(500)
      .json({ success: false, message: "Analyse des extraits indisponible." });
  } finally {
    temporaryFiles.forEach((filePath) => {
      try {
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      } catch {}
    });
  }
});

app.post("/api/packs/pending", handlePackUpload, async (req, res) => {
  const temporaryFiles = Array.isArray(req.files)
    ? req.files.map((file) => file.path)
    : [];

  const temporaryZips = [];

  try {
    const validation = await validatePendingPackRequest(req);

    if (!validation.valid) {
      return res.status(validation.status).json({
        success: false,
        message: validation.message,
      });
    }

    const receivedPack = validation.pack;
    const fileByField = validation.fileByField;
    if (
      !req.sonaraIdentity ||
      String(receivedPack.artistId || "") !== req.sonaraIdentity.accountId
    ) {
      return res
        .status(403)
        .json({ success: false, code: "PACK_OWNER_FORBIDDEN" });
    }

    if (
      !commercialPolicy.paymentsActive &&
      ["midi", "daw"].includes(
        String(receivedPack.contentType || "audio").toLowerCase(),
      )
    ) {
      return res.status(403).json({
        success: false,
        code: "V1_FEATURE_LOCKED",
        message:
          "Les packs MIDI et projets DAW seront disponibles lors du lancement de la V1.",
      });
    }

    const artistResult = await findRootAndAccountById(receivedPack.artistId);
    const packArtist = artistResult?.account;

    if (!packArtist || !isCreatorAccountActive(packArtist)) {
      return res.status(403).json({
        success: false,
        code: "ARTIST_ACCOUNT_BLOCKED",
        message: "Votre accès artiste est indisponible ou sanctionné.",
      });
    }

    if (commercialPolicy.bankRequiredForPackCreation) {
      if (!packArtist?.stripeAccountId) {
        return res.status(403).json({
          success: false,
          code: "STRIPE_ACCOUNT_REQUIRED",
          message:
            "Vous devez ajouter et vérifier un compte bancaire avant de créer un pack.",
        });
      }

      const stripeArtistAccount = await stripe.accounts.retrieve(
        packArtist.stripeAccountId,
      );
      const stripeVerified =
        stripeArtistAccount.charges_enabled &&
        stripeArtistAccount.payouts_enabled;

      packArtist.stripeStatus = stripeVerified
        ? "verified"
        : "onboarding_started";
      await saveAccountState(artistResult.rootUser, packArtist);

      if (!stripeVerified) {
        return res.status(403).json({
          success: false,
          code: "STRIPE_ACCOUNT_NOT_VERIFIED",
          message:
            "Votre compte bancaire Stripe doit être entièrement vérifié avant de créer un pack.",
        });
      }
    }

    receivedPack.paymentReady = false;

    const existingPack = await packsCollection.findOne({
      id: receivedPack.id,
    });

    if (existingPack) {
      return res.status(409).json({
        success: false,
        message: "Ce pack existe déjà. Recharge la page avant de recommencer.",
      });
    }

    const coverPackFile = fileByField.get("coverPack");
    const packCoverKey = await uploadToR2(coverPackFile, "packs/covers");
    const creationEvidence = [];
    const evidenceFiles = (Array.isArray(req.files) ? req.files : [])
      .filter((file) => isPackEvidenceField(file.fieldname))
      .sort(
        (a, b) =>
          Number(a.fieldname.split("_").pop()) -
          Number(b.fieldname.split("_").pop()),
      );
    for (const file of evidenceFiles) {
      const evidenceIndex = Number(file.fieldname.split("_").pop()) || 0;
      const extension = path.extname(file.originalname || "").toLowerCase();
      let midiAnalysis = null;
      if ([".mid", ".midi"].includes(extension)) {
        const preview = buildMidiPreviewFromFile(file.path, { full: true });
        if (preview) {
          const notes = Array.isArray(preview.notes) ? preview.notes : [];
          midiAnalysis = {
            noteCount: notes.length,
            velocityVariety: [
              ...new Set(
                notes
                  .map((note) => Number(note.velocity))
                  .filter(Number.isFinite),
              ),
            ].length,
            lowestNote: preview.lowestNote ?? null,
            highestNote: preview.highestNote ?? null,
            ticksPerQuarter: preview.ticksPerQuarter || null,
            totalTicks: preview.totalTicks || null,
            notes: notes.slice(0, 512),
          };
        }
      }
      const storageKey = await uploadToR2(file, "moderation/evidence");
      creationEvidence.push(
        humanCreationModeration.normalizeEvidenceMeta({
          kind:
            receivedPack.creationEvidenceKinds?.[evidenceIndex] ||
            ([".mid", ".midi"].includes(extension) ? "midi" : "other"),
          originalName: file.originalname,
          mimeType: file.mimetype,
          size: file.size,
          storageKey,
          midiAnalysis,
        }),
      );
    }
    const preparedTracks = [];
    const preparedResources = [];

    if (receivedPack.contentType === "audio") {
      for (let index = 0; index < receivedPack.tracks.length; index += 1) {
        const track = receivedPack.tracks[index];
        const usesPackCover = track?.coverMode !== "custom";
        const trackCoverFile = fileByField.get(`trackCover_${index}`);
        const trackAudioFile = fileByField.get(`trackAudio_${index}`);
        const analyzed = await analyzeAudioPreview(trackAudioFile.path);
        const listening = normalizeListeningBounds(track, Number(analyzed.audioDuration));
        if (!listening) return res.status(422).json({
          success: false,
          message: "Repères d’écoute intégrale invalides pour le morceau " + (index + 1) + ".",
        });
        const trackCoverKey = usesPackCover
          ? packCoverKey
          : await uploadToR2(trackCoverFile, "tracks/covers");
        const trackAudioKey = await uploadToR2(trackAudioFile, "tracks/audio");
        const originalFileHash = await hashFileSha256(trackAudioFile.path);
        const preview = applyCreatorPreview(track, analyzed, track.duration);
        preparedTracks.push({
          ...track,
          ...listening,
          coverPack: trackCoverKey,
          audioName: trackAudioKey,
          audioVersion: 1,
          originalFileHash,
          originalFileHashAlgorithm: "SHA-256",
          originalFileHashComputedAt: new Date().toISOString(),
          fingerprintStatus: FINGERPRINT_STATUS,
          ...preview,
          previewAutoStart: Math.max(0, Number(preview.previewStart) || 0),
          _audioLocalPath: trackAudioFile.path,
        });
      }
    } else {
      const resourceFolder =
        receivedPack.contentType === "midi"
          ? "resources/midi"
          : "resources/daw";
      for (let index = 0; index < receivedPack.resources.length; index += 1) {
        const resource = receivedPack.resources[index];
        const resourceFile = fileByField.get(`resourceFile_${index}`);
        const resourceCoverFile = fileByField.get(`resourceCover_${index}`);
        const usesPackCover =
          resource?.coverMode !== "custom" || !resourceCoverFile;
        const [resourceCoverKey, fileKey, originalFileHash] = await Promise.all(
          [
            usesPackCover
              ? Promise.resolve(packCoverKey)
              : uploadToR2(resourceCoverFile, "resources/covers"),
            uploadToR2(resourceFile, resourceFolder),
            hashFileSha256(resourceFile.path),
          ],
        );
        preparedResources.push({
          ...resource,
          coverMode: usesPackCover ? "pack" : "custom",
          coverPack: resourceCoverKey,
          fileKey,
          originalName: resourceFile.originalname,
          preview:
            receivedPack.contentType === "midi"
              ? buildMidiPreviewFromFile(resourceFile.path)
              : buildDawResourcePreview(resource, receivedPack),
          originalFileHash,
          originalFileHashAlgorithm: "SHA-256",
          originalFileHashComputedAt: new Date().toISOString(),
          _resourceLocalPath: resourceFile.path,
        });
      }
    }

    const newPack = {
      ...receivedPack,
      coverPack: packCoverKey,
      tracks: preparedTracks,
      resources: preparedResources,
      license: buildUpdatedPackLicense(
        null,
        receivedPack.license || defaultPackLicense(),
        {
          hasCurrent: false,
          packId: receivedPack.id,
          accountId: receivedPack.artistId,
          now: new Date().toISOString(),
        },
      ).license,
      licenseHistory: Array.isArray(receivedPack.licenseHistory)
        ? receivedPack.licenseHistory
        : [],
      creationEvidence,
      humanModeration: {
        state: "pending",
        internalNote: "",
        history: [],
        requests: [],
      },
      technicalModerationSignals: humanCreationModeration.buildTechnicalSignals(
        { ...receivedPack, tracks: preparedTracks, creationEvidence },
      ),
      status: "pending",
      submissionType: "publish",
      submittedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
    };

    const packZipName = `${newPack.id}_pack.zip`;
    const packZipFullPath = path.join(packsZipPath, packZipName);
    temporaryZips.push(packZipFullPath);

    const packContentPaths =
      newPack.contentType === "audio"
        ? newPack.tracks.map((track) => track._audioLocalPath)
        : newPack.resources.map((resource) => resource._resourceLocalPath);
    await createZipFromPaths(packZipFullPath, packContentPaths);

    newPack.downloadZip = await uploadLocalFileToR2(
      packZipFullPath,
      `zips/packs/${packZipName}`,
    );

    if (newPack.contentType === "audio") {
      for (const track of newPack.tracks) {
        const trackZipName = `${track.id}.zip`;
        const trackZipFullPath = path.join(tracksZipPath, trackZipName);
        temporaryZips.push(trackZipFullPath);
        await createZipFromPaths(trackZipFullPath, [track._audioLocalPath]);
        track.downloadZip = await uploadLocalFileToR2(
          trackZipFullPath,
          `zips/tracks/${trackZipName}`,
        );
        delete track._audioLocalPath;
      }
    } else {
      newPack.resources.forEach(
        (resource) => delete resource._resourceLocalPath,
      );
    }

    const insertResult = await packsCollection.insertOne(newPack);

    if (!insertResult.acknowledged) {
      throw new Error("MongoDB n’a pas confirmé l’enregistrement du pack.");
    }

    const storedPackDocument = await packsCollection.findOne({
      id: newPack.id,
    });

    if (!storedPackDocument) {
      throw new Error("Le pack n’a pas été retrouvé après son enregistrement.");
    }

    const { _id, ...storedPack } = storedPackDocument;
    const rightsDeclaration = await licenseProtection.recordRightsDeclaration({
      rootUserId:
        artistResult?.rootUser?.id ||
        String(
          artistResult?.rootUser?._id ||
            receivedPack.userId ||
            receivedPack.rootUserId ||
            "",
        ),
      artistId: packArtist.accountId || packArtist.id || receivedPack.artistId,
      pack: storedPack,
      acceptedAt:
        storedPack.submittedAt ||
        storedPack.createdAt ||
        new Date().toISOString(),
    });
    const rightsDeclarationSummary = {
      rightsDeclarationId: rightsDeclaration.rightsDeclarationId,
      declarationVersion: rightsDeclaration.declarationVersion,
      legalTextStatus: rightsDeclaration.legalTextStatus,
      acceptedAt: rightsDeclaration.acceptedAt,
    };
    await packsCollection.updateOne(
      { id: storedPack.id },
      { $set: { rightsDeclaration: rightsDeclarationSummary } },
    );
    storedPack.rightsDeclaration = rightsDeclarationSummary;
    mainRightsAnalysis.enqueue(storedPack);
    await licenseProtection.audit("PACK_SUBMITTED", {
      userId:
        artistResult?.rootUser?.id ||
        String(
          artistResult?.rootUser?._id ||
            receivedPack.userId ||
            receivedPack.rootUserId ||
            "",
        ),
      artistId: packArtist.accountId || packArtist.id || receivedPack.artistId,
      packId: storedPack.id,
      rightsDeclarationId: rightsDeclaration.rightsDeclarationId,
      createdAt: storedPack.submittedAt || new Date().toISOString(),
    });
    let notificationCreated = true;

    try {
      await createFounderNotification({
        type: "pack",
        title: "Nouveau pack à modérer",
        message: `${storedPack.title} attend une validation.`,
        entityId: storedPack.id,
        entityType: "pack",
        environment: "main",
        priority: "normal",
      });
    } catch (notificationError) {
      notificationCreated = false;
      console.error(
        "Notification Founder du pack non créée :",
        notificationError,
      );
    }

    await queueAutomaticPack(storedPack).catch(error=>console.error("Auto modération: mise en file impossible",error.message));
    return res.status(201).json({
      success: true,
      persisted: true,
      notificationCreated,
      message: "Pack envoyé en modération.",
      pack: humanCreationModeration.publicPackWithoutPrivateEvidence(
        storedPack,
      ),
    });
  } catch (error) {
    console.error("ERREUR /api/packs/pending :", error);

    return res.status(500).json({
      success: false,
      message: "Le pack n’a pas pu être uploadé et préparé correctement.",
    });
  } finally {
    temporaryFiles.forEach(removeFileIfExists);
    temporaryZips.forEach(removeFileIfExists);
  }
});

app.post("/api/free-download-access", async (req, res) => {
  try {
    const { userId, packId, trackId, resourceId, licenseVersion, licenseId } =
      req.body || {};

    if (!req.sonaraIdentity?.accountId || String(req.sonaraIdentity.accountId) !== String(userId || "")) {
      return res.status(403).json({ success: false, code: "ACCOUNT_FORBIDDEN" });
    }
    if (trackId && resourceId) {
      return res.status(400).json({ success: false, code: "DOWNLOAD_TARGET_INVALID" });
    }

    if (!userId || !packId) {
      return res.status(400).json({
        success: false,
        message: "Utilisateur ou pack manquant.",
      });
    }

    const pack = await packsCollection.findOne({
      id: String(packId),
      status: "approved",
    });

    if (!pack) {
      return res.status(404).json({
        success: false,
        message: "Pack introuvable.",
      });
    }

    if (
      !commercialPolicy.paymentsActive &&
      ["midi", "daw"].includes(
        String(pack.contentType || "audio").toLowerCase(),
      )
    ) {
      return res.status(403).json({
        success: false,
        code: "V1_FEATURE_LOCKED",
        message: "Cette ressource sera disponible lors du lancement de la V1.",
      });
    }

    const currentLicenseMetadata = licenseMetadata(pack);
    const acceptedLicenseVersion = String(licenseVersion || "").trim();
    const acceptedLicenseId = String(licenseId || "").trim();

    if (!acceptedLicenseVersion || !acceptedLicenseId) {
      return res.status(400).json({
        success: false,
        code: "LICENSE_ACCEPTANCE_REQUIRED",
        message:
          "La licence doit être lue et acceptée avant le téléchargement.",
      });
    }

    if (
      acceptedLicenseVersion !== currentLicenseMetadata.licenseVersion ||
      acceptedLicenseId !== currentLicenseMetadata.licenseId
    ) {
      return res.status(409).json({
        success: false,
        code: "PACK_LICENSE_CHANGED",
        message:
          "La licence du pack a changé. Relisez et acceptez la nouvelle version.",
      });
    }

    const item = trackId
      ? pack.tracks?.find((track) => String(track.id) === String(trackId))
      : resourceId
        ? pack.resources?.find(
            (resource) => String(resource.id) === String(resourceId),
          )
        : pack;

    const isFree =
      item?.isFree === true ||
      String(item?.price || "")
        .trim()
        .toLowerCase() === "gratuit";

    if (!item || !commercialPolicy.freeAcquisitionEnabled) {
      return res.status(409).json({
        success: false,
        message: "Ce contenu n’est pas gratuit.",
      });
    }

    const result = await findRootAndAccountById(userId);

    if (!result?.account) {
      return res.status(404).json({
        success: false,
        message: "Compte utilisateur introuvable.",
      });
    }

    if (
      !["user", "artist", "both"].includes(
        String(result.account.role || "").toLowerCase(),
      )
    ) {
      return res.status(403).json({
        success: false,
        message: "Ce compte ne peut pas effectuer de téléchargement.",
      });
    }

    const accountStatus = String(
      result.account.status || "approved",
    ).toLowerCase();
    const artistStatus = String(
      result.account.artistStatus || "",
    ).toLowerCase();
    if (
      ["banned", "suspended"].includes(accountStatus) ||
      ["banned", "suspended"].includes(artistStatus)
    ) {
      return res.status(403).json({
        success: false,
        code: "ACCOUNT_DOWNLOAD_BLOCKED",
        message: "Ce compte ne peut pas télécharger actuellement.",
      });
    }
    if (result.account.licenseDownloadRestriction?.active === true) {
      return res.status(403).json({
        success: false,
        code: "LICENSE_DOWNLOAD_RESTRICTED",
        message:
          "Les téléchargements de ce compte sont restreints par la modération.",
      });
    }

    const licenseAcceptance = await licenseProtection.recordAcceptance({
      rootUserId: String(result.rootUser.id || result.rootUser._id || ""),
      accountId: String(
        result.account.accountId || result.account.id || userId,
      ),
      pack,
      trackId: trackId || null,
      resourceId: resourceId || null,
      source: "pre_v1_free",
    });

    let acquisitionAdded = false;

    if (trackId) {
      result.account.downloadedTracks = Array.isArray(
        result.account.downloadedTracks,
      )
        ? result.account.downloadedTracks
        : [];

      if (
        !result.account.downloadedTracks.some(
          (id) => String(id) === String(trackId),
        )
      ) {
        result.account.downloadedTracks.push(trackId);
        acquisitionAdded = true;
      }
    } else if (resourceId) {
      result.account.downloadedResources = Array.isArray(
        result.account.downloadedResources,
      )
        ? result.account.downloadedResources
        : [];

      if (
        !result.account.downloadedResources.some(
          (id) => String(id) === String(resourceId),
        )
      ) {
        result.account.downloadedResources.push(resourceId);
        acquisitionAdded = true;
      }
    } else {
      result.account.downloadedPacks = Array.isArray(
        result.account.downloadedPacks,
      )
        ? result.account.downloadedPacks
        : [];

      if (
        !result.account.downloadedPacks.some(
          (id) => String(id) === String(packId),
        )
      ) {
        result.account.downloadedPacks.push(packId);
        acquisitionAdded = true;
      }
    }

    if (acquisitionAdded) {
      appendAcquisitionHistory(result.account, {
        packId,
        trackId: trackId || null,
        resourceId: resourceId || null,
        source: "pre_v1_free",
      });
    }

    await saveAccountState(result.rootUser, result.account);

    const acceptanceQuery = `&acceptanceId=${encodeURIComponent(licenseAcceptance.acceptanceId)}`;
    const pathPart = trackId
      ? `app/pages/catalog/download.html?id=${encodeURIComponent(packId)}&trackId=${encodeURIComponent(trackId)}&free=true${acceptanceQuery}`
      : resourceId
        ? `app/pages/catalog/download.html?id=${encodeURIComponent(packId)}&resourceId=${encodeURIComponent(resourceId)}&free=true${acceptanceQuery}`
        : `app/pages/catalog/download.html?id=${encodeURIComponent(packId)}&free=true${acceptanceQuery}`;

    return res.json({
      success: true,
      free: true,
      redirectUrl: `${resolveFrontUrl(req)}/${pathPart}`,
    });
  } catch (error) {
    console.error("Erreur accès gratuit :", error);
    return res.status(500).json({
      success: false,
      message: "Impossible d’autoriser le téléchargement gratuit.",
    });
  }
});

app.post("/api/downloads/prepare", async (req, res) => {
  try {
    const userId = String(req.body?.userId || "").trim();
    const packId = String(req.body?.packId || "").trim();
    const trackId = String(req.body?.trackId || "").trim();
    const resourceId = String(req.body?.resourceId || "").trim();
    const acceptanceId = String(req.body?.acceptanceId || "").trim();

    if (!req.sonaraIdentity?.accountId || String(req.sonaraIdentity.accountId) !== String(userId || "")) {
      return res.status(403).json({ success: false, code: "ACCOUNT_FORBIDDEN" });
    }
    if (trackId && resourceId) {
      return res.status(400).json({ success: false, code: "DOWNLOAD_TARGET_INVALID" });
    }

    if (!userId || !packId) {
      return res
        .status(400)
        .json({ success: false, message: "Compte ou pack manquant." });
    }

    const result = await findRootAndAccountById(userId);
    if (!result?.account) {
      return res
        .status(404)
        .json({ success: false, message: "Compte utilisateur introuvable." });
    }

    const account = result.account;
    const accountStatus = String(account.status || "approved").toLowerCase();
    const artistStatus = String(account.artistStatus || "").toLowerCase();
    if (
      ["banned", "suspended"].includes(accountStatus) ||
      ["banned", "suspended"].includes(artistStatus)
    ) {
      return res
        .status(403)
        .json({
          success: false,
          code: "ACCOUNT_DOWNLOAD_BLOCKED",
          message: "Ce compte ne peut pas télécharger actuellement.",
        });
    }
    if (account.licenseDownloadRestriction?.active === true) {
      return res
        .status(403)
        .json({
          success: false,
          code: "LICENSE_DOWNLOAD_RESTRICTED",
          message:
            "Les téléchargements de ce compte sont restreints par la modération.",
        });
    }

    const pack = await packsCollection.findOne({
      id: packId,
      status: "approved",
    });
    if (!pack)
      return res
        .status(404)
        .json({ success: false, message: "Pack introuvable." });

    if (!commercialPolicy.canAccessContentType(pack.contentType)) {
      return res.status(403).json({ success: false, code: "V1_FEATURE_LOCKED" });
    }

    const ownsPack =
      Array.isArray(account.downloadedPacks) &&
      account.downloadedPacks.some((id) => String(id) === packId);
    const ownsTrack =
      trackId &&
      Array.isArray(account.downloadedTracks) &&
      account.downloadedTracks.some((id) => String(id) === trackId);
    const ownsResource =
      resourceId &&
      Array.isArray(account.downloadedResources) &&
      account.downloadedResources.some((id) => String(id) === resourceId);
    if (!(ownsPack || ownsTrack || ownsResource)) {
      return res
        .status(403)
        .json({
          success: false,
          code: "DOWNLOAD_NOT_OWNED",
          message: "Ce contenu n’est pas présent dans votre bibliothèque.",
        });
    }

    if (
      trackId &&
      !(pack.tracks || []).some((track) => String(track?.id || "") === trackId)
    ) {
      return res
        .status(404)
        .json({ success: false, message: "Track introuvable." });
    }
    if (
      resourceId &&
      !(pack.resources || []).some(
        (resource) => String(resource?.id || "") === resourceId,
      )
    ) {
      return res
        .status(404)
        .json({ success: false, message: "Ressource introuvable." });
    }

    const prepared = await licenseProtection.prepareDownload({
      rootUserId: String(result.rootUser?.id || result.rootUser?._id || ""),
      accountId: String(account.accountId || account.id || userId),
      pack,
      trackId: trackId || null,
      resourceId: resourceId || null,
      acceptanceId: acceptanceId || null,
      source: acceptanceId ? "initial_download" : "library_redownload",
    });

    return res.json({
      success: true,
      downloadId: prepared.receipt.downloadId,
      licenseReceiptId: prepared.receipt.licenseReceiptId,
      legacyLicenseRecord: prepared.receipt.legacyLicenseRecord === true,
      fileUrl: `/api/downloads/file/${encodeURIComponent(prepared.token)}`,
    });
  } catch (error) {
    console.error("Erreur préparation téléchargement protégé :", error);
    if (
      ["LICENSE_ACCEPTANCE_INVALID", "LICENSE_ACCEPTANCE_MISMATCH"].includes(
        error.code,
      )
    ) {
      return res
        .status(409)
        .json({ success: false, code: error.code, message: error.message });
    }
    return res
      .status(500)
      .json({
        success: false,
        message: "Impossible de préparer ce téléchargement.",
      });
  }
});

app.head("/api/downloads/file/:token", (_req,res) => res.status(405).end());
app.get("/api/downloads/file/:token", (req,res) => protectedMainDownload(req,res,false));
app.post("/api/downloads/edge-redeem", (req,res) => protectedMainDownload(req,res,true));
async function protectedMainDownload(req,res,edgeRedeem) {
  res.setHeader("Cache-Control","private, no-store");
  res.setHeader("Referrer-Policy","no-referrer");
  const token=edgeRedeem ? req.body?.token : req.params.token;
  if (edgeRedeem && !mainMediaEdge?.verifyRedeem(token,req.body?.exp,req.body?.sig)) return res.status(403).json({success:false});
  if (typeof token!=="string" || !/^[a-f0-9]{64}$/.test(token)) return res.status(403).json({success:false});
  try {
    const inspected = await licenseProtection.inspectDownloadToken(
      token,
    );
    if (!inspected.ok) {
      const gone = ["DOWNLOAD_TOKEN_EXPIRED", "DOWNLOAD_TOKEN_USED"].includes(
        inspected.code,
      );
      return res.status(gone ? 410 : 403).json({
        success: false,
        code: inspected.code,
        message:
          inspected.code === "DOWNLOAD_TOKEN_EXPIRED"
            ? "Ce lien de téléchargement a expiré."
            : inspected.code === "DOWNLOAD_TOKEN_USED"
              ? "Ce lien de téléchargement a déjà été utilisé."
              : "Lien de téléchargement invalide.",
      });
    }

    const receipt = inspected.receipt;
    const pack = await packsCollection.findOne({
      id: String(receipt.packId || ""),
    });
    if (!pack)
      return res
        .status(404)
        .json({ success: false, message: "Pack introuvable." });
    if (
      !commercialPolicy.paymentsActive &&
      ["midi", "daw"].includes(
        String(pack.contentType || "audio").toLowerCase(),
      )
    ) {
      return res.status(403).json({
        success: false,
        code: "V1_FEATURE_LOCKED",
        message: "Cette ressource sera disponible lors du lancement de la V1.",
      });
    }

    const item = receipt.trackId
      ? (pack.tracks || []).find(
          (track) => String(track?.id || "") === String(receipt.trackId),
        )
      : receipt.resourceId
        ? (pack.resources || []).find(
            (resource) =>
              String(resource?.id || "") === String(receipt.resourceId),
          )
        : pack;
    if (!item)
      return res
        .status(404)
        .json({ success: false, message: "Fichier introuvable." });
    const key = receipt.resourceId
      ? normalizePackR2Key(item.fileKey)
      : normalizePackR2Key(item.downloadZip);
    if (!key || (!receipt.resourceId && !key.startsWith("zips/"))) {
      return res
        .status(404)
        .json({ success: false, message: "Fichier introuvable." });
    }

    const safeName = receipt.resourceId
      ? String(item.originalName || item.title || "sonara-resource")
          .replace(/[\r\n\"]/g, "")
          .slice(0, 180)
      : `${
          String(item.title || pack.title || "sonara-pack")
            .replace(/[^a-z0-9._-]+/gi, "-")
            .slice(0, 100) || "sonara-pack"
        }.zip`;
    // Existing URL and one-use receipt stay identical. Only audio ZIP delivery moves.
    const edgeEligible = !receipt.resourceId && zipKeyAllowed(key);
    if (edgeRedeem) {
      if (!edgeEligible) return res.status(403).json({success:false});
      const info=await r2.send(new HeadObjectCommand({Bucket:process.env.R2_BUCKET_NAME,Key:key}));
      const size=Number(info.ContentLength);
      if (!Number.isSafeInteger(size) || size<1) return res.status(404).json({success:false});
      const consumed=await licenseProtection.consumeDownloadToken(token);
      if (!consumed.ok) return res.status(410).json({success:false,code:consumed.code});
      return res.json({key,name:safeName,size});
    }
    const edgeUrl=edgeEligible && mainMediaEdge?.download(token);
    if (edgeUrl && !req.headers.origin && !req.headers.range) return res.redirect(307,edgeUrl);
    const object = await r2.send(
      new GetObjectCommand({
        Bucket: process.env.R2_BUCKET_NAME,
        Key: key,
      }),
    );
    if (!object.Body || typeof object.Body.pipe !== "function")
      throw new Error("Flux ZIP R2 introuvable.");
    const consumed = await licenseProtection.consumeDownloadToken(
      token,
    );
    if (!consumed.ok) {
      object.Body.destroy?.();
      return res
        .status(410)
        .json({
          success: false,
          code: consumed.code,
          message: "Ce lien de téléchargement n’est plus valide.",
        });
    }
    res.setHeader(
      "Content-Type",
      object.ContentType ||
        (receipt.resourceId ? "application/octet-stream" : "application/zip"),
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename=\"${safeName}\"`,
    );
    if (object.ContentLength != null)
      res.setHeader("Content-Length", String(object.ContentLength));
    pipeMainAudio(object.Body,res);
  } catch (error) {
    console.error("Erreur téléchargement protégé R2 :", error);
    if (!res.headersSent)
      return res
        .status(500)
        .json({ success: false, message: "Téléchargement indisponible." });
    res.destroy(error);
  }
}

async function fulfillPaidStripeCheckout(session) {
  if (!session || session.payment_status !== "paid") {
    throw new Error("La session Stripe n’est pas payée.");
  }

  const metadata = session.metadata || {};
  const userId = String(metadata.userId || "").trim();
  const packId = String(metadata.packId || "").trim();
  const trackId = String(metadata.trackId || "").trim();
  const resourceId = String(metadata.resourceId || "").trim();
  const purchaseType = String(
    metadata.purchaseType ||
      (trackId ? "track" : resourceId ? "resource" : "pack"),
  );

  if (!userId || !packId) {
    throw new Error("Métadonnées Stripe incomplètes.");
  }

  const result = await findRootAndAccountById(userId);
  const account = result?.account;

  if (!account) {
    throw new Error("Compte acheteur introuvable.");
  }

  let acquisitionAdded = false;

  if (purchaseType === "track") {
    if (!trackId) throw new Error("Track Stripe manquante.");
    account.downloadedTracks = Array.isArray(account.downloadedTracks)
      ? account.downloadedTracks
      : [];

    if (!account.downloadedTracks.some((id) => String(id) === trackId)) {
      account.downloadedTracks.push(trackId);
      acquisitionAdded = true;
    }
  } else if (purchaseType === "resource") {
    if (!resourceId) throw new Error("Ressource Stripe manquante.");
    account.downloadedResources = Array.isArray(account.downloadedResources)
      ? account.downloadedResources
      : [];

    if (!account.downloadedResources.some((id) => String(id) === resourceId)) {
      account.downloadedResources.push(resourceId);
      acquisitionAdded = true;
    }
  } else {
    account.downloadedPacks = Array.isArray(account.downloadedPacks)
      ? account.downloadedPacks
      : [];

    if (!account.downloadedPacks.some((id) => String(id) === packId)) {
      account.downloadedPacks.push(packId);
      acquisitionAdded = true;
    }
  }

  if (acquisitionAdded) {
    appendAcquisitionHistory(account, {
      packId,
      trackId: trackId || null,
      resourceId: resourceId || null,
      source: "stripe_paid",
    });
  }

  account.lastStripePurchase = {
    sessionId: String(session.id || ""),
    paymentIntentId: String(session.payment_intent || ""),
    packId,
    trackId: trackId || null,
    resourceId: resourceId || null,
    purchaseType,
    amountTotal: Number(session.amount_total || 0),
    currency: String(session.currency || "eur"),
    paidAt: new Date().toISOString(),
  };

  await saveAccountState(result.rootUser, account);

  return {
    account,
    packId,
    trackId: trackId || null,
    resourceId: resourceId || null,
    purchaseType,
  };
}

app.post("/api/stripe/confirm-checkout-session", async (req, res) => {
  try {
    const sessionId = String(req.body?.sessionId || "").trim();
    const userId = String(req.body?.userId || "").trim();

    if (!sessionId || !userId) {
      return res.status(400).json({
        success: false,
        message: "Session Stripe ou utilisateur manquant.",
      });
    }

    const session = await stripe.checkout.sessions.retrieve(sessionId, {
      expand: ["payment_intent"],
    });

    if (
      !req.sonaraIdentity ||
      String(req.sonaraIdentity.accountId) !== userId
    ) {
      return res
        .status(403)
        .json({ success: false, code: "ACCOUNT_FORBIDDEN" });
    }
    if (String(session.metadata?.userId || "") !== userId) {
      return res.status(403).json({
        success: false,
        message: "Cette session Stripe ne correspond pas à ce compte.",
      });
    }

    if (req.body?.packId && ["packId", "trackId", "resourceId"].some(field =>
      String(req.body[field] || "") !== String(session.metadata?.[field] || "")
    )) {
      return res.status(403).json({ success: false, code: "CHECKOUT_TARGET_MISMATCH" });
    }
    if (session.payment_status !== "paid") {
      return res.status(403).json({ success: false, code: "PAYMENT_REQUIRED" });
    }

    await founderFinance.assertCheckoutEnvironment(session);
    const fulfilled = await fulfillPaidStripeCheckout(session);

    await founderFinance.recordCheckout(session, {
      eventId: `confirm:${session.id}`,
      source: "checkout_confirmation",
    });

    return res.json({
      success: true,
      paymentStatus: session.payment_status,
      acceptanceId: session.metadata?.licenseAcceptanceId || null,
      purchaseType: fulfilled.purchaseType,
      packId: fulfilled.packId,
      trackId: fulfilled.trackId,
      resourceId: fulfilled.resourceId,
    });
  } catch (error) {
    console.error("Confirmation Stripe impossible :", error);
    return res.status(400).json({
      success: false,
      message: error.message || "Impossible de confirmer le paiement Stripe.",
    });
  }
});

app.post("/api/stripe/create-checkout-session", async (req, res) => {
  try {
    if (!mainPaymentsEnabled) {
      return res.status(503).json({
        error: "Les paiements réels Sonara MAIN ne sont pas encore activés.",
      });
    }

    if (!stripeKeyIsLive) {
      return res.status(503).json({
        error: "La clé Stripe LIVE de Sonara MAIN est absente ou invalide.",
      });
    }

    const { packId, trackId, resourceId, userId, licenseVersion, licenseId } =
      req.body;

    if (!packId) {
      return res.status(400).json({
        error: "packId manquant.",
      });
    }

    if (!userId) {
      return res.status(400).json({
        error: "Utilisateur manquant.",
      });
    }

    const pack = await packsCollection.findOne({
      id: String(packId),
    });

    if (!pack) {
      return res.status(404).json({
        error: "Pack introuvable.",
      });
    }

    if (String(pack.status || "").toLowerCase() !== "approved") {
      return res.status(409).json({
        error: "Ce pack n’est pas disponible à l’achat.",
      });
    }

    const currentLicenseMetadata = licenseMetadata(pack);
    const acceptedLicenseVersion = String(licenseVersion || "").trim();
    const acceptedLicenseId = String(licenseId || "").trim();

    if (!acceptedLicenseVersion || !acceptedLicenseId) {
      return res.status(409).json({
        error: "La licence doit être acceptée avant de poursuivre.",
        code: "LICENSE_ACCEPTANCE_REQUIRED",
        currentLicenseVersion: currentLicenseMetadata.licenseVersion,
      });
    }

    if (
      acceptedLicenseVersion !== currentLicenseMetadata.licenseVersion ||
      acceptedLicenseId !== currentLicenseMetadata.licenseId
    ) {
      return res.status(409).json({
        error:
          "La licence du pack a changé. Revenez sur le pack pour lire et accepter la nouvelle version.",
        code: "PACK_LICENSE_CHANGED",
        currentLicenseVersion: currentLicenseMetadata.licenseVersion,
      });
    }

    const buyerResult = await findRootAndAccountById(userId);

    const buyer = buyerResult?.account;

    if (!buyer) {
      return res.status(404).json({
        error: "Compte acheteur introuvable.",
      });
    }

    if (
      !["user", "artist", "both"].includes(
        String(buyer.role || "").toLowerCase(),
      )
    ) {
      return res.status(403).json({
        error: "Ce compte ne peut pas effectuer d’achat.",
      });
    }

    const alreadyOwned = trackId
      ? (Array.isArray(buyer.downloadedPacks) &&
          buyer.downloadedPacks.some((id) => String(id) === String(packId))) ||
        (Array.isArray(buyer.downloadedTracks) &&
          buyer.downloadedTracks.some((id) => String(id) === String(trackId)))
      : resourceId
        ? (Array.isArray(buyer.downloadedPacks) &&
            buyer.downloadedPacks.some(
              (id) => String(id) === String(packId),
            )) ||
          (Array.isArray(buyer.downloadedResources) &&
            buyer.downloadedResources.some(
              (id) => String(id) === String(resourceId),
            ))
        : Array.isArray(buyer.downloadedPacks) &&
          buyer.downloadedPacks.some((id) => String(id) === String(packId));

    if (alreadyOwned) {
      const ownedContentType = String(pack.contentType || "audio")
        .trim()
        .toLowerCase();
      const ownedInArtistPurchases = ["midi", "daw"].includes(ownedContentType);

      return res.status(409).json({
        success: false,
        code: "ALREADY_OWNED",
        destination: ownedInArtistPurchases ? "purchases" : "library",
        redirectUrl: ownedInArtistPurchases
          ? `/app/pages/creator/dashboard.html?mode=shop&library=1&shopType=${encodeURIComponent(ownedContentType)}`
          : "/app/pages/catalog/library.html",
        error: ownedInArtistPurchases
          ? "Vous avez déjà acheté ce contenu. Retrouvez-le dans Mes achats."
          : "Vous avez déjà obtenu ce contenu. Retrouvez-le dans votre Bibliothèque.",
      });
    }

    if (pack.paymentReady !== true) {
      return res.status(409).json({
        success: false,
        code: "PACK_PAYMENT_NOT_READY",
        error: "Ce pack n’est pas encore disponible à la vente.",
      });
    }

    const artistResult = await findArtistAccountForPack(pack);

    const artist = artistResult?.account;

    if (!artist) {
      return res.status(404).json({
        error: "Artiste introuvable.",
      });
    }

    if (!artist.stripeAccountId) {
      return res.status(400).json({
        error: "Artiste Stripe non connecté.",
        artistId: artist.id || artist.accountId,
        pseudo: artist.pseudo,
        stripeAccountId: null,
      });
    }

    let stripeArtistAccount;

    try {
      stripeArtistAccount = await stripe.accounts.retrieve(
        artist.stripeAccountId,
      );
    } catch (stripeAccountError) {
      console.error(
        "Compte Stripe artiste introuvable :",
        stripeAccountError.message,
      );
      return res.status(409).json({
        error: "Le compte Stripe de l’artiste est introuvable ou inaccessible.",
      });
    }

    const stripeVerified = Boolean(
      stripeArtistAccount.charges_enabled &&
      stripeArtistAccount.payouts_enabled,
    );

    const currentStripeStatus = stripeVerified
      ? "verified"
      : "onboarding_started";

    if (artist.stripeStatus !== currentStripeStatus) {
      artist.stripeStatus = currentStripeStatus;
      await saveAccountState(artistResult.rootUser, artist);
    }

    if (!stripeVerified) {
      return res.status(409).json({
        error: "Le compte Stripe de l’artiste n’est pas encore vérifié.",
      });
    }

    let item;
    let purchaseType;
    let successUrl;

    if (trackId) {
      const track = pack.tracks?.find(
        (currentTrack) => String(currentTrack.id) === String(trackId),
      );

      if (!track) {
        return res.status(404).json({
          error: "Track introuvable.",
        });
      }

      item = track;
      purchaseType = "track";

      successUrl = `${resolveFrontUrl(req)}/${track.downloadPage}&success=true&session_id={CHECKOUT_SESSION_ID}`;
    } else if (resourceId) {
      const resource = pack.resources?.find(
        (currentResource) => String(currentResource.id) === String(resourceId),
      );
      if (!resource)
        return res.status(404).json({ error: "Ressource introuvable." });
      item = resource;
      purchaseType = "resource";
      successUrl = `${resolveFrontUrl(req)}/${resource.downloadPage}&success=true&session_id={CHECKOUT_SESSION_ID}`;
    } else {
      item = pack;
      purchaseType = "pack";

      successUrl = `${resolveFrontUrl(req)}/${pack.downloadPage}&success=true&session_id={CHECKOUT_SESSION_ID}`;
    }

    const itemIsFree =
      commercialPolicy.freeAcquisitionEnabled &&
      (item.isFree === true ||
        String(item.price || "")
          .trim()
          .toLowerCase() === "gratuit");

    if (itemIsFree) {
      return res.status(409).json({
        success: false,
        error: "Ce contenu est gratuit et ne doit pas passer par Stripe.",
      });
    }

    const rawPrice = item.price || item.packPrice || item.totalPrice;

    if (!rawPrice) {
      return res.status(400).json({
        error: "Prix manquant sur l'item.",
      });
    }

    const priceNumber = Number(
      String(rawPrice).replace("€", "").replace(",", ".").trim(),
    );

    if (!Number.isFinite(priceNumber) || priceNumber <= 0) {
      return res.status(400).json({
        error: "Prix invalide.",
        rawPrice,
      });
    }

    const amount = Math.round(priceNumber * 100);

    const licenseAcceptance = await licenseProtection.recordAcceptance({
      rootUserId: String(
        buyerResult?.rootUser?.id || buyerResult?.rootUser?._id || "",
      ),
      accountId: String(buyer.accountId || buyer.id || userId),
      pack,
      trackId: trackId || null,
      resourceId: resourceId || null,
      source: "stripe_checkout",
    });

    const commissionCents = Math.round(amount * 0.2);
    const sonaraOrderId = `order_${crypto.randomUUID()}`;

    const session = await stripe.checkout.sessions.create({
      mode: "payment",

      payment_method_types: ["card"],

      line_items: [
        {
          price_data: {
            currency: "eur",
            product_data: {
              name: ["track", "resource"].includes(purchaseType)
                ? `${item.title || item.originalName} - ${pack.title || pack.name}`
                : pack.title || pack.name || "Pack Sonara",
            },
            unit_amount: amount,
          },
          quantity: 1,
        },
      ],

      client_reference_id: String(userId),

      metadata: {
        packId: String(pack.id),
        trackId: trackId ? String(trackId) : "",
        resourceId: resourceId ? String(resourceId) : "",
        userId: String(userId),
        artistId: String(artist.accountId || artist.id),
        purchaseType: purchaseType,
        licenseAcceptanceId: String(licenseAcceptance.acceptanceId),
        sonaraCommissionRate: "0.20",
        sonaraCommissionCents: String(commissionCents),
        sonaraEnvironment: "MAIN",
        sonaraSource: "SONARA_PACK",
        orderId: sonaraOrderId,
        packTitleSnapshot: String(
          pack.title || pack.name || "Pack Sonara",
        ).slice(0, 450),
        trackTitleSnapshot:
          purchaseType === "track"
            ? String(item.title || "Track").slice(0, 450)
            : "",
        resourceTitleSnapshot:
          purchaseType === "resource"
            ? String(item.title || item.originalName || "Ressource").slice(
                0,
                450,
              )
            : "",
        artistNameSnapshot: String(
          artist.username ||
            artist.pseudo ||
            artist.name ||
            artist.firstname ||
            "Artiste",
        ).slice(0, 450),
        ...licenseMetadata(pack),
      },

      payment_intent_data: {
        application_fee_amount: commissionCents,
        metadata: {
          packId: String(pack.id),
          trackId: trackId ? String(trackId) : "",
          resourceId: resourceId ? String(resourceId) : "",
          userId: String(userId),
          artistId: String(artist.accountId || artist.id),
          purchaseType: purchaseType,
          licenseAcceptanceId: String(licenseAcceptance.acceptanceId),
          sonaraCommissionRate: "0.20",
          sonaraCommissionCents: String(commissionCents),
          sonaraEnvironment: "MAIN",
          sonaraSource: "SONARA_PACK",
          orderId: sonaraOrderId,
          packTitleSnapshot: String(
            pack.title || pack.name || "Pack Sonara",
          ).slice(0, 450),
          trackTitleSnapshot:
            purchaseType === "track"
              ? String(item.title || "Track").slice(0, 450)
              : "",
          resourceTitleSnapshot:
            purchaseType === "resource"
              ? String(item.title || item.originalName || "Ressource").slice(
                  0,
                  450,
                )
              : "",
          artistNameSnapshot: String(
            artist.username ||
              artist.pseudo ||
              artist.name ||
              artist.firstname ||
              "Artiste",
          ).slice(0, 450),
          ...licenseMetadata(pack),
        },
        transfer_data: {
          destination: artist.stripeAccountId,
        },
      },

      success_url: successUrl,

      cancel_url: (() => {
        const contentType = String(pack.contentType || "audio").toLowerCase();
        if (contentType === "midi" || contentType === "daw") {
          return `${resolveFrontUrl(req)}/app/pages/creator/shop/${contentType}.html?id=${encodeURIComponent(pack.id)}&cancel=true`;
        }
        return `${resolveFrontUrl(req)}/app/pages/catalog/pack.html?id=${encodeURIComponent(pack.id)}&cancel=true`;
      })(),
    });

    return res.status(200).json({
      url: session.url,
      sessionId: session.id,
    });
  } catch (error) {
    console.error("STRIPE CHECKOUT ERROR :", error);

    return res.status(500).json({
      error: "Erreur création session Stripe.",
      message: error.message,
      type: error.type || null,
      code: error.code || null,
    });
  }
});

app.patch("/api/packs/:id/status", requireFounderKey, async (req, res) => {
  try {
    const packId = String(req.params.id || "");
    const status = String(req.body?.status || "");

    if (!["approved", "rejected", "pending"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Statut de pack invalide",
      });
    }

    if (status === "rejected") {
      const moderatedAt = new Date().toISOString();
      const result = await packsCollection.findOneAndUpdate(
        { id: packId },
        {
          $set: {
            status: "rejected",
            rejectionReason: String(
              req.body?.reason ||
                "La demande ne respecte pas les critères de validation Sonara.",
            ).trim(),
            moderatedAt,
            updatedAt: moderatedAt,
          },
        },
        { returnDocument: "after" },
      );
      const rejectedPack = result?.value || result;
      if (!rejectedPack)
        return res
          .status(404)
          .json({ success: false, message: "Pack introuvable" });
      await founderNotificationsCollection.deleteMany({
        $or: [
          { entityId: packId },
          { packId },
          { "metadata.entityId": packId },
        ],
      });

      await createModerationDecisionNotice({
        accountId: rejectedPack.artistId,
        decisionType: "pack_rejection",
        resourceId: rejectedPack.id,
        reason: rejectedPack.rejectionReason,
        initialDecision: "rejected",
      });

      const { _id, ...publicPack } = rejectedPack;
      return res.json({
        success: true,
        message: "Pack refusé et conservé pour une éventuelle contestation",
        deleted: false,
        pack: publicPack,
      });
    }

    const moderatedAt = new Date().toISOString();
    const existingPack =
      status === "approved"
        ? await packsCollection.findOne({ id: packId })
        : null;
    if(status==="approved" && existingPack){
      if(existingPack.rejectionForfeitedAt)return res.status(409).json({success:false,message:"Cette décision a été abandonnée."});
      if(isAudioCreatorCandidate(existingPack) && (creatorCatalogueFilter() || existingPack.pack_destination!=null)){
        const issue=creatorPackPolicy.publicationIssue(existingPack);
        if(issue)return res.status(422).json({success:false,...issue});
      }
    }
    const result = await packsCollection.findOneAndUpdate(
      { id: packId },
      {
        $set: {
          status,
          moderatedAt,
          updatedAt: moderatedAt,
          ...(status === "approved"
            ? {
                wasPublished: true,
                publishedAt: existingPack?.publishedAt || moderatedAt,
              }
            : {}),
        },
        ...(status === "approved"
          ? { $unset: { rejectionReason: "", rejectedAt: "" } }
          : {}),
      },
      { returnDocument: "after" },
    );

    const updatedPack = result?.value || result;

    if (!updatedPack) {
      return res.status(404).json({
        success: false,
        message: "Pack introuvable",
      });
    }
    if (status === "approved") {
      const { _id: _ignoredPackId, ...publishedPack } = updatedPack;
      await licenseProtection.recordPublication({
        artistId:
          publishedPack.accountId ||
          publishedPack.artistAccountId ||
          publishedPack.artistId ||
          null,
        pack: publishedPack,
        publishedAt: moderatedAt,
      });
      if (app.locals.seoRadar) {
        const seoPackUrl = `${String(frontUrl || "").replace(/\/+$/, "")}/catalog/packs/${encodeURIComponent(packId)}`;
        Promise.resolve(
          app.locals.seoRadar.registerPublishedUrls([seoPackUrl]),
        ).catch((error) => {
          console.error(
            "SEO Radar publication queue impossible :",
            error?.message || error,
          );
        });
      }
    }
    await founderNotificationsCollection.deleteMany({
      $or: [{ entityId: packId }, { packId }, { "metadata.entityId": packId }],
    });

    const { _id, ...publicPack } = updatedPack;
    return res.json({
      success: true,
      message: `Pack ${status}`,
      pack: publicPack,
    });
  } catch (error) {
    console.error("Erreur modération pack :", error);
    return res.status(500).json({
      success: false,
      message: "Impossible de terminer la modération du pack.",
      error: error.message,
    });
  }
});

/* =========================
   SUPPORT + FOUNDER INTERNE
========================= */

const supportCollection = db.collection("support_tickets");
const founderNotificationsCollection = db.collection("founder_notifications");
const moderationAppealsCollection = db.collection("moderation_appeals");

function requireFounderKey(req, res, next) {
  const expected = String(process.env.FOUNDER_ACCESS_KEY || "").trim();
  const received = String(req.get("x-founder-key") || "").trim();

  if (!expected) {
    return res.status(503).json({
      success: false,
      message: "FOUNDER_ACCESS_KEY absente sur Sonara.",
    });
  }

  const expectedBuffer = Buffer.from(expected);
  const receivedBuffer = Buffer.from(received);

  if (
    expectedBuffer.length !== receivedBuffer.length ||
    !crypto.timingSafeEqual(expectedBuffer, receivedBuffer)
  ) {
    return res.status(401).json({
      success: false,
      message: "Clé Founder invalide.",
    });
  }

  next();
}

/* =========================
   MISSIONS CREATOR — SOURCE RÉELLE
========================= */
app.get("/api/creator/missions/:artistId", async (req, res) => {
  try {
    const requestedArtistId = String(req.params?.artistId || "").trim();
    if (!requestedArtistId) {
      return res
        .status(400)
        .json({ success: false, message: "Artiste requis." });
    }
    await backfillMongoPublishedAt(packsCollection);
    const packs = await packsCollection
      .find({
        status: "approved",
        moderationHidden: { $ne: true },
      })
      .toArray();
    const report = buildPreV1ActivityReport(packs);
    const activity = report.artists.find(
      (artist) =>
        artist.artistId === requestedArtistId ||
        artist.accountId === requestedArtistId,
    ) || {
      artistId: requestedArtistId,
      accountId: requestedArtistId,
      preV1PublishedPacks: 0,
      activeMonths: [],
      activeMonthsCount: 0,
      requiredMonths: PRE_V1_ACTIVITY_CONFIG.requiredActiveMonths,
      lastPublishedAt: null,
      preV1BadgeEligible: false,
    };

    const missionMode = resolveMissionMode(undefined, { environment: "main" });
    const artistResult = await findRootAndAccountById(requestedArtistId);
    let metrics = {};
    if (missionMode === "V1_DYNAMIC") {
      if (!artistResult?.account || !isCreatorAccountActive(artistResult.account) ||
          ![artistResult.account.id, artistResult.account.accountId].filter(Boolean).map(String).includes(String(req.sonaraIdentity?.accountId || ""))) {
        return res.status(403).json({ success: false, message: "Artiste non autorisé." });
      }
      const published = selectPublishedArtistPacks(packs, artistResult.account);
      const query = missionAcquisitionQuery(published);
      const roots = query ? await usersCollection.find(query).toArray() : [];
      metrics = buildV1MissionMetrics(published, roots, artistResult);
    }
    let payload = buildMissionPayload({ activity, mode: missionMode, metrics });
    if (artistResult?.account) {
      let rewardChanged = false;
      const seniorityGrant = maybeGrantPreV1SeniorityReward(
        artistResult.account,
        activity,
      );
      rewardChanged = rewardChanged || seniorityGrant.changed;
      // Clôture Pre-V1 : même badge pour tous les artistes existants,
      // indépendamment des mois réels. L'attribution est idempotente.
      const seniorityCloseout = payload.missions.some(
        (mission) =>
          mission.id === "pre_v1_seniority" && mission.closeout === true,
      )
        ? grantArtistRewardOnce(
            artistResult.account,
            ARTIST_REWARD_IDS.PRE_V1_SENIORITY,
            {
              source: "PRE_V1_MISSION_CLOSEOUT",
              sourceMissionId: "pre_v1_seniority",
            },
          )
        : { changed: false };
      rewardChanged = rewardChanged || seniorityCloseout.changed;
      payload.missions.forEach((mission) => {
        const granted = grantMissionRewardOnce(artistResult.account, mission);
        rewardChanged = rewardChanged || granted.changed;
      });
      if (rewardChanged)
        await saveAccountState(artistResult.rootUser, artistResult.account);
      payload = {
        ...payload,
        missions: payload.missions.map((mission) => {
          const attached = attachRewardState(mission, artistResult.account);
          if (
            mission.id === "pre_v1_seniority" &&
            hasArtistReward(
              artistResult.account,
              ARTIST_REWARD_IDS.PRE_V1_SENIORITY,
            )
          ) {
            return { ...attached, rewardGranted: true, state: "REWARDED" };
          }
          return attached;
        }),
      };
    }

    return res.json({
      success: true,
      environment: "main",
      artistId: requestedArtistId,
      activity,
      ...payload,
    });
  } catch (error) {
    console.error("Erreur missions Creator main :", error);
    return res
      .status(500)
      .json({ success: false, message: "Impossible de charger les missions." });
  }
});

/* =========================
   ACTIVITÉ ARTISTE PRE-V1 — INTERNE
========================= */
app.get(
  "/api/founder/pre-v1-artist-activity",
  requireFounderKey,
  async (req, res) => {
    try {
      const backfill = await backfillMongoPublishedAt(packsCollection);
      const packs = await packsCollection
        .find({
          status: "approved",
          moderationHidden: { $ne: true },
        })
        .toArray();

      const report = buildPreV1ActivityReport(packs);
      const requestedArtistId = String(req.query?.artistId || "").trim();

      return res.json({
        success: true,
        environment: "main",
        config: PRE_V1_ACTIVITY_CONFIG,
        backfilledPublishedAt: backfill.updatedCount,
        ...report,
        artists: requestedArtistId
          ? report.artists.filter(
              (artist) =>
                artist.artistId === requestedArtistId ||
                artist.accountId === requestedArtistId,
            )
          : report.artists,
      });
    } catch (error) {
      console.error("Erreur activité artiste Pre-V1 main :", error);
      return res.status(500).json({
        success: false,
        message: "Impossible de calculer l’activité artiste Pre-V1.",
      });
    }
  },
);

async function createFounderNotification({
  type,
  title,
  message,
  entityId,
  entityType = null,
  environment = "main",
  priority = "normal",
}) {
  const notification = {
    id: `notif_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`,
    type: type || "system",
    title: title || "Nouvelle activité Sonara",
    message: message || "",
    entityId: entityId || null,
    entityType: entityType || type || null,
    environment,
    priority,
    read: false,
    createdAt: new Date().toISOString(),
  };

  await founderNotificationsCollection.insertOne(notification);
  return notification;
}

app.post("/api/support/tickets", async (req, res) => {
  try {
    const {
      rootUserId = "",
      accountId = "",
      pseudo = "",
      email = "",
      role = "user",
      category = "other",
      subject = "",
      message = "",
      packId = "",
      trackId = "",
      externalPlatform = "",
      externalUrl = "",
      evidence = "",
      reportedAccountId = "",
      downloadId = "",
    } = req.body || {};

    if (!accountId || !String(subject).trim() || !String(message).trim()) {
      return res.status(400).json({
        success: false,
        message: "Compte, objet et description obligatoires.",
      });
    }

    if (String(category)==="creator_pack_format") {
      if(!req.sonaraIdentity || String(accountId)!==req.sonaraIdentity.accountId) return res.status(403).json({success:false,message:"Compte déclarant invalide."});
      const pack=await packsCollection.findOne({id:String(packId).trim(),status:"approved",moderationHidden:{$ne:true},rejectionForfeitedAt:{$exists:false}});
      if(!pack)return res.status(400).json({success:false,message:"Indique la référence d’un pack publié."});
    }
    let rightsIncident = null;
    let creatorReport = null;
    if (String(category) === "creator_pack_report") {
      if(!req.sonaraIdentity || String(accountId)!==String(req.sonaraIdentity.accountId))
        return res.status(403).json({success:false,message:"Compte déclarant invalide."});
      const reportPack = await packsCollection.findOne({id:String(packId).trim()});
      creatorReport = prepareCreatorPackReport({identity:req.sonaraIdentity,pack:reportPack,body:req.body});
      if(!creatorReport.ok) return res.status(creatorReport.status).json({success:false,message:creatorReport.message});
      rightsIncident=await licenseProtection.createIncident(creatorReport.incident);
    } else if (String(category) === "rights_incident") {
      if (
        !String(packId).trim() ||
        !String(externalPlatform).trim() ||
        !String(externalUrl).trim()
      ) {
        return res
          .status(400)
          .json({
            success: false,
            message:
              "Pack, plateforme et URL externe sont obligatoires pour un signalement de droits.",
          });
      }
      const reporter = await findRootAndAccountById(accountId);
      if (!reporter?.account)
        return res
          .status(404)
          .json({ success: false, message: "Compte déclarant introuvable." });
      const pack = await packsCollection.findOne({ id: String(packId) });
      if (!pack)
        return res
          .status(404)
          .json({ success: false, message: "Pack signalé introuvable." });
      if (
        !creatorPackBelongsTo(
          pack,
          reporter.account.accountId || reporter.account.id || accountId,
        )
      ) {
        return res
          .status(403)
          .json({
            success: false,
            message:
              "Seul l’artiste propriétaire peut créer ce signalement depuis le support.",
          });
      }
      if (
        trackId &&
        !pack.tracks?.some(
          (track) => String(track?.id || "") === String(trackId),
        )
      ) {
        return res
          .status(404)
          .json({
            success: false,
            message: "Track signalée introuvable dans ce pack.",
          });
      }
      rightsIncident = await licenseProtection.createIncident({
        reporterUserId:
          reporter.rootUser?.id || String(reporter.rootUser?._id || "") || null,
        reporterAccountId:
          reporter.account.accountId || reporter.account.id || accountId,
        reportedAccountId: reportedAccountId || null,
        artistId:
          pack.accountId ||
          pack.artistAccountId ||
          pack.artistId ||
          reporter.account.accountId ||
          reporter.account.id,
        packId: pack.id,
        trackId: trackId || null,
        downloadId: downloadId || null,
        externalPlatform,
        externalUrl,
        reason: message,
        evidence,
      });
    }

    const createdAt = new Date().toISOString();
    const ticket = {
      id: `ticket_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`,
      ticketId: `SP-${Date.now().toString().slice(-8)}`,
      rootUserId: String(creatorReport ? (req.sonaraIdentity.rootId) : rootUserId),
      accountId: String(accountId),
      pseudo: String(creatorReport ? (req.sonaraIdentity.account?.pseudo || req.sonaraIdentity.account?.artistname || '') : pseudo).trim(),
      email: String(creatorReport ? (req.sonaraIdentity.account?.mail || req.sonaraIdentity.account?.email || '') : email).trim().toLowerCase(),
      role: String(creatorReport ? (req.sonaraIdentity.account?.role || 'user') : role),
      category: String(category),
      ...(creatorReport ? {packId:creatorReport.incident.packId, reportReason:creatorReport.label} : {}),
      ...(String(category)==="creator_pack_format"?{packId:String(packId).trim(),reportReason:creatorPackPolicy.REPORT_LABEL}:{}),
      subject: String(subject).trim(),
      message: String(message).trim(),
      incidentId: rightsIncident?.incidentId || null,
      rightsIncident: rightsIncident
        ? {
            incidentId: rightsIncident.incidentId,
            packId: rightsIncident.packId,
            trackId: rightsIncident.trackId,
            externalPlatform: rightsIncident.externalPlatform,
            externalUrl: rightsIncident.externalUrl,
            status: rightsIncident.status,
          }
        : null,
      status: "open",
      replies: [],
      priority: ["security", "rights_incident", "creator_pack_report"].includes(String(category))
        ? "urgent"
        : "normal",
      createdAt,
      updatedAt: createdAt,
    };

    await supportCollection.insertOne(ticket);

    await createFounderNotification({
      type: rightsIncident ? "license_incident" : "support",
      title: rightsIncident
        ? "Incident de licence à examiner"
        : ticket.priority === "urgent"
          ? "Ticket support urgent"
          : "Nouveau ticket support",
      message: rightsIncident
        ? `${ticket.pseudo || ticket.email || "Artiste"} signale ${rightsIncident.externalPlatform || "une plateforme externe"} · ${rightsIncident.packId || "pack"}`
        : `${ticket.pseudo || ticket.email || "Utilisateur"} — ${ticket.subject}`,
      entityId: rightsIncident?.incidentId || ticket.id,
      priority: ticket.priority,
    });

    const { _id, ...publicTicket } = ticket;
    return res.status(201).json({ success: true, ticket: publicTicket });
  } catch (error) {
    console.error("Erreur création ticket support :", error);
    return res.status(500).json({
      success: false,
      message: "Impossible de créer la demande.",
    });
  }
});

app.get("/api/support/tickets/:accountId", async (req, res) => {
  try {
    const tickets = await supportCollection
      .find({ accountId: String(req.params.accountId || "") })
      .sort({ createdAt: -1 })
      .toArray();

    return res.json({
      success: true,
      tickets: tickets.map(({ _id, ...ticket }) => ticket),
    });
  } catch (error) {
    console.error("Erreur lecture tickets support :", error);
    return res.status(500).json({
      success: false,
      message: "Impossible de charger les demandes.",
    });
  }
});

app.post(
  "/api/founder/support/:id/replies",
  requireFounderKey,
  async (req, res) => {
    try {
      const message = String(req.body?.message || "").trim();

      if (!message) {
        return res.status(400).json({
          success: false,
          message: "La réponse ne peut pas être vide.",
        });
      }

      const reply = {
        id: `reply_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`,
        sender: "founder",
        message,
        createdAt: new Date().toISOString(),
      };

      const result = await supportCollection.findOneAndUpdate(
        {
          $or: [{ id: req.params.id }, { ticketId: req.params.id }],
        },
        {
          $push: { replies: reply },
          $set: {
            status: "in_progress",
            updatedAt: new Date().toISOString(),
          },
        },
        {
          returnDocument: "after",
        },
      );

      const ticket = result?.value || result;

      if (!ticket) {
        return res.status(404).json({
          success: false,
          message: "Ticket introuvable.",
        });
      }

      const { _id, ...publicTicket } = ticket;

      return res.status(201).json({
        success: true,
        ticket: publicTicket,
        reply,
      });
    } catch (error) {
      console.error("Erreur réponse support Founder :", error);
      return res.status(500).json({
        success: false,
        message: "Impossible d'enregistrer la réponse.",
      });
    }
  },
);

app.delete("/api/founder/support/:id", requireFounderKey, async (req, res) => {
  try {
    const result = await supportCollection.deleteOne({
      $or: [{ id: req.params.id }, { ticketId: req.params.id }],
    });

    if (!result.deletedCount) {
      return res.status(404).json({
        success: false,
        message: "Ticket introuvable.",
      });
    }

    return res.json({
      success: true,
      message: "Ticket supprimé.",
    });
  } catch (error) {
    console.error("Erreur suppression ticket Founder :", error);
    return res.status(500).json({
      success: false,
      message: "Impossible de supprimer le ticket.",
    });
  }
});

app.get("/api/founder/support", requireFounderKey, async (_req, res) => {
  const items = await supportCollection
    .find({})
    .sort({ createdAt: -1 })
    .limit(200)
    .toArray();

  const tickets = items.map(({ _id, ...item }) => item);
  res.json({ success: true, items: tickets, tickets });
});

app.patch(
  "/api/founder/support/:id/status",
  requireFounderKey,
  async (req, res) => {
    const result = await supportCollection.updateOne(
      {
        $or: [{ id: req.params.id }, { ticketId: req.params.id }],
      },
      {
        $set: {
          status: String(req.body.status || "open"),
          updatedAt: new Date().toISOString(),
        },
      },
    );

    if (!result.matchedCount) {
      return res.status(404).json({
        success: false,
        message: "Ticket introuvable.",
      });
    }

    res.json({ success: true });
  },
);

app.get("/api/founder/notifications", requireFounderKey, async (_req, res) => {
  const items = await founderNotificationsCollection
    .find({})
    .sort({ createdAt: -1 })
    .limit(200)
    .toArray();

  const notifications = items.map(({ _id, ...item }) => item);
  res.json({ success: true, items: notifications, notifications });
});

app.patch(
  "/api/founder/notifications/read-all",
  requireFounderKey,
  async (_req, res) => {
    await founderNotificationsCollection.updateMany(
      { read: false },
      {
        $set: {
          read: true,
          readAt: new Date().toISOString(),
        },
      },
    );

    res.json({ success: true });
  },
);

app.patch(
  "/api/founder/notifications/:id/read",
  requireFounderKey,
  async (req, res) => {
    const result = await founderNotificationsCollection.updateOne(
      { id: req.params.id },
      {
        $set: {
          read: true,
          readAt: new Date().toISOString(),
        },
      },
    );

    if (!result.matchedCount) {
      return res.status(404).json({
        success: false,
        message: "Notification introuvable.",
      });
    }

    res.json({ success: true });
  },
);

app.delete(
  "/api/founder/notifications",
  requireFounderKey,
  async (req, res) => {
    const ids = Array.isArray(req.body?.ids)
      ? [
          ...new Set(
            req.body.ids.map((id) => String(id || "").trim()).filter(Boolean),
          ),
        ]
      : [];

    if (!ids.length) {
      return res.status(400).json({
        success: false,
        message: "Aucune notification sélectionnée.",
      });
    }

    const result = await founderNotificationsCollection.deleteMany({
      id: { $in: ids },
    });

    return res.json({
      success: true,
      deletedCount: result.deletedCount || 0,
    });
  },
);

/* =========================
   FOUNDER COHÉRENCE V5.1.6
========================= */

function sanitizeFounderAccount(account, userId) {
  return {
    ...sanitizeAccountSecrets(account, userId),
    artistLegalIdentity: artistLegalSummary(account),
  };
}

async function getRemoteFounderAccounts() {
  const documents = await usersCollection.find({}).toArray();

  return documents
    .flatMap((rootUser) =>
      Array.isArray(rootUser.accounts)
        ? rootUser.accounts.map((account) =>
            sanitizeFounderAccount(
              account,
              rootUser.id || String(rootUser._id),
            ),
          )
        : [],
    )
    .filter(Boolean);
}

async function recordMongoPlatformActivity(requestedAccountId, occurredAt) {
  const result = await findRootAndAccountById(requestedAccountId);
  if (!result?.account) return { found: false, recorded: false };

  const activity = applyPlatformReturnActivity(result.account, occurredAt);
  if (activity.changed) {
    await usersCollection.updateOne(
      { _id: result.rootUser._id },
      { $set: { accounts: result.rootUser.accounts } },
    );
  }

  return {
    found: true,
    recorded: activity.recordedDay === true,
    newSession: activity.newSession === true,
    sessionCount: activity.sessionCount || 0,
    activeDays: activity.activeDays || 0,
    lastSeenAt: activity.lastSeenAt || null,
    sessionWindowMinutes: activity.sessionWindowMinutes || 30,
    day: activity.day || platformGrowthDayKey(occurredAt),
  };
}

registerPlatformGrowth({
  app,
  environment: "main",
  requireFounder: requireFounderKey,
  getAccounts: getRemoteFounderAccounts,
  getPacks: async () => packsCollection.find({}).toArray(),
  recordActivity: recordMongoPlatformActivity,
  financeApi: founderFinance,
});

registerFounderReader({
  app,
  environment: "main",
  loadStats: () => buildPlatformGrowth({
    environment: "main",
    getAccounts: getRemoteFounderAccounts,
    getPacks: () => packsCollection.find({}).toArray(),
  }),
  loadSeo: () => app.locals.seoRadar?.cachedSummary(),
});

registerFounderModerationReader({
  app,
  loadReports: (limit) => licenseEvidenceCollection
    .find({ environment: "main", recordType: "RIGHTS_INCIDENT", status: "PENDING" }, {
      projection: { _id: 0, incidentId: 1, incidentType: 1, createdAt: 1 },
    })
    .sort({ createdAt: -1, incidentId: -1 }).limit(limit).toArray(),
  loadAppeals: (limit) => moderationAppealsCollection
    .find({ environment: "main", appealSubmitted: true, active: true, status: "pending" }, {
      projection: { _id: 0, appealId: 1, decisionType: 1, submittedAt: 1, createdAt: 1 },
    })
    .sort({ submittedAt: -1, createdAt: -1, appealId: -1 }).limit(limit).toArray(),
});

app.get("/api/founder/health", requireFounderKey, async (_req, res) => {
  try {
    await db.command({ ping: 1 });

    const [users, packs, tickets, notifications] = await Promise.all([
      usersCollection.countDocuments({}),
      packsCollection.countDocuments({}),
      supportCollection.countDocuments({}),
      founderNotificationsCollection.countDocuments({}),
    ]);

    return res.json({
      success: true,
      environment: process.env.NODE_ENV || "render",
      database: "mongodb",
      storage: {
        mongodb: true,
        r2Configured: Boolean(
          r2Endpoint &&
          process.env.R2_ACCESS_KEY_ID &&
          r2SecretAccessKey &&
          process.env.R2_BUCKET_NAME,
        ),
      },
      counts: { users, packs, tickets, notifications },
      checkedAt: new Date().toISOString(),
    });
  } catch (error) {
    return res.status(503).json({
      success: false,
      message: `MongoDB indisponible : ${error.message}`,
    });
  }
});

app.get("/api/founder/overview", requireFounderKey, async (_req, res) => {
  const accounts = await getRemoteFounderAccounts();

  const [
    pendingPacks,
    approvedPacks,
    openTickets,
    unreadNotifications,
    urgent,
    recentNotifications,
  ] = await Promise.all([
    packsCollection.countDocuments({ status: "pending" }),
    packsCollection.countDocuments({ status: "approved" }),
    supportCollection.countDocuments({
      status: { $in: ["open", "in_progress"] },
    }),
    founderNotificationsCollection.countDocuments({ read: { $ne: true } }),
    founderNotificationsCollection.countDocuments({
      read: { $ne: true },
      priority: "urgent",
    }),
    founderNotificationsCollection
      .find({})
      .sort({ createdAt: -1 })
      .limit(8)
      .toArray(),
  ]);

  const counts = {
    unreadNotifications,
    urgent,
    openTickets,
    pendingArtists: accounts.filter(
      (item) =>
        item.status === "pending" && ["artist", "both"].includes(item.role),
    ).length,
    pendingPacks,
    users: accounts.length,
    approvedPacks,
  };

  res.json({
    success: true,
    counts,
    stats: counts,
    recentNotifications: recentNotifications.map(({ _id, ...item }) => item),
  });
});

function normalizeDecisionType(value) {
  const type = String(value || "other")
    .trim()
    .toLowerCase();
  const allowed = new Set([
    "artist_rejection",
    "pack_rejection",
    "suspension",
    "ban",
    "creator_access_removed",
    "other",
  ]);
  return allowed.has(type) ? type : "other";
}

async function createModerationDecisionNotice({
  accountId,
  decisionType,
  resourceId = null,
  reason,
  initialDecision = "rejected",
  automaticDecisionId = null,
}) {
  const target = await findRootAndAccountById(String(accountId || ""));
  if (!target?.account) return null;

  const now = new Date().toISOString();
  const safeReason = String(
    reason || "La demande ne respecte pas les critères de validation Sonara.",
  ).trim();
  let record = {
    id: automaticDecisionId ? `decision_auto_${automaticDecisionId}` : `decision_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`,
    appealId: null,
    recordType: "decision_notice",
    appealSubmitted: false,
    active: false,
    accountId: String(target.account.accountId || target.account.id || ""),
    userId: String(target.rootUser.id || target.rootUser._id || ""),
    rootUserId: String(target.rootUser.id || target.rootUser._id || ""),
    email: String(target.account.mail || target.account.email || "")
      .trim()
      .toLowerCase(),
    mail: String(target.account.mail || target.account.email || "")
      .trim()
      .toLowerCase(),
    pseudo: String(
      target.account.pseudo || target.account.artistname || "",
    ).trim(),
    role: String(target.account.originalRole || target.account.role || "user"),
    decisionType: normalizeDecisionType(decisionType),
    resourceId: resourceId ? String(resourceId) : null,
    initialDecision: String(initialDecision || "rejected"),
    initialReason: safeReason,
    hiddenContentCount: Number(target.account.hiddenPackCount || 0),
    hiddenPackIds: Array.isArray(target.account.hiddenPackIds)
      ? target.account.hiddenPackIds
      : [],
    message: "",
    environment: "main",
    status: "decision_sent",
    initialNoticeRead: false,
    finalDecisionRead: true,
    createdAt: now,
    updatedAt: now,
    history: [
      {
        type: "initial_decision",
        decision: String(initialDecision || "rejected"),
        reason: safeReason,
        createdAt: now,
        source: automaticDecisionId ? "sonara_auto" : "founder",
      },
    ],
  };

  if(automaticDecisionId){
    // Deterministic Mongo _id prevents duplicate appeal records during worker retries.
    await moderationAppealsCollection.updateOne({_id:record.id},{$setOnInsert:record},{upsert:true});
    record=await moderationAppealsCollection.findOne({_id:record.id});
    if(!record)throw Error("Decision notice not persisted");
    const previous=target.account.moderationNotice;
    if(previous?.id===record.id||Date.parse(previous?.createdAt||0)>Date.parse(record.createdAt)||record.initialNoticeRead===true)return record;
  }else await moderationAppealsCollection.insertOne(record);
  target.account.moderationNotice = {
    id: record.id,
    type: "moderation_decision",
    decisionType: record.decisionType,
    resourceId: record.resourceId,
    reason: record.initialReason,
    createdAt: record.createdAt,
    read: false,
  };
  await saveAccountState(target.rootUser, target.account);
  return record;
}

function publicAppealRecord(record) {
  if (!record || typeof record !== "object") return null;
  const { _id, ...copy } = record;
  return copy;
}

async function sendAppealDecisionEmail(to, decision, message) {
  const email = String(to || "").trim();
  if (!email || !process.env.RESEND_API_KEY) return false;
  try {
    await resend.emails.send({
      from: "Sonara Pack <notifications@sonarapack.com>",
      to: email,
      subject:
        decision === "accepted"
          ? "Votre contestation Sonara a été acceptée"
          : "Décision concernant votre contestation Sonara",
      html: `<div style="font-family:Arial,sans-serif;background:#080b12;color:#fff;padding:30px;border-radius:16px"><h1 style="color:#7ddcff">Décision Sonara</h1><p>${String(message || "").replace(/[&<>\"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char])}</p></div>`,
    });
    return true;
  } catch (error) {
    console.error("Erreur e-mail contestation :", error.message);
    return false;
  }
}

app.get("/api/appeals/decisions/:accountId", async (req, res) => {
  const accountId = String(req.params.accountId || "").trim();
  if (!accountId)
    return res
      .status(400)
      .json({ success: false, message: "Compte obligatoire." });

  const items = await moderationAppealsCollection
    .find({
      accountId,
      $or: [
        { appealSubmitted: { $ne: true }, initialNoticeRead: { $ne: true } },
        {
          appealSubmitted: true,
          active: false,
          finalResponse: { $exists: true, $ne: "" },
          finalDecisionRead: { $ne: true },
        },
      ],
    })
    .sort({ updatedAt: -1, createdAt: -1 })
    .toArray();

  const decisions = items.map(publicAppealRecord);
  return res.json({ success: true, items: decisions, decisions });
});

app.post("/api/appeals", async (req, res) => {
  try {
    const accountId = String(req.body?.accountId || "").trim();
    const decisionId = String(req.body?.decisionId || "").trim();
    const message = String(req.body?.message || "").trim();

    if (!accountId || !decisionId || message.length < 10) {
      return res.status(400).json({
        success: false,
        message:
          "Décision, compte et message de contestation d’au moins 10 caractères obligatoires.",
      });
    }

    const existing = await moderationAppealsCollection.findOne({
      $or: [{ id: decisionId }, { appealId: decisionId }],
      accountId,
    });
    if (!existing)
      return res
        .status(404)
        .json({
          success: false,
          message: "Décision introuvable pour ce compte.",
        });
    if(existing.appealDeclinedAt)return res.status(409).json({success:false,message:"La contestation a été abandonnée."});
    if (existing.appealSubmitted === true)
      return res
        .status(409)
        .json({
          success: false,
          message: "Cette décision a déjà été contestée.",
        });

    const now = new Date().toISOString();
    const appealId = `appeal_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    const history = Array.isArray(existing.history) ? existing.history : [];
    history.push({
      type: "appeal_submitted",
      message,
      createdAt: now,
      source: "user",
    });

    const result = await moderationAppealsCollection.findOneAndUpdate(
      { id: existing.id, accountId, appealSubmitted: { $ne: true }, appealDeclinedAt: {$exists:false} },
      {
        $set: {
          appealId,
          recordType: "appeal",
          appealSubmitted: true,
          active: true,
          message,
          status: "pending",
          submittedAt: now,
          updatedAt: now,
          initialNoticeRead: true,
          history,
        },
      },
      { returnDocument: "after" },
    );
    const appeal = result?.value || result;
    if (!appeal)
      return res
        .status(409)
        .json({
          success: false,
          message: "Cette décision a déjà été contestée.",
        });

    await createFounderNotification({
      type: "moderation_appeal",
      title: "Nouvelle contestation",
      message: `${appeal.pseudo || appeal.email || appeal.accountId} conteste une décision ${appeal.decisionType}.`,
      entityId: appeal.appealId,
      priority: "important",
    });

    return res
      .status(201)
      .json({
        success: true,
        appeal: publicAppealRecord(appeal),
        item: publicAppealRecord(appeal),
      });
  } catch (error) {
    console.error("Erreur création contestation :", error);
    return res
      .status(500)
      .json({
        success: false,
        message: "Impossible d’envoyer la contestation.",
      });
  }
});

app.post(["/api/appeals/:id/decline-pack","/api/creator/packs/:id/decline-rejection"],async (req,res)=>{
  try {
    const accountId=String(req.body?.accountId||"");
    if(!accountId || String(req.sonaraIdentity?.accountId||"")!==accountId) return res.status(403).json({success:false,code:"ACCOUNT_FORBIDDEN"});
    const id=String(req.params.id);
    const item=req.path.endsWith("/decline-rejection")
      ? await moderationAppealsCollection.findOne({accountId,resourceId:id,decisionType:"pack_rejection"},{sort:{createdAt:-1}})
      : await moderationAppealsCollection.findOne({accountId,$or:[{id},{appealId:id}],decisionType:"pack_rejection"});
    if(!item)return res.status(404).json({success:false,message:"Décision introuvable."});
    if(item.appealSubmitted===true || item.active===true)return res.status(409).json({success:false,message:"Une contestation est déjà en cours."});
    const pack=await packsCollection.findOne({id:String(item.resourceId),status:"rejected"});
    if(!pack || !creatorPackBelongsTo(pack,accountId) || Date.parse(item.createdAt||0)<Date.parse(pack.moderatedAt||0)) return res.status(409).json({success:false,message:"Cette décision n’est plus applicable."});
    const now=new Date().toISOString();
    const claim=await moderationAppealsCollection.updateOne({_id:item._id,appealSubmitted:{$ne:true},active:{$ne:true}},{$set:{status:"declined",appealDeclinedAt:item.appealDeclinedAt||now,initialNoticeRead:true,updatedAt:now}});
    if(!claim.matchedCount)return res.status(409).json({success:false,message:"Une contestation est déjà en cours."});
    const archive=await packsCollection.updateOne({_id:pack._id,status:"rejected",moderatedAt:pack.moderatedAt},{$set:{rejectionForfeitedAt:pack.rejectionForfeitedAt||now}});
    if(!archive.matchedCount)return res.status(409).json({success:false,message:"Cette décision n’est plus applicable."});
    await founderNotificationsCollection.deleteMany({$or:[{entityId:pack.id},{packId:pack.id},{"metadata.entityId":pack.id}]});
    return res.json({success:true,archived:true});
  }catch(error){return res.status(500).json({success:false,message:"Impossible d’archiver cette décision."});}
});
app.post("/api/appeals/:id/forfeit", async (req, res) => {
  try {
    const accountId = String(req.body?.accountId || "").trim();
    if (!accountId) {
      return res
        .status(400)
        .json({ success: false, message: "Compte obligatoire." });
    }
    const requestedId = String(req.params.id || "");
    const item = await moderationAppealsCollection.findOne({
      $or: [{ id: requestedId }, { appealId: requestedId }],
      accountId,
    });

    if (!item)
      return res
        .status(404)
        .json({ success: false, message: "Décision introuvable." });
    if (String(item.decisionType || "").toLowerCase() !== "ban") {
      return res
        .status(400)
        .json({
          success: false,
          message: "Seul un bannissement peut être abandonné définitivement.",
        });
    }
    if (item.appealSubmitted === true) {
      return res
        .status(409)
        .json({
          success: false,
          message:
            "La contestation a déjà été envoyée : les données restent en quarantaine.",
        });
    }

    const deletion = await permanentlyDeleteBannedArtist(item.accountId, {
      reason: "Opportunité de contestation abandonnée par l’artiste",
    });

    return res.json({
      success: true,
      permanentlyDeleted: true,
      message:
        "Le compte artiste et tout son contenu ont été supprimés définitivement.",
      deletion,
    });
  } catch (error) {
    console.error("Erreur abandon bannissement :", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Suppression définitive impossible.",
      failures: error.failures || undefined,
    });
  }
});

app.patch("/api/appeals/:id/read", async (req, res) => {
  const accountId = String(req.body?.accountId || "").trim();
  if (!accountId || String(req.sonaraIdentity?.accountId || "") !== accountId) {
    return res.status(403).json({ success: false, code: "ACCOUNT_FORBIDDEN" });
  }
  const stage = String(req.body?.stage || "initial").toLowerCase();
  const now = new Date().toISOString();
  const set =
    stage === "final"
      ? { finalDecisionRead: true, finalDecisionReadAt: now, updatedAt: now }
      : { initialNoticeRead: true, initialNoticeReadAt: now, updatedAt: now };

  const result = await moderationAppealsCollection.updateOne(
    {
      $or: [
        { id: String(req.params.id || "") },
        { appealId: String(req.params.id || "") },
      ],
      ...(accountId ? { accountId } : {}),
    },
    { $set: set },
  );
  if (!result.matchedCount)
    return res
      .status(404)
      .json({ success: false, message: "Décision introuvable." });
  return res.json({ success: true });
});

app.get("/api/founder/appeals", requireFounderKey, async (_req, res) => {
  const appeals = await moderationAppealsCollection
    .find({
      appealSubmitted: true,
      active: true,
      status: "pending",
    })
    .sort({ submittedAt: -1, createdAt: -1 })
    .toArray();
  const items = appeals.map(publicAppealRecord);
  return res.json({ success: true, items, appeals: items });
});

app.get("/api/founder/appeals/:id", requireFounderKey, async (req, res) => {
  const item = await moderationAppealsCollection.findOne({
    $or: [
      { id: String(req.params.id || "") },
      { appealId: String(req.params.id || "") },
    ],
    appealSubmitted: true,
  });
  if (!item)
    return res
      .status(404)
      .json({ success: false, message: "Contestation introuvable." });
  return res.json({
    success: true,
    item: publicAppealRecord(item),
    appeal: publicAppealRecord(item),
  });
});

app.patch(
  "/api/founder/appeals/:id/decision",
  requireFounderKey,
  async (req, res) => {
    try {
      const requestedId = String(req.params.id || "");
      const appeal = await moderationAppealsCollection.findOne({
        $or: [{ id: requestedId }, { appealId: requestedId }],
        appealSubmitted: true,
        active: true,
      });
      if (!appeal)
        return res
          .status(404)
          .json({
            success: false,
            message: "Contestation active introuvable.",
          });

      const decision = String(req.body?.decision || "").toLowerCase();
      const action = String(
        req.body?.action || "maintain_decision",
      ).toLowerCase();
      const finalResponse = String(req.body?.message || "").trim();
      const customDecision = String(req.body?.customDecision || "").trim();
      const allowedActions = new Set([
        "restore_artist",
        "restore_pack",
        "allow_resubmission",
        "restore_creator",
        "reactivate",
        "lift_suspension",
        "maintain_decision",
        "maintain_refusal",
        "maintain_suspension",
        "maintain_ban",
        "custom",
      ]);

      if (!["accepted", "rejected"].includes(decision))
        return res
          .status(400)
          .json({ success: false, message: "Décision finale invalide." });
      if (!allowedActions.has(action))
        return res
          .status(400)
          .json({
            success: false,
            message: "Action de restauration invalide.",
          });
      if (!finalResponse)
        return res
          .status(400)
          .json({
            success: false,
            message: "Le message envoyé à l’utilisateur est obligatoire.",
          });
      if (action === "custom" && !customDecision)
        return res
          .status(400)
          .json({
            success: false,
            message: "La décision personnalisée doit être écrite.",
          });

      const target = await findRootAndAccountById(appeal.accountId);
      if (!target?.account)
        return res
          .status(404)
          .json({
            success: false,
            message: "Compte lié à la contestation introuvable.",
          });

      const expectedUserId = String(appeal.userId || appeal.rootUserId || "");
      const expectedEmail = String(
        appeal.email || appeal.mail || "",
      ).toLowerCase();
      const expectedPseudo = String(appeal.pseudo || "").toLowerCase();
      const actualUserId = String(
        target.rootUser.id || target.rootUser._id || "",
      );
      const actualEmail = String(
        target.account.mail || target.account.email || "",
      ).toLowerCase();
      const actualPseudo = String(
        target.account.pseudo || target.account.artistname || "",
      ).toLowerCase();
      if (
        (expectedUserId && expectedUserId !== actualUserId) ||
        (expectedEmail && expectedEmail !== actualEmail) ||
        (expectedPseudo && expectedPseudo !== actualPseudo)
      ) {
        return res
          .status(409)
          .json({
            success: false,
            message:
              "La cible a changé. Recharge la contestation avant de décider.",
          });
      }

      if (
        decision === "rejected" &&
        String(appeal.decisionType || "").toLowerCase() === "ban"
      ) {
        const deletion = await permanentlyDeleteBannedArtist(appeal.accountId, {
          reason: finalResponse,
          appealId: appeal.appealId || appeal.id,
        });
        const emailSent = await sendAppealDecisionEmail(
          appeal.email || appeal.mail,
          "rejected",
          finalResponse,
        );

        return res.json({
          success: true,
          permanentlyDeleted: true,
          message:
            "Contestation rejetée : compte artiste, contenus R2 et données de modération supprimés définitivement.",
          deletion,
          emailSent,
        });
      }

      const now = new Date().toISOString();
      const applied = [];

      if (decision === "accepted") {
        if (["restore_artist", "restore_creator"].includes(action)) {
          const originalRole = String(
            target.account.originalRole ||
              target.account.role ||
              appeal.role ||
              "both",
          ).toLowerCase();
          target.account.role = originalRole === "artist" ? "artist" : "both";
          target.account.status = "approved";
          target.account.artistStatus = "approved";
          target.account.suspendedUntil = null;
          target.account.bannedAt = null;
          target.account.artistModeratedAt = now;
          applied.push("creator_access_restored");
        } else if (["reactivate", "lift_suspension"].includes(action)) {
          applyAccountControl(target.account, "reactivate", {
            reason: finalResponse,
          });
          applied.push("account_reactivated");
        } else if (action === "allow_resubmission") {
          if (appeal.resourceId) {
            const packResult = await packsCollection.findOneAndUpdate(
              { id: String(appeal.resourceId || "") },
              { $set: { canResubmit: true, resubmissionAuthorizedAt: now } },
              { returnDocument: "after" },
            );
            const pack = packResult?.value || packResult;
            if (pack) applied.push("pack_resubmission_allowed");
          } else {
            target.account.canResubmitArtist = true;
            applied.push("artist_resubmission_allowed");
          }
        }

        if (action === "restore_pack") {
          const result = await packsCollection.findOneAndUpdate(
            { id: String(appeal.resourceId || "") },
            {
              $set: {
                status: "approved",
                wasPublished: true,
                publishedAt: now,
                moderatedAt: now,
                restoredAt: now,
                rejectionReason: null,
              },
            },
            { returnDocument: "after" },
          );
          const pack = result?.value || result;
          if (!pack)
            return res
              .status(404)
              .json({
                success: false,
                message: "Pack lié à la contestation introuvable.",
              });
          applied.push("pack_restored");
        }
      }

      if (
        decision === "accepted" &&
        String(appeal.decisionType || "").toLowerCase() === "ban"
      ) {
        if (!["reactivate", "lift_suspension"].includes(action)) {
          applyAccountControl(target.account, "reactivate", {
            reason: finalResponse,
          });
          applied.push("account_reactivated");
        }

        const restoredContent = await restoreArtistContentAfterBan(
          target.account.accountId || target.account.id,
        );
        markAccountContentRestored(target.account, restoredContent);
        applied.push(`artist_content_restored:${restoredContent.count}`);
      }

      appendModerationHistory(target.account, {
        id: `appeal_history_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`,
        action: `appeal_${action}`,
        reason: finalResponse,
        decision,
        appealId: appeal.appealId || appeal.id,
        staffId: String(req.body?.staffId || "founder"),
        staffEmail: String(req.body?.staffEmail || ""),
        staffRole: String(req.body?.staffRole || "founder"),
        rightsApplied: applied,
        createdAt: now,
        source: "appeal",
      });

      target.account.moderationNotice = {
        id: appeal.appealId || appeal.id,
        type: "appeal_decision",
        decision,
        action,
        customDecision: customDecision || null,
        message: finalResponse,
        createdAt: now,
        read: false,
      };
      target.account.updatedAt = now;
      await saveAccountState(target.rootUser, target.account);

      const history = Array.isArray(appeal.history) ? appeal.history : [];
      history.push({
        type: "final_decision",
        decision,
        action,
        customDecision: customDecision || null,
        message: finalResponse,
        staffId: String(req.body?.staffId || "founder"),
        staffEmail: String(req.body?.staffEmail || ""),
        staffRole: String(req.body?.staffRole || "founder"),
        rightsApplied: applied,
        createdAt: now,
      });

      const update = {
        status: decision,
        active: false,
        decidedAt: now,
        updatedAt: now,
        finalDecision: decision,
        finalResponse,
        appliedAction: action,
        customDecision: customDecision || null,
        rightsApplied: applied,
        staffId: String(req.body?.staffId || "founder"),
        staffEmail: String(req.body?.staffEmail || ""),
        staffRole: String(req.body?.staffRole || "founder"),
        finalDecisionRead: false,
        history,
      };

      const result = await moderationAppealsCollection.findOneAndUpdate(
        { id: appeal.id, active: true },
        { $set: update },
        { returnDocument: "after" },
      );
      const updated = result?.value || result;
      await founderNotificationsCollection.deleteMany({
        type: "moderation_appeal",
        entityId: { $in: [appeal.id, appeal.appealId].filter(Boolean) },
      });
      const emailSent = await sendAppealDecisionEmail(
        appeal.email || appeal.mail,
        decision,
        finalResponse,
      );

      return res.json({
        success: true,
        message:
          "Décision appliquée et contestation retirée de la liste active.",
        item: publicAppealRecord(updated),
        appeal: publicAppealRecord(updated),
        emailSent,
      });
    } catch (error) {
      console.error("Erreur décision contestation :", error);
      return res
        .status(500)
        .json({
          success: false,
          message: error.message || "Impossible d’appliquer la décision.",
        });
    }
  },
);

app.delete("/api/founder/appeals/bulk", requireFounderKey, async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : [];
  if (!ids.length)
    return res
      .status(400)
      .json({ success: false, message: "Aucune contestation sélectionnée." });
  const result = await moderationAppealsCollection.deleteMany({
    $or: [{ id: { $in: ids } }, { appealId: { $in: ids } }],
  });
  await founderNotificationsCollection.deleteMany({
    type: "moderation_appeal",
    entityId: { $in: ids },
  });
  return res.json({ success: true, deletedCount: result.deletedCount });
});

app.delete("/api/founder/appeals/:id", requireFounderKey, async (req, res) => {
  const requestedId = String(req.params.id || "");
  const result = await moderationAppealsCollection.deleteOne({
    $or: [{ id: requestedId }, { appealId: requestedId }],
  });
  if (!result.deletedCount)
    return res
      .status(404)
      .json({ success: false, message: "Contestation introuvable." });
  await founderNotificationsCollection.deleteMany({
    type: "moderation_appeal",
    entityId: requestedId,
  });
  return res.json({ success: true, deleted: true, id: requestedId });
});

app.get(
  "/api/founder/moderation/artists",
  requireFounderKey,
  async (_req, res) => {
    const accounts = await getRemoteFounderAccounts();
    const items = accounts.filter(
      (account) =>
        account.status === "pending" &&
        ["artist", "both"].includes(account.role),
    );

    res.json({ success: true, items, artists: items });
  },
);

app.get(
  "/api/founder/moderation/packs",
  requireFounderKey,
  async (_req, res) => {
    res.setHeader("Cache-Control","private, no-store, max-age=0");
    const items = await packsCollection
      .find({ status: "pending", rejectionForfeitedAt: {$exists:false} })
      .sort({ createdAt: -1 })
      .toArray();

    const packs = items.map(({ _id, ...pack }) => {
      const report=mainRightsAnalysis.get(pack);
      const automatic=pack.automaticModeration?.state==="review"?pack.automaticModeration:null;
      return {...pack,license:normalizePackLicense(pack.license),licenseSummary:licenseModerationSummary(pack),
        rightsCheckup: automatic?{...report,checks:[...(report.checks||[]),{id:"automatic_escalation",label:"Dossier transmis à Founder",status:"review_required",detail:automatic.reason}]}:report,
        automaticModeration:automatic};
    });
    res.json({ success: true, items: packs, packs });
  },
);


app.get("/api/founder/moderation/packs/:id/evidence/:evidenceId", requireFounderKey, async(req,res)=>{
  res.setHeader("Cache-Control","private, no-store, max-age=0");
  res.setHeader("X-Content-Type-Options","nosniff");
  try{
    const pack=await packsCollection.findOne({id:String(req.params.id),status:"pending",moderationHidden:{$ne:true}},{projection:{creationEvidence:1}});
    const evidence=(Array.isArray(pack?.creationEvidence)?pack.creationEvidence:[]).find(e=>String(e.id)===String(req.params.evidenceId));
    const key=evidence?.storageKey;
    if(!evidence||!require("./backend/features/moderation/rights-production-service").cleanKey(key))return res.status(404).json({success:false,message:"Justificatif introuvable."});
    const size=Number(evidence.size)||0;
    if(size<1||size>100*1024*1024)return res.status(413).json({success:false,message:"Taille du justificatif invalide."});
    const object=await r2.send(new GetObjectCommand({Bucket:process.env.R2_BUCKET_NAME,Key:key}),{abortSignal:AbortSignal.timeout(30000)});
    if(!object.Body||Number(object.ContentLength)!==size){object.Body?.destroy?.();return res.status(404).json({success:false,message:"Justificatif indisponible."});}
    res.setHeader("Content-Type","application/octet-stream");res.setHeader("Content-Length",String(size));res.setHeader("Content-Disposition",'attachment; filename="justificatif"');
    await pipeline(object.Body,res);
  }catch(error){if(!res.headersSent)res.status(502).json({success:false,message:"Lecture du justificatif impossible."});else res.destroy(error);}
});

app.get(
  "/api/founder/moderation/packs/:id/audio/:trackId",
  requireFounderKey,
  async (req, res) => {
    try {
      const pack = await packsCollection.findOne({
        id: String(req.params.id),
        status: { $in: ["pending", "approved"] },
        moderationHidden: { $ne: true },
      });
      if (!pack) {
        return res
          .status(404)
          .json({ success: false, message: "Pack introuvable." });
      }

      const track = (Array.isArray(pack.tracks) ? pack.tracks : []).find(
        (item) =>
          String(item?.id || item?.trackId || "") ===
          String(req.params.trackId),
      );
      const audioKey = normalizePackR2Key(track?.audioName);
      if (!audioKey) {
        return res
          .status(404)
          .json({ success: false, message: "Audio introuvable." });
      }

      const object = await r2.send(
        new GetObjectCommand({
          Bucket: process.env.R2_BUCKET_NAME,
          Key: audioKey,
          ...(req.headers.range ? { Range: req.headers.range } : {}),
        }),
      );

      res.status(req.headers.range ? 206 : 200);
      res.setHeader("Content-Type", object.ContentType || "audio/mpeg");
      res.setHeader("Accept-Ranges", "bytes");
      res.setHeader("Cache-Control", "private, no-store");
      if (object.ContentLength != null)
        res.setHeader("Content-Length", String(object.ContentLength));
      if (object.ContentRange)
        res.setHeader("Content-Range", object.ContentRange);

      if (!object.Body || typeof object.Body.pipe !== "function") {
        return res
          .status(500)
          .json({ success: false, message: "Flux audio indisponible." });
      }

      object.Body.on("error", (error) => {
        console.error("Erreur lecture audio Founder :", error);
        if (!res.headersSent) {
          res
            .status(502)
            .json({
              success: false,
              message: "Audio de modération indisponible.",
            });
        } else {
          res.destroy(error);
        }
      });
      return object.Body.pipe(res);
    } catch (error) {
      console.error("Erreur audio modération Founder :", error);
      if (!res.headersSent) {
        return res
          .status(500)
          .json({
            success: false,
            message: "Impossible de charger cet audio.",
          });
      }
    }
  },
);

app.get(
  "/api/founder/moderation/packs/:id/cover",
  requireFounderKey,
  async (req, res) => {
    try {
      const pack = await packsCollection.findOne({
        id: String(req.params.id),
        status: { $in: ["pending", "approved"] },
        moderationHidden: { $ne: true },
      });
      if (!pack) {
        return res
          .status(404)
          .json({ success: false, message: "Pack introuvable." });
      }

      const coverKey = normalizePackR2Key(pack.coverPack);
      if (!coverKey) {
        return res
          .status(404)
          .json({ success: false, message: "Cover introuvable." });
      }

      const object = await r2.send(
        new GetObjectCommand({
          Bucket: process.env.R2_BUCKET_NAME,
          Key: coverKey,
        }),
      );
      if (!object.Body || typeof object.Body.pipe !== "function") {
        return res
          .status(500)
          .json({ success: false, message: "Flux cover indisponible." });
      }

      res.setHeader("Cache-Control", "private, no-store");
      res.attachment(coverDownloadName(pack, coverKey));
      if (object.ContentType) res.setHeader("Content-Type", object.ContentType);
      if (object.ContentLength != null)
        res.setHeader("Content-Length", String(object.ContentLength));

      object.Body.on("error", (error) => {
        console.error("Erreur téléchargement cover Founder MAIN :", error);
        if (!res.headersSent) {
          res
            .status(502)
            .json({
              success: false,
              message: "Cover de modération indisponible.",
            });
        } else {
          res.destroy(error);
        }
      });
      return object.Body.pipe(res);
    } catch (error) {
      console.error("Erreur cover Founder MAIN :", error);
      if (!res.headersSent) {
        return res
          .status(500)
          .json({
            success: false,
            message: "Impossible de télécharger cette cover.",
          });
      }
    }
  },
);

app.get(
  "/api/founder/moderation/packs/:id/preview/:trackId",
  requireFounderKey,
  async (req, res) => {
    const workspace = createPreviewWorkspace();
    try {
      const pack = await packsCollection.findOne({
        id: String(req.params.id),
        status: { $in: ["pending", "approved"] },
        moderationHidden: { $ne: true },
      });
      if (!pack) {
        workspace.cleanup();
        return res
          .status(404)
          .json({ success: false, message: "Pack introuvable." });
      }

      const track = (Array.isArray(pack.tracks) ? pack.tracks : []).find(
        (item) =>
          String(item?.id || item?.trackId || "") ===
          String(req.params.trackId),
      );
      const audioKey = normalizePackR2Key(track?.audioName);
      if (!track || !audioKey) {
        workspace.cleanup();
        return res
          .status(404)
          .json({ success: false, message: "Audio introuvable." });
      }

      await downloadPackR2File(audioKey, workspace.inputPath);
      const preview = normalizeStoredPreview(track);
      await renderAudioPreview({
        inputPath: workspace.inputPath,
        outputPath: workspace.outputPath,
        start: preview.previewStart,
        duration: preview.previewDuration,
        levelPercent: req.query?.level,
      });

      res.setHeader("Cache-Control", "private, no-store");
      return res.download(
        workspace.outputPath,
        previewDownloadName(pack, track),
        (error) => {
          workspace.cleanup();
          if (error && !res.headersSent) {
            res
              .status(500)
              .json({
                success: false,
                message: "Impossible de télécharger cet extrait.",
              });
          }
        },
      );
    } catch (error) {
      workspace.cleanup();
      console.error("Erreur export extrait Founder MAIN :", error);
      if (!res.headersSent) {
        return res
          .status(500)
          .json({
            success: false,
            message: "Impossible de créer cet extrait audio.",
          });
      }
    }
  },
);

app.post(
  "/api/founder/moderation/packs/:id/promo-video/:trackId",
  requireFounderKey,
  express.raw({ type: "image/png", limit: "15mb" }),
  async (req, res) => {
    const workspace = createPreviewWorkspace();
    try {
      const frame = req.body;
      const pngSignature =
        Buffer.isBuffer(frame) && frame.length >= 8
          ? frame.subarray(0, 8).toString("hex")
          : "";
      if (pngSignature !== "89504e470d0a1a0a") {
        workspace.cleanup();
        return res
          .status(400)
          .json({ success: false, message: "Visuel promo PNG invalide." });
      }

      const pack = await packsCollection.findOne({
        id: String(req.params.id),
        status: { $in: ["pending", "approved"] },
        moderationHidden: { $ne: true },
      });
      if (!pack) {
        workspace.cleanup();
        return res
          .status(404)
          .json({ success: false, message: "Pack introuvable." });
      }

      const track = (Array.isArray(pack.tracks) ? pack.tracks : []).find(
        (item) =>
          String(item?.id || item?.trackId || "") ===
          String(req.params.trackId),
      );
      const audioKey = normalizePackR2Key(track?.audioName);
      if (!track || !audioKey) {
        workspace.cleanup();
        return res
          .status(404)
          .json({ success: false, message: "Audio introuvable." });
      }

      fs.writeFileSync(workspace.framePath, frame);
      await downloadPackR2File(audioKey, workspace.inputPath);
      const preview = normalizeStoredPreview(track);
      await renderAudioPreview({
        inputPath: workspace.inputPath,
        outputPath: workspace.outputPath,
        start: preview.previewStart,
        duration: preview.previewDuration,
        levelPercent: req.query?.level,
      });
      await renderPromoVideo({
        framePath: workspace.framePath,
        audioPath: workspace.outputPath,
        outputPath: workspace.videoPath,
        duration: preview.previewDuration,
      });

      res.setHeader("Cache-Control", "private, no-store");
      return res.download(
        workspace.videoPath,
        promoVideoDownloadName(pack, track),
        (error) => {
          workspace.cleanup();
          if (error && !res.headersSent) {
            res
              .status(500)
              .json({
                success: false,
                message: "Impossible de télécharger la promo vidéo.",
              });
          }
        },
      );
    } catch (error) {
      workspace.cleanup();
      console.error("Erreur export promo vidéo Founder :", error);
      if (!res.headersSent) {
        return res
          .status(500)
          .json({
            success: false,
            message: "Impossible de créer la promo vidéo.",
          });
      }
    }
  },
);

app.patch(
  "/api/founder/moderation/:type/:id/status",
  requireFounderKey,
  async (req, res) => {
    const type = String(req.params.type || "").toLowerCase();
    const requestedId = String(req.params.id || "");
    const status = String(req.body?.status || "");

    if (!["approved", "rejected", "pending"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Statut de modération invalide.",
      });
    }

    if (["artist", "artists", "user", "users"].includes(type)) {
      const result = await findRootAndAccountById(requestedId);

      if (!result?.account) {
        return res.status(404).json({
          success: false,
          message: "Artiste introuvable.",
        });
      }

      const moderatedAt = new Date().toISOString();

      if (status === "rejected" && !result.account.originalRole) {
        result.account.originalRole = String(
          result.account.role || "user",
        ).toLowerCase();
      }

      if (
        status === "rejected" &&
        String(result.account.role || "").toLowerCase() === "both"
      ) {
        result.account.artistStatus = "rejected";
        result.account.artistModeratedAt = moderatedAt;
        result.account.role = "user";
        result.account.status = "approved";
      } else {
        result.account.status = status;
      }

      result.account.moderatedAt = moderatedAt;
      await saveAccountState(result.rootUser, result.account);

      if (status === "rejected") {
        await createModerationDecisionNotice({
          accountId: result.account.accountId || result.account.id,
          decisionType: "artist_rejection",
          reason: req.body?.reason,
          initialDecision: "rejected",
        });
      }

      const account = sanitizeFounderAccount(
        result.account,
        result.rootUser.id || String(result.rootUser._id),
      );

      return res.json({ success: true, item: account, account });
    }

    if (["pack", "packs"].includes(type)) {
      if (status === "rejected") {
        const moderatedAt = new Date().toISOString();
        const result = await packsCollection.findOneAndUpdate(
          { id: requestedId },
          {
            $set: {
              status: "rejected",
              rejectionReason: String(
                req.body?.reason ||
                  "La demande ne respecte pas les critères de validation Sonara.",
              ).trim(),
              moderatedAt,
              updatedAt: moderatedAt,
            },
          },
          { returnDocument: "after" },
        );
        const rejectedPack = result?.value || result;
        if (!rejectedPack)
          return res
            .status(404)
            .json({ success: false, message: "Pack introuvable." });

        await createModerationDecisionNotice({
          accountId: rejectedPack.artistId,
          decisionType: "pack_rejection",
          resourceId: rejectedPack.id,
          reason: rejectedPack.rejectionReason,
          initialDecision: "rejected",
        });

        const { _id, ...publicPack } = rejectedPack;
        return res.json({
          success: true,
          deleted: false,
          item: publicPack,
          pack: publicPack,
        });
      }

      const pendingPack = await packsCollection.findOne({id:requestedId});
      if (!pendingPack) return res.status(404).json({success:false,message:"Pack introuvable."});
      const selection = status === "approved"
        ? applyModeratorPreviews(pendingPack, req.body?.previews)
        : {ok:true,updated:0};
      if (!selection.ok) return res.status(400).json({success:false,message:selection.message});
      const result = await packsCollection.findOneAndUpdate(
        { id: requestedId },
        {
          $set: {
            status,
            moderatedAt: new Date().toISOString(),
            ...(selection.updated ? {tracks:pendingPack.tracks} : {}),
          },
        },
        { returnDocument: "after" },
      );

      const pack = result?.value || result;

      if (!pack) {
        return res.status(404).json({
          success: false,
          message: "Pack introuvable.",
        });
      }

      const { _id, ...publicPack } = pack;
      return res.json({ success: true, item: publicPack, pack: publicPack });
    }

    return res.status(400).json({
      success: false,
      message: "Type de modération invalide.",
    });
  },
);

function normalizeModerationOwnerIds(values) {
  return [
    ...new Set(
      (Array.isArray(values) ? values : [values])
        .map((value) => String(value || "").trim())
        .filter(Boolean),
    ),
  ];
}

function moderationOwnerFilter(ownerIds) {
  const values = normalizeModerationOwnerIds(ownerIds);
  return {
    $or: [
      { accountId: { $in: values } },
      { artistAccountId: { $in: values } },
      { artistId: { $in: values } },
    ],
  };
}

async function hideArtistContentForBan(
  ownerIds,
  primaryAccountId,
  reason = "",
) {
  const values = normalizeModerationOwnerIds(ownerIds);
  const ownerId = String(primaryAccountId || values[0] || "").trim();
  if (!ownerId || values.length === 0) return { count: 0, packIds: [] };

  const now = new Date().toISOString();
  const packs = await packsCollection
    .find(moderationOwnerFilter(values))
    .toArray();
  const packIds = [];

  for (const pack of packs) {
    if (
      isPackHiddenByModeration(pack) &&
      String(pack.moderationHiddenByAccountId || "") === ownerId
    ) {
      packIds.push(String(pack.id || ""));
      continue;
    }

    await packsCollection.updateOne(
      { _id: pack._id },
      {
        $set: {
          status: "moderation_hidden",
          moderationHidden: true,
          moderationHiddenAt: now,
          moderationHiddenByAccountId: ownerId,
          moderationHiddenReason: String(reason || "Bannissement artiste"),
          moderationPreviousStatus: String(pack.status || "draft"),
          updatedAt: now,
        },
      },
    );
    packIds.push(String(pack.id || ""));
  }

  return {
    count: packIds.length,
    packIds: packIds.filter(Boolean),
    hiddenAt: now,
  };
}

async function restoreArtistContentAfterBan(accountId) {
  const ownerId = String(accountId || "").trim();
  if (!ownerId) return { count: 0, packIds: [] };

  const now = new Date().toISOString();
  const packs = await packsCollection
    .find({
      moderationHidden: true,
      moderationHiddenByAccountId: ownerId,
    })
    .toArray();
  const packIds = [];

  for (const pack of packs) {
    await packsCollection.updateOne(
      { _id: pack._id },
      {
        $set: {
          status: String(pack.moderationPreviousStatus || "draft"),
          moderationRestoredAt: now,
          updatedAt: now,
        },
        $unset: {
          moderationHidden: "",
          moderationHiddenAt: "",
          moderationHiddenByAccountId: "",
          moderationHiddenReason: "",
          moderationPreviousStatus: "",
        },
      },
    );
    packIds.push(String(pack.id || ""));
  }

  return {
    count: packIds.length,
    packIds: packIds.filter(Boolean),
    restoredAt: now,
  };
}

function collectArtistAccountR2Keys(account) {
  return [
    ...new Set(
      [
        account?.imageProfile,
        account?.imageArtist,
        account?.artistImage,
        account?.profileImage,
        account?.avatar,
      ]
        .map(normalizePackR2Key)
        .filter(Boolean),
    ),
  ];
}

async function deleteR2KeysStrict(keys) {
  const uniqueKeys = [
    ...new Set(
      (Array.isArray(keys) ? keys : [keys])
        .map(normalizePackR2Key)
        .filter(Boolean),
    ),
  ];
  const deletedKeys = [];
  const failures = [];

  for (const key of uniqueKeys) {
    try {
      await r2.send(
        new DeleteObjectCommand({
          Bucket: process.env.R2_BUCKET_NAME,
          Key: key,
        }),
      );
      deletedKeys.push(key);
    } catch (error) {
      failures.push({ key, message: error.message });
    }
  }

  if (failures.length) {
    const error = new Error(
      `Suppression R2 incomplète (${failures.length} fichier(s)). Relance la suppression.`,
    );
    error.failures = failures;
    throw error;
  }

  return deletedKeys;
}

async function removeDeletedContentReferences(packIds, trackIds) {
  const packIdSet = new Set((packIds || []).map(String));
  const trackIdSet = new Set((trackIds || []).map(String));
  if (!packIdSet.size && !trackIdSet.size) return 0;

  const roots = await usersCollection.find({}).toArray();
  let changedRoots = 0;

  for (const root of roots) {
    let changed = false;
    for (const account of Array.isArray(root.accounts) ? root.accounts : []) {
      if (Array.isArray(account.downloadedPacks)) {
        const next = account.downloadedPacks.filter(
          (id) => !packIdSet.has(String(id)),
        );
        if (next.length !== account.downloadedPacks.length) {
          account.downloadedPacks = next;
          changed = true;
        }
      }
      if (Array.isArray(account.downloadedTracks)) {
        const next = account.downloadedTracks.filter(
          (id) => !trackIdSet.has(String(id)),
        );
        if (next.length !== account.downloadedTracks.length) {
          account.downloadedTracks = next;
          changed = true;
        }
      }
    }

    if (changed) {
      await usersCollection.updateOne(
        { _id: root._id },
        {
          $set: {
            accounts: root.accounts,
            updatedAt: new Date().toISOString(),
          },
        },
      );
      changedRoots += 1;
    }
  }

  return changedRoots;
}

async function permanentlyDeleteBannedArtist(accountId, options = {}) {
  const requestedAccountId = String(accountId || "").trim();
  if (!requestedAccountId)
    throw new Error(
      "Compte artiste obligatoire pour la suppression définitive.",
    );

  const target = await findRootAndAccountById(requestedAccountId);
  if (!target?.account || !target?.rootUser) {
    return {
      alreadyDeleted: true,
      accountId: requestedAccountId,
      deletedPackCount: 0,
      deletedR2KeyCount: 0,
    };
  }

  const account = target.account;
  const status = String(account.status || "").toLowerCase();
  const artistStatus = String(account.artistStatus || "").toLowerCase();
  if (status !== "banned" && artistStatus !== "banned") {
    throw new Error(
      "La suppression définitive est réservée à un compte artiste banni.",
    );
  }

  const ownerIds = normalizeModerationOwnerIds([
    requestedAccountId,
    account.accountId,
    account.id,
  ]);
  const packs = await packsCollection
    .find(moderationOwnerFilter(ownerIds))
    .toArray();
  const packIds = packs.map((pack) => String(pack.id || "")).filter(Boolean);
  const trackIds = packs.flatMap((pack) =>
    (Array.isArray(pack.tracks) ? pack.tracks : [])
      .map((track) => String(track?.id || ""))
      .filter(Boolean),
  );
  const r2Keys = [
    ...packs.flatMap(collectPackR2Keys),
    ...collectArtistAccountR2Keys(account),
  ];

  const deletedR2Keys = await deleteR2KeysStrict(r2Keys);
  if (packIds.length) {
    await packsCollection.deleteMany({ id: { $in: packIds } });
  }
  await removeDeletedContentReferences(packIds, trackIds);

  const appealRecords = await moderationAppealsCollection
    .find({ accountId: requestedAccountId })
    .toArray();
  const appealIds = appealRecords
    .flatMap((item) => [item.id, item.appealId])
    .filter(Boolean)
    .map(String);
  await moderationAppealsCollection.deleteMany({
    accountId: requestedAccountId,
  });

  const rootUserId = String(target.rootUser.id || target.rootUser._id || "");
  const email = String(account.mail || account.email || "")
    .trim()
    .toLowerCase();
  const remainingAccounts = (
    Array.isArray(target.rootUser.accounts) ? target.rootUser.accounts : []
  ).filter(
    (currentAccount) =>
      !ownerIds.includes(
        String(currentAccount.accountId || currentAccount.id || ""),
      ),
  );
  const deleteWholeRootUser = remainingAccounts.length === 0;

  // Ne touche jamais aux autres accounts du même ID général.
  const personalFilters = [{ accountId: requestedAccountId }];
  if (email) personalFilters.push({ email }, { mail: email });
  if (deleteWholeRootUser && rootUserId) {
    personalFilters.push({ rootUserId }, { userId: rootUserId });
  }

  const supportRecords = await supportCollection
    .find({ $or: personalFilters })
    .toArray();
  const feedbackRecords = await feedbackCollection
    .find({ $or: personalFilters })
    .toArray();
  const relatedRecordIds = [...supportRecords, ...feedbackRecords]
    .flatMap((item) => [item.id, item.ticketId, item.reference])
    .filter(Boolean)
    .map(String);

  await supportCollection.deleteMany({ $or: personalFilters });
  await feedbackCollection.deleteMany({ $or: personalFilters });

  const entityIds = [
    ...new Set(
      [
        requestedAccountId,
        ...(deleteWholeRootUser && rootUserId ? [rootUserId] : []),
        ...packIds,
        ...trackIds,
        ...appealIds,
        ...relatedRecordIds,
      ].filter(Boolean),
    ),
  ];

  const notificationFilters = [
    { entityId: { $in: entityIds } },
    { packId: { $in: packIds } },
    { "metadata.entityId": { $in: entityIds } },
    { "metadata.accountId": requestedAccountId },
    ...(deleteWholeRootUser && rootUserId
      ? [{ "metadata.userId": rootUserId }]
      : []),
  ];
  await founderNotificationsCollection.deleteMany({ $or: notificationFilters });

  if (remainingAccounts.length) {
    await usersCollection.updateOne(
      { _id: target.rootUser._id },
      {
        $set: {
          accounts: remainingAccounts,
          updatedAt: new Date().toISOString(),
        },
      },
    );
  } else {
    await usersCollection.deleteOne({ _id: target.rootUser._id });
  }

  return {
    alreadyDeleted: false,
    accountId: requestedAccountId,
    rootUserDeleted: deleteWholeRootUser,
    deletedPackCount: packIds.length,
    deletedPackIds: packIds,
    deletedTrackCount: trackIds.length,
    deletedR2KeyCount: deletedR2Keys.length,
    deletedAppealCount: appealRecords.length,
    reason: String(
      options.reason || "Bannissement confirmé sans recours",
    ).trim(),
  };
}

function markAccountContentHidden(account, result, reason = "") {
  account.contentHiddenByModeration = true;
  account.contentHiddenAt = result.hiddenAt || new Date().toISOString();
  account.contentHiddenReason = String(reason || "Bannissement artiste");
  account.hiddenPackCount = Number(result.count || 0);
  account.hiddenPackIds = Array.isArray(result.packIds) ? result.packIds : [];
  account.contentRestoredAt = null;
}

function markAccountContentRestored(account, result) {
  account.contentHiddenByModeration = false;
  account.contentRestoredAt = result.restoredAt || new Date().toISOString();
  account.restoredPackCount = Number(result.count || 0);
  account.hiddenPackCount = 0;
  account.hiddenPackIds = [];
}

function getControlAccountRole(account) {
  const role = String(
    account.originalRole || account.role || "user",
  ).toLowerCase();

  if (
    role === "user" &&
    ["rejected", "banned", "suspended", "approved"].includes(
      String(account.artistStatus || "").toLowerCase(),
    )
  ) {
    return "both";
  }

  return role;
}

function appendModerationHistory(account, entry) {
  if (!Array.isArray(account.moderationHistory)) {
    account.moderationHistory = [];
  }

  account.moderationHistory.unshift(entry);
  account.moderationHistory = account.moderationHistory.slice(0, 50);
}

function applyAccountControl(account, action, options = {}) {
  const now = new Date().toISOString();
  const reason = String(options.reason || "").trim();
  const durationDays = Math.max(
    1,
    Math.min(365, Number(options.durationDays) || 7),
  );
  const controlledRole = getControlAccountRole(account);
  const previous = {
    role: account.role,
    status: account.status,
    artistStatus: account.artistStatus || null,
  };

  if (!account.originalRole) {
    account.originalRole = controlledRole;
  }

  if (action === "ban") {
    if (controlledRole === "both") {
      account.role = "user";
      account.status = "approved";
      account.artistStatus = "banned";
    } else if (controlledRole === "artist") {
      account.role = "artist";
      account.status = "banned";
      account.artistStatus = "banned";
    } else {
      account.role = "user";
      account.status = "banned";
    }

    account.bannedAt = now;
    account.suspendedUntil = null;
  } else if (action === "suspend") {
    const suspendedUntil = new Date(
      Date.now() + durationDays * 24 * 60 * 60 * 1000,
    ).toISOString();

    if (controlledRole === "both") {
      account.role = "user";
      account.status = "approved";
      account.artistStatus = "suspended";
    } else if (controlledRole === "artist") {
      account.role = "artist";
      account.status = "suspended";
      account.artistStatus = "suspended";
    } else {
      account.role = "user";
      account.status = "suspended";
    }

    account.suspendedAt = now;
    account.suspendedUntil = suspendedUntil;
  } else if (action === "remove_creator") {
    if (controlledRole === "both") {
      account.role = "user";
      account.status = "approved";
      account.artistStatus = "rejected";
    } else if (controlledRole === "artist") {
      account.role = "artist";
      account.status = "rejected";
      account.artistStatus = "rejected";
    } else {
      throw new Error("Ce compte ne possède pas d’accès Creator à retirer.");
    }
    account.artistModeratedAt = now;
    account.suspendedUntil = null;
  } else if (action === "reactivate") {
    account.status = "approved";
    account.suspendedUntil = null;
    account.bannedAt = null;

    if (controlledRole === "artist") {
      account.role = "artist";
      account.artistStatus = "approved";
    } else if (controlledRole === "both") {
      account.role = "both";
      account.artistStatus = "approved";
    } else {
      account.role = "user";
    }
  } else if (action === "restore_creator") {
    account.role = controlledRole === "artist" ? "artist" : "both";
    account.status = "approved";
    account.artistStatus = "approved";
    account.suspendedUntil = null;
    account.bannedAt = null;
    account.artistModeratedAt = now;
    account.moderationNotice = {
      id: `notice_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`,
      type: "creator_access_restored",
      message:
        "Nous avons corrigé une erreur de modération. Désolé pour ce contretemps.",
      createdAt: now,
      read: false,
    };
  } else {
    throw new Error("Action de contrôle invalide.");
  }

  account.updatedAt = now;

  appendModerationHistory(account, {
    id: `moderation_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`,
    action,
    reason,
    durationDays: action === "suspend" ? durationDays : null,
    previous,
    next: {
      role: account.role,
      status: account.status,
      artistStatus: account.artistStatus || null,
    },
    createdAt: now,
    source: "founder",
  });

  return account;
}

app.get("/api/founder/account-changes", requireFounderKey, async (req, res) => {
  const requestedLimit = Number(req.query?.limit || 100);

  const limit = Math.min(
    Math.max(Number.isFinite(requestedLimit) ? requestedLimit : 100, 1),
    500,
  );

  const documents = await usersCollection
    .find({
      "accounts.founderSync.pending": true,
    })
    .toArray();

  const items = [];

  for (const rootUser of documents) {
    for (const account of Array.isArray(rootUser.accounts)
      ? rootUser.accounts
      : []) {
      const sync = account.founderSync;

      if (sync?.pending !== true) {
        continue;
      }

      const snapshot =
        sync.account || createFounderAccountSyncSnapshot(account, rootUser);

      items.push({
        eventId: sync.eventId,
        revision: sync.revision,
        environment: sync.environment,
        source: sync.source,
        accountId: String(
          snapshot.accountId || account.accountId || account.id || "",
        ),
        userId: String(snapshot.userId || rootUser.id || rootUser.userId || ""),
        changeTypes: sync.changeTypes || [],
        changedFields: sync.changedFields || [],
        previousValues: sync.previousValues || {},
        queuedAt: sync.queuedAt,
        updatedAt: sync.updatedAt,
        containsPassword: false,
        account: snapshot,
      });
    }
  }

  items.sort(
    (left, right) =>
      new Date(left.queuedAt || 0) - new Date(right.queuedAt || 0),
  );

  return res.json({
    success: true,
    items: items.slice(0, limit),
    pending: items.length,
  });
});

app.patch(
  "/api/founder/account-changes/:id/ack",
  requireFounderKey,
  async (req, res) => {
    try {
      const result = await findRootAndAccountById(req.params.id);

      if (!result?.account) {
        return res.status(404).json({
          success: false,
          message: "Compte introuvable.",
        });
      }

      const currentSync = result.account.founderSync;

      if (!currentSync?.pending) {
        return res.json({
          success: true,
          alreadySynced: true,
        });
      }

      const expectedEventId = String(req.body?.eventId || "").trim();

      if (
        expectedEventId &&
        expectedEventId !== String(currentSync.eventId || "")
      ) {
        return res.status(409).json({
          success: false,
          message: "Une modification plus récente attend encore Founder.",
        });
      }

      const now = new Date().toISOString();

      result.account.founderSync = {
        ...currentSync,
        pending: false,
        syncedAt: now,
        founderRecordId: String(req.body?.founderRecordId || "").trim() || null,
        lastEventId: currentSync.eventId,
        updatedAt: now,
      };

      await saveAccountState(result.rootUser, result.account);

      return res.json({
        success: true,
        accountId: result.account.accountId || result.account.id,
        eventId: currentSync.eventId,
        revision: currentSync.revision,
        founderRecordId: result.account.founderSync.founderRecordId,
        syncedAt: now,
      });
    } catch (error) {
      console.error("Erreur ACK changement compte Founder :", error);

      return res.status(500).json({
        success: false,
        message: "Impossible de confirmer la sauvegarde Founder.",
      });
    }
  },
);

app.get(
  "/api/founder/license-incidents",
  requireFounderKey,
  async (_req, res) => {
    const incidents = await licenseProtection.recordsByType(
      "RIGHTS_INCIDENT",
      300,
    );
    const packIds = [
      ...new Set(
        incidents.map((item) => String(item?.packId || "")).filter(Boolean),
      ),
    ];
    const packList = packIds.length
      ? await packsCollection.find({ id: { $in: packIds } }).toArray()
      : [];
    const packMap = new Map(packList.map((pack) => [String(pack.id), pack]));
    const enriched = await Promise.all(
      incidents.map(async (incident) => {
        const pack = packMap.get(String(incident.packId || ""));
        const track = pack?.tracks?.find(
          (item) => String(item?.id || "") === String(incident.trackId || ""),
        );
        const receipt = incident.downloadId
          ? await licenseProtection.findReceiptByDownloadId(incident.downloadId)
          : null;
        return {
          ...incident,
          packTitle:
            pack?.title || pack?.name || receipt?.packTitleSnapshot || null,
          trackTitle:
            track?.title || track?.name || receipt?.trackTitleSnapshot || null,
          licenseReceiptId: receipt?.licenseReceiptId || null,
          licenseVersion: receipt?.licenseVersion || null,
          originalFileHash:
            receipt?.originalFileHash ||
            receipt?.originalFileHashes?.[0]?.originalFileHash ||
            null,
        };
      }),
    );
    return res.json({
      success: true,
      items: enriched,
      incidents: enriched,
      connectedEnvironment: "main",
    });
  },
);

app.post(
  "/api/founder/license-incidents",
  requireFounderKey,
  async (req, res) => {
    try {
      const downloadReceipt = req.body?.downloadId
        ? await licenseProtection.findReceiptByDownloadId(req.body.downloadId)
        : null;
      const packId = String(
        req.body?.packId || downloadReceipt?.packId || "",
      ).trim();
      const externalPlatform = String(req.body?.externalPlatform || "").trim();
      const externalUrl = String(req.body?.externalUrl || "").trim();
      if (!packId || !externalPlatform || !externalUrl)
        return res
          .status(400)
          .json({
            success: false,
            message: "Pack, plateforme et URL externe sont obligatoires.",
          });
      const pack = await packsCollection.findOne({ id: packId });
      if (!pack)
        return res
          .status(404)
          .json({ success: false, message: "Pack introuvable." });
      const incident = await licenseProtection.createIncident({
        incidentType:
          req.body?.incidentType || "UNAUTHORIZED_MUSIC_REPUBLICATION",
        reporterUserId: "founder",
        reporterAccountId: "founder",
        reportedUserId:
          req.body?.reportedUserId || downloadReceipt?.userId || null,
        reportedAccountId:
          req.body?.reportedAccountId || downloadReceipt?.accountId || null,
        artistId:
          pack.accountId ||
          pack.artistAccountId ||
          pack.artistId ||
          downloadReceipt?.artistId ||
          null,
        packId,
        trackId: req.body?.trackId || downloadReceipt?.trackId || null,
        downloadId: req.body?.downloadId || null,
        externalPlatform,
        externalUrl,
        reason:
          req.body?.reason ||
          req.body?.description ||
          "Signalement interne Founder",
        evidence: req.body?.evidence || [],
      });
      return res.status(201).json({ success: true, incident });
    } catch (error) {
      return res
        .status(400)
        .json({
          success: false,
          message: error.message || "Impossible de créer l’incident.",
        });
    }
  },
);

app.patch(
  "/api/founder/license-incidents/:id",
  requireFounderKey,
  async (req, res) => {
    try {
      const incident = await licenseProtection.reviewIncident(req.params.id, {
        status: req.body?.status,
        reviewedBy: req.body?.staffId || req.body?.reviewedBy || "founder",
        reviewNotes: req.body?.reviewNotes || "",
      });
      return res.json({ success: true, incident });
    } catch (error) {
      return res.status(400).json({ success: false, message: error.message });
    }
  },
);

app.post(
  "/api/founder/license-incidents/:id/sanctions",
  requireFounderKey,
  async (req, res) => {
    try {
      const incident = await licenseProtection.getIncident(req.params.id);
      if (!incident)
        return res
          .status(404)
          .json({ success: false, message: "Incident introuvable." });
      if (incident.status !== "CONFIRMED")
        return res
          .status(409)
          .json({
            success: false,
            message: "Une sanction exige un incident confirmé humainement.",
          });
      const accountId = String(
        req.body?.accountId || incident.reportedAccountId || "",
      ).trim();
      const target = await findRootAndAccountById(accountId);
      if (!target?.account)
        return res
          .status(404)
          .json({ success: false, message: "Compte concerné introuvable." });
      const level = String(req.body?.level || "").toUpperCase();
      const reason = String(
        req.body?.reason || incident.reason || "Violation de licence confirmée",
      ).trim();
      const now = new Date().toISOString();
      if (level === "WARNING") {
        appendModerationHistory(target.account, {
          id: `license_warning_${Date.now()}`,
          action: "license_warning",
          reason,
          incidentId: incident.incidentId,
          createdAt: now,
          source: "license_incident",
        });
      } else if (level === "DOWNLOAD_RESTRICTED") {
        target.account.licenseDownloadRestriction = {
          active: true,
          incidentId: incident.incidentId,
          reason,
          appliedAt: now,
        };
        appendModerationHistory(target.account, {
          id: `license_download_restriction_${Date.now()}`,
          action: "download_restricted",
          reason,
          incidentId: incident.incidentId,
          createdAt: now,
          source: "license_incident",
        });
      } else if (level === "TEMPORARY_SUSPENSION") {
        applyAccountControl(target.account, "suspend", {
          reason,
          durationDays: req.body?.durationDays || 7,
        });
      } else if (level === "PERMANENT_BAN") {
        applyAccountControl(target.account, "ban", { reason });
        const hidden = await hideArtistContentForBan(
          [target.account.accountId, target.account.id],
          target.account.accountId || target.account.id,
          reason,
        );
        markAccountContentHidden(target.account, hidden, reason);
      } else
        return res
          .status(400)
          .json({ success: false, message: "Niveau de sanction invalide." });
      target.account.updatedAt = now;
      await saveAccountState(target.rootUser, target.account);
      const sanction = await licenseProtection.createSanction({
        incidentId: incident.incidentId,
        accountId: target.account.accountId || target.account.id,
        userId: target.rootUser.id || String(target.rootUser._id || ""),
        level,
        reason,
        appliedBy: req.body?.staffId || "founder",
        durationDays: req.body?.durationDays || null,
      });
      return res.json({
        success: true,
        sanction,
        account: sanitizeFounderAccount(
          target.account,
          target.rootUser.id || String(target.rootUser._id),
        ),
      });
    } catch (error) {
      return res
        .status(400)
        .json({
          success: false,
          message: error.message || "Impossible d’appliquer la sanction.",
        });
    }
  },
);

app.get("/api/founder/accounts", requireFounderKey, async (_req, res) => {
  const accounts = await getRemoteFounderAccounts();
  await Promise.all(
    accounts.map(async (account) => {
      const accountId = account.accountId || account.id;
      const role = String(
        account.originalRole || account.role || "user",
      ).toLowerCase();
      const [licenseEvidence, artistLicenseEvidence] = await Promise.all([
        licenseProtection.accountEvidence(
          accountId,
          account.userId || account.rootUserId || null,
        ),
        ["artist", "both"].includes(role)
          ? licenseProtection.artistEvidence(accountId)
          : Promise.resolve(null),
      ]);
      account.licenseEvidence = licenseEvidence;
      account.artistLicenseEvidence = artistLicenseEvidence;
    }),
  );

  accounts.sort(
    (a, b) =>
      new Date(b.updatedAt || b.createdAt || 0) -
      new Date(a.updatedAt || a.createdAt || 0),
  );

  return res.json({ success: true, items: accounts, accounts });
});

app.patch(
  "/api/founder/accounts/:id/control",
  requireFounderKey,
  async (req, res) => {
    try {
      const requestedId = String(req.params.id || "");
      const action = String(req.body?.action || "").toLowerCase();

      if (
        ![
          "ban",
          "suspend",
          "remove_creator",
          "reactivate",
          "restore_creator",
        ].includes(action)
      ) {
        return res.status(400).json({
          success: false,
          message: "Action de contrôle invalide.",
        });
      }

      if (
        ["ban", "suspend", "remove_creator"].includes(action) &&
        !String(req.body?.reason || "").trim()
      ) {
        return res.status(400).json({
          success: false,
          message: "Un motif précis est obligatoire pour cette sanction.",
        });
      }

      const result = await findRootAndAccountById(requestedId);

      if (!result?.account) {
        return res.status(404).json({
          success: false,
          message: "Compte introuvable.",
        });
      }

      const expectedUserId = String(req.body?.expectedUserId || "").trim();
      const expectedMail = String(req.body?.expectedMail || "")
        .trim()
        .toLowerCase();
      const expectedPseudo = String(req.body?.expectedPseudo || "")
        .trim()
        .toLowerCase();
      const actualUserId = String(
        result.rootUser.id || result.rootUser._id || "",
      );
      const actualMail = String(result.account.mail || "")
        .trim()
        .toLowerCase();
      const actualPseudo = String(
        result.account.pseudo || result.account.artistname || "",
      )
        .trim()
        .toLowerCase();

      if (
        (expectedUserId && expectedUserId !== actualUserId) ||
        (expectedMail && expectedMail !== actualMail) ||
        (expectedPseudo && expectedPseudo !== actualPseudo)
      ) {
        return res.status(409).json({
          success: false,
          message:
            "La cible a changé. Recharge la liste avant de modérer ce compte.",
        });
      }

      if (
        action === "restore_creator" &&
        getControlAccountRole(result.account) === "user" &&
        !result.account.artistStatus
      ) {
        return res.status(400).json({
          success: false,
          message: "Ce compte n’a jamais eu d’accès Creator à restaurer.",
        });
      }

      applyAccountControl(result.account, action, req.body || {});

      if (action === "ban") {
        const hidden = await hideArtistContentForBan(
          [result.account.accountId, result.account.id],
          result.account.accountId || result.account.id,
          req.body?.reason,
        );
        markAccountContentHidden(result.account, hidden, req.body?.reason);
      } else if (["reactivate", "restore_creator"].includes(action)) {
        const restored = await restoreArtistContentAfterBan(
          result.account.accountId || result.account.id,
        );
        markAccountContentRestored(result.account, restored);
      }

      await saveAccountState(result.rootUser, result.account);

      if (["ban", "suspend", "remove_creator"].includes(action)) {
        await createModerationDecisionNotice({
          accountId: result.account.accountId || result.account.id,
          decisionType:
            action === "ban"
              ? "ban"
              : action === "suspend"
                ? "suspension"
                : "creator_access_removed",
          reason: req.body?.reason,
          initialDecision: action,
        });
      }

      const account = {
        ...sanitizeFounderAccount(
          result.account,
          result.rootUser.id || String(result.rootUser._id),
        ),
        artistStatus: result.account.artistStatus || null,
        originalRole: result.account.originalRole || null,
        suspendedUntil: result.account.suspendedUntil || null,
        moderationHistory: result.account.moderationHistory || [],
      };

      return res.json({
        success: true,
        message: "Décision de modération appliquée.",
        account,
        item: account,
      });
    } catch (error) {
      console.error("Erreur contrôle compte Founder :", error);
      return res.status(500).json({
        success: false,
        message: error.message || "Impossible de contrôler ce compte.",
      });
    }
  },
);

app.patch("/api/profile/:id/moderation-notice/read", async (req, res) => {
  try {
    const result = await findRootAndAccountById(String(req.params.id || ""));

    if (!result?.account) {
      return res.status(404).json({
        success: false,
        message: "Compte introuvable.",
      });
    }

    if (result.account.moderationNotice) {
      result.account.moderationNotice.read = true;
      result.account.moderationNotice.readAt = new Date().toISOString();
      await saveAccountState(result.rootUser, result.account);
    }

    return res.json({ success: true });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Impossible de confirmer la notice.",
    });
  }
});

const FEEDBACK_MAX_ATTACHMENTS = 5;
const FEEDBACK_MAX_ATTACHMENT_SIZE = 10 * 1024 * 1024;
const FEEDBACK_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

function feedbackImageExtension(mimeType = "") {
  if (mimeType === "image/png") return ".png";
  if (mimeType === "image/webp") return ".webp";
  return ".jpg";
}

function feedbackAttachmentFileFilter(_req, file, cb) {
  if (!FEEDBACK_IMAGE_TYPES.has(String(file?.mimetype || "").toLowerCase())) {
    return cb(
      new multer.MulterError(
        "LIMIT_UNEXPECTED_FILE",
        file?.fieldname || "attachments",
      ),
    );
  }
  return cb(null, true);
}

const feedbackAttachmentUpload = multer({
  storage,
  limits: {
    files: FEEDBACK_MAX_ATTACHMENTS,
    fileSize: FEEDBACK_MAX_ATTACHMENT_SIZE,
    fields: 16,
    fieldSize: 2 * 1024 * 1024,
  },
  fileFilter: feedbackAttachmentFileFilter,
});

function cleanupFeedbackTempFiles(files = []) {
  for (const file of Array.isArray(files) ? files : []) {
    try {
      if (file?.path && fs.existsSync(file.path)) fs.unlinkSync(file.path);
    } catch (error) {
      console.error("Nettoyage capture feedback impossible :", error.message);
    }
  }
}

function handleFeedbackAttachmentUpload(req, res, next) {
  feedbackAttachmentUpload.array("attachments", FEEDBACK_MAX_ATTACHMENTS)(
    req,
    res,
    (error) => {
      if (!error) return next();

      cleanupFeedbackTempFiles(req.files);

      const messages = {
        LIMIT_FILE_SIZE: "Chaque capture doit faire 10 Mo maximum.",
        LIMIT_FILE_COUNT: "Maximum 5 captures par signalement.",
        LIMIT_UNEXPECTED_FILE: "Format accepté : PNG, JPG ou WebP.",
        LIMIT_FIELD_VALUE:
          "Les informations du signalement sont trop volumineuses.",
      };

      return res.status(400).json({
        success: false,
        code: error.code || "FEEDBACK_ATTACHMENT_UPLOAD_ERROR",
        message: messages[error.code] || "Le serveur a refusé une capture.",
      });
    },
  );
}

function feedbackImageSignatureIsValid(file) {
  if (!file?.path || !fs.existsSync(file.path)) return false;

  let descriptor;
  try {
    descriptor = fs.openSync(file.path, "r");
    const header = Buffer.alloc(16);
    const length = fs.readSync(descriptor, header, 0, header.length, 0);
    const mimeType = String(file.mimetype || "").toLowerCase();

    if (mimeType === "image/png") {
      return (
        length >= 8 &&
        header
          .subarray(0, 8)
          .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
      );
    }

    if (mimeType === "image/jpeg") {
      return (
        length >= 3 &&
        header[0] === 0xff &&
        header[1] === 0xd8 &&
        header[2] === 0xff
      );
    }

    if (mimeType === "image/webp") {
      return (
        length >= 12 &&
        header.toString("ascii", 0, 4) === "RIFF" &&
        header.toString("ascii", 8, 12) === "WEBP"
      );
    }
  } catch (error) {
    console.error("Validation capture feedback impossible :", error.message);
    return false;
  } finally {
    if (descriptor !== undefined) {
      try {
        fs.closeSync(descriptor);
      } catch {}
    }
  }

  return false;
}

function feedbackAttachmentDisplayName(value = "capture") {
  const base = path.basename(String(value || "capture"));
  return (
    base.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").slice(0, 140) || "capture"
  );
}

function publicFeedbackRecord(item = {}) {
  const { _id, ...record } = item || {};
  return {
    ...record,
    attachments: (Array.isArray(record.attachments)
      ? record.attachments
      : []
    ).map((attachment) => ({
      id: String(attachment?.id || ""),
      kind: "image",
      name: feedbackAttachmentDisplayName(attachment?.name || "capture"),
      mimeType: String(attachment?.mimeType || "application/octet-stream"),
      size: Math.max(0, Number(attachment?.size || 0)),
    })),
  };
}

async function persistFeedbackAttachments(files = [], feedbackId, environment) {
  const attachments = [];

  try {
    for (const file of Array.isArray(files) ? files : []) {
      if (!feedbackImageSignatureIsValid(file)) {
        const invalidError = new Error(
          "Une capture ne correspond pas réellement à un fichier PNG, JPG ou WebP.",
        );
        invalidError.code = "INVALID_FEEDBACK_IMAGE";
        throw invalidError;
      }

      const id = `attachment_${crypto.randomBytes(8).toString("hex")}`;
      const extension = feedbackImageExtension(file.mimetype);
      const storageKey = `feedback/${environment}/${feedbackId}/${id}${extension}`;
      await uploadLocalFileToR2(file.path, storageKey, file.mimetype);

      attachments.push({
        id,
        kind: "image",
        name: feedbackAttachmentDisplayName(file.originalname),
        mimeType: String(file.mimetype),
        size: Number(file.size || 0),
        storageKey,
      });
    }

    return attachments;
  } catch (error) {
    if (attachments.length)
      await deleteFeedbackAttachmentsBestEffort(attachments);
    throw error;
  } finally {
    cleanupFeedbackTempFiles(files);
  }
}

async function deleteFeedbackAttachmentsBestEffort(attachments = []) {
  for (const attachment of Array.isArray(attachments) ? attachments : []) {
    const storageKey = String(attachment?.storageKey || "").trim();
    if (!storageKey) continue;

    try {
      await r2.send(
        new DeleteObjectCommand({
          Bucket: process.env.R2_BUCKET_NAME,
          Key: storageKey,
        }),
      );
    } catch (error) {
      console.error(
        `Suppression capture feedback impossible (${storageKey}) :`,
        error.message,
      );
    }
  }
}

async function sendFounderFeedbackAttachment(feedback, attachmentId, res) {
  const attachment = (
    Array.isArray(feedback?.attachments) ? feedback.attachments : []
  ).find((item) => String(item?.id || "") === String(attachmentId || ""));

  if (!attachment?.storageKey) {
    return res
      .status(404)
      .json({ success: false, message: "Capture introuvable." });
  }

  try {
    const object = await r2.send(
      new GetObjectCommand({
        Bucket: process.env.R2_BUCKET_NAME,
        Key: String(attachment.storageKey),
      }),
    );

    if (!object.Body || typeof object.Body.pipe !== "function") {
      throw new Error("Flux de capture introuvable.");
    }

    res.setHeader(
      "Content-Type",
      attachment.mimeType || object.ContentType || "application/octet-stream",
    );
    if (object.ContentLength)
      res.setHeader("Content-Length", String(object.ContentLength));
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader(
      "Content-Disposition",
      `inline; filename*=UTF-8''${encodeURIComponent(feedbackAttachmentDisplayName(attachment.name))}`,
    );

    object.Body.on("error", (error) => {
      console.error("Lecture capture feedback R2 impossible :", error);
      if (!res.headersSent) res.status(500).end();
      else res.destroy(error);
    });

    return object.Body.pipe(res);
  } catch (error) {
    const status = error?.$metadata?.httpStatusCode;
    if (status === 404 || error?.name === "NoSuchKey") {
      return res
        .status(404)
        .json({ success: false, message: "Capture introuvable." });
    }
    console.error("Lecture capture feedback impossible :", error);
    return res
      .status(500)
      .json({ success: false, message: "Impossible de charger la capture." });
  }
}

/* =========================
   FEEDBACK SONARA -> FOUNDER
========================= */

const feedbackCollection = db.collection("feedback");

app.post("/api/feedback", handleFeedbackAttachmentUpload, async (req, res) => {
  let storedAttachments = [];
  try {
    const {
      rootUserId = "",
      accountId = "",
      pseudo = "",
      email = "",
      role = "user",
      type = "general",
      rating = 0,
      title = "",
      message = "",
      page = "",
    } = req.body || {};

    const incomingFiles = Array.isArray(req.files) ? req.files : [];
    if (incomingFiles.length && String(type || "general") !== "bug") {
      cleanupFeedbackTempFiles(incomingFiles);
      return res.status(400).json({
        success: false,
        message: "Les captures sont réservées aux signalements de problème.",
      });
    }

    const cleanTitle = String(title).trim();
    const cleanMessage = String(message).trim();

    if (cleanTitle.length < 3 || cleanMessage.length < 10) {
      cleanupFeedbackTempFiles(incomingFiles);
      return res.status(400).json({
        success: false,
        message: "Titre et commentaire obligatoires.",
      });
    }

    const createdAt = new Date().toISOString();
    const feedbackId = `feedback_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    storedAttachments = await persistFeedbackAttachments(
      incomingFiles,
      feedbackId,
      "main",
    );

    const feedback = {
      id: feedbackId,
      reference: `FB-${Date.now().toString().slice(-8)}`,
      rootUserId: String(rootUserId),
      accountId: String(accountId),
      pseudo: String(pseudo).trim(),
      email: String(email).trim().toLowerCase(),
      role: String(role),
      type: String(type || "general"),
      rating: Math.min(5, Math.max(0, Number(rating) || 0)),
      title: cleanTitle,
      message: cleanMessage,
      page: String(page),
      attachments: storedAttachments,
      status: "new",
      replies: [],
      createdAt,
      updatedAt: createdAt,
    };

    await feedbackCollection.insertOne(feedback);

    await createFounderNotification({
      type: "feedback",
      title: "Nouveau feedback",
      message: `${feedback.pseudo || feedback.email || "Utilisateur"} — ${feedback.title}`,
      entityId: feedback.id,
      priority: feedback.type === "bug" ? "urgent" : "normal",
    });

    return res.status(201).json({
      success: true,
      feedback: publicFeedbackRecord(feedback),
    });
  } catch (error) {
    cleanupFeedbackTempFiles(req.files);
    if (storedAttachments.length)
      await deleteFeedbackAttachmentsBestEffort(storedAttachments);
    console.error("Erreur création feedback :", error);
    const invalidImage = error?.code === "INVALID_FEEDBACK_IMAGE";
    return res.status(invalidImage ? 400 : 500).json({
      success: false,
      message: invalidImage
        ? error.message
        : "Impossible d’envoyer le commentaire.",
    });
  }
});

app.get("/api/feedback/mine", async (req, res) => {
  try {
    const accountId = String(req.query.accountId || "").trim();
    const email = String(req.query.email || "")
      .trim()
      .toLowerCase();

    if (!accountId && !email) {
      return res.status(400).json({
        success: false,
        message: "Compte utilisateur manquant.",
      });
    }

    const filters = [];
    if (accountId) filters.push({ accountId });
    if (email) filters.push({ email });

    const items = await feedbackCollection
      .find({ $or: filters })
      .sort({ createdAt: -1 })
      .limit(100)
      .toArray();

    const feedback = items.map(publicFeedbackRecord);

    return res.json({
      success: true,
      feedback,
    });
  } catch (error) {
    console.error("Erreur lecture feedback utilisateur :", error);
    return res.status(500).json({
      success: false,
      message: "Impossible de charger les commentaires.",
    });
  }
});

app.get("/api/founder/feedback", requireFounderKey, async (_req, res) => {
  const items = await feedbackCollection
    .find({})
    .sort({ createdAt: -1 })
    .limit(300)
    .toArray();

  const feedback = items.map(publicFeedbackRecord);

  res.json({
    success: true,
    items: feedback,
    feedback,
    newCount: feedback.filter((item) => item.status === "new").length,
  });
});

app.get(
  "/api/founder/feedback/:id/attachments/:attachmentId",
  requireFounderKey,
  async (req, res) => {
    try {
      const feedback = await feedbackCollection.findOne({
        $or: [
          { id: String(req.params.id || "") },
          { reference: String(req.params.id || "") },
        ],
      });

      if (!feedback) {
        return res
          .status(404)
          .json({ success: false, message: "Feedback introuvable." });
      }

      return sendFounderFeedbackAttachment(
        feedback,
        req.params.attachmentId,
        res,
      );
    } catch (error) {
      console.error("Erreur lecture capture feedback Founder :", error);
      return res
        .status(500)
        .json({ success: false, message: "Impossible de charger la capture." });
    }
  },
);

app.post(
  "/api/founder/feedback/:id/replies",
  requireFounderKey,
  async (req, res) => {
    try {
      const message = String(req.body?.message || "").trim();

      if (message.length < 2) {
        return res.status(400).json({
          success: false,
          message: "La réponse ne peut pas être vide.",
        });
      }

      const feedback = await feedbackCollection.findOne({
        $or: [{ id: req.params.id }, { reference: req.params.id }],
      });

      if (!feedback) {
        return res.status(404).json({
          success: false,
          message: "Feedback introuvable.",
        });
      }

      const reply = {
        id: `feedback_reply_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`,
        sender: "founder",
        message,
        createdAt: new Date().toISOString(),
      };

      await feedbackCollection.updateOne(
        { _id: feedback._id },
        {
          $push: { replies: reply },
          $set: {
            status: "replied",
            updatedAt: new Date().toISOString(),
          },
        },
      );

      let emailSent = false;

      if (feedback.email) {
        try {
          await resend.emails.send({
            from: "Sonara Pack <notifications@sonarapack.com>",
            to: feedback.email,
            subject: `Réponse à votre feedback Sonara Pack — ${feedback.title}`,
            html: `
            <div style="font-family:Arial,sans-serif;background:#0b0b0b;color:#fff;padding:32px;border-radius:18px">
              <h1 style="margin:0 0 18px">Réponse de l’équipe Sonara</h1>
              <p style="color:#aaa">Votre commentaire :</p>
              <p>${feedback.message}</p>
              <hr style="border:none;border-top:1px solid #333;margin:24px 0">
              <p style="color:#aaa">Notre réponse :</p>
              <p>${message}</p>
            </div>
          `,
          });
          emailSent = true;
        } catch (emailError) {
          console.error("Erreur e-mail réponse feedback :", emailError);
        }
      }

      return res.status(201).json({
        success: true,
        reply,
        emailSent,
      });
    } catch (error) {
      console.error("Erreur réponse feedback :", error);
      return res.status(500).json({
        success: false,
        message: "Impossible d’envoyer la réponse.",
      });
    }
  },
);

app.patch(
  "/api/founder/feedback/:id/status",
  requireFounderKey,
  async (req, res) => {
    const result = await feedbackCollection.updateOne(
      {
        $or: [{ id: req.params.id }, { reference: req.params.id }],
      },
      {
        $set: {
          status: String(req.body?.status || "reviewed"),
          updatedAt: new Date().toISOString(),
        },
      },
    );

    if (!result.matchedCount) {
      return res.status(404).json({
        success: false,
        message: "Feedback introuvable.",
      });
    }

    res.json({ success: true });
  },
);

app.delete("/api/founder/feedback/:id", requireFounderKey, async (req, res) => {
  const feedback = await feedbackCollection.findOne({
    $or: [{ id: req.params.id }, { reference: req.params.id }],
  });

  if (!feedback) {
    return res.status(404).json({
      success: false,
      message: "Feedback introuvable.",
    });
  }

  await feedbackCollection.deleteOne({ _id: feedback._id });
  await deleteFeedbackAttachmentsBestEffort(feedback.attachments);
  res.json({ success: true, message: "Feedback supprimé." });
});

// Only new or explicitly resubmitted packs are eligible. No existing approved catalogue is scanned.
async function queueAutomaticPack(pack){
  if(!autoModerationEnabled()||!pack?.submittedAt)return;
  const marker=automaticPackModeration.newAutomaticSubmission(pack.submittedAt);
  await packsCollection.updateOne({id:pack.id,status:"pending",submittedAt:pack.submittedAt,moderationHidden:{$ne:true},rejectionForfeitedAt:{$exists:false}},{$set:{automaticModeration:marker}});
  mainRightsAnalysis.enqueue(pack);
}
let automaticWorkerRunning=false;
async function runAutomaticPackModeration(){
  if(!databaseReady||!autoModerationEnabled()||automaticWorkerRunning)return;
  automaticWorkerRunning=true;
  try{
    // Reconsider only existing pending packs escalated solely for missing distribution proof.
    const previousUndistributed=await packsCollection.find({status:"pending","automaticModeration.state":"review","automaticModeration.code":"UNDISTRIBUTED_WITHOUT_PROOF","automaticModeration.version":automaticPackModeration.VERSION,"creationProcess.distributionStatus":"never_distributed","humanModeration.state":"pending",moderationHidden:{$ne:true},rejectionForfeitedAt:{$exists:false}}).sort({"automaticModeration.queuedAt":1}).limit(8).toArray();
    for(const pack of previousUndistributed){
      const filter={...automaticPackModeration.snapshotFilter(pack),"automaticModeration.state":"review","automaticModeration.code":"UNDISTRIBUTED_WITHOUT_PROOF","creationProcess.distributionStatus":"never_distributed"};
      await packsCollection.updateOne(filter,{$set:{automaticModeration:automaticPackModeration.newAutomaticSubmission(pack.submittedAt)}});
    }
    const pending=await packsCollection.find({status:"pending","automaticModeration.state":"queued","automaticModeration.version":automaticPackModeration.VERSION,"humanModeration.state":"pending",moderationHidden:{$ne:true},rejectionForfeitedAt:{$exists:false}}).sort({"automaticModeration.queuedAt":1}).limit(8).toArray();
    for(const pack of pending){
      try{
        const report=mainRightsAnalysis.get(pack);
        const expired=Date.now()-Date.parse(pack.automaticModeration.queuedAt)>15*60*1000;
        if(["analysis_pending","queue_full"].includes(report.state)&&!expired)continue;
        const owner=await findRootAndAccountById(String(pack.artistId||""));
        const outcome=expired?automaticPackModeration.review("TIMEOUT","Analyse non terminée : contrôle Founder."):
          !owner?.account||!isCreatorAccountActive(owner.account)?automaticPackModeration.review("ARTIST_ACCOUNT","Compte artiste à examiner."):
          automaticPackModeration.decideAutomaticPack(pack,report,[owner.account.artistname,owner.account.artistName,owner.account.pseudo]);
        const patch=automaticPackModeration.decisionPatch(pack,outcome);
        // CAS: never overwrite a manual decision, submission, licence change or audio edit.
        await packsCollection.updateOne(automaticPackModeration.snapshotFilter(pack),patch);
      }catch(error){console.error("Auto modération: dossier laissé à Founder",error.message);}
    }
    const effects=await packsCollection.find({"automaticModeration.effectsPending":true,"automaticModeration.version":automaticPackModeration.VERSION,status:{$in:["approved","rejected"]}}).sort({"automaticModeration.decidedAt":1}).limit(8).toArray();
    for(const pack of effects){
      const decision=pack.automaticModeration;
      try{
        // Manual override or a new decision invalidates old effects.
        const filter={_id:pack._id,status:decision.state,moderatedAt:decision.decidedAt,moderatedBy:"sonara_auto","automaticModeration.id":decision.id,"automaticModeration.effectsPending":true};
        if(!await packsCollection.findOne(filter,{projection:{_id:1}})){
          await packsCollection.updateOne({_id:pack._id,"automaticModeration.id":decision.id},{$set:{"automaticModeration.effectsPending":false}});
          continue;
        }
        if(pack.status==="approved"){
          const existing=await licenseEvidenceCollection.findOne({uniqueKey:`publication:${String(pack.id).slice(0,180)}:${decision.decidedAt}`});
          if(!existing)await licenseProtection.recordPublication({artistId:pack.artistId,pack,publishedAt:decision.decidedAt});
          if(app.locals.seoRadar){const url=`${String(frontUrl||"").replace(/\/+$/,"")}/catalog/packs/${encodeURIComponent(pack.id)}`;await app.locals.seoRadar.registerPublishedUrls([url]).catch(()=>{});}
        }else{
          const notice=await createModerationDecisionNotice({accountId:pack.artistId,decisionType:"pack_rejection",resourceId:pack.id,reason:decision.reason,initialDecision:"rejected",automaticDecisionId:decision.id});
          if(!notice)throw Error("Notice destinataire indisponible");
        }
        await founderNotificationsCollection.deleteMany({type:"pack",entityId:pack.id,createdAt:{$lte:decision.decidedAt}});
        await packsCollection.updateOne({_id:pack._id,status:pack.status,moderatedAt:decision.decidedAt,"automaticModeration.id":decision.id},{$set:{"automaticModeration.effectsPending":false}});
      }catch(error){console.error("Auto modération: suivi de décision à reprendre",error.message);}
    }
  }finally{automaticWorkerRunning=false;}
}
app.get("/api/founder/moderation/automatic",requireFounderKey,async(_req,res)=>{
  res.setHeader("Cache-Control","private, no-store, max-age=0");
  try{
    const items=await packsCollection.find({"automaticModeration.version":automaticPackModeration.VERSION},{projection:{_id:0,id:1,title:1,artistId:1,status:1,automaticModeration:1}}).sort({"automaticModeration.queuedAt":-1}).limit(100).toArray();
    res.json({success:true,enabled:autoModerationEnabled(),items});
  }catch{res.status(503).json({success:false,message:"Historique automatique indisponible."});}
});
const automaticPackTimer=setInterval(()=>runAutomaticPackModeration().catch(error=>console.error("Auto modération: contrôle indisponible",error.message)),15000);
automaticPackTimer.unref?.();

app.listen(PORT, () => {
  console.log(`
━━━━━━━━━━━━━━━━━━
🔥 SONARA MAIN READY
🌐 Serveur distant lancé sur le port ${PORT}
🗄️ Données utilisateurs : MongoDB
☁️ Fichiers persistants : Cloudflare R2
━━━━━━━━━━━━━━━━━━
`);
});
