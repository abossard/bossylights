// Copyright (c) 2026 Andre Bossard.
// Slow clouds of light.
var testAlgo;
(function () {
  testAlgo = HSVUtil.shape("Noise", { beats: null, along: null, size: null }, function (at, beats) {
    return Math.pow(HSVUtil.clouds(at, beats), 2) * 1.4;
  });
  testAlgo.acceptColors = 1;
  return testAlgo;
})();
