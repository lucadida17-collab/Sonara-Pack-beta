"use strict";
// An explicit local-development switch, never a request/body flag.
function canRepeatTestPurchase(policy, stripeKey, flag) {
  return policy?.environment === "local" && policy?.mode === "COMMERCIAL" && policy?.stripeEnabled === true && /^sk_test_[A-Za-z0-9]+$/.test(String(stripeKey || "")) && String(flag || "").trim().toLowerCase() === "true";
}
module.exports = {canRepeatTestPurchase};
