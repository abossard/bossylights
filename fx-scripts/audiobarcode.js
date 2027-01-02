// Parts of this file come from LedFx, https://github.com/LedFx/LedFx, through the QLC+ fork https://github.com/abossard/qlcplus at commit d2e6b2b4372708dfb29cbc29ae5e3d723e32f9d4.
// Copyright (c) 2018 Austin Hodges and the LedFx contributors.
/*
  Q Light Controller Plus
  audiobarcode.js

  Copyright (c) QLC+ contributors

  Licensed under the Apache License, Version 2.0 (the "License");
  you may not use this file except in compliance with the License.
  You may obtain a copy of the License at

      http://www.apache.org/licenses/LICENSE-2.0.txt
*/

// Note: when Trigger=Flux, spawning is level-triggered (a new line is spawned
// every frame the flux value remains above the threshold, rate-limited by
// presetMinSpawnMs). Use Trigger=Onset for one-shot per articulation.

var testAlgo;

(
  function () {
    var referenceState = null;
    var scrollPlusState = null;
    var algo = new Object;
    algo.apiVersion = 3;
    algo.name = "Audio Barcode";
    algo.author = "QLC+ contributors";
    algo.acceptColors = 5;
    algo.usesAudio = true;
    algo.properties = new Array();

    algo.presetMode = "Artistic";
    algo.properties.push("name:mode|type:list|display:Response|values:Artistic,Reference,Scroll+|write:setMode|read:getMode");
    algo.setMode = function(v) {
      algo.presetMode = (v === "Reference" || v === "Scroll+") ? v : "Artistic";
      referenceState = null;
      scrollPlusState = null;
    };
    algo.getMode = function() { return algo.presetMode; };
    algo.referenceBlur = 1.5;
    algo.referenceMirror = "On";
    algo.referenceBrightness = 0.7;
    algo.referencePalette = "#ff0000,#00ff00,#0000ff";
    algo.referenceSpeed = 3;
    algo.referenceDecay = 0.97;
    algo.referenceThreshold = 0;
    algo.referenceRangeStart = 0;
    algo.referenceRangeEnd = 1;
    algo.referenceFlip = "Off";
    algo.referenceBackgroundMode = "Off";
    algo.referenceBackgroundColor = "#000080";
    algo.referenceBackgroundBrightness = 1;
    algo.scrollPlusSpeed = 0.5;
    algo.scrollPlusDecay = 0.5;
    algo.scrollPlusThreshold = 0.1;
    algo.properties.push("name:referenceBlur|type:float|display:Reference Blur|write:setReferenceBlur|read:getReferenceBlur");
    algo.properties.push("name:referenceMirror|type:list|display:Reference Mirror|values:Off,On|write:setReferenceMirror|read:getReferenceMirror");
    algo.properties.push("name:referenceBrightness|type:float|display:Reference Brightness|write:setReferenceBrightness|read:getReferenceBrightness");
    algo.properties.push("name:referencePalette|type:string|display:Reference RGB Palette|write:setReferencePalette|read:getReferencePalette");
    algo.properties.push("name:referenceSpeed|type:range|display:Reference Speed (px/tick)|values:1,10|write:setReferenceSpeed|read:getReferenceSpeed");
    algo.properties.push("name:referenceDecay|type:float|values:0.8,1|display:Reference Decay (0.8..1)|write:setReferenceDecay|read:getReferenceDecay");
    algo.properties.push("name:referenceThreshold|type:float|values:0,1|display:Reference Threshold (0..1)|write:setReferenceThreshold|read:getReferenceThreshold");
    algo.properties.push("name:referenceRangeStart|type:float|values:0,1|display:Reference Range Start (0..1)|write:setReferenceRangeStart|read:getReferenceRangeStart");
    algo.properties.push("name:referenceRangeEnd|type:float|values:0,1|display:Reference Range End (0..1)|write:setReferenceRangeEnd|read:getReferenceRangeEnd");
    algo.properties.push("name:referenceFlip|type:list|display:Reference Flip|values:Off,On|write:setReferenceFlip|read:getReferenceFlip");
    algo.properties.push("name:referenceBackgroundMode|type:list|display:Reference Background Mode|values:Off,Additive|write:setReferenceBackgroundMode|read:getReferenceBackgroundMode");
    algo.properties.push("name:referenceBackgroundColor|needs:referenceBackgroundMode=Additive|type:string|display:Reference Background Color (#rrggbb)|write:setReferenceBackgroundColor|read:getReferenceBackgroundColor");
    algo.properties.push("name:referenceBackgroundBrightness|needs:referenceBackgroundMode=Additive|type:float|values:0,1|display:Reference Background Brightness (0..1)|write:setReferenceBackgroundBrightness|read:getReferenceBackgroundBrightness");
    algo.properties.push("name:scrollPlusSpeed|needs:mode=Scroll+|type:float|values:0.01,2|display:Scroll+ Speed (strips/s)|write:setScrollPlusSpeed|read:getScrollPlusSpeed");
    algo.properties.push("name:scrollPlusDecay|needs:mode=Scroll+|type:float|values:0,2|display:Scroll+ Decay (linear/s)|write:setScrollPlusDecay|read:getScrollPlusDecay");
    algo.properties.push("name:scrollPlusThreshold|needs:mode=Scroll+|type:float|values:0,1|display:Scroll+ Threshold|write:setScrollPlusThreshold|read:getScrollPlusThreshold");
    algo.setReferenceBlur = function(v) { algo.referenceBlur = Math.max(0, Math.min(10, parseFloat(v) || 0)); };
    algo.getReferenceBlur = function() { return algo.referenceBlur; };
    algo.setReferenceMirror = function(v) { algo.referenceMirror = v === "On" ? "On" : "Off"; };
    algo.getReferenceMirror = function() { return algo.referenceMirror; };
    algo.setReferenceBrightness = function(v) { algo.referenceBrightness = HSVUtil.clamp01(parseFloat(v) || 0); };
    algo.getReferenceBrightness = function() { return algo.referenceBrightness; };
    algo.setReferencePalette = function(v) { if (/^#[0-9a-f]{6},#[0-9a-f]{6},#[0-9a-f]{6}$/i.test(v)) algo.referencePalette = v; };
    algo.getReferencePalette = function() { return algo.referencePalette; };
    algo.setReferenceSpeed = function(v) {
      var value = parseInt(v, 10);
      if (!isFinite(value)) value = 3;
      algo.referenceSpeed = Math.max(1, Math.min(10, value));
    };
    algo.getReferenceSpeed = function() { return algo.referenceSpeed; };
    algo.setReferenceDecay = function(v) {
      var value = parseFloat(v);
      if (!isFinite(value)) value = 0.97;
      algo.referenceDecay = Math.max(0.8, Math.min(1, value));
    };
    algo.getReferenceDecay = function() { return algo.referenceDecay; };
    algo.setReferenceThreshold = function(v) {
      algo.referenceThreshold = HSVUtil.clamp01(parseFloat(v) || 0);
    };
    algo.getReferenceThreshold = function() { return algo.referenceThreshold; };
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
    algo.setScrollPlusSpeed = function(v) { algo.scrollPlusSpeed = Math.max(0.01, Math.min(2, parseFloat(v) || 0.5)); };
    algo.getScrollPlusSpeed = function() { return algo.scrollPlusSpeed; };
    algo.setScrollPlusDecay = function(v) { algo.scrollPlusDecay = Math.max(0, Math.min(2, parseFloat(v) || 0)); };
    algo.getScrollPlusDecay = function() { return algo.scrollPlusDecay; };
    algo.setScrollPlusThreshold = function(v) { algo.scrollPlusThreshold = HSVUtil.clamp01(parseFloat(v) || 0); };
    algo.getScrollPlusThreshold = function() { return algo.scrollPlusThreshold; };

    function bandLevels(values, threshold) {
      var bounds = [0, Math.floor(values.length * 0.2), Math.floor(values.length * 0.5), values.length];
      var levels = [0, 0, 0];
      for (var band = 0; band < 3; band++) {
        var peak = 0;
        for (var i = bounds[band]; i < bounds[band + 1]; i++) peak = Math.max(peak, values[i] || 0);
        levels[band] = HSVUtil.clamp01(peak * peak);
      }
      if (levels[0] < threshold / 10) levels[0] = 0;
      if (levels[1] < threshold / 8) levels[1] = 0;
      if (levels[2] < threshold / 7) levels[2] = 0;
      return levels;
    }

    function modeColor(audio, threshold) {
      var colors = algo.referencePalette.split(",").map(function(hex) {
        return HSVUtil.parseHexRgb(hex);
      });
      var bank = audio && audio.banks && audio.banks.full;
      var values = HSVUtil.rangeSlice(bank && bank.processed, algo.referenceRangeStart, algo.referenceRangeEnd);
      var levels = bandLevels(values, threshold);
      return [
        colors[0][0] * levels[0] + colors[1][0] * levels[1] + colors[2][0] * levels[2],
        colors[0][1] * levels[0] + colors[1][1] * levels[1] + colors[2][1] * levels[2],
        colors[0][2] * levels[0] + colors[1][2] * levels[1] + colors[2][2] * levels[2]
      ];
    }

    function stripState(previous, audio, n) {
      var identityKey = HSVUtil.audioIdentityKey(audio, previous ? previous.identityKey : "");
      if (previous && previous.n === n && previous.identityKey === identityKey)
        return previous;
      return {
        n: n,
        identityKey: identityKey,
        offset: 0,
        seeded: false,
        strip: new Array(n).fill(0).map(function() { return [0, 0, 0]; })
      };
    }

    function scrollPlusMap(width, height, audio) {
      var map = HSVUtil.createMap(width, height);
      var n = width * height;
      scrollPlusState = stripState(scrollPlusState, audio, n);
      var state = scrollPlusState;
      var dt = HSVUtil.audioSeconds(audio);
      var rgb = modeColor(audio, algo.scrollPlusThreshold);
      state.offset += algo.scrollPlusSpeed * n * dt;
      var shift = Math.floor(state.offset);
      state.offset -= shift;
      var decay = Math.max(0, 1 - algo.scrollPlusDecay * dt * 3);
      for (var i = 0; i < n; i++) {
        var p = state.strip[i];
        p[0] *= decay;
        p[1] *= decay;
        p[2] *= decay;
      }
      shift = Math.min(shift, n);
      for (var i = 0; i < shift; i++) {
        state.strip.pop();
        state.strip.unshift(rgb.slice());
      }
      for (var i = 0; i < n; i++) {
        var p = state.strip[i];
        var hsv = HSVUtil.rgbToHsv(p[0], p[1], p[2]);
        map[i * 3] = hsv.h;
        map[i * 3 + 1] = hsv.s;
        map[i * 3 + 2] = hsv.v;
      }
      return HSVUtil.applyStripTransforms(map, width, height, {
        flip: algo.referenceFlip,
        mirror: algo.referenceMirror,
        backgroundMode: algo.referenceBackgroundMode,
        backgroundColor: algo.referenceBackgroundColor,
        backgroundBrightness: algo.referenceBackgroundBrightness,
        brightness: algo.referenceBrightness,
        blur: algo.referenceBlur
      });
    }

    function referenceMap(width, height, audio) {
      var n = width * height;
      referenceState = stripState(referenceState, audio, n);
      var state = referenceState;
      var ticks = HSVUtil.audioSeconds(audio) * 60;
      var rgb = modeColor(audio, algo.referenceThreshold);
      if (!state.seeded) {
        var initialSpan = Math.min(n, Math.max(1, Math.floor(algo.referenceSpeed)));
        for (var s = 0; s < initialSpan; s++) state.strip[s] = rgb.slice();
        state.seeded = true;
      }
      state.offset += algo.referenceSpeed * ticks;
      var shift = Math.min(n, Math.max(0, Math.floor(state.offset)));
      state.offset -= shift;
      if (shift > 0) {
        for (var i = n - 1; i >= shift; i--) state.strip[i] = state.strip[i - shift].slice();
      }
      if (ticks > 0) {
        var decay = Math.pow(algo.referenceDecay, ticks);
        for (var i = 0; i < n; i++) {
          state.strip[i][0] *= decay;
          state.strip[i][1] *= decay;
          state.strip[i][2] *= decay;
        }
      }
      if (shift > 0) {
        for (var i = 0; i < shift; i++) state.strip[i] = rgb.slice();
      }
      return HSVUtil.referenceOutput(algo, state.strip, width, height);
    }

    algo.presetLineWidth = 2;
    algo.properties.push(
      "name:presetLineWidth|needs:mode=Artistic|type:range|display:Line Width (px)|" +
      "values:1,8|write:setLineWidth|read:getLineWidth");
    algo.setLineWidth = function(_v) { algo.presetLineWidth = Math.round(HSVUtil.parseNumber(_v, algo.presetLineWidth, 1, 8)); };
    algo.getLineWidth = function() { return algo.presetLineWidth; };

    algo.presetScrollSpeed = 25;
    algo.properties.push(
      "name:presetScrollSpeed|needs:mode=Artistic|type:range|display:Scroll Speed (px/s)|" +
      "values:1,100|write:setScrollSpeed|read:getScrollSpeed");
    algo.setScrollSpeed = function(_v) { algo.presetScrollSpeed = Math.round(HSVUtil.parseNumber(_v, algo.presetScrollSpeed, 1, 100)); };
    algo.getScrollSpeed = function() { return algo.presetScrollSpeed; };

    algo.presetDecayMs = 1500;
    algo.properties.push(
      "name:presetDecayMs|needs:mode=Artistic|type:range|display:Brightness Decay (ms)|" +
      "values:100,8000|write:setDecayMs|read:getDecayMs");
    algo.setDecayMs = function(_v) { algo.presetDecayMs = Math.round(HSVUtil.parseNumber(_v, algo.presetDecayMs, 100, 8000)); };
    algo.getDecayMs = function() { return algo.presetDecayMs; };

    algo.presetMinIntensity = 15;
    algo.properties.push(
      "name:presetMinIntensity|needs:mode=Artistic|type:range|display:Min Intensity (%)|" +
      "values:0,100|write:setMinIntensity|read:getMinIntensity");
    algo.setMinIntensity = function(_v) { algo.presetMinIntensity = Math.round(HSVUtil.parseNumber(_v, algo.presetMinIntensity, 0, 100)); };
    algo.getMinIntensity = function() { return algo.presetMinIntensity; };

    algo.presetTrigger = "Onset";
    algo.properties.push(
      "name:presetTrigger|needs:mode=Artistic|type:list|display:Trigger Source|" +
      "values:Onset,Flux|write:setTrigger|read:getTrigger");
    algo.setTrigger = function(_v) { algo.presetTrigger = _v; };
    algo.getTrigger = function() { return algo.presetTrigger; };

    algo.presetFluxThreshold = 30;
    algo.properties.push(
      "name:presetFluxThreshold|needs:mode=Artistic&presetTrigger=Flux|type:range|display:Flux Threshold (%)|" +
      "values:0,100|write:setFluxThreshold|read:getFluxThreshold");
    algo.setFluxThreshold = function(_v) { algo.presetFluxThreshold = Math.round(HSVUtil.parseNumber(_v, algo.presetFluxThreshold, 0, 100)); };
    algo.getFluxThreshold = function() { return algo.presetFluxThreshold; };

    algo.presetHfcScale = 100;
    algo.properties.push(
      "name:presetHfcScale|needs:mode=Artistic|type:range|display:HFC Scale (%=1.0)|" +
      "values:10,400|write:setHfcScale|read:getHfcScale");
    algo.setHfcScale = function(_v) { algo.presetHfcScale = Math.round(HSVUtil.parseNumber(_v, algo.presetHfcScale, 10, 400)); };
    algo.getHfcScale = function() { return algo.presetHfcScale; };

    algo.presetMaxLines = 40;
    algo.properties.push(
      "name:presetMaxLines|needs:mode=Artistic|type:range|display:Max Active Lines|" +
      "values:4,200|write:setMaxLines|read:getMaxLines");
    algo.setMaxLines = function(_v) { algo.presetMaxLines = Math.round(HSVUtil.parseNumber(_v, algo.presetMaxLines, 4, 200)); };
    algo.getMaxLines = function() { return algo.presetMaxLines; };

    algo.presetMinSpawnMs = 50;
    algo.properties.push(
      "name:presetMinSpawnMs|needs:mode=Artistic|type:range|display:Min Spawn Interval (ms)|" +
      "values:0,500|write:setMinSpawnMs|read:getMinSpawnMs");
    algo.setMinSpawnMs = function(_v) { algo.presetMinSpawnMs = Math.round(HSVUtil.parseNumber(_v, algo.presetMinSpawnMs, 0, 500)); };
    algo.getMinSpawnMs = function() { return algo.presetMinSpawnMs; };

    algo.presetAxis = "Horizontal";
    algo.properties.push(
      "name:presetAxis|needs:mode=Artistic|type:list|display:Axis|" +
      "values:Horizontal,Vertical|write:setAxis|read:getAxis");
    algo.setAxis = function(_v) { algo.presetAxis = _v; };
    algo.getAxis = function() { return algo.presetAxis; };

    algo.lines = [];
    algo.lastW = -1;
    algo.lastH = -1;
    algo.spawnAccumMs = 0;

    function ensureState(width, height) {
      if (algo.lastW === width && algo.lastH === height) return;
      algo.lines = [];
      algo.spawnAccumMs = 0;
      algo.lastW = width;
      algo.lastH = height;
    }

    algo.rgbMapStepCount = function(_w, _h) { return 1; };
    algo.rgbMapSetColors = function(_raw) { };
    algo.rgbMapGetColors = function() { return []; };

    algo.rgbMap = function(width, height, _rgb, _step, audio) {
      if (algo.presetMode === "Scroll+")
        return scrollPlusMap(width, height, audio);
      if (algo.presetMode === "Reference")
        return referenceMap(width, height, audio);
      var dt = HSVUtil.audioSeconds(audio);
      ensureState(width, height);

      var horizontal = (algo.presetAxis === "Horizontal");
      var N = horizontal ? width : height;

      var intensity = audio.onsetIntensity;
      var triggered = algo.presetTrigger === "Onset" ? audio.onset
        : intensity > algo.presetFluxThreshold / 100.0;
      var threshold = algo.presetMinIntensity / 100.0;

      var count = algo.presetTrigger === "Onset" && audio.events ?
          audio.events.delta.onset : (triggered ? 1 : 0);
      algo.spawnAccumMs += dt * 1000;
      var canSpawn = algo.spawnAccumMs >= algo.presetMinSpawnMs;

      var spawnCount = intensity >= threshold && canSpawn ? Math.min(count, algo.presetMaxLines) : 0;
      if (spawnCount > 0) {
        var hfcScale = Math.max(0.001, algo.presetHfcScale / 100.0);
        var color = HSVUtil.gradientAt(algo.colors, audio.high / hfcScale);
        for (var spawn = 0; spawn < spawnCount; spawn++) {
          algo.lines.push({
            position: N - 1,
            color: { h: color.h, s: color.s, v: color.v },
            brightness: 0.5 + 0.5 * intensity
          });
          while (algo.lines.length > algo.presetMaxLines) {
            algo.lines.shift();
          }
        }
        algo.spawnAccumMs = 0;
      }

      var scrollPxPerSec = algo.presetScrollSpeed;
      var decayPerSec = 1.0 / (algo.presetDecayMs / 1000.0);
      for (var i = algo.lines.length - 1; i >= 0; i--) {
        var ln = algo.lines[i];
        ln.position -= scrollPxPerSec * dt;
        ln.brightness -= decayPerSec * dt;
        if (ln.brightness < 0) ln.brightness = 0;
        if (ln.position < -algo.presetLineWidth || ln.brightness <= 0.005) {
          algo.lines.splice(i, 1);
        }
      }

      var map = HSVUtil.createMap(width, height);
      var halfW = algo.presetLineWidth / 2;
      for (var li = 0; li < algo.lines.length; li++) {
        var lln = algo.lines[li];
        var x0 = Math.max(0, Math.floor(lln.position - halfW));
        var x1 = Math.min(N - 1, Math.ceil(lln.position + halfW));
        var bright = Math.max(0, Math.min(1, lln.brightness));
        var sv = lln.color.v * bright;
        var sh = lln.color.h;
        var ss = lln.color.s;
        for (var p = x0; p <= x1; p++) {
          if (horizontal) {
            for (var y = 0; y < height; y++) HSVUtil.addPixel(map, width, height, p, y, sh, ss, sv);
          } else {
            for (var x = 0; x < width; x++) HSVUtil.addPixel(map, width, height, x, p, sh, ss, sv);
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
