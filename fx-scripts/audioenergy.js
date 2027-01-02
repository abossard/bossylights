// Parts of this file come from LedFx, https://github.com/LedFx/LedFx, through the QLC+ fork https://github.com/abossard/qlcplus at commit d2e6b2b4372708dfb29cbc29ae5e3d723e32f9d4.
// Copyright (c) 2018 Austin Hodges and the LedFx contributors.
/*
  Q Light Controller Plus
  audioenergy.js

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
    algo.name = "Audio Energy";
    algo.author = "Ported from LedFx";
    algo.acceptColors = 3;
    algo.usesAudio = true;
    algo.properties = new Array();

    var referenceState = null;
    algo.presetMode = "Artistic";
    algo.properties.push("name:mode|type:list|display:Response|values:Artistic,Reference|write:setMode|read:getMode");
    algo.setMode = function(v) { algo.presetMode = v === "Reference" ? v : "Artistic"; referenceState = null; };
    algo.getMode = function() { return algo.presetMode; };
    algo.referenceBlur = 1.5;
    algo.referenceMirror = "On";
    algo.referenceBrightness = 0.7;
    algo.referencePalette = "#ff0000,#00ff00,#0000ff";
    algo.referenceSensitivity = 0.6;
    algo.referenceMixingMode = "Additive";
    algo.referenceColorCycler = "Off";
    algo.referenceCyclePalette = "";
    algo.referenceRangeStart = 0;
    algo.referenceRangeEnd = 1;
    algo.referenceFlip = "Off";
    algo.referenceBackgroundMode = "Off";
    algo.referenceBackgroundColor = "#000080";
    algo.referenceBackgroundBrightness = 1;
    algo.properties.push("name:referenceBlur|type:float|display:Reference Blur|write:setReferenceBlur|read:getReferenceBlur");
    algo.properties.push("name:referenceMirror|type:list|display:Reference Mirror|values:Off,On|write:setReferenceMirror|read:getReferenceMirror");
    algo.properties.push("name:referenceBrightness|type:float|display:Reference Brightness|write:setReferenceBrightness|read:getReferenceBrightness");
    algo.properties.push("name:referencePalette|type:string|display:Reference RGB Palette|write:setReferencePalette|read:getReferencePalette");
    algo.properties.push("name:referenceSensitivity|type:float|values:0.3,0.99|display:Reference Sensitivity (0.3..0.99)|write:setReferenceSensitivity|read:getReferenceSensitivity");
    algo.properties.push("name:referenceMixingMode|type:list|display:Reference Mixing|values:Additive,Overlap|write:setReferenceMixingMode|read:getReferenceMixingMode");
    algo.properties.push("name:referenceColorCycler|type:list|display:Reference Color Cycler|values:Off,On|write:setReferenceColorCycler|read:getReferenceColorCycler");
    algo.properties.push("name:referenceCyclePalette|needs:referenceColorCycler=On|type:string|display:Reference Cycle Palette|write:setReferenceCyclePalette|read:getReferenceCyclePalette");
    algo.properties.push("name:referenceRangeStart|type:float|values:0,1|display:Reference Range Start (0..1)|write:setReferenceRangeStart|read:getReferenceRangeStart");
    algo.properties.push("name:referenceRangeEnd|type:float|values:0,1|display:Reference Range End (0..1)|write:setReferenceRangeEnd|read:getReferenceRangeEnd");
    algo.properties.push("name:referenceFlip|type:list|display:Reference Flip|values:Off,On|write:setReferenceFlip|read:getReferenceFlip");
    algo.properties.push("name:referenceBackgroundMode|type:list|display:Reference Background Mode|values:Off,Additive|write:setReferenceBackgroundMode|read:getReferenceBackgroundMode");
    algo.properties.push("name:referenceBackgroundColor|needs:referenceBackgroundMode=Additive|type:string|display:Reference Background Color (#rrggbb)|write:setReferenceBackgroundColor|read:getReferenceBackgroundColor");
    algo.properties.push("name:referenceBackgroundBrightness|needs:referenceBackgroundMode=Additive|type:float|values:0,1|display:Reference Background Brightness (0..1)|write:setReferenceBackgroundBrightness|read:getReferenceBackgroundBrightness");
    algo.setReferenceBlur = function(v) { algo.referenceBlur = Math.max(0, Math.min(10, parseFloat(v) || 0)); };
    algo.getReferenceBlur = function() { return algo.referenceBlur; };
    algo.setReferenceMirror = function(v) { algo.referenceMirror = v === "On" ? "On" : "Off"; };
    algo.getReferenceMirror = function() { return algo.referenceMirror; };
    algo.setReferenceBrightness = function(v) { algo.referenceBrightness = HSVUtil.clamp01(parseFloat(v) || 0); };
    algo.getReferenceBrightness = function() { return algo.referenceBrightness; };
    algo.setReferencePalette = function(v) { if (/^#[0-9a-f]{6},#[0-9a-f]{6},#[0-9a-f]{6}$/i.test(v)) algo.referencePalette = v; };
    algo.getReferencePalette = function() { return algo.referencePalette; };
    algo.setReferenceSensitivity = function(v) {
      var value = parseFloat(v);
      if (!isFinite(value)) value = 0.6;
      algo.referenceSensitivity = Math.max(0.3, Math.min(0.99, value));
    };
    algo.getReferenceSensitivity = function() { return algo.referenceSensitivity; };
    algo.setReferenceMixingMode = function(v) { algo.referenceMixingMode = v === "Overlap" ? "Overlap" : "Additive"; };
    algo.getReferenceMixingMode = function() { return algo.referenceMixingMode; };
    algo.setReferenceColorCycler = function(v) { algo.referenceColorCycler = v === "On" ? "On" : "Off"; };
    algo.getReferenceColorCycler = function() { return algo.referenceColorCycler; };
    algo.setReferenceCyclePalette = function(v) {
      if (typeof v === "string") algo.referenceCyclePalette = v;
    };
    algo.getReferenceCyclePalette = function() { return algo.referenceCyclePalette; };
    algo.setReferenceRangeStart = function(v) {
      var value = parseFloat(v);
      if (!isFinite(value)) value = 0;
      algo.referenceRangeStart = HSVUtil.clamp01(value);
    };
    algo.getReferenceRangeStart = function() { return algo.referenceRangeStart; };
    algo.setReferenceRangeEnd = function(v) {
      var value = parseFloat(v);
      if (!isFinite(value)) value = 1;
      algo.referenceRangeEnd = HSVUtil.clamp01(value);
    };
    algo.getReferenceRangeEnd = function() { return algo.referenceRangeEnd; };
    algo.setReferenceFlip = function(v) { algo.referenceFlip = v === "On" ? "On" : "Off"; };
    algo.getReferenceFlip = function() { return algo.referenceFlip; };
    algo.setReferenceBackgroundMode = function(v) {
      algo.referenceBackgroundMode = v === "Additive" ? "Additive" : "Off";
    };
    algo.getReferenceBackgroundMode = function() { return algo.referenceBackgroundMode; };
    algo.setReferenceBackgroundColor = function(v) {
      if (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v))
        algo.referenceBackgroundColor = v;
    };
    algo.getReferenceBackgroundColor = function() { return algo.referenceBackgroundColor; };
    algo.setReferenceBackgroundBrightness = function(v) {
      var value = parseFloat(v);
      if (!isFinite(value)) value = 1;
      algo.referenceBackgroundBrightness = HSVUtil.clamp01(value);
    };
    algo.getReferenceBackgroundBrightness = function() { return algo.referenceBackgroundBrightness; };

    function parseReferencePalette() {
      return algo.referencePalette.split(",").map(function(hex) {
        return HSVUtil.parseHexRgb(hex);
      });
    }

    function parseCyclePalette() {
      var tokens = algo.referenceCyclePalette.split(",");
      var parsed = [];
      for (var i = 0; i < tokens.length; i++) {
        var token = String(tokens[i]).trim();
        if (/^#[0-9a-f]{6}$/i.test(token)) parsed.push(HSVUtil.parseHexRgb(token));
      }
      if (parsed.length) return parsed;
      return algo.colors.map(function(stop) {
        return HSVUtil.hsvToRgb(stop.h, stop.s, stop.v);
      });
    }

    function rangedThirdMeans(audio) {
      var bank = audio && audio.banks && audio.banks.full;
      var values = HSVUtil.rangeSlice(bank && bank.count ? bank.processed : [],
        algo.referenceRangeStart, algo.referenceRangeEnd);
      if (!values.length) return [0, 0, 0];
      var bounds = [0, Math.floor(values.length * 0.2), Math.floor(values.length * 0.5), values.length];
      var means = [0, 0, 0];
      for (var band = 0; band < 3; band++) {
        var total = 0;
        for (var i = bounds[band]; i < bounds[band + 1]; i++) total += values[i] || 0;
        var count = Math.max(1, bounds[band + 1] - bounds[band]);
        means[band] = total / count;
      }
      return means;
    }

    function referenceMap(width, height, audio) {
        var n = width * height;
        var epoch = audio ? [
            audio.sourceId, audio.profileId, audio.sourceEpoch, audio.configRevision,
            algo.referenceMixingMode, algo.referenceRangeStart, algo.referenceRangeEnd
        ].join(":") : "";
        if (!referenceState || referenceState.n !== n || referenceState.epoch !== epoch) {
            var baseColors = parseReferencePalette();
            referenceState = {
                n: n,
                epoch: epoch,
                pixels: null,
                colorCycler: 0,
                lowsColor: baseColors[0].slice(),
                midsColor: baseColors[1].slice(),
                highColor: baseColors[2].slice()
            };
        }
        var state = referenceState;
        var means = rangedThirdMeans(audio);
        var multiplier = 1.6 - algo.referenceBlur / 17;
        var fills = [0, 1, 2].map(function(band) {
            return Math.max(0, Math.floor(n * multiplier * means[band]));
        });
        if (algo.referenceColorCycler === "On") {
            var kicks = HSVUtil.eventCount(audio, "kick", false);
            if (kicks > 0) {
                var pool = parseCyclePalette();
                for (var k = 0; k < kicks; k++) {
                    state.colorCycler = (state.colorCycler + 1) % 3;
                    var nextColor = pool[Math.floor(Math.random() * pool.length)];
                    if (state.colorCycler === 0) state.lowsColor = nextColor.slice();
                    else if (state.colorCycler === 1) state.midsColor = nextColor.slice();
                    else state.highColor = nextColor.slice();
                }
            }
        }
        var colors = [state.lowsColor, state.midsColor, state.highColor];
        var target = new Array(n);
        for (var i = 0; i < n; i++) {
            var rgb = [0, 0, 0];
            if (algo.referenceMixingMode === "Overlap") {
                if (i < fills[0]) rgb = colors[0].slice();
                if (i < fills[1]) rgb = colors[1].slice();
                if (i < fills[2]) rgb = colors[2].slice();
            } else {
                for (var band = 0; band < 3; band++) {
                    if (i < fills[band]) {
                        rgb[0] += colors[band][0];
                        rgb[1] += colors[band][1];
                        rgb[2] += colors[band][2];
                    }
                }
            }
            target[i] = rgb;
        }
        if (!state.pixels || state.pixels.length !== n) {
            state.pixels = target.map(function(pixel) { return pixel.slice(); });
        } else {
            var scale = HSVUtil.audioSeconds(audio) * 60;
            if (scale > 0) {
                var alphaRise = algo.referenceSensitivity;
                var alphaDecay = (algo.referenceSensitivity - 0.1) * 0.7;
                for (var p = 0; p < n; p++) {
                    for (var c = 0; c < 3; c++) {
                        state.pixels[p][c] = HSVUtil.attackRelease(state.pixels[p][c], target[p][c],
                            alphaRise, alphaDecay, scale);
                    }
                }
            }
        }
        return HSVUtil.referenceOutput(algo, state.pixels, width, height);
    }

    algo.presetMultiplier = 1.6;
    algo.properties.push(
      "name:presetMultiplier|needs:mode=Artistic|type:float|display:Fill Amount|" +
      "write:setMultiplier|read:getMultiplier");

    algo.setMultiplier = function(_v) { algo.presetMultiplier = parseFloat(_v); };
    algo.getMultiplier = function() { return algo.presetMultiplier; };

    algo.presetSmoothing = 5;
    algo.properties.push(
      "name:presetSmoothing|needs:mode=Artistic|type:range|display:Smoothing|" +
      "values:1,10|write:setSmoothing|read:getSmoothing");
    algo.setSmoothing = function(_v) {
      algo.presetSmoothing = Math.round(HSVUtil.parseNumber(_v, algo.presetSmoothing, 1, 10));
    };
    algo.getSmoothing = function() { return algo.presetSmoothing; };

    var smoothPow = [0, 0, 0];

    // Bar-level build-up / release state
    var barState = {bar: 0, flash: 0};

    var BEAT_PULSE_AMP = 0.25;
    var idx = new Array(3);

    algo.rgbMapStepCount = function(width, height)
    {
        return 1;
    };

    algo.rgbMapSetColors = function(rawColors) { };

    algo.rgbMapGetColors = function() { return []; };

    algo.rgbMap = function(width, height, rgb, step, audio)
    {
        if (algo.presetMode === "Reference") return referenceMap(width, height, audio);
        var map = HSVUtil.createMap(width, height);

        if (!audio)
            return map;

        var rawPows = [audio.low, audio.mid, audio.high];
        var frameScale = audio.timing ? audio.timing.deltaSeconds * 50 : 1;
        // Asymmetric EMA: fast attack, slow decay on bar-fill power
        for (var sb = 0; sb < 3; sb++)
            smoothPow[sb] = HSVUtil.smoothFollow(smoothPow[sb], rawPows[sb], algo.presetSmoothing, frameScale);

        // --- Bar-level build-up ---
        var rawEnergy = (rawPows[0] + rawPows[1] * 0.5 + rawPows[2] * 0.3) / 1.8;
        HSVUtil.barEnvelope(barState, rawEnergy, audio.dt, audio.downbeat, Math.pow(0.85, frameScale));

        var beatBoost = 1.0 + BEAT_PULSE_AMP * audio.cosPulse;

        // Release momentarily extends bar fill so bars "breathe" with the phrase
        var fillBoost = 1.0 + barState.flash * 0.35;
        for (var k = 0; k < 3; k++)
            idx[k] = Math.min(width, Math.floor(algo.presetMultiplier * fillBoost * width * smoothPow[k]));

        for (var y = 0; y < height; y++)
        {
            for (var x = 0; x < width; x++)
            {
                // Widest-reaching band's color wins (last band covering x)
                var col = null;
                for (var k = 0; k < 3; k++) {
                    if (x < idx[k]) col = algo.colors[k];
                }

                if (col) {
                    // Full brightness on the beat; between beats the bars rest lower
                    var brightness = Math.min(1.0, (beatBoost + barState.flash * 0.4) / (1.0 + BEAT_PULSE_AMP));
                    HSVUtil.setPixel(map, width, x, y, col.h, col.s, col.v * brightness);
                }
            }
        }

        return map;
    };

    HSVUtil.fullPeaks(algo, {hits: true});
    testAlgo = algo;
    return algo;
  }
)();
