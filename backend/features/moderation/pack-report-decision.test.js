const test=require("node:test");
const assert=require("node:assert/strict");
const {decide,locked}=require("./pack-report-decision");
const pack={id:"test-pack",artistId:"test-artist",status:"approved",tracks:[{id:"test-track"}],license:{version:1},publishedAt:"2026-01-01"};
const incident={incidentId:"test-incident",packId:"test-pack",reportedAccountId:"test-artist",status:"CONFIRMED"};
const reason="Motif fictif de validation locale.";
test("suspension et interdiction retirent le pack en préservant fichiers et licence",()=>{
 const suspended=decide(pack,incident,"suspend",reason);
 assert.equal(locked(suspended),true);assert.equal(suspended.status,"rejected");assert.equal(suspended.canResubmit,false);assert.deepEqual(suspended.tracks,pack.tracks);assert.deepEqual(suspended.license,pack.license);
 const banned=decide(suspended,incident,"ban",reason);
 assert.equal(banned.packRightsModeration.state,"banned");assert.equal(locked(banned),true);
 assert.throws(()=>decide(banned,incident,"restore",reason));
 const restored=decide(suspended,incident,"restore",reason);assert.equal(restored.status,"approved");assert.equal(locked(restored),false);assert.equal(restored.publishedAt,pack.publishedAt);
});
test("une décision ne s’applique jamais à un autre pack ni sans confirmation humaine",()=>{
 assert.throws(()=>decide(pack,{...incident,packId:"other"},"ban",reason));
 assert.throws(()=>decide(pack,{...incident,status:"PENDING"},"ban",reason));
 assert.throws(()=>decide(pack,{...incident,reportedAccountId:"another"},"ban",reason));
 assert.throws(()=>decide(pack,incident,"ban","court"));
 assert.equal(pack.status,"approved");
 assert.equal(locked(decide(pack,incident,"keep",reason)),false);
});
