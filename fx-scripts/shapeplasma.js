// Copyright (c) 2026 Andre Bossard.
// Slow clouds of colour.
var testAlgo;
(function () {
  testAlgo = HSVUtil.shape("Plasma", { beats: "8", along: null, size: null }, function (at, beats, now) {
    return [HSVUtil.part(HSVUtil.clouds(at, beats) + beats * 0.2), now.size, 1];
  });
  testAlgo.acceptColors = 0;
  return testAlgo;
})();
