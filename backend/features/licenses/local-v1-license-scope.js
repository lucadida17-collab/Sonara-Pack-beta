'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {EvidenceStore} = require('./license-protection');
const review = require('./local-v1-license-review');
const terms = require('./local-v1-license-terms');

function projectPack(pack, policy) {
  const visible = review.enabled(policy) ? {...pack} : review.stripReview(pack);
  if (!terms.enabled(policy, pack)) delete visible.localV1LicenseTerms;
  return visible;
}

// LOCAL may switch modes, but the legacy writer must never append to the signed V1 ledger.
function preV1Store(policy, dataDir) {
  if (policy?.environment !== 'local' || policy.mode !== 'PRE_V1') return undefined;
  const legacyDir = path.join(dataDir, 'pre-v1-licenses');
  const legacyFile = path.join(legacyDir, 'license-evidence.json');
  const original = path.join(dataDir, 'license-evidence.json');
  const backup = original + '.before-v1-hmac.backup';
  let protectedLedger = fs.existsSync(path.join(dataDir, '.license-evidence-v1-local.key')) || fs.existsSync(backup);
  if (!protectedLedger && fs.existsSync(original)) {
    try {
      const rows = JSON.parse(fs.readFileSync(original, 'utf8'));
      protectedLedger = !Array.isArray(rows) || rows.some(row => row?.recordType === 'V1_LOCAL_EVIDENCE_JOURNAL');
    } catch { protectedLedger = true; }
  }
  if (!protectedLedger && !fs.existsSync(legacyFile)) return undefined;
  if (!fs.existsSync(legacyFile) && fs.existsSync(backup)) {
    const rows = JSON.parse(fs.readFileSync(backup, 'utf8'));
    if (Array.isArray(rows) && !rows.some(row => row?.recordType === 'V1_LOCAL_EVIDENCE_JOURNAL')) {
      fs.mkdirSync(legacyDir, {recursive:true});
      try {fs.copyFileSync(backup, legacyFile, fs.constants.COPYFILE_EXCL);}
      catch (error) {if (error.code !== 'EEXIST') throw error;}
    }
  }
  return new EvidenceStore({environment:'local', dataDir:legacyDir});
}

module.exports = {projectPack, preV1Store};
