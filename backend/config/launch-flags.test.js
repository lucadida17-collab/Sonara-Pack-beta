"use strict";
const test = require('node:test');
const assert = require('node:assert/strict');
const { createCommercialPolicy } = require('./commercial-mode');
const { createV2Policy } = require('./v2-mode');
const keys = ['V1_LANCEMENT','V2_LANCEMENT','SONARA_COMMERCIAL_MODE','SONARA_V2_ENABLED'];
function withFlags(v1,v2,fn) {
 const old = keys.map(k=>process.env[k]);
 try {
  for(const k of keys) delete process.env[k];
  if(v1!==undefined) process.env.V1_LANCEMENT=v1;
  if(v2!==undefined) process.env.V2_LANCEMENT=v2;
  process.env.SONARA_COMMERCIAL_MODE='COMMERCIAL';
  process.env.SONARA_V2_ENABLED='true';
  fn();
 } finally {keys.forEach((k,i)=>{if(old[i]===undefined)delete process.env[k];else process.env[k]=old[i];});}
}
for(const environment of ['local','test','main']) {
 for(const [v1,v2] of [[undefined,undefined],['false','false'],['true','false'],['true','true'],['false','true'],['COMMERCIAL','true'],['true','yes']]) {
  test(`${environment}: V1=${v1}, V2=${v2}`,()=>withFlags(v1,v2,()=>{
   const p=createCommercialPolicy({environment});const q=createV2Policy({environment});
   const a=environment!=='main' && v1==='true';const b=a && v2==='true';
   assert.equal(p.paymentsActive,a);assert.equal(p.freeAcquisitionEnabled,!a);assert.equal(q.syncEnabled,b);assert.equal(q.storeEnabled,b);assert.equal(p.storeEnabled,b);
  }));
 }
}
