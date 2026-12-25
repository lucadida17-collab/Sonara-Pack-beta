"use strict";
const REVIEW_UNTIL = Date.parse("2026-12-25T12:00:00+01:00");
const publicReviewPath = p => ["/api/health","/api/commercial-mode","/api/v2-mode"].includes(p) || /^\/api\/public\/catalog\/(?:index|sitemap|pack\/[^/]+|track\/[^/]+\/[^/]+|facet\/[^/]+\/[^/]+|artist\/[^/]+)$/.test(p) || /^\/api\/media\/(?:preview|cover)\/[^/]+(?:\/[^/]+)?$/.test(p);
function reviewActive(now = Date.now()) { return now < REVIEW_UNTIL && process.env.SONARA_TEST_REVIEW_DISABLED !== "true"; }
function testReviewGate(req,res,next) {
  if (!reviewActive()) return next();
  if (req.method === "OPTIONS") return next();
  if (["GET","HEAD"].includes(req.method) && publicReviewPath(req.path)) return next();
  return res.status(403).json({success:false,code:"TEST_VISIT_READ_ONLY",message:"Les opérations privées et écritures restent bloquées pendant la visite TEST."});
}
module.exports={REVIEW_UNTIL,reviewActive,publicReviewPath,testReviewGate};
