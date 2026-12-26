const test = require('node:test');
const assert = require('node:assert/strict');
const human = require('./human-creation');

test('publication humaine obligatoire', () => {
  const denied = human.validateCreationProcess({ humanCreationConfirmed: false });
  assert.equal(denied.valid, false);
  assert.equal(denied.code, 'HUMAN_CREATION_DECLARATION_REQUIRED');
  const accepted = human.validateCreationProcess({ humanCreationConfirmed: true, aiAssistanceUsed: true, aiAssistanceType: 'mastering' });
  assert.equal(accepted.valid, true);
  assert.equal(accepted.value.aiAssistanceType, 'mastering');
});

test('les signaux techniques sont non conclusifs et ne décident jamais', () => {
  const signals = human.buildTechnicalSignals({
    creationProcess: { humanCreationConfirmed: true, instruments: ['Piano'], plugins: ['Kontakt'] },
    creationEvidence: [{ kind: 'midi', midiAnalysis: { noteCount: 840, velocityVariety: 17, notes: [{ note: 60, velocity: 80 }] } }],
    tracks: [{ duration: 120 }]
  });
  assert.equal(signals.automaticDecision, false);
  assert.equal(signals.label, 'Signal de détection automatique — non conclusif');
  assert.equal(signals.midiNoteCount, 840);
  assert.equal(signals.midiVelocityVariety, 17);
});

test('les données privées sont retirées du pack public', () => {
  const publicPack = human.publicPackWithoutPrivateEvidence({ id:'p1', title:'x', creationProcess:{daw:'FL Studio'}, creationEvidence:[{storageKey:'secret'}], humanModeration:{internalNote:'private'}, technicalModerationSignals:{x:1} });
  assert.equal(publicPack.title, 'x');
  assert.equal('creationProcess' in publicPack, false);
  assert.equal('creationEvidence' in publicPack, false);
  assert.equal('humanModeration' in publicPack, false);
});


test('justificatifs : fichiers réels et catégories requises, pas de simple déclaration',()=>{
  const doc = (i,name='preuve.pdf',size=50)=>({fieldname:'creationEvidence_'+i,originalname:name,size});
  const run = (kinds,files,contentType='audio',thirdParty=false)=>human.validateRightsEvidence({contentType,creationEvidenceKinds:kinds,tracks:thirdParty?[{rightsInfo:{status:'third_party'}}]:[]},files);
  const kinds=['project','rights_authorization','content_id_studio'];
  const files=[doc(0,'projet.flp'),doc(1),doc(2,'studio.png')];
  assert.equal(run(kinds,files).valid,true);
  assert.equal(run(['project','rights_authorization','content_id_distributor'],files).valid,true);
  assert.equal(run(kinds,files.slice(0,2)).code,'RIGHTS_EVIDENCE_INVALID');
  assert.equal(run(['project','rights_authorization'],files.slice(0,2)).code,'CONTENT_ID_EVIDENCE_REQUIRED');
  assert.equal(run(['project','content_id_studio'],files.slice(0,2),'audio',true).code,'RIGHTS_EVIDENCE_REQUIRED');
  assert.equal(run(['content_id_studio'],[doc(0)]).valid,true);
  assert.equal(run(['rights_authorization','content_id_studio'],[doc(0),doc(1)],'audio',true).valid,true);
  assert.equal(run(kinds,[files[0],files[1],doc(2,'preuve.mp3')]).code,'RIGHTS_EVIDENCE_FORMAT');
  assert.equal(run(kinds,[files[0],files[1],doc(3,'preuve.pdf')]).code,'RIGHTS_EVIDENCE_INVALID');
  assert.equal(run(kinds,[files[0],files[1],doc(2,'preuve.pdf',0)]).code,'RIGHTS_EVIDENCE_INVALID');
  assert.equal(run(['project','rights_authorization'],files.slice(0,2),'midi').valid,true);
});

test("inédit jamais distribué : sans justificatif Content ID, déclaration obligatoire et droits tiers conservés",()=>{
 const doc=(i)=>({fieldname:"creationEvidence_"+i,originalname:"preuve.pdf",size:50});
 const p={contentType:"audio",creationProcess:human.normalizeCreationProcess({humanCreationConfirmed:true,distributionStatus:"never_distributed"}),content_id_attestation:true,creationEvidenceKinds:[],tracks:[{rightsInfo:{status:"controlled",management:"none"}}]};
 assert.equal(p.creationProcess.distributionStatus,"never_distributed");
 assert.equal(human.validateRightsEvidence(p,[]).valid,true);
 assert.equal(human.validateRightsEvidence({...p,content_id_attestation:false},[]).code,"CONTENT_ID_DISTRIBUTION_CONFLICT");
 assert.equal(human.validateRightsEvidence({...p,tracks:[{rightsInfo:{status:"third_party"}}]},[]).code,"RIGHTS_EVIDENCE_REQUIRED");
 assert.equal(human.validateRightsEvidence({...p,tracks:[{rightsInfo:{management:"distributor"}}]},[]).code,"CONTENT_ID_DISTRIBUTION_CONFLICT");
 assert.equal(human.validateRightsEvidence({...p,creationEvidenceKinds:["rights_authorization"],tracks:[{rightsInfo:{status:"third_party"}}]},[doc(0)]).valid,true);
 const distributed={...p,creationProcess:{...p.creationProcess,distributionStatus:"distributed"}};
 assert.equal(human.validateRightsEvidence(distributed,[]).code,"CONTENT_ID_EVIDENCE_REQUIRED");
 assert.equal(human.validateRightsEvidence({...distributed,creationEvidenceKinds:["content_id_studio"]},[doc(0)]).code,"CONTENT_ID_EVIDENCE_REQUIRED");
 assert.equal(human.validateRightsEvidence({...distributed,creationEvidenceKinds:["content_id_distributor"]},[doc(0)]).valid,true);
 assert.equal(human.validateRightsEvidence({...p,creationProcess:{...p.creationProcess,distributionStatus:"invalid"}},[]).code,"CONTENT_ID_EVIDENCE_REQUIRED");
});
