// The script "Throws" of the browser tests (SCRIPT-FX): red in its first step, an error in its second one, and green in its third one.
(function () {
  var algo = { apiVersion: 3, name: "Throws", usesAudio: false, acceptColors: 0, properties: [] };
  algo.rgbMapStepCount = function () { return 3; };
  algo.rgbMapSetColors = function () {};
  algo.rgbMap = function (width, height, rgb, step) {
    if (step === 1) throw new Error("no paint");
    var cells = new Float32Array(width * height * 3);
    for (var at = 0; at < width * height; at++) cells.set([step / 6, 1, 1], 3 * at);
    return cells;
  };
  return algo;
})();
