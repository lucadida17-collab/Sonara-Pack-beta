'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {projectPack,preV1Store}=require('./local-v1-license-scope');
const {LocalV1EvidenceStore}=require('./local-v1-evidence-store');
const pre={environment:'local',mode:'PRE_V1'}, v1={environment:'local',mode:'COMMERCIAL'};
test('Phase 1 metadata is available in LOCAL V1 only, without mutating a pack',()=>{
  const pack={id:'p',contentType:'audio',license:{name:'Legacy'},localV1LicenseTerms:{pack:'1_year'},localV1LicenseReview:{id:'r'},requiresLicenseReview:true,localV1LicenseReviewDecision:{status:'approved'}};
  assert.deepEqual(projectPack(pack,v1),pack);
  for(const policy of [pre,{environment:'main',mode:'PRE_V1'},{environment:'test',mode:'COMMERCIAL'}]){
    assert.deepEqual(projectPack(pack,policy),{id:'p',contentType:'audio',license:{name:'Legacy'}});
  }
  assert.equal(pack.localV1LicenseTerms.pack,'1_year');
});
test('LOCAL Pre-V1 uses its old records without writing the signed LOCAL V1 journal',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sonara-license-gates-'));
  const f=path.join(dir,'license-evidence.json');
  const old={id:'legacy',recordType:'LICENSE_ACCEPTANCE',environment:'local'};
  fs.writeFileSync(f,JSON.stringify([old]));
  assert.equal(preV1Store(pre,dir),undefined);
  const signed=new LocalV1EvidenceStore({dataDir:dir});await signed.init();
  await signed.insert({id:'new-v1',recordType:'LICENSE_PAID_GRANT'});const reference=fs.readFileSync(f,'utf8');
  const legacy=preV1Store(pre,dir);assert.notEqual(legacy.filePath,f);await legacy.init();
  assert.deepEqual(legacy.readLocal(),[old]);
  await legacy.insert({id:'new-pre',recordType:'LICENSE_ACCEPTANCE'});
  assert.equal(fs.readFileSync(f,'utf8'),reference);
  assert.deepEqual(signed.readLocal().map(r=>r.id),['legacy','new-v1']);
  assert.equal(preV1Store(v1,dir),undefined);
});
