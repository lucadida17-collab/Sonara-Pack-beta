const FOUNDER_TAB = "MAIN - Activité";
const FOUNDER_FIRST_ROW = 9;
const FOUNDER_LIMIT = 400;
const FOUNDER_HEADER = ["Date", "Nouveaux comptes", "Nouveaux artistes", "Comptes revenus", "Packs publiés"];

function synchroniserFounder() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) throw new Error("Une synchronisation est déjà en cours.");
  try {
    const cfg = PropertiesService.getScriptProperties();
    const url = cfg.getProperty("FOUNDER_STATS_URL") || "";
    const token = cfg.getProperty("FOUNDER_STATS_SHEET_READ_TOKEN") || "";
    const sheetId = cfg.getProperty("FOUNDER_SPREADSHEET_ID") || "";
    if (!/^https:\/\/[a-z\d.-]+\/api\/founder-monitoring\/daily-totals$/i.test(url)
          || !/^[a-f\d]{64}$/i.test(token) || !/^[\w-]{25,}$/.test(sheetId)) {
      throw new Error("Les trois propriétés Founder sont requises.");
    }
    const response = UrlFetchApp.fetch(url, {
      headers: { Authorization: "Bearer " + token, Accept: "application/json" },
      followRedirects: false, muteHttpExceptions: true
    });
    if (response.getResponseCode() !== 200) throw new Error("Export Founder indisponible (HTTP " + response.getResponseCode() + ").");
    const payload = JSON.parse(response.getContentText());
    const now = new Date();
    const today = Utilities.formatDate(now, "Europe/Paris", "yyyy-MM-dd");
    const fetched = Array.isArray(payload.days) ? payload.days : [];
    if (payload.environment !== "main" || payload.schemaVersion !== 1 || payload.timeZone !== "Europe/Paris"
        || fetched.length !== 13 || new Set(fetched.map(d => d.date)).size !== 13) {
      throw new Error("Flux MAIN ou couverture de dates inattendue.");
    }
    const updates = fetched.map(day => {
      const row = [day.date, day.newUsers, day.newArtists, day.returningUsers, day.publishedPacks];
      if (!/^\d{4}-\d{2}-\d{2}$/.test(row[0]) || row[0] >= today ||
          row.slice(1).some(value => !Number.isSafeInteger(value) || value < 0)) throw new Error("Ligne Founder non valide.");
      return row;
    });
    const s = SpreadsheetApp.openById(sheetId).getSheetByName(FOUNDER_TAB);
    if (!s || JSON.stringify(s.getRange(8, 2, 1, 5).getDisplayValues()[0]) !== JSON.stringify(FOUNDER_HEADER)) {
      throw new Error("Onglet ou en-têtes différents du modèle attendu.");
    }
    const rows = new Map();
    const oldLength = Math.max(0, s.getLastRow() - FOUNDER_FIRST_ROW + 1);
    if (oldLength > FOUNDER_LIMIT) throw new Error("Zone d’export modifiée : vérifier avant réécriture.");
    if (oldLength) for (const row of s.getRange(FOUNDER_FIRST_ROW, 2, oldLength, 5).getValues()) {
      if (row.every(v => v === "")) continue;
      if (typeof row[0] !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(row[0]) ||
          row.slice(1).some(v => !Number.isSafeInteger(v) || v < 0)) throw new Error("Ancienne ligne non valide.");
      rows.set(row[0], row);
    }
    for (const row of updates) rows.set(row[0], row);
    const ordered = [...rows.values()].sort((a,b) => a[0].localeCompare(b[0])).slice(-FOUNDER_LIMIT);
    s.getRange(FOUNDER_FIRST_ROW, 2, ordered.length, 1).setNumberFormat("@");
    s.getRange(FOUNDER_FIRST_ROW, 2, ordered.length, 5).setValues(ordered);
    if (oldLength > ordered.length) s.getRange(FOUNDER_FIRST_ROW + ordered.length, 2, oldLength - ordered.length, 5).clearContent();
    s.getRange("B5").setValue("Dernière synchronisation : " + Utilities.formatDate(now, "Europe/Paris", "dd/MM/yyyy HH:mm") + " (Paris).");
    SpreadsheetApp.flush();
  } finally { lock.releaseLock(); }
}

function activerSynchroQuotidienne() {
  synchroniserFounder();
  const existing = ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === "synchroniserFounder");
  if (existing.length) return;
  ScriptApp.newTrigger("synchroniserFounder").timeBased().everyDays(1).atHour(8).inTimezone("Europe/Paris").create();
}
