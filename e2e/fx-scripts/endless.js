// The script "Endless" of the browser tests (SCRIPT-FX): blue for 10 pictures, then a picture that never ends.
(function () {
  var algo = { apiVersion: 3, name: "Endless", usesAudio: false, acceptColors: 0, properties: [] };
  var drawn = 0;
  algo.rgbMapStepCount = function () { return 1; };
  algo.rgbMapSetColors = function () {};
  algo.rgbMap = function (width, height) {
    while (drawn === 10) {}
    drawn += 1;
    var cells = new Float32Array(width * height * 3);
    for (var at = 0; at < width * height; at++) cells.set([2 / 3, 1, 1], 3 * at);
    return cells;
  };
  return algo;
})();
