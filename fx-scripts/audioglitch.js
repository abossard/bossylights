// Parts of this file come from LedFx, https://github.com/LedFx/LedFx, through the QLC+ fork https://github.com/abossard/qlcplus at commit d2e6b2b4372708dfb29cbc29ae5e3d723e32f9d4.
// Copyright (c) 2018 Austin Hodges and the LedFx contributors.
/*
  Q Light Controller Plus
  audioglitch.js

  Copyright (c) QLC+ contributors
  Ported from LedFX "Glitch" effect (MIT License)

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
    algo.name = "Audio Glitch";
    algo.author = "Ported from LedFx";
    algo.acceptColors = 3; // low/mid/high mel-bank gradient
    algo.usesAudio = true;
    algo.properties = new Array();
    algo.presetMode = "Artistic";
    algo.properties.push("name:mode|type:list|display:Response|values:Artistic,LedFx Glitch|write:setMode|read:getMode");
    algo.setMode = function(v) { algo.presetMode = v === "LedFx Glitch" ? v : "Artistic"; };
    algo.getMode = function() { return algo.presetMode; };

    algo.presetReactivity = 0.3;
    algo.properties.push(
      "name:presetReactivity|type:float|display:Reactivity|" +
      "write:setReactivity|read:getReactivity");
    algo.presetSpeed = 0.125;
    algo.properties.push(
      "name:presetSpeed|type:float|display:Speed (cyc/beat)|" +
      "write:setSpeed|read:getSpeed");
    algo.presetSaturation = 1.0;
    algo.properties.push(
      "name:presetSaturation|type:float|display:Saturation Threshold|" +
      "write:setSaturation|read:getSaturation");
    algo.presetComplexity = 5;
    algo.properties.push(
      "name:presetComplexity|needs:mode=Artistic|type:range|display:Complexity|" +
      "values:1,10|write:setComplexity|read:getComplexity");

    algo.setSpeed = function(_v) { algo.presetSpeed = HSVUtil.parseNumber(_v, algo.presetSpeed, 0, 10); };
    algo.getSpeed = function() { return algo.presetSpeed; };
    algo.setSaturation = function(_v) { algo.presetSaturation = HSVUtil.parseNumber(_v, algo.presetSaturation, 0, 1); };
    algo.getSaturation = function() { return algo.presetSaturation; };
    algo.setComplexity = function(_v) { algo.presetComplexity = HSVUtil.parseNumber(_v, algo.presetComplexity, 1, 10); };
    algo.getComplexity = function() { return algo.presetComplexity; };

    algo.setReactivity = function(_v) { algo.presetReactivity = HSVUtil.parseNumber(_v, algo.presetReactivity, 0, 1); };
    algo.getReactivity = function() { return algo.presetReactivity; };

    // 0xFF0080=pink, 0xFFFF00=yellow, 0xFFFFFF=white
    var DEFAULT_BAND_COLORS = [
        {h: 0.917, s: 1.0, v: 1.0},
        {h: 0.167, s: 1.0, v: 1.0},
        {h: 0.0,   s: 0.0, v: 1.0}
    ];
    // Per-track ratios relative to presetSpeed (preserves old PHASE_SPEED_* proportions).
    var MED_RATIO  = 5.0;
    var T4_RATIO   = 2.0;
    var T5_RATIO   = 0.5;
    var FAST_RATIO = 20.0;
    var AUDIO_TIME_BOOST_PER_FRAME_MS = 50;
    var HIT_FLOOR = 0.4;
    var HIT_RANGE = 0.6;
    var STRIPE_MID = 0.3;
    var STRIPE_AMP = 0.2;
    var FLASH_DECAY = 0.15;
    var COLOR_FLOOR = 0.35;
    var BRIGHT_FLOOR = 0.4;
    var STRIPE_FLOOR = 0.15;
    var glitchLedTimestepMs = 0;
    var NOMINAL_HZ = 60;
    var glitchLedKeys = {audioKey: "", geometryKey: ""};
    var getLedFxOutputOptions = HSVUtil.attachStripTransformControls(algo, {
        prefix: "ledFx",
        display: "LedFx "
    });
    var phaseSlow = { phase: 0 };
    var phaseMed  = { phase: 0 };
    var phaseT4   = { phase: 0 };
    var phaseT5   = { phase: 0 };
    var phaseFast = { phase: 0 };
    var flashColor = null;
    var flashLevel = 0;

    // Artistic's own wave, 1 - HSVUtil.triangle(x); LedFx Glitch uses LedFx's HSVUtil.triangle.
    function triangle(x) { return Math.abs(HSVUtil.wrap(x, 1) * 2 - 1); }

    function dominantBandHsv(audio) {
        var colors = algo.hasUserColors ? algo.colors : DEFAULT_BAND_COLORS;
        return colors[Math.max(0, HSVUtil.dominantBand(audio))];
    }

    algo.rgbMapStepCount = function(width, height) { return 1; };
    algo.rgbMapSetColors = function(rawColors) { };
    algo.rgbMapGetColors = function() { return []; };

    algo.rgbMap = function(width, height, rgb, step, audio)
    {
        var map = HSVUtil.createMap(width, height);
        if (!audio) return map;

        var ledFxMode = algo.presetMode === "LedFx Glitch";
        if (ledFxMode) {
            if (HSVUtil.audioStateChanged(glitchLedKeys, audio, width, height)) {
                glitchLedTimestepMs = 0;
            }
            var dtSec = HSVUtil.audioSeconds(audio);
            var lowPower = HSVUtil.clamp01(isFinite(audio.low) ? audio.low : 0);
            var speed = algo.presetSpeed;
            var speedSafe = speed > 0 ? speed : 0.00001;
            var reactivity = algo.presetReactivity;
            var satThreshold = HSVUtil.clamp01(algo.presetSaturation);
            var count = Math.max(1, width * height);

            glitchLedTimestepMs += dtSec * 1000.0;
            glitchLedTimestepMs += lowPower * reactivity / speedSafe * 1000.0 * dtSec * NOMINAL_HZ;

            var t1 = HSVUtil.time01(speed * 0.5, glitchLedTimestepMs) * Math.PI * 2;
            var t2 = HSVUtil.time01(speed * 0.5, glitchLedTimestepMs);
            var t3 = HSVUtil.time01(speed * 2.5, glitchLedTimestepMs);
            var t4 = HSVUtil.time01(speed * 1.0, glitchLedTimestepMs) * Math.PI * 2;
            var t5 = HSVUtil.time01(speed * 0.25, glitchLedTimestepMs);
            var t6 = HSVUtil.time01(speed * 10.0, glitchLedTimestepMs);

            var m = STRIPE_MID + HSVUtil.triangle(t2) * STRIPE_AMP;
            var c = HSVUtil.triangle(t3) * 10.0 + 4.0 * Math.sin(t4);
            var stops = HSVUtil.ledFxGradientStops(algo);
            var ledFxOutputOptions = getLedFxOutputOptions();
            var denom = Math.max(1, count - 1);

            for (var i = 0; i < count; i++) {
                var x = i % width;
                var y = Math.floor(i / width);
                var centered = (i - count / 2) / count;
                var i2 = (i / denom) * 5.0;
                var i3 = -1.0 + i / denom;

                var h = ((centered * c) % m + m) % m;
                h += Math.sin(t1);

                var s1 = HSVUtil.triangle((t5 + i2) % 1);
                s1 *= s1;
                var s2 = HSVUtil.triangle((t6 - i3) % 1);
                s2 = Math.pow(s2, 4);
                var sat = 1 - HSVUtil.triangle(s1 * s2);
                if (sat < satThreshold) sat = satThreshold;
                if (sat > 1) sat = 1;

                var hsvOut = HSVUtil.ledFxColor(stops, HSVUtil.mod1(h), sat, 1);
                HSVUtil.setPixel(map, width, x, y, hsvOut.h, hsvOut.s, hsvOut.v);
            }

            HSVUtil.applyStripTransforms(map, width, height, ledFxOutputOptions);
            return map;
        }

        var speed = algo.presetSpeed;
        var reactivity = algo.presetReactivity;
        var satThreshold = algo.presetSaturation;
        var complexity = algo.presetComplexity;

        // Audio-reactive time boost (extra beats per reference frame)
        var frames = HSVUtil.elapsedFrames(audio);
        var boostBeats = audio.low * reactivity / Math.max(0.001, speed) * AUDIO_TIME_BOOST_PER_FRAME_MS * audio.bpm / 60000 * frames;
        var effectiveDt = audio.dt + boostBeats;

        // t1 and t2 share the slow accumulator (read once, reuse value).
        phaseSlow.phase = (phaseSlow.phase + effectiveDt * speed) % 1.0;
        var slow01 = phaseSlow.phase;
        var t1 = slow01 * Math.PI * 2;
        var t2 = slow01;
        phaseMed.phase = (phaseMed.phase + effectiveDt * speed * MED_RATIO) % 1.0;
        var t3 = phaseMed.phase;
        phaseT4.phase = (phaseT4.phase + effectiveDt * speed * T4_RATIO) % 1.0;
        var t4 = phaseT4.phase * Math.PI * 2;
        phaseT5.phase = (phaseT5.phase + effectiveDt * speed * T5_RATIO) % 1.0;
        var t5 = phaseT5.phase;
        phaseFast.phase = (phaseFast.phase + effectiveDt * speed * FAST_RATIO) % 1.0;
        var t6 = phaseFast.phase;

        if (audio.onset || audio.beatFired) {
            flashColor = dominantBandHsv(audio);
            flashLevel = Math.min(1.0, HIT_FLOOR + HIT_RANGE * audio.onsetIntensity);
        }
        var dominant = (flashLevel > 0.01 && flashColor) ? flashColor : dominantBandHsv(audio);

        // Glitch: modular arithmetic creates digital artifacts
        var m = STRIPE_MID + triangle(t2) * STRIPE_AMP;
        var c = triangle(t3) * complexity * 2 + 4 * Math.sin(t4);
        var brightness = Math.max(flashLevel, BRIGHT_FLOOR + (1 - BRIGHT_FLOOR) * HSVUtil.clamp01(audio.low));

        for (var x = 0; x < width; x++) {
            var il = (x - width / 2) / width;

            var h = ((il * c) % m + m) % m;
            h = h + Math.sin(t1);

            // Saturation from layered triangle waves
            var s1 = triangle((t5 + x / width * 5) % 1);
            s1 = s1 * s1;
            var s2 = triangle((t6 - x / width) % 1);
            s2 = s2 * s2 * s2 * s2;
            var sat = 1 - HSVUtil.triangle(s1 * s2);
            sat = Math.max(satThreshold, Math.min(1, sat));

            var hNorm = HSVUtil.wrap(h, 1);
            var stripe = STRIPE_FLOOR + (1 - STRIPE_FLOOR) * triangle(HSVUtil.wrap(il * c, m) / m + Math.sin(t1));
            var tAbs = Math.abs(il * 2);
            var glitchMix = 0.55 + (1 - tAbs * 0.3) * 0.45;

            var hOut = HSVUtil.mod1(dominant.h + hNorm * (1 - dominant.s) * 0.4);
            var sOut = HSVUtil.clamp01(dominant.s * sat);
            var vOut = HSVUtil.clamp01((COLOR_FLOOR + glitchMix) * brightness * dominant.v) * stripe;

            for (var y = 0; y < height; y++)
                HSVUtil.setPixel(map, width, x, y, hOut, sOut, vOut);
        }
        flashLevel = Math.max(0, flashLevel - FLASH_DECAY * frames);

        return map;
    };

    testAlgo = algo;
    return algo;
  }
)();
