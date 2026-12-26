const crypto = require('crypto');

const HUMAN_DECLARATION_VERSION = 1;
const AI_ASSISTANCE_TYPES = new Set([
  'none', 'mastering', 'cleanup', 'correction', 'stem-separation', 'technical', 'other'
]);
const MODERATION_STATES = new Set([
  'pending', 'approved', 'rejected', 'information_requested', 'on_hold', 'suspect'
]);

function text(value, max = 500) {
  return String(value == null ? '' : value).trim().slice(0, max);
}

function list(value, maxItems = 30, maxLength = 100) {
  const source = Array.isArray(value) ? value : String(value || '').split(/[,\n;]/g);
  return [...new Set(source.map(item => text(item, maxLength)).filter(Boolean))].slice(0, maxItems);
}

function normalizeCreationProcess(input = {}) {
  const aiUsed = input.aiAssistanceUsed === true;
  let aiType = text(input.aiAssistanceType || (aiUsed ? 'other' : 'none'), 40).toLowerCase();
  if (!AI_ASSISTANCE_TYPES.has(aiType)) aiType = aiUsed ? 'other' : 'none';
  if (!aiUsed) aiType = 'none';

  return {
    declarationVersion: HUMAN_DECLARATION_VERSION,
    humanCreationConfirmed: input.humanCreationConfirmed === true,
    distributionStatus: ["never_distributed","distributed"].includes(input.distributionStatus) ? input.distributionStatus : "",
    publicMetadataResearchConsent: input.publicMetadataResearchConsent === true,
    daw: text(input.daw, 100),
    instruments: list(input.instruments),
    plugins: list(input.plugins),
    midiPresent: input.midiPresent === true,
    aiAssistanceUsed: aiUsed,
    aiAssistanceType: aiType,
    aiAssistanceDetails: text(input.aiAssistanceDetails, 700),
    processComment: text(input.processComment, 1600),
    declaredAt: text(input.declaredAt, 60) || new Date().toISOString()
  };
}

function validateCreationProcess(input = {}) {
  const value = normalizeCreationProcess(input);
  if (!value.humanCreationConfirmed) {
    return { valid: false, code: 'HUMAN_CREATION_DECLARATION_REQUIRED', message: 'La déclaration de création humaine est obligatoire avant publication.' };
  }
  if (value.aiAssistanceUsed && value.aiAssistanceType === 'none') {
    return { valid: false, code: 'AI_ASSISTANCE_TYPE_REQUIRED', message: 'Précise le type d’aide IA utilisé.' };
  }
  return { valid: true, value };
}

// Le type de preuve est déclaratif. La présence du fichier réel est vérifiée
// ici avant stockage ; le contenu et l'authenticité restent à la modération.
function validateRightsEvidence(pack = {}, files = []) {
  const kinds = Array.isArray(pack.creationEvidenceKinds) ? pack.creationEvidenceKinds : [];
  const fail = (code,message) => ({ valid:false,status:422,code,message });
  if (kinds.length !== files.length || files.length > 8)
    return fail("RIGHTS_EVIDENCE_INVALID","Les justificatifs déclarés ne correspondent pas aux fichiers reçus.");
  const documentary = new Set(["rights_authorization","content_id_studio","content_id_distributor"]);
  const creative = new Set(["midi","project","stems","capture","other"]);
  const present = new Set();
  for (const [i,file] of files.entries()) {
    const kind = kinds[i];
    const extension=String(file.originalname||"").toLowerCase().split(".").pop();
    if(!["mid","midi","flp","als","rpp","cpr","ptx","song","logicx","wav","mp3","flac","aif","aiff","zip","pdf","png","jpg","jpeg","webp","txt"].includes(extension))
      return fail("RIGHTS_EVIDENCE_FORMAT","Format de justificatif non autorisé.");
    if (file.fieldname !== "creationEvidence_"+i || !file.size || file.size > 100*1024*1024 || (!documentary.has(kind) && !creative.has(kind)))
      return fail("RIGHTS_EVIDENCE_INVALID","Un justificatif est manquant ou invalide.");
    if(documentary.has(kind) && !/\.(pdf|png|jpe?g|webp)$/i.test(String(file.originalname||"")))
      return fail("RIGHTS_EVIDENCE_FORMAT","Les preuves de droits et Content ID doivent être une image ou un PDF.");
    present.add(kind);
  }
  const thirdPartyRights = Array.isArray(pack.tracks) && pack.tracks.some(track=>track?.rightsInfo?.status==="third_party");
  if(thirdPartyRights && !present.has("rights_authorization")) return fail("RIGHTS_EVIDENCE_REQUIRED","Ajoute le justificatif des droits tiers.");
  if(String(pack.contentType||"audio").toLowerCase()==="audio") {
    const studio=present.has("content_id_studio"), distributor=present.has("content_id_distributor");
    const distribution=pack.creationProcess?.distributionStatus;
    if(distribution==="never_distributed"){
      if(pack.content_id_attestation!==true || distributor || (Array.isArray(pack.tracks)&&pack.tracks.some(t=>["content_id","distributor"].includes(t?.rightsInfo?.management)))) return fail("CONTENT_ID_DISTRIBUTION_CONFLICT","Vérifie la déclaration de distribution et l’engagement Content ID pour toutes les tracks.");
      // La déclaration suffit pour envoyer un pack inédit à la modération, sans attester ses droits.
    }else if(distribution==="distributed"){
      if(!distributor||studio)return fail("CONTENT_ID_EVIDENCE_REQUIRED","Ajoute le justificatif Content ID des tracks déjà distribuées.");
    }else if(studio===distributor) return fail("CONTENT_ID_EVIDENCE_REQUIRED","Choisis une situation et ajoute le justificatif Content ID correspondant.");
  }
  return {valid:true};
}

function evidenceId() {
  return `evidence_${Date.now()}_${crypto.randomBytes(5).toString('hex')}`;
}

function normalizeEvidenceMeta(input = {}) {
  return {
    id: text(input.id, 100) || evidenceId(),
    kind: text(input.kind || 'other', 40).toLowerCase(),
    originalName: text(input.originalName, 240),
    mimeType: text(input.mimeType, 120),
    size: Math.max(0, Number(input.size) || 0),
    storageKey: text(input.storageKey, 800),
    uploadedAt: text(input.uploadedAt, 60) || new Date().toISOString(),
    midiAnalysis: input.midiAnalysis && typeof input.midiAnalysis === 'object' ? input.midiAnalysis : null
  };
}

function buildTechnicalSignals(pack = {}) {
  const creation = normalizeCreationProcess(pack.creationProcess || {});
  const evidence = Array.isArray(pack.creationEvidence) ? pack.creationEvidence : [];
  const midi = evidence.map(item => item?.midiAnalysis).filter(Boolean);
  const notes = midi.flatMap(item => Array.isArray(item.notes) ? item.notes : []);
  const midiNoteCount = midi.reduce((sum, item) => sum + Math.max(0, Number(item?.noteCount) || (Array.isArray(item?.notes) ? item.notes.length : 0)), 0);
  const velocityVariety = Math.max(
    ...midi.map(item => Math.max(0, Number(item?.velocityVariety) || 0)),
    [...new Set(notes.map(note => Number(note?.velocity)).filter(Number.isFinite))].length,
    0
  );
  const tracks = Array.isArray(pack.tracks) ? pack.tracks : [];
  return {
    label: 'Signal de détection automatique — non conclusif',
    automaticDecision: false,
    midiProvided: midi.length > 0 || creation.midiPresent,
    midiFiles: midi.length,
    midiNoteCount,
    midiVelocityVariety: velocityVariety,
    stemsProvided: evidence.some(item => String(item?.kind || '').toLowerCase() === 'stems'),
    projectProvided: evidence.some(item => String(item?.kind || '').toLowerCase() === 'project'),
    declaredInstrumentCount: creation.instruments.length,
    declaredPluginCount: creation.plugins.length,
    trackCount: tracks.length,
    durationSeconds: tracks.reduce((sum, track) => sum + Math.max(0, Number(track?.duration) || 0), 0),
    aiAssistanceDeclared: creation.aiAssistanceUsed,
    aiAssistanceType: creation.aiAssistanceType,
    rightsReviewRequired: tracks.some(track => {
      const rights = track?.rightsInfo || {};
      return rights.status === 'third_party' ||
        (rights.management && rights.management !== 'none');
    }) || pack.rightsDeclarationReviewRequired === true,
    rightsReviewTrackIds: tracks.filter(track => {
      const rights = track?.rightsInfo || {};
      return rights.status === 'third_party' ||
        (rights.management && rights.management !== 'none');
    }).map(track => String(track.id || '')),
    generatedAt: new Date().toISOString()
  };
}

function appendModerationEvent(pack = {}, event = {}) {
  const history = Array.isArray(pack.humanModeration?.history) ? [...pack.humanModeration.history] : [];
  history.push({
    id: `review_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
    type: text(event.type || 'decision', 50),
    state: text(event.state || 'pending', 50),
    note: text(event.note, 1800),
    author: text(event.author || 'moderation', 120),
    createdAt: new Date().toISOString()
  });
  return history.slice(-150);
}

function publicPackWithoutPrivateEvidence(pack = {}) {
  const clone = { ...pack };
  delete clone.content_id_attestation_record;
  delete clone.creationEvidence;
  delete clone.rightsCheckup;
  delete clone.automaticModeration;
  delete clone.moderationSimulation;
  delete clone.creationEvidenceKinds;
  delete clone.creationProcess;
  delete clone.humanModeration;
  delete clone.technicalModerationSignals;
  delete clone.rightsReviewRequired;
  delete clone.rightsDeclarationReviewRequired;
  clone.tracks = (Array.isArray(clone.tracks) ? clone.tracks : []).map(item => {
    const track = { ...item }; delete track.rightsInfo; return track;
  });
  return clone;
}

module.exports = {
  HUMAN_DECLARATION_VERSION,
  MODERATION_STATES,
  normalizeCreationProcess,
  validateCreationProcess,
  validateRightsEvidence,
  normalizeEvidenceMeta,
  buildTechnicalSignals,
  appendModerationEvent,
  publicPackWithoutPrivateEvidence
};
