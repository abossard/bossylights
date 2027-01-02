// Parts of this file come from LedFx, https://github.com/LedFx/LedFx, through the QLC+ fork https://github.com/abossard/qlcplus at commit d2e6b2b4372708dfb29cbc29ae5e3d723e32f9d4.
// Copyright (c) 2018 Austin Hodges and the LedFx contributors.
/*
  Q Light Controller Plus
  audiospectralblocks.js

  Copyright (c) QLC+ contributors

  Licensed under the Apache License, Version 2.0 (the "License");
  you may not use this file except in compliance with the License.
  You may obtain a copy of the License at

      http://www.apache.org/licenses/LICENSE-2.0.txt
*/

var testAlgo;

(function() {
    var algo = {};
    algo.apiVersion = 3;
    algo.name = "Audio Spectral Blocks";
    algo.author = "QLC+ contributors";
    algo.acceptColors = 5;
    algo.usesAudio = true;
    algo.properties = [];

    algo.presetBlockCount = 4;
    algo.properties.push("name:blockCount|type:range|display:Block Count|values:1,10|write:setBlockCount|read:getBlockCount");
    algo.setBlockCount = function(v) { algo.presetBlockCount = Math.max(1, Math.min(10, parseInt(v) || 1)); };
    algo.getBlockCount = function() { return algo.presetBlockCount; };
    var readOutputControls = HSVUtil.attachStripTransformControls(algo, { display: "" });

    // On fewer lamps than bands, a lamp shows the loudest of its bands.
    function levels(values, size) {
        if (size >= values.length) return HSVUtil.interpolate(values, size);
        return HSVUtil.bandPeaks(values, size).map(function(band) { return band.peak; });
    }

    // The level of each band. The novelty falls slower, so a short hit stays visible.
    function levelsWithHits(bank) {
        return bank.processed.map(function(level, i) { return Math.max(level, bank.novelty[i]); });
    }

    algo.rgbMapStepCount = function() { return 1; };
    algo.rgbMapSetColors = function() {};
    algo.rgbMapGetColors = function() { return []; };

    algo.rgbMap = function(width, height, rgb, step, audio) {
        var map = HSVUtil.createMap(width, height);
        var pixelCount = width * height;
        if (pixelCount <= 0)
            return map;
        var bank = audio && audio.banks && audio.banks.full;
        var fallback = [HSVUtil.clamp01(audio && audio.low || 0), HSVUtil.clamp01(audio && audio.mid || 0), HSVUtil.clamp01(audio && audio.high || 0)];
        var source = bank && bank.count ? levelsWithHits(bank) : fallback;
        var r = levels(source, pixelCount).map(HSVUtil.clamp01);
        var blocks = Math.min(algo.presetBlockCount, pixelCount);
        var baseWidth = Math.floor(pixelCount / blocks);
        var extra = pixelCount - baseWidth * blocks;
        var start = 0;
        for (var b = 0; b < blocks; b++) {
            var blockWidth = baseWidth + (b < extra ? 1 : 0);
            var end = start + blockWidth;
            var peak = 0;
            for (var i = start; i < end; i++) peak = Math.max(peak, r[i]);
            var color = HSVUtil.gradientLedfxAt(algo.colors, b / blocks);
            for (var j = start; j < end; j++) {
                var power = Math.sqrt(r[j] * peak);
                if (power <= 0) continue;
                var o = j * 3;
                map[o] = color.h;
                map[o + 1] = color.s;
                map[o + 2] = color.v * power;
            }
            start += blockWidth;
        }
        return HSVUtil.applyStripTransforms(map, width, height, readOutputControls());
    };

    HSVUtil.fullPeaks(algo);
    testAlgo = algo;
    return algo;
})();
