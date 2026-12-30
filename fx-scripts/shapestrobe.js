// Copyright (c) 2026 Andre Bossard.
// All lights flash together.
var testAlgo;
(function () {
  testAlgo = HSVUtil.shape("Strobe", { flashes: null, size: null }, function (at, beats, now) {
    return now.go < 0.4 ? 1 : 0;
  });
  testAlgo.acceptColors = 1;
  return testAlgo;
})();
