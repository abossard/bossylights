// Copyright (c) 2026 Andre Bossard.
// 1 light of 5 is on, others 8 times in each cycle. With 16 lights or fewer, 1 of them is always on.
var testAlgo;
(function () {
  testAlgo = HSVUtil.shape("Sparkle", { beats: null, size: null }, function (at, beats, now) {
    var turn = Math.floor(beats * 8);
    if (now.lights <= 16 && now.light === Math.floor(HSVUtil.chance(turn * 17.3 + 5) * now.lights)) return 1;
    return HSVUtil.chance(now.light + turn * 31) > 0.8 ? 1 : 0;
  });
  testAlgo.acceptColors = 1;
  return testAlgo;
})();
