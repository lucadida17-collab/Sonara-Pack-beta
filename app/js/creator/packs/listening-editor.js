(() => {
  "use strict";
  function fields(track, index) {
    const start = Number(track.listeningStart);
    const end = Number(track.listeningEnd);
    return '<details class="sonara-listening-editor" data-listening-edit="' + index + '">' +
      '<summary>Écoute intégrale <small>Début et fin du morceau</small></summary>' +
      '<label>Début (secondes) <input name="listeningStart_' + index + '" type="number" min="0" step="0.01" value="' +
      (Number.isFinite(start) && start >= 0 ? start : 0) + '"></label>' +
      '<label>Fin (secondes) <input name="listeningEnd_' + index + '" type="number" min="0.01" step="0.01" placeholder="Fin du morceau" value="' +
      (Number.isFinite(end) && end > 0 ? end : '') + '"></label>' +
      '<small>Laisse la fin vide pour lire jusqu’au bout. Ni l’extrait public ni le MP3 ne changent.</small></details>';
  }
  function read(values, track, index) {
    const audio = values.get("trackAudio_" + index);
    if ((audio instanceof File && audio.size > 0) || !values.has("listeningStart_" + index)) return {};
    const listeningStart = Number(values.get("listeningStart_" + index) || 0);
    const endInput = String(values.get("listeningEnd_" + index) || "").trim();
    const listeningEnd = endInput ? Number(endInput) : null;
    if (listeningStart === (Number(track.listeningStart) || 0) && listeningEnd === (Number(track.listeningEnd) || null)) return {};
    const duration = Number(track.audioDuration) || Number(track.duration);
    const end = listeningEnd ?? duration;
    if (!Number.isFinite(listeningStart) || listeningStart < 0 ||
        !Number.isFinite(end) || end - listeningStart < 0.099 ||
        (duration > 0 && end > duration)) {
      throw new Error("Écoute intégrale : vérifie les repères du morceau " + (index + 1) + ".");
    }
    return { listeningStart, listeningEnd };
  }
  window.SonaraListeningEditor = { fields, read };
})();
