/*
  Q Light Controller Plus
  audiofireworks.js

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
    algo.name = "Audio Fireworks";
    algo.author = "QLC+ contributors";
    algo.acceptColors = 3;  // low/mid/high mel-bank gradient
    algo.usesAudio = true;
    algo.properties = new Array();

    algo.presetMaxParticles = 200;
    algo.properties.push(
      "name:presetMaxParticles|type:range|display:MaxParticles|" +
      "values:50,500|write:setMaxParticles|read:getMaxParticles");
    algo.presetGravity = 3;
    algo.properties.push(
      "name:presetGravity|type:range|display:Gravity|" +
      "values:0,10|write:setGravity|read:getGravity");
    algo.presetOrigin = 0;
    algo.properties.push(
      "name:presetOrigin|type:list|display:Origin|" +
      "values:Center,Bottom,Random|write:setOrigin|read:getOrigin");
    algo.presetParticleSize = 1;
    algo.properties.push(
      "name:presetParticleSize|type:range|display:ParticleSize|" +
      "values:1,3|write:setParticleSize|read:getParticleSize");
    algo.presetTriggerMode = 0;
    algo.properties.push(
      "name:triggerMode|type:list|display:Trigger Mode|" +
      "values:Beat,Onset|write:setTriggerMode|read:getTriggerMode");

    algo.particles = [];
    var lastW = 0, lastH = 0;

    algo.rgbMapStepCount = function(width, height) { return 1; };
    algo.rgbMapSetColors = function(rawColors) { };
    algo.rgbMapGetColors = function() { return []; };

    algo.setMaxParticles = function(_v) { algo.presetMaxParticles = Math.round(HSVUtil.parseNumber(_v, algo.presetMaxParticles, 50, 500)); };
    algo.getMaxParticles = function() { return algo.presetMaxParticles; };
    algo.setGravity = function(_v) { algo.presetGravity = HSVUtil.parseNumber(_v, algo.presetGravity, 0, 10); };
    algo.getGravity = function() { return algo.presetGravity; };
    algo.setOrigin = function(_v) {
        if (_v === "Bottom" || parseInt(_v) === 1) algo.presetOrigin = 1;
        else if (_v === "Random" || parseInt(_v) === 2) algo.presetOrigin = 2;
        else algo.presetOrigin = 0;
    };
    algo.getOrigin = function() { return ["Center", "Bottom", "Random"][algo.presetOrigin]; };
    algo.setParticleSize = function(_v) { algo.presetParticleSize = Math.round(HSVUtil.parseNumber(_v, algo.presetParticleSize, 1, 3)); };
    algo.getParticleSize = function() { return algo.presetParticleSize; };
    algo.setTriggerMode = function(_v) {
        if (_v === "Onset") algo.presetTriggerMode = 1;
        else algo.presetTriggerMode = 0;
    };
    algo.getTriggerMode = function() {
        return ["Beat", "Onset"][algo.presetTriggerMode];
    };

    algo.presetKickThreshold = 6;
    algo.properties.push(
      "name:presetKickThreshold|type:range|display:Kick Threshold|" +
      "values:1,10|write:setKickThreshold|read:getKickThreshold");
    algo.presetAmbientMin = 10;
    algo.properties.push(
      "name:presetAmbientMin|type:range|display:Ambient Min|" +
      "values:1,30|write:setAmbientMin|read:getAmbientMin");

    algo.setKickThreshold = function(_v) { algo.presetKickThreshold = HSVUtil.parseNumber(_v, algo.presetKickThreshold, 1, 10); };
    algo.getKickThreshold = function() { return algo.presetKickThreshold; };
    algo.setAmbientMin = function(_v) { algo.presetAmbientMin = HSVUtil.parseNumber(_v, algo.presetAmbientMin, 1, 30); };
    algo.getAmbientMin = function() { return algo.presetAmbientMin; };

    function randomWeightedBand(powers, start, end) {
        var total = 0;
        for (var i = start; i <= end; i++) {
            var p = powers[i];
            if (p < 0) p = 0;
            total += p;
        }
        if (total <= 0.001) return start + Math.floor(Math.random() * (end - start + 1));
        var pick = Math.random() * total;
        for (var j = start; j <= end; j++) {
            var pj = powers[j];
            if (pj < 0) pj = 0;
            pick -= pj;
            if (pick <= 0) return j;
        }
        return end;
    }

    function chooseOrigin(width, height) {
        if (algo.presetOrigin === 1)
            return [Math.floor(width / 2), height - 1];
        if (algo.presetOrigin === 2)
            return [Math.floor(Math.random() * width), Math.floor(Math.random() * height)];
        return [(width - 1) / 2.0, (height - 1) / 2.0];
    }

    function spawnParticle(origin, angle, speed, color, life, glow) {
        algo.particles.push({
            x: origin[0],
            y: origin[1],
            vx: Math.cos(angle) * speed * 0.5,
            vy: Math.sin(angle) * speed * 0.5,
            color: {h: color.h, s: color.s, v: color.v * glow},
            life: life,
            maxLife: life
        });
    }

    function spawnBurst(width, height, type, powers, glow) {
        var countRange, speedRange, band, lifeRange;
        if (type === "low") {
            countRange = [24, 36];
            speedRange = [1.2, 2.5];
            band = 0;
            lifeRange = [30, 45];
        } else if (type === "mid") {
            countRange = [16, 24];
            speedRange = [1.8, 3.5];
            band = 1;
            lifeRange = [22, 35];
        } else {
            countRange = [8, 14];
            speedRange = [2.5, 4.5];
            band = 2;
            lifeRange = [12, 20];
        }

        var count = countRange[0] + Math.round(Math.random() * (countRange[1] - countRange[0]));
        var origin = chooseOrigin(width, height);
        for (var i = 0; i < count; i++) {
            var angle = Math.random() * Math.PI * 2;
            var speed = speedRange[0] + Math.random() * (speedRange[1] - speedRange[0]);
            var color = algo.colors[randomWeightedBand(powers, band, band)];
            var life = lifeRange[0] + Math.round(Math.random() * (lifeRange[1] - lifeRange[0]));
            spawnParticle(origin, angle, speed, color, life, glow);
        }
    }

    function spawnAmbient(width, height, powers) {
        var count = 2 + Math.floor(Math.random() * 2);
        for (var i = 0; i < count; i++) {
            var bandIndex = randomWeightedBand(powers, 0, 2);
            var speed = 0.4 + Math.random() * 0.8;
            var life = 6 + Math.round(Math.random() * 6);
            var origin = chooseOrigin(width, height);
            spawnParticle(origin, Math.random() * Math.PI * 2, speed, algo.colors[bandIndex], life, 1);
        }
    }

    function renderParticle(map, width, height, particle, particleSize) {
        var px = Math.round(particle.x);
        // On 1 row a particle that flies up or down stays in the row.
        var py = height === 1 ? 0 : Math.round(particle.y);
        if (px < 0 || px >= width || py < 0 || py >= height) return;

        var fade = particle.life / particle.maxLife;
        var bri = fade * fade;
        var ph = particle.color.h;
        var ps = particle.color.s;
        var pv = particle.color.v;

        // In 1 row all particles of a burst share a few lights.
        if (height === 1) pv *= Math.min(1, width / ROW_PARTICLES);

        HSVUtil.addPixel(map, width, height, px, py, ph, ps, pv * bri);

        if (particleSize >= 2 && bri > 0.3) {
            HSVUtil.addPixel(map, width, height, px - 1, py, ph, ps, pv * bri * 0.5);
            HSVUtil.addPixel(map, width, height, px + 1, py, ph, ps, pv * bri * 0.5);
            HSVUtil.addPixel(map, width, height, px, py - 1, ph, ps, pv * bri * 0.5);
            HSVUtil.addPixel(map, width, height, px, py + 1, ph, ps, pv * bri * 0.5);
        }

        if (particleSize >= 3 && bri > 0.3) {
            HSVUtil.addPixel(map, width, height, px - 1, py - 1, ph, ps, pv * bri * 0.25);
            HSVUtil.addPixel(map, width, height, px + 1, py - 1, ph, ps, pv * bri * 0.25);
            HSVUtil.addPixel(map, width, height, px - 1, py + 1, ph, ps, pv * bri * 0.25);
            HSVUtil.addPixel(map, width, height, px + 1, py + 1, ph, ps, pv * bri * 0.25);
        }
    }

    function renderAmbientSparkle(map, width, height, powers) {
        var count = Math.max(1, Math.floor(width * height / 80));
        var audioPower = powers[0] + powers[1] + powers[2];
        var brightness = 0.02 + Math.min(0.03, audioPower * 0.01);
        for (var i = 0; i < count; i++) {
            var x = Math.floor(Math.random() * width);
            var y = Math.floor(Math.random() * height);
            var color = algo.colors[randomWeightedBand(powers, 0, 2)];
            var sparkle = brightness * (0.5 + Math.random() * 0.5);
            HSVUtil.addPixel(map, width, height, x, y, color.h, color.s, color.v * sparkle);
        }
    }

    var SPAWN_TRIGGERS = {
        0: function(a) { return a.events ? a.events.delta.beat : (a.beatFired ? 1 : 0); },
        1: function(a) { return a.events ? a.events.delta.onset : (a.onset ? 1 : 0); }
    };
    var KICK_PARTICLE_BUDGET_RATIO = 0.7;
    var AMBIENT_MIN_POWER = 0.1;
    var QUIET_GLOW = 0.1;
    var ROW_PARTICLES = 24;

    algo.rgbMap = function(width, height, rgb, step, audio)
    {
        var map = HSVUtil.createMap(width, height);
        if (!audio) return map;
        if (width !== lastW || height !== lastH) {
            algo.particles = [];
            lastW = width;
            lastH = height;
        }
        var powers = [audio.low, audio.mid, audio.high];
        var totalPower = (audio.low + audio.mid + audio.high);
        var loudness = HSVUtil.clamp01(Math.max(audio.low, audio.mid, audio.high));
        var glow = QUIET_GLOW + (1 - QUIET_GLOW) * Math.sqrt(loudness);

        var bursts = Math.min(algo.presetMaxParticles, SPAWN_TRIGGERS[algo.presetTriggerMode](audio));
        for (var burst = 0; burst < bursts; burst++)
            spawnBurst(width, height, ["low", "mid", "high"][HSVUtil.dominantBand(audio)], powers, glow);

        // Extra burst on strong kicks
        if ((audio.version >= 6 ? audio.kickFired : audio.beatFired) && audio.low > algo.presetKickThreshold / 10
            && algo.particles.length < algo.presetMaxParticles * KICK_PARTICLE_BUDGET_RATIO)
            spawnBurst(width, height, "low", powers, glow);

        if (algo.particles.length < algo.presetAmbientMin && totalPower > AMBIENT_MIN_POWER)
            spawnAmbient(width, height, powers);

        var gravity = algo.presetGravity * 0.02;
        var frameScale = audio.timing ? audio.timing.deltaSeconds * 50 : 1;
        for (var i = algo.particles.length - 1; i >= 0; i--) {
            var particle = algo.particles[i];
            particle.x += particle.vx * frameScale;
            particle.y += particle.vy * frameScale + gravity * frameScale * (frameScale - 1) / 2;
            particle.vy += gravity * frameScale;
            particle.life -= frameScale;
            if (particle.life <= 0)
                algo.particles.splice(i, 1);
        }

        while (algo.particles.length > algo.presetMaxParticles)
            algo.particles.shift();

        renderAmbientSparkle(map, width, height, powers);

        // A particle grows with a matrix of 12 rows and columns or more.
        var size = algo.presetParticleSize + (Math.min(width, height) >= 12 ? 1 : 0);
        for (var pi = 0; pi < algo.particles.length; pi++)
            renderParticle(map, width, height, algo.particles[pi], size);

        return map;
    };

    HSVUtil.fullPeaks(algo);
    testAlgo = algo;
    return algo;
  }
)();
