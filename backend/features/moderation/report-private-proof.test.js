
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const os=require("node:os");
const {parseReportProof,saveReportProof,readReportProof,proofPath}=require("./report-private-proof");
const {createLicenseProtection}=require("../licenses/license-protection");
const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf5sAAAAASUVORK5CYII=","base64");
test("Preuve fictive : enregistrement privé, intégrité, refus des fichiers non autorisés",()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"sonara-report-fixture-"));
 const proof=parseReportProof({name:"TEST FICTIF.png",type:"image/png",base64:png.toString("base64")});
 const meta=saveReportProof(dir,proof);
 assert.deepEqual(readReportProof(dir,meta),png);
 assert.equal(meta.name,"TEST FICTIF.png");
 assert.throws(()=>parseReportProof({name:"test.html",type:"text/html",base64:png.toString("base64")}));
 assert.throws(()=>parseReportProof({name:"test.pdf",type:"application/pdf",base64:"YWJj"}));
 assert.throws(()=>proofPath(dir,"../secret"));
 assert.throws(()=>parseReportProof({name:"test.png",type:"image/png",base64:"A".repeat(1500000)}));
 fs.writeFileSync(proofPath(dir,meta.id),Buffer.from("modified"));
 assert.throws(()=>readReportProof(dir,meta),/Intégrité/);
});
test("Dossier fictif : réception PENDING puis décision humaine avec conservation de la preuve",async()=>{
 const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),"sonara-report-incident-fixture-"));
 const service=createLicenseProtection({environment:"local",dataDir});
 await service.init();
 const proof=parseReportProof({name:"TEST.png",type:"image/png",base64:png.toString("base64")});
 const meta=saveReportProof(path.join(dataDir,"private"),proof);
 const item=await service.createIncident({incidentType:"CONTENT_ID_CLAIM",packId:"TEST-FICTIF",reporterAccountId:"test-reporter",artistId:"test-artist",reason:"Test fictif sans aucun manquement réel",externalPlatform:"YouTube TEST FICTIF",externalUrl:"https://example.invalid/test",reportProof:meta});
 assert.equal(item.status,"PENDING");assert.deepEqual(item.reportProof,meta);
 assert.equal(Object.hasOwn(item.reportProof,"bytes"),false);
 const reviewed=await service.reviewIncident(item.incidentId,{status:"UNDER_REVIEW",reviewedBy:"founder",reviewNotes:"Demande de précision fictive"});
 assert.equal(reviewed.status,"UNDER_REVIEW");
 const rejected=await service.reviewIncident(item.incidentId,{status:"REJECTED",reviewedBy:"founder",reviewNotes:"Simulation uniquement, aucune sanction"});
 assert.equal(rejected.status,"REJECTED");assert.deepEqual(rejected.reportProof,meta);
 assert.deepEqual(readReportProof(path.join(dataDir,"private"),rejected.reportProof),png);
});
