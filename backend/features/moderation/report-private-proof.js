const fs=require("node:fs");
const path=require("node:path");
const crypto=require("node:crypto");
const LIMIT=1024*1024;
function parseReportProof(value){
  if(value==null) return null;
  if(typeof value!=="object" || typeof value.base64!=="string" || value.base64.length>Math.ceil(LIMIT/3)*4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value.base64)) throw Error("Justificatif invalide (1 Mo maximum).");
  const bytes=Buffer.from(value.base64,"base64");
  if(!bytes.length || bytes.length>LIMIT || bytes.toString("base64")!==value.base64) throw Error("Justificatif invalide (1 Mo maximum).");
  const png=bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  const jpeg=bytes[0]===255 && bytes[1]===216 && bytes[2]===255;
  const pdf=bytes.subarray(0,5).toString()==="%PDF-";
  const type=png?"image/png":jpeg?"image/jpeg":pdf?"application/pdf":"";
  if(!type || value.type!==type) throw Error("Justificatif : PNG, JPG ou PDF uniquement.");
  const ext=png?".png":jpeg?".jpg":".pdf";
  const name=String(value.name||"justificatif").replace(/[^a-zA-Z0-9_. -]/g,"_").slice(0,90).replace(/\.[^.]+$/,"")||"justificatif";
  const id=crypto.randomBytes(20).toString("hex");
  return {bytes,meta:{id,name:name+ext,type,size:bytes.length,sha256:crypto.createHash("sha256").update(bytes).digest("hex")}};
}
function proofPath(dir,id){if(!/^[a-f0-9]{40}$/.test(String(id)))throw Error("Justificatif invalide.");return path.join(dir,id+".bin");}
function saveReportProof(dir,proof){if(!proof)return null;fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(proofPath(dir,proof.meta.id),proof.bytes,{flag:"wx",mode:0o600});return proof.meta;}
function readReportProof(dir,meta){if(!meta||!meta.id)throw Error("Justificatif introuvable.");const bytes=fs.readFileSync(proofPath(dir,meta.id));if(bytes.length!==meta.size||crypto.createHash("sha256").update(bytes).digest("hex")!==meta.sha256)throw Error("Intégrité du justificatif non confirmée.");return bytes;}
module.exports={parseReportProof,saveReportProof,readReportProof,proofPath,LIMIT};
