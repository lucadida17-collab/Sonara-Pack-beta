/* Authorisation de navigation : le serveur délivre le jeton de fichier, jamais le catalogue. */
(() => {
  "use strict";
  const ENTRY = "sonaraDownloadEntryV1";
  const CHECKOUT = "sonaraDownloadCheckoutV1";
  const AGE = 14 * 60 * 1000;
  const denied = () => new Error("Accès au téléchargement refusé. Retournez sur Sonara Pack et utilisez le bouton Télécharger ou Acheter.");
  const target = (url) => {
    const u = new URL(url, location.href);
    if (u.origin !== location.origin || !["/app/pages/catalog/download.html", "/app/pages/user/library/download.html"].includes(u.pathname)) throw denied();
    const packId = u.searchParams.get("id") || "";
    const trackId = u.searchParams.get("trackId") || "";
    const resourceId = u.searchParams.get("resourceId") || "";
    if (!packId || (trackId && resourceId)) throw denied();
    return {u, packId, trackId, resourceId};
  };
  const same = (a,b) => ["packId","trackId","resourceId"].every(k => String(a?.[k] || "") === String(b?.[k] || ""));
  const user = () => { const p=JSON.parse(localStorage.getItem("sonaraProfile") || "null"); return String(p?.accountId || p?.id || ""); };
  const validFile = v => /^\/api\/downloads\/file\/[a-f0-9]{64}$/.test(String(v || ""));
  async function post(path, body) {
    const response = await fetch(`${API_URL}${path}`, {method:"POST",cache:"no-store",headers:{"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify(body)});
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.success !== true) throw new Error(data.message || denied().message);
    return data;
  }
  async function prepare(t, acceptanceId = "") {
    const userId=user(); if (!userId) throw denied();
    const data = await post("/api/downloads/prepare", {userId,packId:t.packId,trackId:t.trackId||null,resourceId:t.resourceId||null,acceptanceId:acceptanceId||null});
    if (!validFile(data.fileUrl)) throw denied();
    return data.fileUrl;
  }
  let navigating = false;
  async function navigate(url) {
    if (navigating) return;
    navigating = true;
    try {
      const t=target(url), accountId=user();
      const fileUrl=await prepare(t,t.u.searchParams.get("acceptanceId")||"");
      if (user() !== accountId) throw denied();
      sessionStorage.setItem(ENTRY, JSON.stringify({accountId,packId:t.packId,trackId:t.trackId,resourceId:t.resourceId,fileUrl,at:Date.now()}));
      location.assign(t.u.href);
    } catch (e) { navigating=false; throw e; }
  }
  function setCheckout(purchase, sessionId) {
    if (!/^cs_(?:test|live)_[A-Za-z0-9_]+$/.test(String(sessionId||""))) throw denied();
    sessionStorage.setItem(CHECKOUT, JSON.stringify({accountId:String(purchase.userId),packId:String(purchase.packId),trackId:String(purchase.trackId||""),resourceId:String(purchase.resourceId||""),sessionId:String(sessionId),at:Date.now()}));
  }
  async function take(url=location.href) {
    const t=target(url), accountId=user(); if(!accountId) throw denied();
    const sessionId=t.u.searchParams.get("session_id");
    if(sessionId) {
      const p=JSON.parse(sessionStorage.getItem(CHECKOUT)||"null");
      if(!p || p.accountId!==accountId || !same(p,t) || p.sessionId!==sessionId || Date.now()-p.at>24*60*60*1000) throw denied();
      const data=await post("/api/stripe/confirm-checkout-session",{sessionId,userId:accountId,packId:t.packId,trackId:t.trackId||null,resourceId:t.resourceId||null});
      if(data.paymentStatus!=="paid" || !same(data,t) || user()!==accountId) throw denied();
      const fileUrl=await prepare(t,data.acceptanceId||"");
      sessionStorage.removeItem(CHECKOUT);
      return fileUrl;
    }
    const p=JSON.parse(sessionStorage.getItem(ENTRY)||"null");
    if(!p || p.accountId!==accountId || !same(p,t) || !validFile(p.fileUrl) || !Number.isFinite(p.at) || Date.now()-p.at>AGE || p.at>Date.now()) throw denied();
    sessionStorage.removeItem(ENTRY);
    return p.fileUrl;
  }
  window.SonaraDownloadEntry=Object.freeze({navigate,take,setCheckout});
})();
