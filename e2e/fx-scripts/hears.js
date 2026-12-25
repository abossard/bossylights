// The script "Hears" of the browser tests (SCRIPT-FX): what a script hears, 1 value in each row. Row 1 is the loudness of the newest sound in red, row 2 the state of the audio input in green,
// and row 3 in blue how many times the script lost it. Row 4 always has light. A test can calculate each value from the samples of the sound (`hearsAt` in `e2e/workflows/xy-pad.spec.ts`).
(function () {
  var algo = { apiVersion: 3, name: "Hears", usesAudio: true, acceptColors: 0, properties: [] };
  var states = { available: 200, stale: 100, unavailable: 0 };
  algo.rgbMapStepCount = function () { return 1; };
  algo.rgbMapSetColors = function () {};
  algo.rgbMap = function (width, height, rgb, step, audio) {
    var rows = [[Math.round(255 * Math.min(1, 2 * audio.volume.rawRms)), 0, 0], [0, states[audio.status], 0], [0, 0, 40 * audio.sourceEpoch], [90, 90, 0]];
    var cells = new Float32Array(width * height * 3);
    for (var at = 0; at < width * height; at++) {
      var row = rows[Math.floor(at / width)];
      var hsv = HSVUtil.rgbToHsv(row[0] / 255, row[1] / 255, row[2] / 255);
      cells.set([hsv.h, hsv.s, hsv.v], 3 * at);
    }
    return cells;
  };
  return algo;
})();
