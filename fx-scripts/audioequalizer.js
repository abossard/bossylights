// Parts of this file come from LedFx, https://github.com/LedFx/LedFx, through the QLC+ fork https://github.com/abossard/qlcplus at commit d2e6b2b4372708dfb29cbc29ae5e3d723e32f9d4.
// Copyright (c) 2018 Austin Hodges and the LedFx contributors.
/*
  Q Light Controller Plus
  audioequalizer.js — 5-band equalizer (Audio API v2)

  Copyright (c) QLC+ contributors

  Licensed under the Apache License, Version 2.0 (the "License");
  you may not use this file except in compliance with the License.
  You may obtain a copy of the License at

      http://www.apache.org/licenses/LICENSE-2.0.txt
*/

var testAlgo;

(
  function () {
    var algo = new Object;
    algo.apiVersion = 3;
    algo.name = "Audio Equalizer";
    algo.author = "QLC+ contributors";
    algo.acceptColors = 5;
    algo.usesAudio = true;
    algo.properties = new Array();
    algo.presetMode = "Artistic";
    algo.properties.push("name:mode|type:list|display:Response|values:Artistic,Segment Equalizer|write:setMode|read:getMode");
    algo.setMode = function(v) { algo.presetMode = v === "Segment Equalizer" ? v : "Artistic"; };
    algo.getMode = function() { return algo.presetMode; };

    algo.presetDecay = 5;
    algo.properties.push(
      "name:presetDecay|needs:mode=Artistic|type:range|display:Decay|" +
      "values:1,10|write:setDecay|read:getDecay");

    algo.presetPeaks = 0;
    algo.properties.push(
      "name:presetPeaks|needs:mode=Artistic|type:list|display:Peak Markers|" +
      "values:Off,On|write:setPeaks|read:getPeaks");

    algo.presetCenter = 0;
    algo.properties.push(
      "name:presetCenter|needs:mode=Artistic|type:list|display:Centered|" +
      "values:Off,On|write:setCenter|read:getCenter");

    algo.presetDownbeatDrop = 0.5;
    algo.properties.push(
      "name:presetDownbeatDrop|needs:mode=Artistic&presetPeaks=On|type:float|display:Downbeat Drop|" +
      "write:setDownbeatDrop|read:getDownbeatDrop");

    algo.presetPeakHold = 5;
    algo.properties.push(
      "name:presetPeakHold|needs:mode=Artistic&presetPeaks=On|type:range|display:Peak Hold|" +
      "values:1,20|write:setPeakHold|read:getPeakHold");

    algo.presetPeakDecay = 0.95;
    algo.properties.push(
      "name:presetPeakDecay|needs:mode=Artistic&presetPeaks=On|type:float|display:Peak Decay|" +
      "write:setPeakDecay|read:getPeakDecay");

    algo.setDecay = function(_v) { algo.presetDecay = HSVUtil.parseNumber(_v, algo.presetDecay, 1, 10); };
    algo.getDecay = function() { return algo.presetDecay; };
    algo.setPeaks = function(_v) { algo.presetPeaks = (_v === "On") ? 1 : 0; };
    algo.getPeaks = function() { return algo.presetPeaks ? "On" : "Off"; };
    algo.setCenter = function(_v) { algo.presetCenter = (_v === "On") ? 1 : 0; };
    algo.getCenter = function() { return algo.presetCenter ? "On" : "Off"; };
    algo.setDownbeatDrop = function(_v) {
        algo.presetDownbeatDrop = HSVUtil.parseNumber(_v, algo.presetDownbeatDrop, 0, 1);
    };
    algo.getDownbeatDrop = function() { return algo.presetDownbeatDrop; };
    algo.setPeakHold = function(_v) { algo.presetPeakHold = parseInt(_v); };
    algo.getPeakHold = function() { return algo.presetPeakHold; };
    algo.setPeakDecay = function(_v) { algo.presetPeakDecay = HSVUtil.parseNumber(_v, algo.presetPeakDecay, 0, 1); };
    algo.getPeakDecay = function() { return algo.presetPeakDecay; };

    algo.presetSegmentCount = 5;
    algo.properties.push(
      "name:presetSegmentCount|type:range|display:Segment Count|" +
      "values:1,16|write:setSegmentCount|read:getSegmentCount");
    algo.presetSegmentAlign = "Left";
    algo.properties.push(
      "name:presetSegmentAlign|type:list|display:Segment Alignment|" +
      "values:Left,Right,Center,Invert|write:setSegmentAlign|read:getSegmentAlign");
    algo.setSegmentCount = function(_v) {
        var n = parseInt(_v, 10);
        if (!isFinite(n)) n = 5;
        algo.presetSegmentCount = Math.max(1, Math.min(16, n));
    };
    algo.getSegmentCount = function() { return algo.presetSegmentCount; };
    algo.setSegmentAlign = function(_v) {
        algo.presetSegmentAlign = (_v === "Right" || _v === "Center" || _v === "Invert") ? _v : "Left";
    };
    algo.getSegmentAlign = function() { return algo.presetSegmentAlign; };
    var readSegmentTransforms = HSVUtil.attachStripTransformControls(algo, {
        prefix: "presetSegment",
        display: "Segment ",
        defaults: {
            flip: "Off",
            mirror: "Off",
            backgroundMode: "Off",
            backgroundColor: "#000080",
            backgroundBrightness: 1,
            brightness: 1,
            blur: 0
        }
    });

    var BAND_COUNT = 5;

    var smoothed = [0, 0, 0, 0, 0];
    var peakValues = [0, 0, 0, 0, 0];
    var peakHolds = [0, 0, 0, 0, 0];

    function splitSizes(total, count) {
        var base = Math.floor(total / count);
        var extra = total - base * count;
        var sizes = new Array(count);
        for (var i = 0; i < count; i++)
            sizes[i] = base + (i < extra ? 1 : 0);
        return sizes;
    }

    // The mel band where each of the 5 parts ends, from low to high.
    var PART_ENDS = [2, 5, 11, 17, 24];

    function partLevels(audio) {
        var bank = audio.banks && audio.banks.full;
        var values = bank && bank.count ? bank.processed : [];
        return PART_ENDS.map(function(end, i) {
            return HSVUtil.bandPeaks(values.slice(PART_ENDS[i - 1] || 0, end), 1)[0].peak;
        });
    }

    // On fewer lamps than bands, a lamp shows the loudest of its bands.
    function levels(values, size) {
        if (size >= values.length) return HSVUtil.interpolate(values, size);
        return HSVUtil.bandPeaks(values, size).map(function(band) { return band.peak; });
    }

    // The level of each band. The novelty falls slower, so a short hit stays visible.
    function levelsWithHits(bank) {
        return bank.processed.map(function(level, i) { return Math.max(level, bank.novelty[i]); });
    }

    function paintAlignedMask(mask, start, size, volume, align) {
        if (volume <= 0) return;
        var lit = Math.min(size, Math.ceil(volume));
        if (align === "Right") {
            for (var i = 0; i < lit; i++)
                mask[start + size - 1 - i] = Math.min(1, volume - i);
            return;
        }
        var shift = 0;
        if (align === "Center")
            shift = Math.floor((size - lit) / 2);
        else if (align === "Invert")
            shift = -Math.floor(lit / 2);
        for (var j = 0; j < lit; j++) {
            var pos = (j + shift) % size;
            if (pos < 0) pos += size;
            mask[start + pos] = Math.min(1, volume - j);
        }
    }

    algo.rgbMapStepCount = function(width, height) { return 1; };
    algo.rgbMapSetColors = function(rawColors) { };
    algo.rgbMapGetColors = function() { return []; };

    algo.rgbMap = function(width, height, rgb, step, audio)
    {
        var map = HSVUtil.createMap(width, height);
        if (!audio) return map;
        if (algo.presetMode === "Segment Equalizer") {
            var pixelCount = width * height;
            if (pixelCount <= 0) return map;
            var count = Math.max(1, Math.min(16, algo.presetSegmentCount | 0, pixelCount));
            var bank = audio.banks && audio.banks.full;
            var bins = levels(bank && bank.count ? levelsWithHits(bank) : [], pixelCount);
            var clipped = new Array(pixelCount);
            for (var i = 0; i < pixelCount; i++)
                clipped[i] = HSVUtil.clamp01(isFinite(bins[i]) ? bins[i] : 0);
            var sizes = splitSizes(pixelCount, count);
            var mask = new Array(pixelCount);
            for (var m = 0; m < pixelCount; m++) mask[m] = 0;
            var start = 0;
            for (var seg = 0; seg < sizes.length; seg++) {
                var segWidth = sizes[seg];
                var sum = 0;
                for (var s = 0; s < segWidth; s++)
                    sum += clipped[start + s];
                paintAlignedMask(mask, start, segWidth, sum, algo.presetSegmentAlign);
                start += segWidth;
            }
            for (var p = 0; p < pixelCount; p++) {
                if (mask[p]) {
                    var tSeg = pixelCount <= 1 ? 0 : p / (pixelCount - 1);
                    var hsvSeg = HSVUtil.gradientLedfxAt(algo.colors, tSeg);
                    var oSeg = p * 3;
                    map[oSeg] = hsvSeg.h;
                    map[oSeg + 1] = hsvSeg.s;
                    map[oSeg + 2] = hsvSeg.v * mask[p];
                }
            }
            return HSVUtil.applyStripTransforms(map, width, height, readSegmentTransforms());
        }

        // Fewer than 5 columns: a column shows the loudest of its parts
        var bars = HSVUtil.bandPeaks(partLevels(audio), Math.min(BAND_COUNT, width));

        // EMA smoothing; Decay, Peak Hold and Peak Decay count 20 ms frames
        var frames = HSVUtil.elapsedFrames(audio);
        var decayAlpha = 1 - Math.pow(1 - algo.presetDecay / 20.0, frames);
        for (var b = 0; b < bars.length; b++) {
            var raw = bars[b].peak;
            if (raw >= smoothed[b])
                smoothed[b] = raw;
            else
                smoothed[b] += (raw - smoothed[b]) * decayAlpha;
        }

        // Columns per band
        var colsPerBand = Math.floor(width / bars.length);
        var remainder = width - colsPerBand * bars.length;

        var xOffset = 0;
        for (var band = 0; band < bars.length; band++) {
            var bandWidth = colsPerBand + (band < remainder ? 1 : 0);
            var magnitude = smoothed[band];
            // On 1 row the level is the intensity of the light
            var barHeight = height === 1 ? Math.ceil(magnitude) : Math.round(magnitude * height);
            var c = algo.colors[band];

            // Peak markers
            if (algo.presetPeaks) {
                if (audio.downbeat)
                    peakValues[band] *= algo.presetDownbeatDrop;
                if (magnitude >= peakValues[band]) {
                    peakValues[band] = magnitude;
                    peakHolds[band] = algo.presetPeakHold;
                } else if (peakHolds[band] > 0) {
                    peakHolds[band] -= frames;
                } else {
                    peakValues[band] *= Math.pow(algo.presetPeakDecay, frames);
                }
            }

            for (var bx = 0; bx < bandWidth; bx++) {
                var x = xOffset + bx;
                if (x >= width) break;

                if (algo.presetCenter) {
                    var halfBar = Math.floor(barHeight / 2);
                    var mid = Math.floor(height / 2);
                    for (var y = mid - halfBar; y <= mid + halfBar; y++) {
                        if (y < 0 || y >= height) continue;
                        HSVUtil.setPixel(map, width, x, y, c.h, c.s, c.v * magnitude);
                    }
                } else {
                    for (var dy = 0; dy < barHeight; dy++) {
                        var y = height - 1 - dy;
                        if (y < 0) break;
                        HSVUtil.setPixel(map, width, x, y, c.h, c.s, c.v * magnitude);
                    }
                }

                // Peak marker (white dot)
                if (algo.presetPeaks && peakValues[band] > 0.01) {
                    var peakY;
                    if (algo.presetCenter)
                        peakY = Math.floor(height / 2) - Math.floor(peakValues[band] * height / 2);
                    else
                        peakY = height - 1 - Math.min(height - 1, Math.floor(peakValues[band] * height));
                    if (peakY >= 0 && peakY < height)
                        HSVUtil.setPixel(map, width, x, peakY, 0, 0, peakValues[band]);
                }
            }
            xOffset += bandWidth;
        }

        return map;
    };

    HSVUtil.fullPeaks(algo);
    testAlgo = algo;
    return algo;
  }
)();
