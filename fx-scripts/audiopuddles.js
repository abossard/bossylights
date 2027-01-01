// Parts of this file come from LedFx, https://github.com/LedFx/LedFx, through the QLC+ fork https://github.com/abossard/qlcplus at commit d2e6b2b4372708dfb29cbc29ae5e3d723e32f9d4.
// Copyright (c) 2018 Austin Hodges and the LedFx contributors.
/*
  Q Light Controller Plus
  audiopuddles.js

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
    algo.name = "Audio Puddles";
    algo.author = "QLC+ contributors";
    algo.acceptColors = 5;
    algo.usesAudio = true;
    algo.properties = new Array();
    algo.presetMode = "Artistic";
    algo.properties.push("name:mode|type:list|display:Response|values:Artistic,Rain Pulse|write:setMode|read:getMode");
    algo.setMode = function(v) { algo.presetMode = v === "Rain Pulse" ? v : "Artistic"; };
    algo.getMode = function() { return algo.presetMode; };

    algo.presetMaxRipples = 8;
    algo.properties.push(
      "name:presetMaxRipples|needs:mode=Artistic|type:range|display:Max Concurrent Ripples|" +
      "values:1,32|write:setMaxRipples|read:getMaxRipples");
    algo.setMaxRipples = function(v) { algo.presetMaxRipples = Math.round(HSVUtil.parseNumber(v, algo.presetMaxRipples, 1, 32)); };
    algo.getMaxRipples = function() { return algo.presetMaxRipples; };

    algo.presetExpansionSpeed = 30;
    algo.properties.push(
      "name:presetExpansionSpeed|needs:mode=Artistic|type:range|display:Expansion Speed (px/s)|" +
      "values:5,200|write:setExpansionSpeed|read:getExpansionSpeed");
    algo.setExpansionSpeed = function(v) { algo.presetExpansionSpeed = HSVUtil.parseNumber(v, algo.presetExpansionSpeed, 5, 200); };
    algo.getExpansionSpeed = function() { return algo.presetExpansionSpeed; };

    algo.presetMaxRadius = 30;
    algo.properties.push(
      "name:presetMaxRadius|needs:mode=Artistic|type:range|display:Max Radius (px)|" +
      "values:4,120|write:setMaxRadius|read:getMaxRadius");
    algo.setMaxRadius = function(v) { algo.presetMaxRadius = HSVUtil.parseNumber(v, algo.presetMaxRadius, 4, 120); };
    algo.getMaxRadius = function() { return algo.presetMaxRadius; };

    algo.presetLifeMs = 1500;
    algo.properties.push(
      "name:presetLifeMs|needs:mode=Artistic|type:range|display:Ripple Lifetime (ms)|" +
      "values:200,5000|write:setLifeMs|read:getLifeMs");
    algo.setLifeMs = function(v) { algo.presetLifeMs = HSVUtil.parseNumber(v, algo.presetLifeMs, 200, 5000); };
    algo.getLifeMs = function() { return algo.presetLifeMs; };

    algo.presetRingWidth = 2;
    algo.properties.push(
      "name:presetRingWidth|needs:mode=Artistic|type:range|display:Ring Width (px)|" +
      "values:1,8|write:setRingWidth|read:getRingWidth");
    algo.setRingWidth = function(v) { algo.presetRingWidth = HSVUtil.parseNumber(v, algo.presetRingWidth, 1, 8); };
    algo.getRingWidth = function() { return algo.presetRingWidth; };

    algo.presetTrigger = "Onset";
    algo.properties.push(
      "name:presetTrigger|needs:mode=Artistic|type:list|display:Trigger|" +
      "values:Onset,Kick,Beat|write:setTrigger|read:getTrigger");
    algo.setTrigger = function(v) { algo.presetTrigger = String(v); };
    algo.getTrigger = function() { return algo.presetTrigger; };

    algo.presetMinSpawnMs = 80;
    algo.properties.push(
      "name:presetMinSpawnMs|needs:mode=Artistic|type:range|display:Min Spawn Interval (ms)|" +
      "values:0,500|write:setMinSpawnMs|read:getMinSpawnMs");
    algo.setMinSpawnMs = function(v) { algo.presetMinSpawnMs = HSVUtil.parseNumber(v, algo.presetMinSpawnMs, 0, 500); };
    algo.getMinSpawnMs = function() { return algo.presetMinSpawnMs; };
    algo.presetRainBand = "Lows";
    algo.properties.push(
      "name:presetRainBand|needs:mode=Rain Pulse|type:list|display:Rain Pulse Band|" +
      "values:Lows,Mids,Highs|write:setRainBand|read:getRainBand");
    algo.setRainBand = function(v) {
      algo.presetRainBand = v === "Mids" || v === "Highs" ? v : "Lows";
    };
    algo.getRainBand = function() { return algo.presetRainBand; };
    algo.presetRainSensitivity = "Medium";
    algo.properties.push(
      "name:presetRainSensitivity|needs:mode=Rain Pulse|type:list|display:Rain Pulse Sensitivity|" +
      "values:Low,Medium,High|write:setRainSensitivity|read:getRainSensitivity");
    algo.setRainSensitivity = function(v) {
      algo.presetRainSensitivity = v === "Low" || v === "High" ? v : "Medium";
      if (algo.presetRainSensitivity === "Low") {
          algo.presetRainLowsSensitivity = 0.08;
          algo.presetRainMidsSensitivity = 0.08;
          algo.presetRainHighsSensitivity = 0.08;
      } else if (algo.presetRainSensitivity === "High") {
          algo.presetRainLowsSensitivity = 0.22;
          algo.presetRainMidsSensitivity = 0.22;
          algo.presetRainHighsSensitivity = 0.22;
      } else {
          algo.presetRainLowsSensitivity = 0.14;
          algo.presetRainMidsSensitivity = 0.14;
          algo.presetRainHighsSensitivity = 0.14;
      }
    };
    algo.getRainSensitivity = function() { return algo.presetRainSensitivity; };
    algo.presetRainLowsSensitivity = 0.1;
    algo.presetRainMidsSensitivity = 0.05;
    algo.presetRainHighsSensitivity = 0.1;
    algo.properties.push(
      "name:presetRainLowsSensitivity|needs:mode=Rain Pulse&presetRainBand=Lows|type:float|values:0.03,0.3|display:Lows Sensitivity|" +
      "write:setRainLowsSensitivity|read:getRainLowsSensitivity");
    algo.properties.push(
      "name:presetRainMidsSensitivity|needs:mode=Rain Pulse&presetRainBand=Mids|type:float|values:0.03,0.3|display:Mids Sensitivity|" +
      "write:setRainMidsSensitivity|read:getRainMidsSensitivity");
    algo.properties.push(
      "name:presetRainHighsSensitivity|needs:mode=Rain Pulse&presetRainBand=Highs|type:float|values:0.03,0.3|display:Highs Sensitivity|" +
      "write:setRainHighsSensitivity|read:getRainHighsSensitivity");
    algo.setRainLowsSensitivity = function(v) {
      var value = parseFloat(v);
      if (!isFinite(value)) return;
      algo.presetRainLowsSensitivity = Math.max(0.03, Math.min(0.3, value));
    };
    algo.getRainLowsSensitivity = function() { return algo.presetRainLowsSensitivity; };
    algo.setRainMidsSensitivity = function(v) {
      var value = parseFloat(v);
      if (!isFinite(value)) return;
      algo.presetRainMidsSensitivity = Math.max(0.03, Math.min(0.3, value));
    };
    algo.getRainMidsSensitivity = function() { return algo.presetRainMidsSensitivity; };
    algo.setRainHighsSensitivity = function(v) {
      var value = parseFloat(v);
      if (!isFinite(value)) return;
      algo.presetRainHighsSensitivity = Math.max(0.03, Math.min(0.3, value));
    };
    algo.getRainHighsSensitivity = function() { return algo.presetRainHighsSensitivity; };
    algo.presetRainLowsColor = "#ffffff";
    algo.presetRainMidsColor = "#ff0000";
    algo.presetRainHighsColor = "#0000ff";
    algo.properties.push(
      "name:presetRainLowsColor|needs:mode=Rain Pulse&presetRainBand=Lows|type:string|display:Lows Color (#rrggbb)|" +
      "write:setRainLowsColor|read:getRainLowsColor");
    algo.properties.push(
      "name:presetRainMidsColor|needs:mode=Rain Pulse&presetRainBand=Mids|type:string|display:Mids Color (#rrggbb)|" +
      "write:setRainMidsColor|read:getRainMidsColor");
    algo.properties.push(
      "name:presetRainHighsColor|needs:mode=Rain Pulse&presetRainBand=Highs|type:string|display:Highs Color (#rrggbb)|" +
      "write:setRainHighsColor|read:getRainHighsColor");
    algo.setRainLowsColor = function(v) {
      if (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v))
          algo.presetRainLowsColor = v.toLowerCase();
    };
    algo.getRainLowsColor = function() { return algo.presetRainLowsColor; };
    algo.setRainMidsColor = function(v) {
      if (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v))
          algo.presetRainMidsColor = v.toLowerCase();
    };
    algo.getRainMidsColor = function() { return algo.presetRainMidsColor; };
    algo.setRainHighsColor = function(v) {
      if (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v))
          algo.presetRainHighsColor = v.toLowerCase();
    };
    algo.getRainHighsColor = function() { return algo.presetRainHighsColor; };

    algo.ripples = [];
    algo.spawnAccumMs = 1e9; // start ready
    algo.rainPulseStrip = [];
    algo.rainPulseBaseline = [0, 0, 0];
    algo.rainPulseDecayFrames = 0;
    var TAIL = 20; // px
    var state = { audioKey: "", geometryKey: "" };

    algo.rgbMapStepCount = function(_w, _h) { return 1; };
    algo.rgbMapSetColors = function(_raw) { };
    algo.rgbMapGetColors = function() { return []; };

    function rainBandPeaks(audio) {
        var bank = audio && audio.banks && audio.banks.full;
        if (!bank || !bank.count || !bank.processed) {
            return [
                HSVUtil.clamp01(audio.low || 0),
                HSVUtil.clamp01(audio.mid || 0),
                HSVUtil.clamp01(audio.high || 0)
            ];
        }
        var values = bank.processed;
        var bounds = [0, Math.floor(values.length * 0.2), Math.floor(values.length * 0.5), values.length];
        var peaks = [0, 0, 0];
        for (var slot = 0; slot < 3; slot++) {
            for (var i = bounds[slot]; i < bounds[slot + 1]; i++)
                peaks[slot] = Math.max(peaks[slot], HSVUtil.clamp01(values[i] || 0));
        }
        return peaks;
    }

    function renderRainPulse(width, height, dt, audio) {
        var n = width * height;
        var map = HSVUtil.createMap(width, height);
        if (algo.rainPulseStrip.length !== n) {
            algo.rainPulseStrip = new Array(n);
            for (var reset = 0; reset < n; reset++)
                algo.rainPulseStrip[reset] = [0, 0, 0];
        }
        if (dt > 0) {
            var slot = algo.presetRainBand === "Mids" ? 1 : (algo.presetRainBand === "Highs" ? 2 : 0);
            var peaks = rainBandPeaks(audio);
            var threshold = [algo.presetRainLowsSensitivity, algo.presetRainMidsSensitivity,
                algo.presetRainHighsSensitivity][slot];
            if (peaks[slot] - algo.rainPulseBaseline[slot] > HSVUtil.clamp01(threshold)) {
                var color = HSVUtil.parseHexRgb([algo.presetRainLowsColor, algo.presetRainMidsColor,
                    algo.presetRainHighsColor][slot]);
                for (var c = 0; c < 3; c++) {
                    var level = Math.round(255 * HSVUtil.clamp01(color[c]));
                    for (var i = 0; i < n; i++) algo.rainPulseStrip[i][c] = level;
                }
            }

            var frames = HSVUtil.elapsedFrames(audio);
            for (var b = 0; b < 3; b++)
                algo.rainPulseBaseline[b] = HSVUtil.attackRelease(algo.rainPulseBaseline[b], peaks[b], 0.99, 0.5, frames);

            // Whole 20 ms decay steps; the rest carries over to the next render.
            algo.rainPulseDecayFrames += frames;
            var decaySteps = Math.round(algo.rainPulseDecayFrames);
            algo.rainPulseDecayFrames -= decaySteps;
            for (var step = 0; step < decaySteps; step++) {
                for (var d = 0; d < n; d++) {
                    algo.rainPulseStrip[d][0] = Math.floor(algo.rainPulseStrip[d][0] * 0.9);
                    algo.rainPulseStrip[d][1] = Math.floor(algo.rainPulseStrip[d][1] * 0.9);
                    algo.rainPulseStrip[d][2] = Math.floor(algo.rainPulseStrip[d][2] * 0.9);
                }
            }
        }

        for (var x = 0; x < n; x++) {
            var rgb = algo.rainPulseStrip[x];
            var hsv = HSVUtil.rgbToHsv(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255);
            var o = x * 3;
            map[o] = hsv.h;
            map[o + 1] = hsv.s;
            map[o + 2] = hsv.v;
        }
        return map;
    }

    algo.rgbMap = function(width, height, rgb, step, audio) {
        if (!audio)
            return HSVUtil.createMap(width, height);
        if (HSVUtil.audioStateChanged(state, audio, width, height)) {
            algo.ripples = [];
            algo.spawnAccumMs = 1e9;
            algo.rainPulseStrip = [];
            algo.rainPulseBaseline = [0, 0, 0];
            algo.rainPulseDecayFrames = 0;
        }
        var dt = HSVUtil.audioSeconds(audio);
        if (algo.presetMode === "Rain Pulse")
            return renderRainPulse(width, height, dt, audio);
        var map = HSVUtil.createMap(width, height);

        var intensity = algo.presetTrigger === "Beat" ? 1.0 : audio.onsetIntensity;
        var eventName = algo.presetTrigger === "Kick" ? "kick" :
            algo.presetTrigger === "Beat" ? "beat" : "onset";
        var trigger = eventName === "kick" ? (audio.version >= 6 ? audio.kickFired : audio.beatFired) :
            eventName === "beat" ? audio.beatFired : audio.onset;
        var count = audio.events ? audio.events.delta[eventName] : (trigger ? 1 : 0);
        algo.spawnAccumMs += dt * 1000;
        var canSpawn = algo.spawnAccumMs >= algo.presetMinSpawnMs;

        for (var spawn = 0; canSpawn && spawn < Math.min(count, algo.presetMaxRipples); spawn++) {
            // Hue cycles by ripple index
            var rippleIdx = algo.ripples.length;
            var color = HSVUtil.gradientAt(algo.colors, (rippleIdx % 12) / 11.0);
            var maxR = algo.presetMaxRadius * (0.5 + 0.5 * intensity);
            var ripple = {
                cx: Math.floor(Math.random() * width),
                cy: Math.floor(Math.random() * height),
                radius: 0,
                maxRadius: maxR,
                age: 0,
                lifeMs: algo.presetLifeMs,
                color: color
            };
            if (algo.ripples.length >= algo.presetMaxRipples) {
                // Replace oldest/weakest: pick the ripple with the largest age/lifeMs ratio.
                var worstIdx = 0;
                var worstScore = -1;
                for (var k = 0; k < algo.ripples.length; k++) {
                    var rk = algo.ripples[k];
                    var score = rk.age / rk.lifeMs;
                    if (score > worstScore) { worstScore = score; worstIdx = k; }
                }
                algo.ripples[worstIdx] = ripple;
            } else {
                algo.ripples.push(ripple);
            }
            algo.spawnAccumMs = 0;
        }

        for (var i = algo.ripples.length - 1; i >= 0; i--) {
            var r = algo.ripples[i];
            r.radius += algo.presetExpansionSpeed * dt;
            r.age += dt * 1000;
            if (r.age >= r.lifeMs || r.radius > r.maxRadius) {
                algo.ripples.splice(i, 1);
            }
        }

        var ringW = algo.presetRingWidth;
        for (var ri = 0; ri < algo.ripples.length; ri++) {
            var rp = algo.ripples[ri];
            var alpha = 1.0 - (rp.age / rp.lifeMs);
            if (alpha <= 0) continue;
            var x0 = Math.floor(rp.cx - rp.radius - ringW);
            var x1 = Math.ceil(rp.cx + rp.radius + ringW);
            var y0 = Math.floor(rp.cy - rp.radius - ringW);
            var y1 = Math.ceil(rp.cy + rp.radius + ringW);
            // Clamp render-side bounds.
            if (x0 < 0) x0 = 0;
            if (y0 < 0) y0 = 0;
            if (x1 > width - 1)  x1 = width - 1;
            if (y1 > height - 1) y1 = height - 1;
            for (var y = y0; y <= y1; y++) {
                for (var x = x0; x <= x1; x++) {
                    var dx = x - rp.cx;
                    var dy = y - rp.cy;
                    var d = Math.sqrt(dx * dx + dy * dy);
                    // The light behind the ring fades slowly.
                    var behind = rp.radius - d;
                    var edge = Math.max(1 - Math.abs(behind) / ringW,
                        behind > 0 ? 0.5 * (1 - behind / TAIL) : 0);
                    if (edge > 0)
                        HSVUtil.addPixel(map, width, height, x, y, rp.color.h, rp.color.s, rp.color.v * edge * alpha);
                }
            }
        }

        return map;
    };

    testAlgo = algo;
    return algo;
  }
)();
