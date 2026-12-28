const enc = new TextEncoder();
const origins = new Set(['https://sonarapack.com','https://www.sonarapack.com']);
const MAX_TTL = 300;
const dec = new TextDecoder('utf-8', {fatal:true});
function fullAudioKeyAllowed(key) {
  if (typeof key !== 'string' || !key || key.length > 512 || key.includes('..') || /[\x00-\x1f?#\\]/.test(key)) return false;
  return /^derived\/listening-v1\/[a-f0-9]{64}\.mp3$/.test(key) ||
    /^(?:tracks\/audio\/)?[^/]+\.(?:mp3|wav|flac|ogg|m4a|aac|aiff?)$/i.test(key);
}
function fromBase64Url(value) {
  return Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/')), c => c.charCodeAt(0));
}
function audioType(key) {
  const ext = key.split('.').pop().toLowerCase();
  return ({mp3:'audio/mpeg',wav:'audio/wav',flac:'audio/flac',ogg:'audio/ogg',m4a:'audio/mp4',aac:'audio/aac',aif:'audio/aiff',aiff:'audio/aiff'})[ext] || 'audio/mpeg';
}

const REDEEM_URL = 'https://sonara-pack-beta.onrender.com/api/downloads/edge-redeem';
function imageKeyAllowed(key) {
  return typeof key === 'string' && key.length <= 512 && !key.includes('..') &&
    !/[\x00-\x1f?#\\]/.test(key) && /\.(?:png|jpe?g|webp|gif|avif)$/i.test(key) &&
    /^(?:(?:profiles|packs\/covers|tracks\/covers|resources\/covers)\/)?[^/.][^/]*$/i.test(key);
}
function zipKeyAllowed(key) {
  return typeof key === 'string' && key.length <= 512 && !key.includes('..') &&
    !/[\x00-\x1f?#\\]/.test(key) && /^zips\/[^/]+(?:\/[^/]+)*\.zip$/i.test(key);
}
function imageType(key) {
  return ({png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',gif:'image/gif',avif:'image/avif'})[key.split('.').pop().toLowerCase()];
}
async function edgeMac(secret, purpose, value, expires, signature) {
  const key = await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
  const payload = enc.encode(`sonara-main-${purpose}-v1\n${value}\n${expires}`);
  if (signature !== undefined) {
    if (!/^[a-f0-9]{64}$/.test(signature)) return false;
    return crypto.subtle.verify('HMAC',key,Uint8Array.from(signature.match(/../g),v=>parseInt(v,16)),payload);
  }
  return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,payload)),v=>v.toString(16).padStart(2,'0')).join('');
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin');
    const headers = new Headers({'Cache-Control':'private, no-store', 'X-Content-Type-Options':'nosniff', 'Referrer-Policy':'no-referrer', 'Vary':'Origin'});
    if (origin && origins.has(origin)) {
      headers.set('Access-Control-Allow-Origin', origin);
      headers.set('Access-Control-Expose-Headers','Content-Range, Accept-Ranges, Content-Length');
    }
    const reply = (status, message) => new Response(request.method === 'HEAD' ? null : message, {status, headers});
    const publicImage = /^\/image\//.test(url.pathname);
    if (publicImage) headers.set('Access-Control-Allow-Origin','*');
    if (origin && !origins.has(origin) && !publicImage) return reply(403,'Forbidden');
    if (request.method === 'OPTIONS') {
      headers.set('Access-Control-Allow-Methods','GET, HEAD, OPTIONS');
      headers.set('Access-Control-Allow-Headers','Range');
      return reply(204,null);
    }
    if (!['GET','HEAD'].includes(request.method)) return reply(405,'Method not allowed');
    const bucket = env['Audio-Sonara'];
    const secret = env.AUDIO_SONARA_SECRET;
    if (!bucket || !/^[a-f0-9]{64}$/i.test(secret || '')) return reply(503,'Service unavailable');
    if (url.pathname === '/health') {
      headers.set('Content-Type','application/json');
      return reply(200,JSON.stringify({service:'sonara-audio-main',ready:true,mode:env.AUDIO_SONARA_FULL_ENABLED === 'true' ? 'signed-preview-and-full' : 'signed-preview',mediaEdge:env.AUDIO_SONARA_MEDIA_EDGE_ENABLED === 'true'}));
    }
    const image = /^\/image\/([A-Za-z0-9_-]{1,2048})$/.exec(url.pathname);
    const download = /^\/download\/([a-f0-9]{64})$/.exec(url.pathname);
    if (image || download) {
      if (env.AUDIO_SONARA_MEDIA_EDGE_ENABLED !== 'true') return reply(403,'Forbidden');
      const exp=url.searchParams.get('exp') || '';
      const now=Math.floor(Date.now()/1000);
      if (!/^\d{10}$/.test(exp) || Number(exp)<=now || Number(exp)>now+MAX_TTL ||
          !await edgeMac(secret,image?'image':'download',(image||download)[1],exp,url.searchParams.get('sig')||'')) return reply(403,'Forbidden');
      try {
        if (image) {
          const key=dec.decode(fromBase64Url(image[1]));
          if (!imageKeyAllowed(key)) return reply(403,'Forbidden');
          const metadata=await bucket.head(key);
          const mime=imageType(key);
          // Never deliver any non-image masquerading as artwork.
          if (!metadata || !mime || metadata.httpMetadata?.contentType?.toLowerCase() !== mime) return reply(404,'Not found');
          headers.set('Content-Type',mime);
          headers.set('Cache-Control','public, max-age=3600');
          headers.set('Content-Length',String(metadata.size));
          if (metadata.httpEtag) headers.set('ETag',metadata.httpEtag);
          if (request.method==='HEAD') return reply(200,null);
          const object=await bucket.get(key);
          if (!object || object.httpMetadata?.contentType?.toLowerCase() !== mime) {
            headers.set('Cache-Control','private, no-store'); headers.delete('Content-Length'); return reply(404,'Not found');
          }
          return new Response(object.body,{status:200,headers});
        }
        // Never consume a one-use download on HEAD/Range probes.
        if (request.method!=='GET' || request.headers.has('Range')) return reply(405,'Method not allowed');
        const token=download[1], redeemExp=String(Math.floor(Date.now()/1000)+20);
        const sig=await edgeMac(secret,'redeem',token,redeemExp);
        // Fixed MAIN endpoint; no user-controlled upstream.
        const redemption=await fetch(REDEEM_URL,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify({token,exp:redeemExp,sig})});
        if (!redemption.ok) return reply([403,404,410].includes(redemption.status)?redemption.status:503,'Download unavailable');
        const grant=await redemption.json();
        if (!zipKeyAllowed(grant.key) || !/^[a-zA-Z0-9._-]{1,104}\.zip$/i.test(grant.name||'') ||
            !Number.isSafeInteger(grant.size) || grant.size<1) return reply(503,'Download unavailable');
        const object=await bucket.get(grant.key);
        if (!object || object.size!==grant.size) return reply(503,'Download unavailable');
        headers.set('Content-Type','application/zip');
        headers.set('Content-Disposition',`attachment; filename="${grant.name}"`);
        headers.set('Content-Length',String(object.size));
        return new Response(object.body,{status:200,headers});
      } catch {return reply(503,'Service unavailable');}
    }
    const preview = /^\/preview\/([a-f0-9]{64})$/.exec(url.pathname);
    const full = /^\/full\/([A-Za-z0-9_-]{38,1000})$/.exec(url.pathname);
    if (!preview && !full) return reply(404,'Not found');
    if (full && env.AUDIO_SONARA_FULL_ENABLED !== 'true') return reply(403,'Forbidden');
    const exp = url.searchParams.get('exp') || '';
    const now = Math.floor(Date.now()/1000);
    if (!/^\d{10}$/.test(exp) || Number(exp) <= now || Number(exp) > now + MAX_TTL) return reply(403,'Forbidden');
    let objectKey;
    // Authenticate before touching R2. The full capability encrypts the object key.
    try {
      if (preview) {
        const sig = url.searchParams.get('sig') || '';
        if (!/^[a-f0-9]{64}$/.test(sig)) return reply(403,'Forbidden');
        const key = await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);
        const valid = await crypto.subtle.verify('HMAC',key,Uint8Array.from(sig.match(/../g),v=>parseInt(v,16)),enc.encode(`sonara-main-preview-v1\n${preview[1]}\n${exp}`));
        if (!valid) return reply(403,'Forbidden');
        objectKey = `derived/previews-v2/${preview[1]}.mp3`;
      } else {
        const token = fromBase64Url(full[1]);
        const rawKey = await crypto.subtle.digest('SHA-256', enc.encode('sonara-main-full-v1\0' + secret));
        const key = await crypto.subtle.importKey('raw',rawKey,{name:'AES-GCM'},false,['decrypt']);
        const clear = await crypto.subtle.decrypt({name:'AES-GCM',iv:token.slice(0,12),additionalData:enc.encode(`sonara-main-full-v1\n${exp}`),tagLength:128},key,token.slice(12));
        objectKey = dec.decode(clear);
        if (!fullAudioKeyAllowed(objectKey)) return reply(403,'Forbidden');
      }
    } catch { return reply(403,'Forbidden'); }
    try {
      headers.set('Content-Type',audioType(objectKey));
      headers.set('Accept-Ranges','bytes');
      const range = request.headers.get('Range');
      if (request.method === 'HEAD' || range) {
        const info = await bucket.head(objectKey);
        if (!info) return reply(404,'Not found');
        const size = info.size;
        if (request.method === 'HEAD') { headers.set('Content-Length',String(size)); return reply(200,null); }
        const parts = /^bytes=(\d*)-(\d*)$/.exec(range);
        const invalid = () => {headers.set('Content-Range',`bytes */${size}`);return reply(416,null);};
        if (!parts || (!parts[1] && !parts[2]) || size <= 0) return invalid();
        let start,end;
        if (!parts[1]) {
          const suffix=Number(parts[2]);
          if (!Number.isSafeInteger(suffix) || suffix <= 0) return invalid();
          start=Math.max(0,size-suffix);end=size-1;
        } else {
          start=Number(parts[1]);end=parts[2]?Number(parts[2]):size-1;
          if (!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>=size||end<start) return invalid();
          end=Math.min(end,size-1);
        }
        const object=await bucket.get(objectKey,{range:{offset:start,length:end-start+1}});
        if (!object) return reply(404,'Not found');
        headers.set('Content-Range',`bytes ${start}-${end}/${size}`);
        headers.set('Content-Length',String(end-start+1));
        return new Response(object.body,{status:206,headers});
      }
      const object=await bucket.get(objectKey);
      if (!object) return reply(404,'Not found');
      headers.set('Content-Length',String(object.size));
      return new Response(object.body,{status:200,headers});
    } catch {return reply(503,'Service unavailable');}
  }
};
