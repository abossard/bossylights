// Copyright (c) 2026 Andre Bossard.
// 1 quarter of the lights is on, and it goes along them.
var testAlgo;
(function () {
  testAlgo = HSVUtil.shape("Chase", { beats: null, along: null, spread: null, size: null }, function (at, beats, now) {
    return now.go < 0.25 ? 1 : 0;
  });
  testAlgo.acceptColors = 1;
  return testAlgo;
})();
