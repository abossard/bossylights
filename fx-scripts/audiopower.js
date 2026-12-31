// Parts of this file come from LedFx, https://github.com/LedFx/LedFx, through the QLC+ fork https://github.com/abossard/qlcplus at commit d2e6b2b4372708dfb29cbc29ae5e3d723e32f9d4.
// Copyright (c) 2018 Austin Hodges and the LedFx contributors.
/*
  Q Light Controller Plus
  audiopower.js — 5-segment power meter (Audio API v2)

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
    algo.name = "Audio Power";
    algo.author = "QLC+ contributors";
    algo.acceptColors = 5;
    algo.usesAudio = true;
    algo.properties = new Array();
    algo.presetMode = "Artistic";
    algo.properties.push("name:mode|type:list|display:Response|values:Artistic,LedFx Power|write:setMode|read:getMode");
    algo.setMode = function(v) { algo.presetMode = v === "LedFx Power" ? v : "Artistic"; };
    algo.getMode = function() { return algo.presetMode; };

    algo.blur = 0.0;
    algo.bass_decay_rate = 0.05;
    algo.sparks_decay_rate = 0.15;
    algo.sparks_color = "#ffffff";
    algo.frequency_range = "Lows (beat+bass)";

    algo.properties.push("name:blur|type:float|display:Blur|write:setBlur|read:getBlur");
    algo.properties.push("name:bass_decay_rate|type:float|display:Bass Decay Rate|write:setBassDecayRate|read:getBassDecayRate");
    algo.properties.push("name:sparks_decay_rate|type:float|display:Sparks Decay Rate|write:setSparksDecayRate|read:getSparksDecayRate");
    algo.properties.push("name:sparks_color|type:string|display:Spark Color (#rrggbb)|write:setSparksColor|read:getSparksColor");
    algo.properties.push("name:frequency_range|type:list|display:Frequency Range|values:Beat,Bass,Lows (beat+bass),Mids,High|write:setFrequencyRange|read:getFrequencyRange");

    algo.setBlur = function(v) { algo.blur = HSVUtil.parseNumber(v, algo.blur, 0, 10); };
    algo.getBlur = function() { return algo.blur; };
    algo.setBassDecayRate = function(v) { algo.bass_decay_rate = HSVUtil.parseNumber(v, algo.bass_decay_rate, 0, 1); };
    algo.getBassDecayRate = function() { return algo.bass_decay_rate; };
    algo.setSparksDecayRate = function(v) { algo.sparks_decay_rate = HSVUtil.parseNumber(v, algo.sparks_decay_rate, 0, 1); };
    algo.getSparksDecayRate = function() { return algo.sparks_decay_rate; };
    algo.setSparksColor = function(v) {
        if (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v))
            algo.sparks_color = v.toLowerCase();
    };
    algo.getSparksColor = function() { return algo.sparks_color; };
    algo.setFrequencyRange = function(v) { algo.frequency_range = String(v); };
    algo.getFrequencyRange = function() { return algo.frequency_range; };

    algo.presetSmoothing = 5;
    algo.properties.push("name:presetSmoothing|needs:mode=Artistic|type:range|display:Smoothing|values:1,10|write:setSmoothing|read:getSmoothing");
    algo.setSmoothing = function(v) { algo.presetSmoothing = Math.round(HSVUtil.parseNumber(v, algo.presetSmoothing, 1, 10)); };
    algo.getSmoothing = function() { return algo.presetSmoothing; };
    var readOutputControls = HSVUtil.attachStripTransformControls(algo);

    var smoothBands = [0, 0, 0, 0, 0];

    // Bar-level build-up / release state
    var barState = {bar: 0, flash: 0};

    var sparksV = null;
    var bassV = null;
    var lastW = 0;
    var ledSparks = null;
    var ledBass = null;
    var ledFilteredBass = 0;
    var lastLedN = 0;
    var lastMode = "";
    var lastIdentityKey = "";


    function ensure(width) {
        if (lastW === width && sparksV) return;
        lastW = width;
        sparksV = new Array(width);
        bassV = new Array(width);
        for (var i = 0; i < width; i++) { sparksV[i] = 0; bassV[i] = 0; }
    }

    function ensureLed(n) {
        if (lastLedN === n && ledSparks) return;
        lastLedN = n;
        ledFilteredBass = 0;
        ledSparks = new Array(n);
        ledBass = new Array(n);
        for (var i = 0; i < n; i++) {
            ledSparks[i] = [0, 0, 0];
            ledBass[i] = [0, 0, 0];
        }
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

    // The lamps that a bass level fills; the last one has the part that is left as its intensity.
    function fill(level, count, paint) {
        for (var i = 0; i < level * count && i < count; i++)
            paint(i, Math.min(1, level * count - i));
    }

    function scaleInPlace(arr, factor) {
        for (var i = 0; i < arr.length; i++) arr[i] *= factor;
    }

    algo.rgbMapStepCount = function(width, height) { return 1; };
    algo.rgbMapSetColors = function(rawColors) { };
    algo.rgbMapGetColors = function() { return []; };

    algo.rgbMap = function(width, height, rgb, step, audio) {
        var map = HSVUtil.createMap(width, height);
        if (!audio) return map;
        var ledFxMode = algo.presetMode === "LedFx Power";
        var identityKey = HSVUtil.audioIdentityKey(audio, lastIdentityKey);
        var identityChanged = identityKey !== lastIdentityKey;
        lastIdentityKey = identityKey;
        if (identityChanged) {
            smoothBands = [0, 0, 0, 0, 0];
            barState = {bar: 0, flash: 0};
            lastW = 0;
            sparksV = null;
            bassV = null;
            lastLedN = 0;
            ledSparks = null;
            ledBass = null;
            ledFilteredBass = 0;
        }
        if (lastMode !== algo.presetMode) {
            lastMode = algo.presetMode;
            lastLedN = 0;
        }
        var stops = algo.colors;
        if (ledFxMode) {
            var n = width * height;
            ensureLed(n);
            var sparkRgb = HSVUtil.parseHexRgb(algo.sparks_color);
            var elapsed = HSVUtil.audioSeconds(audio);
            var elapsedSteps = elapsed * 60;
            if (elapsedSteps > 0) {
                var sparkDecay = Math.pow(
                    1.0 - Math.max(0, Math.min(1, algo.sparks_decay_rate)),
                    elapsedSteps
                );
                var bassDecay = Math.pow(
                    1.0 - Math.max(0, Math.min(1, algo.bass_decay_rate)),
                    elapsedSteps
                );
                for (var i = 0; i < n; i++) {
                    ledSparks[i][0] *= sparkDecay;
                    ledSparks[i][1] *= sparkDecay;
                    ledSparks[i][2] *= sparkDecay;
                    ledBass[i][0] *= bassDecay;
                    ledBass[i][1] *= bassDecay;
                    ledBass[i][2] *= bassDecay;
                }
            }

            var onsetDelta = HSVUtil.eventCount(audio, "onset", audio.onset);
            var sparksPerEvent = Math.max(1, Math.floor(n / 20));
            for (var e = 0; e < onsetDelta; e++) {
                for (var s = 0; s < sparksPerEvent; s++) {
                    var sx = Math.floor(Math.random() * Math.max(1, n));
                    ledSparks[sx][0] = sparkRgb[0];
                    ledSparks[sx][1] = sparkRgb[1];
                    ledSparks[sx][2] = sparkRgb[2];
                }
            }

            var bassRaw = HSVUtil.powerForRange(audio, algo.frequency_range, true);
            if (elapsedSteps > 0)
                ledFilteredBass = HSVUtil.attackRelease(ledFilteredBass, bassRaw, 0.8, 0.1, elapsedSteps);
            var bass = HSVUtil.clamp01(ledFilteredBass);
            var bassColor = HSVUtil.gradientRgbAt(stops, bass);
            fill(bass, n, function(b, part) {
                for (var c = 0; c < 3; c++)
                    ledBass[b][c] = part < 1 ? Math.max(ledBass[b][c], bassColor[c] * part) : bassColor[c];
            });

            var bank = audio.banks && audio.banks.full;
            var novelty = bank && bank.count && Array.isArray(bank.novelty)
                ? levels(bank.novelty, n) : new Array(n).fill(0);

            for (var x = 0; x < n; x++) {
                var spatial = n <= 1 ? 0 : x / (n - 1);
                var bg = HSVUtil.gradientRgbAt(stops, spatial);
                var scale = HSVUtil.clamp01(isFinite(novelty[x]) ? novelty[x] : 0);
                var r = bg[0] * scale + ledBass[x][0] + ledSparks[x][0];
                var g = bg[1] * scale + ledBass[x][1] + ledSparks[x][1];
                var bb = bg[2] * scale + ledBass[x][2] + ledSparks[x][2];
                var hsvLed = HSVUtil.rgbToHsvUnclipped(HSVUtil.clamp01(r), HSVUtil.clamp01(g), HSVUtil.clamp01(bb));
                var o = x * 3;
                map[o] = hsvLed.h;
                map[o + 1] = hsvLed.s;
                map[o + 2] = hsvLed.v;
            }
            return HSVUtil.applyStripTransforms(map, width, height, readOutputControls());
        }

        ensure(width);
        var frames = HSVUtil.elapsedFrames(audio);

        scaleInPlace(sparksV, Math.pow(1.0 - algo.sparks_decay_rate, frames));
        scaleInPlace(bassV, Math.pow(1.0 - algo.bass_decay_rate, frames));

        // Sparks on onset
        var sparkColor = HSVUtil.hexToHsv(algo.sparks_color);
        if (audio.onset) {
            var numSparks = Math.max(1, Math.floor(width / 20));
            for (var s = 0; s < numSparks; s++) {
                var sx = Math.floor(Math.random() * width);
                sparksV[sx] = sparkColor.v;
            }
        }

        // Bass fill from left; the default range reads the engine's own lows
        var rangePower = algo.frequency_range === "Lows (beat+bass)" ? audio.low
            : HSVUtil.powerForRange(audio, algo.frequency_range);
        var bass = Math.max(0, Math.min(1, rangePower));
        var bassHsv = HSVUtil.gradientAt(stops, bass);
        fill(bass, width, function(i, part) {
            bassV[i] = part < 1 ? Math.max(bassV[i], bassHsv.v * part) : bassHsv.v;
        });

        // Build 5-band interpolated power strip
        var parts = partLevels(audio);
        for (var sb = 0; sb < 5; sb++)
            smoothBands[sb] = HSVUtil.smoothFollow(smoothBands[sb], parts[sb], algo.presetSmoothing, frames);
        // Fewer than 5 lamps: a lamp shows the loudest of its parts
        var bands = HSVUtil.bandPeaks(smoothBands, Math.min(5, width)).map(function(band) { return band.peak; });

        // --- Bar-level build-up ---
        var rawEnergy = (audio.low + audio.mid * 0.5 + audio.high * 0.3) / 1.8;
        HSVUtil.barEnvelope(barState, rawEnergy, audio.dt, audio.downbeat, Math.pow(0.85, frames));

        var strip = new Array(width);
        for (var x = 0; x < width; x++) {
            var spatial = width <= 1 ? 0 : x / (width - 1);
            // Interpolate band power at this position
            var bandPos = spatial * (bands.length - 1);
            var lo = Math.floor(bandPos);
            var hi = Math.min(bands.length - 1, lo + 1);
            var frac = bandPos - lo;
            var melVal = bands[lo] * (1 - frac) + bands[hi] * frac;

            var gradHsv = HSVUtil.gradientAt(stops, spatial);
            // Release briefly expands all bars toward peak
            var baseV = gradHsv.v * Math.min(1, melVal + barState.flash * 0.3);
            var bV = bassV[x];
            var spV = sparksV[x];
            var totalV = Math.max(0, Math.min(1, baseV + bV + spV));
            var ph = gradHsv.h, ps = gradHsv.s;
            if (spV > baseV && spV > bV) {
                ph = sparkColor.h; ps = sparkColor.s;
            } else if (bV > baseV) {
                ph = bassHsv.h; ps = bassHsv.s;
            }
            strip[x] = {h: ph, s: ps, v: totalV};
        }

        if (algo.blur >= 0.5)
            strip = HSVUtil.blurStrip(strip, Math.round(algo.blur));
        var row = HSVUtil.createMap(width, 1);
        for (var px = 0; px < width; px++)
            HSVUtil.setPixel(row, width, px, 0, strip[px].h, strip[px].s, strip[px].v);
        var options = readOutputControls();
        options.blur = 0; // the strip is box-blurred above
        row = HSVUtil.applyStripTransforms(row, width, 1, options);
        for (var y = 0; y < height; y++)
            map.set(row, y * width * 3);
        return map;
    };

    testAlgo = algo;
    return algo;
  }
)();
