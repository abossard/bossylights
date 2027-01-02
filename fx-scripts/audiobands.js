// Parts of this file come from LedFx, https://github.com/LedFx/LedFx, through the QLC+ fork https://github.com/abossard/qlcplus at commit d2e6b2b4372708dfb29cbc29ae5e3d723e32f9d4.
// Copyright (c) 2018 Austin Hodges and the LedFx contributors.
/*
  Q Light Controller Plus
  audiobands.js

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
    algo.name = "Audio Bands";
    algo.author = "QLC+ contributors";
    algo.acceptColors = 5;
    algo.usesAudio = true;
    algo.properties = [];

    algo.presetBandCount = 6;
    algo.presetAlign = "left";
    algo.properties.push("name:bandCount|type:range|display:Band Count|values:1,16|write:setBandCount|read:getBandCount");
    algo.properties.push("name:align|type:list|display:Align|values:left,right,invert,center|write:setAlign|read:getAlign");
    algo.setBandCount = function(v) { algo.presetBandCount = Math.max(1, Math.min(16, parseInt(v) || 1)); };
    algo.getBandCount = function() { return algo.presetBandCount; };
    algo.setAlign = function(v) { algo.presetAlign = ["left", "right", "invert", "center"].indexOf(String(v)) >= 0 ? String(v) : "left"; };
    algo.getAlign = function() { return algo.presetAlign; };
    var readOutputControls = HSVUtil.attachStripTransformControls(algo, { display: "" });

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
        var source = bank && bank.count ? (bank.processed || []) : fallback;
        var bandsActive = Math.min(algo.presetBandCount, pixelCount);
        // With fewer pixels than bands of the sound, each segment takes the peak of its share.
        var levels = HSVUtil.bandPeaks(HSVUtil.interpolate(source, Math.max(pixelCount, source.length)), bandsActive);
        var bands = HSVUtil.bandPeaks(new Array(pixelCount).fill(0), bandsActive);
        // The part of pixel j between from and to.
        var cover = function(j, from, to) { return HSVUtil.clamp01(Math.min(to, j + 1) - Math.max(from, j)); };
        for (var b = 0; b < bandsActive; b++) {
            var start = bands[b].start;
            var bandWidth = bands[b].width;
            var vol = levels[b].peak * bandWidth;
            var coord = b / bandsActive;
            var color = HSVUtil.gradientLedfxAt(algo.colors, coord);
            for (var j = 0; j < bandWidth; j++) {
                var idx = start + j;
                var lit = cover(j, 0, vol);
                if (algo.presetAlign === "right") lit = cover(j, bandWidth - vol, bandWidth);
                else if (algo.presetAlign === "center")
                    lit = cover(j, (bandWidth - vol) / 2, (bandWidth + vol) / 2);
                else if (algo.presetAlign === "invert")
                    lit = HSVUtil.clamp01(cover(j, 0, vol / 2) + cover(j, bandWidth - vol / 2, bandWidth));
                var out = idx * 3;
                if (lit > 0) {
                    map[out] = color.h;
                    map[out + 1] = color.s;
                    map[out + 2] = color.v * lit;
                }
            }
        }
        return HSVUtil.applyStripTransforms(map, width, height, readOutputControls());
    };

    HSVUtil.fullPeaks(algo);
    testAlgo = algo;
    return algo;
})();
