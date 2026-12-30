// Copyright (c) 2026 Andre Bossard.
// The light goes up and down like a wave.
var testAlgo;
(function () {
  testAlgo = HSVUtil.shape("Wave", { beats: null, along: null, spread: null, size: null }, function (at, beats, now) {
    return 0.5 + 0.5 * HSVUtil.wave(now.go);
  });
  testAlgo.acceptColors = 1;
  return testAlgo;
})();
