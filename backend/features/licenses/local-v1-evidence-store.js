"use strict";

// LOCAL V1 only. One atomic JSON commit contains the projection and its HMAC journal.
// No MongoDB connection, no MAIN/TEST migration, no public certificate in this step.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { EvidenceStore } = require('./license-protection');
const JOURNAL = 'V1_LOCAL_EVIDENCE_JOURNAL';
const ZERO = '0'.repeat(64);
const canonical = value => JSON.stringify(value, function (_key, v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return v;
  return Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]]));
});
const digest = value => crypto.createHash('sha256').update(canonical(value)).digest('hex');
const tokenDigest = raw => crypto.createHash('sha256').update(String(raw ?? '').trim().slice(0,200)).digest('hex');
const fail = message => Object.assign(new Error(message), { code: 'LICENSE_EVIDENCE_INTEGRITY' });
const id = prefix => `${prefix}_${crypto.randomUUID()}`;
const equal = (a,b) => typeof a === 'string' && typeof b === 'string' && Buffer.byteLength(a) === Buffer.byteLength(b) && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

class LocalV1EvidenceStore extends EvidenceStore {
  constructor({ dataDir, secret } = {}) {
    if (!dataDir) throw new Error('LOCAL V1: dataDir obligatoire.');
    super({ environment: 'local', dataDir });
    this.secret = secret == null ? '' : String(secret).trim();
    if (this.secret && Buffer.byteLength(this.secret) < 32) throw fail('EVIDENCE_HMAC_SECRET doit contenir au moins 32 octets.');
    this.keyPath = path.join(dataDir, '.license-evidence-v1-local.key');
    this.lockPath = `${this.filePath}.v1-lock`;
  }
  locked(fn) {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    let fd;
    try { fd = fs.openSync(this.lockPath, 'wx', 0o600); }
    catch (error) { if (error.code === 'EEXIST') throw Object.assign(new Error('Registre LOCAL occupé ou verrou résiduel. Ne pas supprimer un verrou actif.'), {code:'LICENSE_EVIDENCE_BUSY'}); throw error; }
    try { fs.writeFileSync(fd, `${process.pid}\n`); return fn(); }
    finally { fs.closeSync(fd); fs.unlinkSync(this.lockPath); }
  }
  rawRead(allowMissing = false) {
    let raw;
    try { raw = fs.readFileSync(this.filePath, 'utf8'); }
    catch (error) { if (allowMissing && error.code === 'ENOENT') return []; throw error; }
    let rows;
    try { rows = JSON.parse(raw); } catch { throw fail('Registre LOCAL illisible; aucune réinitialisation automatique.'); }
    if (!Array.isArray(rows) || rows.some(r => !r || typeof r !== 'object' || !r.id)) throw fail('Format du registre LOCAL invalide.');
    return rows;
  }
  key() {
    let stored;
    try { stored = JSON.parse(fs.readFileSync(this.keyPath,'utf8')); }
    catch { throw fail('Clé HMAC LOCAL illisible ou manquante.'); }
    if (stored.mode === 'env') {
      if (!this.secret || !equal(digest(this.secret),stored.fingerprint)) throw fail('Clé HMAC LOCAL absente ou différente. Restaurer la clé originale.');
      return this.secret;
    }
    if (stored.mode !== 'generated' || !/^[a-f0-9]{64}$/.test(stored.key || '')) throw fail('Clé HMAC LOCAL invalide.');
    if (this.secret && !equal(this.secret,stored.key)) throw fail('Clé LOCAL déjà initialisée; rotation explicite nécessaire.');
    return stored.key;
  }
  hmac(hash,key) { return crypto.createHmac('sha256',key).update(hash).digest('hex'); }
  split(rows) { return { records: rows.filter(r=>r.recordType!==JOURNAL), events: rows.filter(r=>r.recordType===JOURNAL) }; }
  append(events, action, changes, key) {
    const previous = events.at(-1);
    const body = {recordType:JOURNAL, id:id('evidence_journal'), environment:'local', sequence:events.length+1, previousRecordHash:previous?.recordHash || ZERO, action, changes, createdAt:new Date().toISOString()};
    const recordHash = digest(body);
    events.push({...body,recordHash,signature:this.hmac(recordHash,key)});
  }
  verify(rows,key) {
    const {records,events}=this.split(rows);
    if (!events.length || events[0].action !== 'LEGACY_BASELINE') throw fail('Chaîne HMAC LOCAL manquante.');
    const expected = new Map(); let previous = ZERO;
    for (let i=0;i<events.length;i++) {
      const {recordHash,signature,...body}=events[i];
      if (body.environment!=='local' || body.sequence!==i+1 || body.previousRecordHash!==previous || !equal(digest(body),recordHash) || !equal(this.hmac(recordHash,key),signature)) throw fail('Chaîne HMAC LOCAL altérée.');
      if (!Array.isArray(body.changes) || (i>0 && !['INSERT','UPDATE','CONSUME'].includes(body.action))) throw fail('Événement HMAC invalide.');
      for (const change of body.changes) {
        if (typeof change.id!=='string' || (expected.get(change.id)||null)!==change.beforeHash || !/^[a-f0-9]{64}$/.test(change.afterHash || '')) throw fail('Historique des preuves incohérent.');
        expected.set(change.id,change.afterHash);
      }
      previous=recordHash;
    }
    if (expected.size!==records.length || new Set(records.map(r=>r.id)).size!==records.length || records.some(r=>expected.get(r.id)!==digest(r))) throw fail('Données du registre différentes des preuves signées.');
    return {records,events};
  }
  commit(records,events) {
    const tmp=`${this.filePath}.${crypto.randomUUID()}.tmp`;
    let fd;
    try { fd=fs.openSync(tmp,'wx',0o600); fs.writeFileSync(fd,`${JSON.stringify([...records,...events],null,2)}\n`,'utf8'); fs.fsyncSync(fd); fs.closeSync(fd); fd=undefined; fs.renameSync(tmp,this.filePath); }
    finally { if (fd!==undefined) fs.closeSync(fd); if(fs.existsSync(tmp)) fs.unlinkSync(tmp); }
  }
  async init() {
    this.locked(()=>{
      if (fs.existsSync(this.keyPath)) { this.verify(this.rawRead(),this.key()); return; }
      const rows=this.rawRead(true);
      const {records,events}=this.split(rows);
      if (events.length) throw fail('Clé HMAC historique manquante; restauration requise.');
      if (new Set(records.map(r=>r.id)).size!==records.length || records.some(r=>typeof r.id!=='string' || (r.environment && r.environment!=='local'))) throw fail('Registre historique non LOCAL ou identifiants invalides.');
      if (fs.existsSync(this.filePath)) {
        const backup = `${this.filePath}.before-v1-hmac.backup`;
        if (!fs.existsSync(backup)) {
          fs.copyFileSync(this.filePath,backup,fs.constants.COPYFILE_EXCL);
          fs.chmodSync(backup,0o600);
        }
      }
      const key=this.secret || crypto.randomBytes(32).toString('hex');
      const keyRecord=this.secret?{mode:'env',fingerprint:digest(key)}:{mode:'generated',key};
      fs.writeFileSync(this.keyPath,JSON.stringify(keyRecord),{flag:'wx',mode:0o600});
      // Baseline of observed legacy state, never a claim of prior authentic signatures.
      this.append(events,'LEGACY_BASELINE',records.map(r=>({id:r.id,beforeHash:null,afterHash:digest(r)})),key);
      this.commit(records,events);
    });
  }
  readLocal() { return this.verify(this.rawRead(),this.key()).records; }
  writeLocal() { throw fail('Écriture directe interdite dans le registre V1 LOCAL.'); }
  transaction(action, fn) {
    return this.locked(()=>{
      const key=this.key(); const {records,events}=this.verify(this.rawRead(),key);
      const before=new Map(records.map(r=>[r.id,digest(r)]));
      const result=fn(records);
      const changes=records.filter(r=>before.get(r.id)!==digest(r)).map(r=>({id:r.id,beforeHash:before.get(r.id)||null,afterHash:digest(r)}));
      if (changes.length) { this.append(events,action,changes,key); this.commit(records,events); }
      return result;
    });
  }
  async insert(record) {
    return this.transaction('INSERT',records=>{
      const safe={...record,environment:'local'};
      if (safe.recordType===JOURNAL || !safe.id) throw fail('Type ou identifiant réservé.');
      const existing=safe.uniqueKey && records.find(r=>r.uniqueKey===safe.uniqueKey);
      if (existing) return existing;
      if(records.some(r=>r.id===safe.id)) throw fail('Identifiant de preuve dupliqué.');
      records.push(safe); return safe;
    });
  }
  async updateById(recordId,patch={}) {
    return this.transaction('UPDATE',records=>{
      const i=records.findIndex(r=>r.id===recordId); if(i<0) return null;
      const row=records[i];
      const fields=row.recordType==='LICENSE_ACCEPTANCE'?['firstDownloadId']:row.recordType==='RIGHTS_INCIDENT'?['status','reviewedAt','reviewedBy','reviewNotes']:[];
      if(Object.keys(patch).some(k=>!fields.includes(k))) throw fail('Tentative de modification d’une preuve immuable.');
      if(row.recordType==='LICENSE_ACCEPTANCE' && row.firstDownloadId) return row;
      records[i]={...row,...patch}; return records[i];
    });
  }
  async consumeToken(rawToken) {
    return this.transaction('CONSUME',records=>{
      const hash=tokenDigest(rawToken);
      const i=records.findIndex(r=>r.recordType==='LICENSE_RECEIPT' && r.tokenHash===hash);
      if(i<0) return {ok:false,code:'DOWNLOAD_TOKEN_INVALID'};
      const receipt=records[i]; const expiry=Date.parse(receipt.tokenExpiresAt||'');
      if(!Number.isFinite(expiry)||expiry<=Date.now()) return {ok:false,code:'DOWNLOAD_TOKEN_EXPIRED',receipt};
      if(receipt.deliveredAt || receipt.status!=='PREPARED') return {ok:false,code:'DOWNLOAD_TOKEN_USED',receipt};
      const deliveredAt=new Date().toISOString();
      const next={...receipt,status:'DELIVERED',deliveredAt,accessCount:1}; records[i]=next;
      records.push({recordType:'AUDIT_EVENT',id:id('license_audit'),environment:'local',eventType:'DOWNLOAD_DELIVERED',userId:receipt.userId,accountId:receipt.accountId,artistId:receipt.artistId,packId:receipt.packId,trackId:receipt.trackId,resourceId:receipt.resourceId,downloadId:receipt.downloadId,licenseReceiptId:receipt.licenseReceiptId,createdAt:deliveredAt});
      return {ok:true,receipt:next};
    });
  }
}
module.exports={LocalV1EvidenceStore};
