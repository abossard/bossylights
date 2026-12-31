/*
  Q Light Controller Plus
  audiobeatcolors.js

  Four-color beat-synced RGB Matrix effect.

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
    algo.name = "Audio Beat Colors";
    algo.author = "QLC+ contributors";
    algo.acceptColors = 4;
    algo.usesAudio = true;
    algo.properties = new Array();

    algo.presetTransition = 0;
    algo.properties.push(
      "name:presetTransition|type:list|display:Transition|" +
      "values:Cut,Fade,SweepLR,SweepTB,Pulse|write:setTransition|read:getTransition");

    algo.presetPulse = 0.4;
    algo.properties.push(
      "name:presetPulse|type:float|display:Beat Pulse|" +
      "write:setPulse|read:getPulse");

    algo.presetDownbeatBoost = 0.3;
    algo.properties.push(
      "name:presetDownbeatBoost|needs:presetBeat1=On|type:float|display:Downbeat Boost|" +
      "write:setDownbeatBoost|read:getDownbeatBoost");

    algo.presetSweepWidth = 0.3;
    algo.properties.push(
      "name:presetSweepWidth|needs:presetTransition=SweepLR,SweepTB,Pulse|type:float|display:Sweep Width|" +
      "write:setSweepWidth|read:getSweepWidth");

    algo.presetBeat1 = 1;
    algo.properties.push(
      "name:presetBeat1|type:list|display:Beat 1|" +
      "values:Off,On|write:setBeat1|read:getBeat1");

    algo.presetBeat2 = 1;
    algo.properties.push(
      "name:presetBeat2|type:list|display:Beat 2|" +
      "values:Off,On|write:setBeat2|read:getBeat2");

    algo.presetBeat3 = 1;
    algo.properties.push(
      "name:presetBeat3|type:list|display:Beat 3|" +
      "values:Off,On|write:setBeat3|read:getBeat3");

    algo.presetBeat4 = 1;
    algo.properties.push(
      "name:presetBeat4|type:list|display:Beat 4|" +
      "values:Off,On|write:setBeat4|read:getBeat4");

    algo.setTransition = function(_v) {
        if (_v === "Fade") algo.presetTransition = 1;
        else if (_v === "SweepLR") algo.presetTransition = 2;
        else if (_v === "SweepTB") algo.presetTransition = 3;
        else if (_v === "Pulse") algo.presetTransition = 4;
        else algo.presetTransition = 0;
    };
    algo.getTransition = function() {
        return ["Cut", "Fade", "SweepLR", "SweepTB", "Pulse"][algo.presetTransition];
    };
    algo.setPulse = function(_v) { algo.presetPulse = HSVUtil.parseNumber(_v, algo.presetPulse, 0, 1); };
    algo.getPulse = function() { return algo.presetPulse; };
    algo.setDownbeatBoost = function(_v) { algo.presetDownbeatBoost = HSVUtil.parseNumber(_v, algo.presetDownbeatBoost, 0, 1); };
    algo.getDownbeatBoost = function() { return algo.presetDownbeatBoost; };
    algo.setSweepWidth = function(_v) { algo.presetSweepWidth = HSVUtil.parseNumber(_v, algo.presetSweepWidth, 0, 1); };
    algo.getSweepWidth = function() { return algo.presetSweepWidth; };
    algo.setBeat1 = function(_v) { algo.presetBeat1 = (_v === "On") ? 1 : 0; };
    algo.getBeat1 = function() { return algo.presetBeat1 ? "On" : "Off"; };
    algo.setBeat2 = function(_v) { algo.presetBeat2 = (_v === "On") ? 1 : 0; };
    algo.getBeat2 = function() { return algo.presetBeat2 ? "On" : "Off"; };
    algo.setBeat3 = function(_v) { algo.presetBeat3 = (_v === "On") ? 1 : 0; };
    algo.getBeat3 = function() { return algo.presetBeat3 ? "On" : "Off"; };
    algo.setBeat4 = function(_v) { algo.presetBeat4 = (_v === "On") ? 1 : 0; };
    algo.getBeat4 = function() { return algo.presetBeat4 ? "On" : "Off"; };

    var BASE_BRIGHTNESS = 0.5;
    var SWEEP_FLOOR = 0.02;
    var SWEEP_RANGE = 0.28;

    // Mix two HSV colors with shortest-arc hue interpolation
    function mixHsv(a, b, t) {
        t = HSVUtil.clamp01(t);
        return {
            h: HSVUtil.lerpHue(a.h, b.h, t),
            s: a.s * (1 - t) + b.s * t,
            v: a.v * (1 - t) + b.v * t
        };
    }

    function tempoValid(audio) {
        return !!(audio && audio.tempo && audio.tempo.valid);
    }

    function beatIndexFor(audio, step) {
        if (tempoValid(audio))
            return HSVUtil.wrap(Math.floor(audio.barPhase * 4), 4);
        return HSVUtil.wrap(step, 4);
    }

    function beforeEdgeBlend(value, phase, width) {
        var edge = phase * (1 + width) - width * 0.5;
        return Math.max(0, Math.min(1, (edge - value + width * 0.5)) / width);
    }

    function pulseBlend(x01, y01, phase, width) {
        var dx = x01 - 0.5;
        var dy = y01 - 0.5;
        var distance = Math.sqrt(dx * dx + dy * dy) / Math.sqrt(0.5);
        return beforeEdgeBlend(distance, phase, width);
    }

    algo.rgbMapStepCount = function(width, height) { return 4; };
    algo.rgbMapSetColors = function(rawColors) { };
    algo.rgbMapGetColors = function() { return []; };

    algo.rgbMap = function(width, height, rgb, step, audio)
    {
        var map = HSVUtil.createMap(width, height);
        var beat = beatIndexFor(audio, step);
        var beatMask = [algo.presetBeat1, algo.presetBeat2, algo.presetBeat3, algo.presetBeat4];
        if (!beatMask[beat])
            return map;

        var prevBeat = beat;
        for (var i = 1; i <= 4; i++) {
            var candidate = (beat - i + 4) % 4;
            if (beatMask[candidate]) { prevBeat = candidate; break; }
        }
        var currentColor = algo.colors[beat];
        var previousColor = algo.colors[prevBeat];
        var phase = tempoValid(audio) ? HSVUtil.clamp01(audio.phase) : 0;
        var cosPulse = audio ? HSVUtil.clamp01(audio.cosPulse) : 0;
        var brightness = BASE_BRIGHTNESS + 0.5 * cosPulse;

        brightness += cosPulse * algo.presetPulse;
        if (beat === 0)
            brightness += algo.presetDownbeatBoost;
        brightness = HSVUtil.clamp01(brightness);

        var sweepWidth = SWEEP_FLOOR + SWEEP_RANGE * algo.presetSweepWidth;

        for (var y = 0; y < height; y++) {
            var y01 = height <= 1 ? 0.5 : y / (height - 1);
            for (var x = 0; x < width; x++) {
                var x01 = width <= 1 ? 0.5 : x / (width - 1);
                var color;

                if (algo.presetTransition === 1) {
                    color = mixHsv(previousColor, currentColor, phase);
                } else if (algo.presetTransition === 2) {
                    color = mixHsv(previousColor, currentColor, beforeEdgeBlend(x01, phase, sweepWidth));
                } else if (algo.presetTransition === 3) {
                    color = mixHsv(previousColor, currentColor, beforeEdgeBlend(y01, phase, sweepWidth));
                } else if (algo.presetTransition === 4) {
                    color = mixHsv(previousColor, currentColor, pulseBlend(x01, y01, phase, sweepWidth));
                } else {
                    color = currentColor;
                }

                HSVUtil.setPixel(map, width, x, y,
                    color.h, color.s, color.v * brightness);
            }
        }

        return map;
    };

    testAlgo = algo;
    return algo;
  }
)();
