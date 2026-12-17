/* Sonara Verify: local, account-library export. No new request or certificate. */
(() => {
  "use strict";

  const WIDTH = 595, HEIGHT = 842;
  const encoder = new TextEncoder();
  const encode = text => encoder.encode(text);
  const CODE = /^SV1(?:-[0-9A-HJKMNP-TV-Z]{5}){4}$/;

  const COLOR = Object.freeze({
    paper: "#142a4b", title: "#ffffff", ink: "#edf5ff", muted: "#ccdef1", brand: "#b7e7ff",
    accent: "#58d2ff", panel: "#1d3b5f", rule: "#6491ba", divider: "#43739c",
    heading: "#1b3658", stripe: "#172f50", allowed: "#65efa8", forbidden: "#ff9ea9",
    pdfLink: "0.80 0.93 1 rg", pdfCode: "0.92 0.97 1 rg"
  });
  const PRINT = Object.freeze({
    print: true, paper: "#fff", title: "#000", ink: "#000", muted: "#262626", brand: "#000",
    accent: "#4a4a4a", panel: "#fff", rule: "#787878", divider: "#b5b5b5",
    heading: "#f0f0f0", stripe: "#f8f8f8", allowed: "#000", forbidden: "#000",
    pdfLink: "0 g", pdfCode: "0 g"
  });

  function clean(value, max = 240) {
    return typeof value === "string"
      ? value.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ").trim().slice(0, max)
      : "";
  }

  function drawWrapped(ctx, text, y, { size = 14, weight = 400, color = ctx.fillStyle, x = 48, width = 499 } = {}) {
    ctx.fillStyle = color;
    ctx.font = weight + " " + size + "px Arial, 'Segoe UI', sans-serif";
    ctx.textBaseline = "alphabetic";
    const glyphs = Array.from(text);
    let line = "", lastBreak = -1;
    const advance = Math.ceil(size * 1.28);
    function paint(part) {
      ctx.fillText(part.trim(), x, y);
      y += advance;
    }
    for (const glyph of glyphs) {
      if (line && ctx.measureText(line + glyph).width > width) {
        if (lastBreak > 0) {
          paint(line.slice(0, lastBreak));
          line = line.slice(lastBreak + 1);
        } else {
          paint(line);
          line = "";
        }
        lastBreak = line.lastIndexOf(" ");
      }
      if (glyph === " ") lastBreak = line.length;
      line += glyph;
    }
    if (line.trim()) paint(line);
    return y;
  }

  function pageCanvas(theme) {
    const canvas = document.createElement("canvas");
    canvas.width = WIDTH * 2;
    canvas.height = HEIGHT * 2;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("Export graphique indisponible.");
    ctx.scale(2, 2);
    ctx.fillStyle = theme.paper;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    return { canvas, ctx };
  }

  function artwork(data, theme) {
    const { canvas, ctx } = pageCanvas(theme);
    ctx.fillStyle = theme.paper;
    ctx.fillRect(0, 0, WIDTH, 132);
    ctx.fillStyle = theme.accent;
    ctx.fillRect(theme.print ? 48 : 0, 128, theme.print ? 499 : WIDTH, theme.print ? 1 : 4);
    drawWrapped(ctx, "SONARA PACK   /   SONARA VERIFY", 49,
      {size: 12, weight: 700, color: theme.brand});
    drawWrapped(ctx, "Justificatif de licence", 92,
      {size: 29, weight: 700, color: theme.title});

    let y = 172;
    function field(label, value, size = 14) {
      y = drawWrapped(ctx, label, y, {size: 11, weight: 700, color: theme.muted}) + 4;
      if (size > 14) {
        ctx.font = "700 " + size + "px Arial, 'Segoe UI', sans-serif";
        const measured = ctx.measureText(value).width;
        if (measured > 1750) size = Math.max(12, Math.floor(size * 1750 / measured));
      }
      y = drawWrapped(ctx, value, y, {size, weight: 700, color: theme.ink}) + 13;
    }
    field("TITRE DU PACK", data.pack, 20);
    if (data.track !== null) field("TITRE DU MORCEAU", data.track, 18);
    field("ARTISTE", data.artist, 16);
    field("STATUT DE LA LICENCE", data.status);
    if (data.purchase) field("ACQUISITION", data.purchase);
    if (data.firstDownload) field("PREMIER TÉLÉCHARGEMENT ENREGISTRÉ", data.firstDownload);

    const boxTop = Math.max(y + 1, 494);
    if (boxTop > 638) throw new Error("Justificatif trop long pour une page.");
    ctx.fillStyle = theme.panel;
    ctx.fillRect(48, boxTop, 499, 64);
    if (theme.print) { ctx.strokeStyle = theme.rule; ctx.lineWidth = 0.8; ctx.strokeRect(48, boxTop, 499, 64); }
    drawWrapped(ctx, "CODE DE VÉRIFICATION PERMANENT", boxTop + 22,
      {x: 63, size: 11, weight: 700, color: theme.muted});
    drawWrapped(ctx, "Vérifiez ce code sur la page Sonara Verify.", boxTop + 90, {size: 13, weight: 700, color: theme.ink});
    const link = data.verifyUrl ? { y: boxTop + 107, size: Math.min(10,
      Math.floor(49000 / (0.6 * data.verifyUrl.length)) / 100) } : null;
    drawWrapped(ctx, data.note, boxTop + (link ? 126 : 112), {size: 11, color: theme.muted});

    ctx.fillStyle = theme.rule;
    ctx.fillRect(48, 786, 499, 1);
    drawWrapped(ctx, "SONARA VERIFY   •   Vérification du certificat", 807, {size: 10, color: theme.muted});
    return { canvas, codeY: boxTop + 46, link };
  }

  function licenseIcon(ctx, x, y, kind, theme) {
    ctx.strokeStyle = kind === "allowed" ? theme.allowed : theme.forbidden;
    ctx.lineWidth = 1.65;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.arc(x, y, 7, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    if (kind === "allowed") {
      ctx.moveTo(x - 3.2, y);
      ctx.lineTo(x - 1, y + 2.2);
      ctx.lineTo(x + 3.7, y - 2.7);
    } else {
      ctx.moveTo(x - 4.7, y + 4.7);
      ctx.lineTo(x + 4.7, y - 4.7);
    }
    ctx.stroke();
  }

  function licenseAnnex(data, license, theme) {
    const pages = [];
    let ctx, y;
    function page() {
      const surface = pageCanvas(theme);
      pages.push(surface.canvas);
      ctx = surface.ctx;
      ctx.fillStyle = theme.paper;
      ctx.fillRect(0, 0, WIDTH, 116);
      ctx.fillStyle = theme.accent;
      ctx.fillRect(theme.print ? 48 : 0, 112, theme.print ? 499 : WIDTH, theme.print ? 1 : 4);
      drawWrapped(ctx, "SONARA PACK   /   SONARA VERIFY", 36, {size: 11, weight: 700, color: theme.brand});
      drawWrapped(ctx, pages.length === 1 ? "Conditions de la licence" : "Conditions de la licence (suite)",
        74, {size: 25, weight: 700, color: theme.title});
      ctx.fillStyle = theme.rule;
      ctx.fillRect(48, 786, 499, 1);
      drawWrapped(ctx, "SONARA VERIFY   •   Annexe   /   Page " + (pages.length + 1), 807,
        {size: 10, color: theme.muted});
      y = 145;
    }
    function ensure(space) {
      if (y + space > 766) page();
    }
    function paragraph(value, options = {}) {
      const { x = 60, width = 475, size = 12, weight = 400, color = theme.ink } = options;
      for (const raw of value.replace(/\r\n?/g, "\n").split("\n")) {
        const words = raw.split(/[ \t]+/).filter(Boolean);
        if (!words.length) { y += 8; continue; }
        ctx.font = weight + " " + size + "px Arial, 'Segoe UI', sans-serif";
        function line(text) {
          ensure(19);
          drawWrapped(ctx, text, y, {x, width, size, weight, color});
          y += 18;
        }
        let current = "";
        for (const word of words) {
          if (current && ctx.measureText(current + " " + word).width > width) {
            line(current);
            current = "";
          }
          if (ctx.measureText(word).width > width) {
            for (const char of word) {
              if (current && ctx.measureText(current + char).width > width) { line(current); current = ""; }
              current += char;
            }
          } else current += (current ? " " : "") + word;
        }
        if (current) line(current);
      }
    }
    function section(label, fill, ink, icon) {
      ensure(75);
      ctx.fillStyle = fill;
      ctx.fillRect(48, y - 16, 499, 29);
      if (icon) licenseIcon(ctx, 67, y - 2, icon, theme);
      drawWrapped(ctx, label, y + 3, {x: icon ? 81 : 60, width: icon ? 454 : 475, size: 13, weight: 700, color: ink});
      y += 34;
    }
    function list(title, entries, fill, ink, empty, icon) {
      section(title, fill, ink, icon);
      if (!entries.length) paragraph(empty, {color: theme.muted});
      entries.forEach((value, i) => {
        ensure(22);
        if (i) {
          ctx.fillStyle = theme.divider;
          ctx.fillRect(60, y - 13, 475, 1);
        }
        paragraph("•  " + value);
        y += 5;
      });
      y += 12;
    }

    page();
    paragraph(data.track ? data.pack + " / " + data.track : data.pack, {weight: 700, size: 14});
    y += 9;
    if (!license) {
      section("Archive incomplète", theme.panel, theme.ink);
      paragraph("Les conditions de cette acquisition n’ont pas été retrouvées dans les archives. La licence actuellement affichée sur le pack n’est pas reproduite à leur place.");
      return pages;
    }
    section("Cadre de la licence", theme.panel, theme.ink);
    paragraph(license.name + (license.version ? " · version " + license.version : ""), {weight: 700});
    for (const fact of license.facts) paragraph(fact);
    if (license.rule) { y += 5; paragraph(license.rule, {color: theme.muted}); }
    y += 14;
    const columns = [
      {title: "Usages autorisés", icon: "allowed", entries: license.permissions, fill: theme.heading, ink: theme.ink,
        empty: "Aucun usage autorisé n’est indiqué dans cette archive."},
      {title: "Usages interdits", icon: "forbidden", entries: license.restrictions, fill: theme.heading, ink: theme.ink,
        empty: "Aucun usage interdit n’est indiqué dans cette archive."}
    ];
    // Standard licences fit as a comparison table. Longer clauses get full-width,
    // paginated rows instead of being clipped or squeezed into narrow columns.
    const shortTables = columns.every(({entries}) => entries.length && entries.every(value => {
      ctx.font = "400 11px Arial, 'Segoe UI', sans-serif";
      return !value.includes("\n") && ctx.measureText("•  " + value).width <= 221;
    })) && y + 34 + Math.max(...columns.map(column => column.entries.length)) * 20 < 751;
    if (shortTables) {
      const top = y;
      columns.forEach(({title, entries, fill, ink, icon}, index) => {
        const x = 48 + 253 * index;
        ctx.fillStyle = fill;
        ctx.fillRect(x, top - 16, 246, 30);
        licenseIcon(ctx, x + 19, top - 2, icon, theme);
        drawWrapped(ctx, title, top + 3, {x: x + 33, size: 13, weight: 700, width: 201, color: ink});
        entries.forEach((value, row) => {
          const lineY = top + 33 + row * 20;
          if (row % 2 === 0) {
            ctx.fillStyle = theme.stripe;
            ctx.fillRect(x, lineY - 13, 246, 20);
          }
          drawWrapped(ctx, "•  " + value, lineY, {x: x + 12, size: 11, width: 222, color: theme.ink});
        });
      });
      y += 42 + Math.max(...columns.map(column => column.entries.length)) * 20;
    } else {
      columns.forEach(({title, entries, fill, ink, empty, icon}) => list(title, entries, fill, ink, empty, icon));
    }
    if (license.customTerms) {
      section("Conditions particulières", theme.panel, theme.ink);
      paragraph(license.customTerms);
    }
    return pages;
  }

  function pdf(jpegs, code, y, verifyUrl, link, theme) {
    const parts = [], offsets = [];
    let length = 0;
    function add(chunk) {
      const bytes = typeof chunk === "string" ? encode(chunk) : chunk;
      parts.push(bytes);
      length += bytes.byteLength;
    }
    function object(id, ...chunks) {
      offsets[id] = length;
      add(id + " 0 obj\n");
      chunks.forEach(add);
      add("\nendobj\n");
    }
    add("%PDF-1.4\n");
    add(new Uint8Array([37, 226, 227, 207, 211, 10]));
    object(1, "<< /Type /Catalog /Pages 2 0 R >>");
    const pageIds = jpegs.map((_, i) => 4 + 3 * i);
    object(2, "<< /Type /Pages /Kids [" + pageIds.map(id => id + " 0 R").join(" ") +
      "] /Count " + pageIds.length + " >>");
    object(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold >>");
    const linkId = verifyUrl && link ? 4 + 3 * jpegs.length : null;
    const linkY = linkId ? HEIGHT - link.y : 0;
    const linkRect = linkId ? [46, linkY - 4, 50 + Math.ceil(verifyUrl.length * 0.6 * link.size), linkY + 12] : null;
    const linkText = linkId
      ? "BT /Code " + link.size + " Tf " + theme.pdfLink + " 48 " + linkY + " Td (" + verifyUrl + ") Tj ET\n" : "";
    jpegs.forEach((jpeg, i) => {
      const page = pageIds[i], contentId = page + 1, imageId = page + 2;
      object(page, "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources " +
        "<< /XObject << /Art " + imageId + " 0 R >> /Font << /Code 3 0 R >> >> /Contents " + contentId + " 0 R" + (i === 0 && linkId ? " /Annots [" + linkId + " 0 R]" : "") + " >>");
      const content = "q\n595 0 0 842 0 0 cm\n/Art Do\nQ\n" + (i === 0
        ? "BT /Code 15 Tf " + theme.pdfCode + " 63 " + (HEIGHT - y) + " Td (" + code + ") Tj ET\n" + linkText : "");
      object(contentId, "<< /Length " + encode(content).length + " >>\nstream\n", content, "endstream");
      object(imageId, "<< /Type /XObject /Subtype /Image /Width 1190 /Height 1684 /BitsPerComponent 8" +
        " /ColorSpace /DeviceRGB /Filter /DCTDecode /Length " + jpeg.length + " >>\nstream\n", jpeg, "\nendstream");
    });
    if (linkId) object(linkId, "<< /Type /Annot /Subtype /Link /Rect [" + linkRect.join(" ") +
      "] /Border [0 0 0] /A << /S /URI /URI (" + verifyUrl + ") >> >>");
    const xref = length;
    add("xref\n0 " + offsets.length + "\n0000000000 65535 f \n");
    offsets.slice(1).forEach(offset => add(String(offset).padStart(10, "0") + " 00000 n \n"));
    add("trailer\n<< /Size " + offsets.length + " /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF\n");
    return new Blob(parts, {type:"application/pdf"});
  }

  async function create(item, presentation, format = "color") {
    if (format !== "color" && format !== "print") throw new Error("Format PDF inconnu.");
    const theme = format === "print" ? PRINT : COLOR;
    const code = item?.verificationCode;
    if (typeof code !== "string" || !CODE.test(code)) throw new Error("Code de vérification indisponible.");
    const pack = clean(item.packTitle) || clean(presentation.packTitle) || "Nom non archivé";
    const track = item.scope === "track" ? clean(item.trackTitle) || "Titre non archivé" : null;
    const status = clean(presentation.status, 200);
    if (!status || !["pack","track"].includes(item.scope)) throw new Error("Données de licence indisponibles.");
    const candidate = clean(item.artistName || presentation.artistName, 120);
    const artist = candidate.includes("@") || /https?:\/\//i.test(candidate) ? "" : candidate;
    const note = item.status === "legacy" && item.term !== "perpetual"
      ? "Ce pack a été acquis avant l’enregistrement des durées de licence. Les données de l’époque ne permettent pas de confirmer sa durée."
      : item.status === "expired"
      ? "Ce justificatif atteste la période d’origine. Il n’autorise pas un nouvel usage après l’échéance."
      : "Ce justificatif identifie la licence. Les usages autorisés restent ceux des conditions acceptées lors de l’acquisition.";

    const localOrigin = window.location?.origin || "";
    const verifyUrl = /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(localOrigin)
      ? localOrigin + "/app/pages/catalog/license-verify.html#" + code : null;
    const { canvas, codeY, link } = artwork({ pack, track, artist: artist || "Nom d’artiste non disponible", status, note, verifyUrl,
      purchase: clean(presentation.purchase, 120), firstDownload: clean(presentation.firstDownload, 120) }, theme);
    const pages = [canvas, ...licenseAnnex({pack, track}, presentation.license, theme)];
    const jpegs = [];
    for (const page of pages) {
      const bitmap = await new Promise(resolve => page.toBlob(resolve, "image/jpeg", 0.94));
      if (!bitmap || bitmap.type !== "image/jpeg") throw new Error("Encodage PDF indisponible.");
      jpegs.push(new Uint8Array(await bitmap.arrayBuffer()));
    }
    const blob = pdf(jpegs, code, codeY, verifyUrl, link, theme);
    const title = (track || pack).replace(/[<>:"/\\|?*\u0000-\u001f]/g, " ").trim().slice(0, 72).trim();
    return {blob, filename: "Sonara Verify - Justificatif" + (title ? " - " + title : "") + (theme.print ? " - Noir et blanc" : "") + ".pdf"};
  }

  window.SonaraLicenseProof = Object.freeze({create});
})();
