/* V1 LOCAL license validation: shared by the browser and the server. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.SonaraLocalLicenseValidation = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const messages = {
    NO_PERMISSION: "Sélectionnez au moins une utilisation autorisée.",
    NO_RESTRICTION: "Sélectionnez au moins une utilisation interdite.",
    COMMERCIAL_PERMISSION_CONFLICT: "Les projets commerciaux doivent être autorisés pour permettre les publicités, la monétisation ou le travail client.",
    DUPLICATE_CUSTOM_CLAUSE: "Une même clause ne peut pas être autorisée et interdite.",
    INVALID: "Vérifiez les autorisations et interdictions de la licence : elles se contredisent."
  };
  const clean = value => String(value).replace(/\r\n?/g,"\n").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0,180);
  const normal = value => clean(value).normalize("NFKC").trim().replace(/\s+/gu," ").toLowerCase();
  function clauses(values) {
    const result = [], seen = new Set();
    for (const raw of Array.isArray(values) ? values : String(values || "").split(/\n|;/)) {
      const clause=clean(raw), key=clause.toLocaleLowerCase("fr");
      if (!clause || seen.has(key)) continue;
      seen.add(key);result.push(clause);if(result.length>=12)break;
    }
    return result;
  }
  function issues(license) {
    const p = license.permissions || {}, r = license.restrictions || {}, result = [];
    if (!Object.values(p).some(v => v === true)) result.push({code:"NO_PERMISSION"});
    if (!Object.values(r).some(v => v === true)) result.push({code:"NO_RESTRICTION"});
    if (!p.commercialProjects) for (const key of ["advertising","monetization","clientWork"]) {
      if(p[key])result.push({code:"COMMERCIAL_PERMISSION_CONFLICT",fields:["commercialProjects",key]});
    }
    const forbidden=new Set(clauses(license.customRestrictions).map(normal));
    for(const clause of clauses(license.customPermissions))if(forbidden.has(normal(clause)))result.push({code:"DUPLICATE_CUSTOM_CLAUSE",clause});
    return result;
  }
  function messageList(list) {return [...new Set(list.map(issue => messages[issue.code] || messages.INVALID))];}
  function show(form, list, scroll=false) {
    const box=form?.querySelector("[data-local-license-errors]");if(!box)return;
    const texts=messageList(list);
    // Preserve French source strings for SonaraI18n; exact translation only.
    if (box.dataset.source !== JSON.stringify(texts)) {
      box.dataset.source=JSON.stringify(texts);
      box.replaceChildren(...texts.map(text=>{const p=document.createElement("p");p.textContent=text;return p;}));
    }
    box.hidden=!texts.length;
    if(texts.length){globalThis.SonaraI18n?.refresh?.();if(scroll)box.scrollIntoView({block:"center",behavior:"smooth"});}
  }
  return {issues,messageList,show};
});
