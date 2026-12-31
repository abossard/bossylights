// Parts of this file come from LedFx, https://github.com/LedFx/LedFx, through the QLC+ fork https://github.com/abossard/qlcplus at commit d2e6b2b4372708dfb29cbc29ae5e3d723e32f9d4.
// Copyright (c) 2018 Austin Hodges and the LedFx contributors.
/*
  Q Light Controller Plus
  audiovumeter.js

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
    algo.name = "Audio VuMeter";
    algo.author = "QLC+ contributors";
    algo.acceptColors = 0;
    algo.usesAudio = true;
    algo.properties = [];

    algo.presetPeakDecay = 0.1;
    algo.presetMinVolume = 0.2;
    algo.presetColorMin = "#0000ff";
    algo.presetColorMax = "#ff0000";
    algo.presetColorMid = "#00ff00";
    algo.presetColorPeak = "#ffffff";
    algo.presetPeakPercent = 1;
    algo.presetMaxVolume = 0.8;
    algo.properties.push("name:peakDecay|type:float|values:0.01,0.3|display:Peak Decay (0.01..0.3)|write:setPeakDecay|read:getPeakDecay");
    algo.properties.push("name:minVolume|type:float|values:0,1|display:Min Volume (0..1)|write:setMinVolume|read:getMinVolume");
    algo.properties.push("name:colorMin|type:string|display:Color Min|write:setColorMin|read:getColorMin");
    algo.properties.push("name:colorMax|type:string|display:Color Max|write:setColorMax|read:getColorMax");
    algo.properties.push("name:colorMid|type:string|display:Color Mid|write:setColorMid|read:getColorMid");
    algo.properties.push("name:colorPeak|type:string|display:Color Peak|write:setColorPeak|read:getColorPeak");
    algo.properties.push("name:peakPercent|type:range|display:Peak Percent|values:0,5|write:setPeakPercent|read:getPeakPercent");
    algo.properties.push("name:maxVolume|type:float|values:0,1|display:Max Volume (0..1)|write:setMaxVolume|read:getMaxVolume");
    algo.setPeakDecay = function(v) { algo.presetPeakDecay = Math.max(0.01, Math.min(0.3, parseFloat(v) || 0.01)); };
    algo.getPeakDecay = function() { return algo.presetPeakDecay; };
    algo.setMinVolume = function(v) { algo.presetMinVolume = HSVUtil.clamp01(parseFloat(v) || 0); };
    algo.getMinVolume = function() { return algo.presetMinVolume; };
    algo.setColorMin = function(v) { algo.presetColorMin = /^#[0-9a-f]{6}$/i.test(String(v)) ? String(v) : "#0000ff"; };
    algo.getColorMin = function() { return algo.presetColorMin; };
    algo.setColorMax = function(v) { algo.presetColorMax = /^#[0-9a-f]{6}$/i.test(String(v)) ? String(v) : "#ff0000"; };
    algo.getColorMax = function() { return algo.presetColorMax; };
    algo.setColorMid = function(v) { algo.presetColorMid = /^#[0-9a-f]{6}$/i.test(String(v)) ? String(v) : "#00ff00"; };
    algo.getColorMid = function() { return algo.presetColorMid; };
    algo.setColorPeak = function(v) { algo.presetColorPeak = /^#[0-9a-f]{6}$/i.test(String(v)) ? String(v) : "#ffffff"; };
    algo.getColorPeak = function() { return algo.presetColorPeak; };
    algo.setPeakPercent = function(v) { algo.presetPeakPercent = Math.max(0, Math.min(5, parseInt(v) || 0)); };
    algo.getPeakPercent = function() { return algo.presetPeakPercent; };
    algo.setMaxVolume = function(v) { algo.presetMaxVolume = HSVUtil.clamp01(parseFloat(v) || 0); };
    algo.getMaxVolume = function() { return algo.presetMaxVolume; };
    var readOutputControls = HSVUtil.attachStripTransformControls(algo);

    var state = { audioKey: "", geometryKey: "", peak: 0, trough: 1, initialized: false };

    function rmsToMeter(rawRms) {
        if (!isFinite(rawRms) || rawRms <= 0) return 0;
        // The scale is 30 dB: most of a song is between -30 and 0 dB.
        return HSVUtil.clamp01(1 + (20 * Math.log10(rawRms)) / 30);
    }

    function ensureState(width, height, audio) {
        if (HSVUtil.audioStateChanged(state, audio, width, height)) {
            state.peak = 0;
            state.trough = 1;
            state.initialized = false;
        }
    }

    algo.rgbMapStepCount = function() { return 1; };
    algo.rgbMapSetColors = function() {};
    algo.rgbMapGetColors = function() { return []; };

    algo.rgbMap = function(width, height, rgb, step, audio) {
        var map = HSVUtil.createMap(width, height);
        ensureState(width, height, audio);
        var rawRms = audio && audio.volume && isFinite(audio.volume.rawRms) ? audio.volume.rawRms : 0;
        var volume = rmsToMeter(rawRms);
        var alphaDecay = algo.presetPeakDecay;
        if (!state.initialized) {
            state.peak = volume;
            state.trough = volume;
            state.initialized = true;
        } else {
            var frames = HSVUtil.elapsedFrames(audio);
            state.peak = HSVUtil.attackRelease(state.peak, volume, 0.99, alphaDecay, frames);
            if (volume < state.trough) state.trough = volume;
            else state.trough += (volume - state.trough) * (1 - Math.pow(1 - alphaDecay, frames));
        }
        // A single column is a meter along its height.
        var length = width === 1 ? height : width;
        // 1 light has no length for a meter: it shows the level as intensity, in the color of that level.
        var single = length === 1;
        var minPixels = single ? algo.presetMinVolume : Math.floor(length * algo.presetMinVolume);
        var maxPixels = single ? algo.presetMaxVolume : Math.floor(length * algo.presetMaxVolume);
        var peakSize = single ? 0 : Math.ceil(algo.presetPeakPercent * length / 100);
        var peakStart = Math.min(Math.ceil(length * state.peak), length - peakSize);
        var peakEnd = state.peak > 0.01 ? peakStart + peakSize : peakStart;
        var troughEnd = Math.min(Math.floor(length * state.trough), length);
        var troughStart = troughEnd - peakSize;
        var colorMin = HSVUtil.hexToHsv(algo.presetColorMin);
        var colorMid = HSVUtil.hexToHsv(algo.presetColorMid);
        var colorMax = HSVUtil.hexToHsv(algo.presetColorMax);
        var colorPeak = HSVUtil.hexToHsv(algo.presetColorPeak);
        for (var y = 0; y < height; y++) {
            for (var x = 0; x < width; x++) {
                var p = width === 1 ? y : x;
                var c = {h: 0, s: 0, v: 0};
                if (p >= peakStart && p < peakEnd) c = colorPeak;
                else if (p >= troughStart && p < troughEnd) c = colorPeak;
                else if (p < length * volume) {
                    var at = single ? volume : p;
                    var zone = at < minPixels ? colorMin : at < maxPixels ? colorMid : colorMax;
                    c = {h: zone.h, s: zone.s, v: zone.v * HSVUtil.clamp01(length * volume - p)};
                }
                var i = (y * width + x) * 3;
                map[i] = c.h;
                map[i + 1] = c.s;
                map[i + 2] = c.v;
            }
        }
        HSVUtil.applyStripTransforms(map, width, height, readOutputControls());
        return map;
    };

    testAlgo = algo;
    return algo;
})();
