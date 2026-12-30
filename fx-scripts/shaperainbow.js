// Copyright (c) 2026 Andre Bossard.
// All colours go along the lights.
var testAlgo;
(function () {
  testAlgo = HSVUtil.shape("Rainbow", { beats: "8", along: null, spread: null, size: null }, function (at, beats, now) {
    return [now.go, now.size, 1];
  });
  testAlgo.acceptColors = 0;
  return testAlgo;
})();
