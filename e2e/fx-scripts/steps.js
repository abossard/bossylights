// The script "Steps" of the browser tests (SCRIPT-FX). The colour of a cell is a known function of its place, of the step, of the colours and of the settings, so a test can
// calculate each picture (`drawn` in `e2e/workflows/xy-pad.spec.ts`). With the colours of a new FX and with no change of a setting, each row has one of red, green and blue
// on top of a white part, and the rows change the colour at each step. It has one setting of each kind: a list, a range, a number and a text.
(function () {
  var algo = {
    apiVersion: 3,
    name: "Steps",
    usesAudio: false,
    acceptColors: 5,
    properties: [
      "name:follow|type:list|display:Follow|values:Rows,Columns|write:setFollow|read:getFollow",
      "name:shift|type:range|display:Shift|values:0,9|write:setShift|read:getShift",
      "name:gain|type:float|display:Gain|values:0,1|write:setGain|read:getGain",
      "name:lift|type:string|display:Lift|write:setLift|read:getLift",
    ],
  };
  var follow = "Rows";
  var shift = 0;
  var gain = 1;
  var lift = "0,0,0";
  algo.setFollow = function (value) { follow = value; };
  algo.getFollow = function () { return follow; };
  algo.setShift = function (value) { shift = HSVUtil.parseNumber(value, shift, 0, 9); };
  algo.getShift = function () { return shift; };
  algo.setGain = function (value) { gain = HSVUtil.parseNumber(value, gain, 0, 1); };
  algo.getGain = function () { return gain; };
  algo.setLift = function (value) { lift = value; };
  algo.getLift = function () { return lift; };
  algo.rgbMapStepCount = function () { return 8; };
  algo.rgbMapSetColors = function () {};
  algo.rgbMap = function (width, height, rgb, step) {
    var colours = algo.colors.map(function (colour) { return HSVUtil.hsvToRgb(colour.h, colour.s, colour.v); });
    var added = lift.split(",").map(Number);
    var cells = new Float32Array(width * height * 3);
    for (var y = 0; y < height; y++) {
      for (var x = 0; x < width; x++) {
        var high = 56 + 2 * ((x + 5 * y + 11 * step + shift) % 100);
        var low = 2 * ((x + 3 * y + 7 * step) % 20);
        var main = colours[((follow === "Rows" ? y : x) + step) % 3];
        var cell = [0, 1, 2].map(function (part) {
          return Math.min(255, Math.round(gain * ((high - low) * main[part] + low * colours[3][part] + 255 * colours[4][part] + added[part])));
        });
        var hsv = HSVUtil.rgbToHsv(cell[0] / 255, cell[1] / 255, cell[2] / 255);
        cells.set([hsv.h, hsv.s, hsv.v], 3 * (y * width + x));
      }
    }
    return cells;
  };
  return algo;
})();
