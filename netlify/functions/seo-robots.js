const { environmentFromEvent, pageOrigin } = require("./_organic-seo");

const MAIN_PRIVATE_PATHS = Object.freeze([
  "/app/pages/creator/",
  "/app/pages/account/",
  "/app/pages/auth/",
  "/app/pages/user/",
  "/app/pages/system/",
  "/app/pages/components/",
  "/app/pages/catalog/download.html",
  "/app/pages/catalog/library.html",
  "/app/pages/catalog/montage.html",
  "/app/pages/catalog/sync-saves.html",
  "/app/pages/catalog/pack.html",
  "/app/pages/catalog/artist.html",
  "/app/pages/catalog/share.html",
  "/app/pages/catalog/playlist.html",
  "/.netlify/",
  "/backend/",
  "/data/",
  "/node_modules/",
]);

exports.handler = async (event) => {
  const main = environmentFromEvent(event) === "main";
  const body = main
    ? [
        "User-agent: *",
        "Allow: /",
        ...MAIN_PRIVATE_PATHS.map((pathname) => `Disallow: ${pathname}`),
        `Sitemap: ${pageOrigin(event)}/sitemap.xml`,
        "",
      ].join("\n")
    : Date.now() < Date.parse("2026-12-25T12:00:00+01:00") && pageOrigin(event) === "https://sonarapack-test.netlify.app"
      ? "User-agent: *\nDisallow: /\nAllow: /$\nAllow: /home.html\nAllow: /index.html\nAllow: /app/\nAllow: /assets/\nAllow: /catalog/\nDisallow: /app/pages/system/\nDisallow: /app/pages/account/\nDisallow: /backend/\nDisallow: /data/\n"
      : "User-agent: *\nDisallow: /\n";

  return {
    statusCode: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": main ? "public, max-age=300, s-maxage=900" : "no-store",
    },
    body,
  };
};
