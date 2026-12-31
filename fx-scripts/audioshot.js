/*
  Q Light Controller Plus
  audioshot.js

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
    algo.name = "Audio Shot";
    algo.author = "QLC+ contributors";
    algo.acceptColors = 3;
    algo.usesAudio = true;
    algo.properties = new Array();

    algo.presetDecay = 5;
    algo.properties.push(
      "name:presetDecay|type:range|display:Decay Speed|" +
      "values:1,10|write:setDecay|read:getDecay");
    algo.presetSize = 3;
    algo.properties.push(
      "name:presetSize|type:range|display:Shot Size|" +
      "values:1,10|write:setSize|read:getSize");
    algo.presetTrigger = 0;
    algo.properties.push(
      "name:presetTrigger|type:list|display:Trigger|" +
      "values:Beat,Bass,Mids,Highs|write:setTrigger|read:getTrigger");
    algo.presetMaxShots = 5;
    algo.properties.push(
      "name:presetMaxShots|type:range|display:Max Shots|" +
      "values:1,20|write:setMaxShots|read:getMaxShots");
    algo.setDecay = function(_v) { algo.presetDecay = HSVUtil.parseNumber(_v, algo.presetDecay, 1, 10); };
    algo.getDecay = function() { return algo.presetDecay; };
    algo.setSize = function(_v) { algo.presetSize = HSVUtil.parseNumber(_v, algo.presetSize, 1, 10); };
    algo.getSize = function() { return algo.presetSize; };
    algo.setTrigger = function(_v) {
        if (_v === "Bass") algo.presetTrigger = 1;
        else if (_v === "Mids") algo.presetTrigger = 2;
        else if (_v === "Highs") algo.presetTrigger = 3;
        else algo.presetTrigger = 0;
    };
    algo.getTrigger = function() {
        return ["Beat", "Bass", "Mids", "Highs"][algo.presetTrigger];
    };
    algo.setMaxShots = function(_v) { algo.presetMaxShots = Math.round(HSVUtil.parseNumber(_v, algo.presetMaxShots, 1, 20)); };
    algo.getMaxShots = function() { return algo.presetMaxShots; };
    var DECAY_DIVISOR = 200.0;
    var QUIET_HIT = 0.2;

    // Active shots: [{x, y, h, s, brightness, size}]
    var shots = [];

    algo.rgbMapStepCount = function(width, height) { return 1; };
    algo.rgbMapSetColors = function(rawColors) { };
    algo.rgbMapGetColors = function() { return []; };

    function spawnShot(width, height, audio) {
        var band = HSVUtil.dominantBand(audio);
        var color = (algo.colors && algo.colors.length >= 3) ? algo.colors[band] : {h: 0, s: 0, v: 1};
        var loudness = HSVUtil.clamp01(Math.max(audio.low, audio.mid, audio.high));
        var hitScale = Math.min(1.0, QUIET_HIT + (1 - QUIET_HIT) * Math.max(audio.onsetIntensity, Math.sqrt(loudness)));
        var y;
        if (band === 0)
            y = Math.floor(height * 0.5 + Math.random() * height * 0.5);
        else if (band === 2)
            y = Math.floor(Math.random() * height * 0.5);
        else
            y = Math.floor(Math.random() * height);

        shots.push({
            x: Math.floor(Math.random() * width),
            y: y,
            h: color.h,
            s: color.s,
            brightness: hitScale,
            // A shot grows with a matrix of more than 6 rows and columns.
            size: algo.presetSize * Math.max(1, Math.min(width, height) / 6)
        });

        while (shots.length > algo.presetMaxShots)
            shots.shift();
    }

    algo.rgbMap = function(width, height, rgb, step, audio)
    {
        var map = HSVUtil.createMap(width, height);
        if (!audio) return map;

        // Beat fires on beats, Bass on kicks, Mids and Highs on onsets where that band dominates.
        var trigger;
        if (algo.presetTrigger === 0) trigger = audio.beatFired;
        else if (algo.presetTrigger === 1) trigger = audio.version >= 6 ? audio.kickFired : audio.beatFired;
        else trigger = audio.onset;

        var eventName = algo.presetTrigger === 0 ? "beat" : algo.presetTrigger === 1 ? "kick" : "onset";
        var count = HSVUtil.eventCount(audio, eventName, trigger);
        if (algo.presetTrigger >= 2 && HSVUtil.dominantBand(audio) !== algo.presetTrigger - 1)
            count = 0;
        // A large matrix gets more than 1 shot for each trigger.
        var perTrigger = Math.max(1, Math.floor(width * height / 256));
        for (var spawn = 0; spawn < Math.min(count * perTrigger, algo.presetMaxShots); spawn++)
            spawnShot(width, height, audio);

        var decayRate = algo.presetDecay / DECAY_DIVISOR *
            (audio.timing ? audio.timing.deltaSeconds * 50 : 1);

        // Accumulate per-pixel brightness and track dominant shot hue
        // (simulates additive blending by picking brightest contributor's hue)
        for (var si = shots.length - 1; si >= 0; si--) {
            var shot = shots[si];
            shot.brightness -= decayRate;

            if (shot.brightness <= 0) {
                shots.splice(si, 1);
                continue;
            }

            var b = shot.brightness;
            var sz = Math.ceil(shot.size * (0.5 + b * 0.5));

            for (var dy = -sz; dy <= sz; dy++) {
                for (var dx = -sz; dx <= sz; dx++) {
                    var px = shot.x + dx;
                    var py = shot.y + dy;
                    if (px < 0 || px >= width || py < 0 || py >= height) continue;

                    var dist = Math.sqrt(dx * dx + dy * dy);
                    if (dist > sz) continue;
                    var falloff = b * (1 - dist / (sz + 0.5));
                    HSVUtil.blendPixel(map, (py * width + px) * 3, shot.h, shot.s, falloff);
                }
            }
        }

        return map;
    };

    testAlgo = algo;
    return algo;
  }
)();
