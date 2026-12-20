const fs = require("node:fs");
const path = require("node:path");

function createBetaDemoStore({ db, dataDir, environment }) {
  if (db) {
    const settings = db.collection("beta_demo_settings");
    return {
      async read() {
        return await settings.findOne({ _id: environment });
      },
      async write(selection) {
        await settings.updateOne({ _id: environment }, { $set: { selection } }, { upsert: true });
      }
    };
  }
  const file = path.join(dataDir, "beta-demo-" + environment + ".json");
  return {
    async read() {
      try { return JSON.parse(fs.readFileSync(file, "utf8")); }
      catch (error) { if (error.code === "ENOENT") return null; throw error; }
    },
    async write(selection) {
      fs.mkdirSync(dataDir, { recursive:true });
      const tmp = file + "." + process.pid + ".tmp";
      fs.writeFileSync(tmp, JSON.stringify({ selection }) + "\n");
      fs.renameSync(tmp, file);
    }
  };
}

function betaDemoChoices(approvedPacks) {
  return approvedPacks.filter(pack => pack.id).map(pack => ({
    id:pack.id, title:pack.title, artist:pack.artist,
    tracks:pack.tracks.filter(track => track.id && track.audioName)
      .map(track => ({ id:track.id, title:track.title }))
  })).filter(pack => pack.tracks.length);
}

function selectedPreview(packs, selection, coverUrl) {
  if (!selection) return null;
  const pack = packs.find(pack => pack.id === selection.packId);
  const track = pack?.tracks.find(track => track.id === selection.trackId && track.audioName);
  if (!track) return null;
  return {
    title:pack.title, artist:pack.artist, trackTitle:track.title,
    coverUrl:coverUrl(pack.coverPack || track.coverPack),
    previewPath:"/api/media/preview/" + encodeURIComponent(pack.id) + "/" + encodeURIComponent(track.id)
  };
}

function defaultBetaSelection(packs, environment) {
  const name = title => String(title || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const target = { main:"eternaltrailerversion", local:"eternal" }[environment];
  if (!target) return null;
  const matches = packs.filter(pack => name(pack.title) === target);
  if (matches.length !== 1) return null;
  const pack = matches[0];
  const track = pack.tracks.find(track => track.audioName && name(track.title) === target);
  return track ? { packId:pack.id, trackId:track.id } : null;
}

const demoAudio = Object.freeze({
  main: { packId:"pack_1797717650119", trackId:"pack_1797717650119-1", file:"eternal-trailer-main.mp3" },
  local: { packId:"pack_1797614799464", trackId:"pack_1797614799464-1", file:"eternal-local.mp3" }
});

function fullDemoFile(selection, environment) {
  const allowed = demoAudio[environment];
  if (!allowed?.file || selection?.packId !== allowed.packId || selection?.trackId !== allowed.trackId) return null;
  const file = path.join(__dirname, "beta-audio", allowed.file);
  return fs.existsSync(file) ? file : null;
}

function registerBetaDemo({ app, environment, isEnabled, getPacks, resolveCover, requireFounderKey, store, resolveFullDemo = fullDemoFile }) {
  const admin = "/api/founder/beta-demo";
  const publicRoute = "/api/public/beta-demo";
  const listenRoute = publicRoute + "/listen";
  const unknown = "Ce pack ou cet extrait n’est pas publié dans cet environnement.";
  const noCache = res => res.set("Cache-Control", "no-store");

  function checkEnvironment(req, res, next) {
    const requested = req.get("x-founder-environment");
    if (requested && requested !== environment) return res.status(409).json({ success:false, message:"Environnement Founder incorrect." });
    next();
  }

  app.get(publicRoute, async (req, res) => {
    noCache(res);
    try {
      if (!isEnabled()) return res.json({ enabled:false, demo:null });
      const [packs, value] = await Promise.all([getPacks(), store.read()]);
      const selection = value ? value.selection : defaultBetaSelection(packs, environment);
      const demo = selectedPreview(packs, selection, value => resolveCover(req, value));
      if (demo && resolveFullDemo(selection, environment)) demo.fullPath = listenRoute;
      return res.json({ enabled:true, configured:Boolean(value), demo });
    } catch (error) {
      console.error("Lecture de la démo bêta :", error.message);
      return res.status(503).json({ message:"Démo temporairement indisponible." });
    }
  });

  // Only serve the separately exported demo, never a catalogue source or full-library ticket.
  app.get(listenRoute, async (_req, res) => {
    noCache(res);
    if (!isEnabled()) return res.status(404).end();
    try {
      const [packs, value] = await Promise.all([getPacks(), store.read()]);
      const selection = value ? value.selection : defaultBetaSelection(packs, environment);
      const file = selectedPreview(packs, selection, () => "") && resolveFullDemo(selection, environment);
      if (!file) return res.status(404).end();
      return res.type("audio/mpeg").sendFile(file, { cacheControl:false, acceptRanges:true }, error => {
        if (error && !res.headersSent) res.status(error.statusCode || 503).end();
      });
    } catch {
      return res.status(503).end();
    }
  });

  app.get(admin, requireFounderKey, checkEnvironment, async (_req, res) => {
    noCache(res);
    try {
      if (!isEnabled()) return res.json({ environment, enabled:false, choices:[], selection:null });
      const [packs, value] = await Promise.all([getPacks(), store.read()]);
      return res.json({ environment, enabled:true, choices:betaDemoChoices(packs).map(pack => ({ ...pack, tracks:pack.tracks.map(track => ({ ...track, fullDemo:Boolean(resolveFullDemo({ packId:pack.id, trackId:track.id }, environment)) })) })), selection:value ? value.selection : defaultBetaSelection(packs, environment) });
    } catch (error) {
      console.error("Choix de la démo bêta :", error.message);
      return res.status(503).json({ message:"Réglage temporairement indisponible." });
    }
  });

  app.patch(admin, requireFounderKey, checkEnvironment, async (req, res) => {
    noCache(res);
    try {
      if (!isEnabled()) return res.status(409).json({ message:"Le mode bêta n’est plus actif." });
      const { packId, trackId } = req.body || {};
      if (![packId, trackId].every(id => typeof id === "string" && id.length > 0 && id.length <= 180)) {
        return res.status(400).json({ message:"Choisissez un pack et un morceau." });
      }
      const selection = { packId, trackId };
      if (!selectedPreview(await getPacks(), selection, () => "")) return res.status(422).json({ message:unknown });
      await store.write(selection);
      return res.json({ success:true, environment, selection });
    } catch (error) {
      console.error("Enregistrement de la démo bêta :", error.message);
      return res.status(503).json({ message:"Impossible d’enregistrer la démo pour le moment." });
    }
  });
}

// Additional local origins are restricted to reads of the two public demo endpoints.
function allowLocalBetaOrigin(method, requestPath, origin, interfaces) {
  if (!["GET", "HEAD"].includes(method) || !["/api/public/beta-demo", "/api/public/beta-demo/listen"].includes(requestPath)) return false;
  try {
    const parsed = new URL(origin);
    if (parsed.origin !== origin || parsed.protocol !== "http:" || !["5499","5500"].includes(parsed.port)) return false;
    return ["localhost","127.0.0.1"].includes(parsed.hostname) || Object.values(interfaces || {}).flat().some(entry => entry?.family === "IPv4" && entry.address === parsed.hostname);
  } catch { return false; }
}

module.exports = { allowLocalBetaOrigin, createBetaDemoStore, registerBetaDemo, betaDemoChoices, selectedPreview, defaultBetaSelection };
