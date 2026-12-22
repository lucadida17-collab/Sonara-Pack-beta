"use strict";
const {preparedPreviewKey}=require("./private-media");
async function creatorPreviewEdge({track,source,start,duration,sign,exists,generate,upload}) {
  if(typeof sign!=="function")return null;
  const hash=preparedPreviewKey(source,{...track,previewStart:start,previewDuration:duration});
  if(!(await exists(hash))){
    const file=await generate();
    await upload(hash,file);
  }
  const url=sign(hash);
  return url ? {previewUrl:url,duration,delivery:"worker"} : null;
}
module.exports={creatorPreviewEdge};
