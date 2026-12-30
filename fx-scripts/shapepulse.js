// Copyright (c) 2026 Andre Bossard.
// The light comes at once and goes slowly.
var testAlgo;
(function () {
  testAlgo = HSVUtil.shape("Pulse", { beats: null, along: null, spread: null, size: null }, function (at, beats, now) {
    return Math.pow(1 - now.go, 2);
  });
  testAlgo.acceptColors = 1;
  return testAlgo;
})();
