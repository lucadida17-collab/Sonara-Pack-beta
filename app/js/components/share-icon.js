/* The V1 LOCAL sharing glyph is shared by all existing share controls. */
(() => {
  "use strict";

  const pathData = "M13 5h6v6m0-6-8 8m5 1v5H5V8h5";
  const svgNS = "http://www.w3.org/2000/svg";
  const isLocalV1 = (state) =>
    state?.confirmedByApi === true && state.environment === "local" && state.mode === "COMMERCIAL";

  function replaceIcon(button) {
    const previous = button.querySelector(":scope > svg, :scope > i[data-lucide='share-2']");
    if (!previous || previous.querySelector(`path[d="${pathData}"]`)) return;

    const svg = document.createElementNS(svgNS, "svg");
    const attrs = {
      viewBox: "0 0 24 24", fill: "none", stroke: "currentColor",
      "stroke-width": "1.9", "stroke-linecap": "round", "stroke-linejoin": "round",
      "aria-hidden": "true", focusable: "false"
    };
    for (const [name, value] of Object.entries(attrs)) svg.setAttribute(name, value);
    const path = document.createElementNS(svgNS, "path");
    path.setAttribute("d", pathData);
    svg.append(path);
    previous.replaceWith(svg);
  }

  function apply(button) {
    const commercial = window.SonaraCommercial;
    const state = commercial?.getState?.();
    if (!button || state?.environment !== "local") return;
    if (isLocalV1(state)) {
      replaceIcon(button);
    } else if (!state.confirmedByApi) {
      commercial.ready().then((resolved) => {
        if (button.isConnected && isLocalV1(resolved)) replaceIcon(button);
      }).catch(() => {});
    }
  }

  window.SonaraShareIcon = Object.freeze({apply});
})();
