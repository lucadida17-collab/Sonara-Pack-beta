"use strict";
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
async function main(){
 const [file,format]=process.argv.slice(2);
 if(!["pdf","png","jpeg","webp"].includes(format))throw Error("unsupported");
 const b=fs.readFileSync(file);if(b.length>20*1024*1024)throw Error("size");
 const canvas=require("@napi-rs/canvas");
 globalThis.DOMMatrix??=canvas.DOMMatrix;globalThis.ImageData??=canvas.ImageData;globalThis.Path2D??=canvas.Path2D;
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"sonara-ocr-data-"));let worker;
 try{
  async function recognize(image){
   if(!worker){
    for(const lang of ["eng","fra"]){
     const root=path.dirname(require.resolve("@tesseract.js-data/"+lang+"/package.json"));
     fs.copyFileSync(path.join(root,"4.0.0_best_int",lang+".traineddata.gz"),path.join(dir,lang+".traineddata.gz"));
    }
    const {createWorker}=require("tesseract.js");
    worker=await createWorker(["eng","fra"],1,{langPath:dir,cacheMethod:"none",gzip:true,logger:()=>{}});
   }
   const result=await worker.recognize(image);
   return String(result.data.text||"");
  }
  async function ocrImage(bytes){
    const dimensions=require("image-size").imageSize(bytes);
    if(!dimensions.width||!dimensions.height||dimensions.width*dimensions.height>10000000)throw Error('image dimensions');
    const img=await canvas.loadImage(bytes);
    if(!img.width||!img.height||img.width*img.height>16e6)throw Error("image dimensions");
    const scale=Math.min(1,1800/Math.max(img.width,img.height));
    const surface=canvas.createCanvas(Math.max(1,Math.round(img.width*scale)),Math.max(1,Math.round(img.height*scale)));
    const ctx=surface.getContext("2d");ctx.fillStyle="#fff";ctx.fillRect(0,0,surface.width,surface.height);ctx.drawImage(img,0,0,surface.width,surface.height);
    return recognize(surface.toBuffer("image/png"));
  }
  let pages=[],totalPages=1;
  if(format==="pdf"){
   const pdfjs=await import("pdfjs-dist/legacy/build/pdf.mjs");
   const task=pdfjs.getDocument({data:new Uint8Array(b),isEvalSupported:false,useSystemFonts:false,maxImageSize:4e6,stopAtErrors:true,disableFontFace:true});
   const doc=await task.promise;totalPages=doc.numPages;
   try{for(let i=1;i<=Math.min(3,totalPages);i++){
    const page=await doc.getPage(i);
    try{
     const content=await page.getTextContent();
     let text=content.items.map(x=>typeof x.str==="string"?x.str+(x.hasEOL?"\n":" "):"").join("");
     if(text.trim().length<12){
      const size=page.getViewport({scale:1}), scale=Math.min(2,1800/Math.max(size.width,size.height)),viewport=page.getViewport({scale});
      const surface=canvas.createCanvas(Math.ceil(viewport.width),Math.ceil(viewport.height));
      await page.render({canvasContext:surface.getContext("2d"),viewport}).promise;
      text=await recognize(surface.toBuffer("image/png"));
     }pages.push(text);
    }finally{page.cleanup();}
   }}finally{await task.destroy();}
  }else pages=[await ocrImage(b)];
  process.stdout.write(JSON.stringify({text:pages.join("\n").slice(0,40000),pagesRead:pages.length,totalPages,engine:"server_ocr_offline"}));
 }finally{if(worker)await worker.terminate().catch(()=>{});fs.rmSync(dir,{recursive:true,force:true});}
}
main().catch(()=>{process.exitCode=1;});
