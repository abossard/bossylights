// Parts of this file come from LedFx, https://github.com/LedFx/LedFx, through the QLC+ fork https://github.com/abossard/qlcplus at commit d2e6b2b4372708dfb29cbc29ae5e3d723e32f9d4.
// Copyright (c) 2018 Austin Hodges and the LedFx contributors.
/*
  Q Light Controller Plus
  hsvutil.js

  Shared HSV helpers for QLC+ scripts. The engine consumes only HSV
  Float32Array maps; this file exposes no RGB packing helpers.

  Pixel map contract (rgbscriptv4.cpp):
    - rgbMap() must return a Float32Array of length width*height*3
    - Each pixel is 3 interleaved floats: [h, s, v] in [0,1]
    - Engine converts HSV -> packed RGB before writing to RGBMap

  Color contract:
    - algo.colors = [{h,s,v}, ...]  (user-picked palette, length = acceptColors)

  Licensed under the Apache License, Version 2.0 (the "License");
  you may not use this file except in compliance with the License.
  You may obtain a copy of the License at

      http://www.apache.org/licenses/LICENSE-2.0.txt
*/

var HSVUtil = {};

/**
 * Allocate an HSV pixel map. Returns a Float32Array of length width*height*3
 * (row-major, 3 floats per pixel: H, S, V).
 */
HSVUtil.createMap = function(width, height) {
    return new Float32Array(width * height * 3);
};

/**
 * Set an HSV pixel in a Float32Array map.
 * Inline `var i=(y*w+x)*3; map[i]=h; map[i+1]=s; map[i+2]=v;` is faster in
 * tight inner loops; prefer this helper outside hot paths.
 */
HSVUtil.setPixel = function(map, width, x, y, h, s, v) {
    var i = (y * width + x) * 3;
    map[i] = h;
    map[i + 1] = s;
    map[i + 2] = v;
};

/**
 * Linearly interpolate the HSV gradient defined by `stops` (evenly spaced
 * between 0 and 1) at position t in [0,1]. Hue is interpolated along the
 * shortest arc so red<->magenta does not drag through green. The C++ engine
 * mirrors this in injectGradientArrays() when sampling the band palette.
 */
HSVUtil.gradientAt = function(stops, t) {
    if (!stops || stops.length === 0) return {h: 0, s: 0, v: 0};
    if (stops.length === 1) return {h: stops[0].h, s: stops[0].s, v: stops[0].v};
    if (!(t >= 0)) t = 0; else if (t > 1) t = 1;
    var pos = t * (stops.length - 1);
    var idx = Math.floor(pos);
    if (idx >= stops.length - 1)
        return {h: stops[stops.length-1].h, s: stops[stops.length-1].s, v: stops[stops.length-1].v};
    var frac = pos - idx;
    var a = stops[idx], b = stops[idx + 1];
    var dh = b.h - a.h;
    if (dh > 0.5) dh -= 1;
    else if (dh < -0.5) dh += 1;
    var h = a.h + frac * dh;
    h = h - Math.floor(h);
    return {
        h: h,
        s: a.s + frac * (b.s - a.s),
        v: a.v + frac * (b.v - a.v)
    };
};

HSVUtil.hsvToRgb = function(h, s, v) {
    h = HSVUtil.mod1(h);
    s = HSVUtil.clamp01(s);
    // Keep intermediate overdrive until output brightness and final clipping.
    v = Math.max(0, v);
    var i = Math.floor(h * 6);
    var f = h * 6 - i;
    var p = v * (1 - s);
    var q = v * (1 - f * s);
    var r = v * (1 - (1 - f) * s);
    switch (i % 6) {
        case 0: return [v, r, p];
        case 1: return [q, v, p];
        case 2: return [p, v, r];
        case 3: return [p, q, v];
        case 4: return [r, p, v];
        default: return [v, p, q];
    }
};

HSVUtil.rgbToHsv = function(r, g, b) {
    r = HSVUtil.clamp01(r);
    g = HSVUtil.clamp01(g);
    b = HSVUtil.clamp01(b);
    var max = Math.max(r, g, b);
    var min = Math.min(r, g, b);
    var delta = max - min;
    var h = 0;
    if (delta > 0) {
        if (max === r) h = ((g - b) / delta) / 6;
        else if (max === g) h = (2 + (b - r) / delta) / 6;
        else h = (4 + (r - g) / delta) / 6;
    }
    return {
        h: HSVUtil.mod1(h),
        s: max > 0 ? delta / max : 0,
        v: max
    };
};

HSVUtil.rgbToHsvUnclipped = function(r, g, b) {
    var scale = Math.max(1, r, g, b);
    var hsv = HSVUtil.rgbToHsv(r / scale, g / scale, b / scale);
    hsv.v *= scale;
    return hsv;
};

HSVUtil.parsePositions = function(csv, count) {
    if (!csv || typeof csv !== "string") return null;
    var values = csv.split(",").map(function(token) {
        return parseFloat(String(token).trim());
    });
    if (values.length !== count) return null;
    for (var i = 0; i < values.length; i++) {
        if (!isFinite(values[i]) || values[i] < 0 || values[i] > 1) return null;
        if (i > 0 && values[i] < values[i - 1]) return null;
    }
    return values;
};

HSVUtil.gradientRgbAt = function(stops, t, positionsCsv) {
    if (!stops || stops.length === 0) return [0, 0, 0];
    if (stops.length === 1) return HSVUtil.hsvToRgb(stops[0].h, stops[0].s, stops[0].v);
    if (t < 0) t = 0;
    if (t > 1) t = 1;
    var positions = HSVUtil.parsePositions(positionsCsv, stops.length);
    if (!positions) {
        positions = new Array(stops.length);
        for (var i = 0; i < stops.length; i++)
            positions[i] = i / (stops.length - 1);
    }
    var first = stops[0];
    var last = stops[stops.length - 1];
    if (positions[0] > 0) {
        stops = [{h: first.h, s: first.s, v: first.v}].concat(stops);
        positions = [0].concat(positions);
    }
    if (positions[positions.length - 1] < 1) {
        stops = stops.concat([{h: last.h, s: last.s, v: last.v}]);
        positions = positions.concat([1]);
    }
    var segment = 0;
    while (segment + 1 < positions.length && t > positions[segment + 1]) segment++;
    var leftPos = positions[segment];
    var rightPos = positions[segment + 1];
    var localT = rightPos > leftPos ? (t - leftPos) / (rightPos - leftPos) : 0;
    localT = HSVUtil.clamp01(localT);
    var slope = 1.5;
    var powT = Math.pow(localT, slope);
    var invPowT = Math.pow(1 - localT, slope);
    var eased = powT + invPowT > 0 ? powT / (powT + invPowT) : localT;
    var left = stops[segment], right = stops[segment + 1];
    var a = HSVUtil.hsvToRgb(left.h, left.s, left.v);
    var b = HSVUtil.hsvToRgb(right.h, right.s, right.v);
    return [
        a[0] + (b[0] - a[0]) * eased,
        a[1] + (b[1] - a[1]) * eased,
        a[2] + (b[2] - a[2]) * eased
    ];
};

HSVUtil.gradientLedfxAt = function(stops, t, positionsCsv) {
    var rgb = HSVUtil.gradientRgbAt(stops, t, positionsCsv);
    return HSVUtil.rgbToHsv(rgb[0], rgb[1], rgb[2]);
};

HSVUtil.parseHexRgb = function(hex) {
    if (typeof hex !== "string" || !/^#[0-9a-f]{6}$/i.test(hex))
        return [0, 0, 0];
    return [
        parseInt(hex.substr(1, 2), 16) / 255,
        parseInt(hex.substr(3, 2), 16) / 255,
        parseInt(hex.substr(5, 2), 16) / 255
    ];
};

HSVUtil.attachStripTransformControls = function(algo, options) {
    options = options || {};
    var prefix = options.prefix || "";
    var display = options.display || "";
    var definitions = [
        ["flip", "Flip", "list", "Off,On", "Off"],
        ["mirror", "Mirror", "list", "Off,On", "Off"],
        ["backgroundMode", "Background Mode", "list", "Off,Additive", "Off"],
        ["backgroundColor", "Background Color", "string", "", "#000080"],
        ["backgroundBrightness", "Background Brightness", "float", "0,1", 1],
        ["brightness", "Brightness", "float", "0,1", 1],
        ["blur", "Blur", "float", "0,10", 0]
    ];
    // All lights with 1 colour: Flip and Mirror cannot change the picture.
    if (options.oneColour)
        definitions = definitions.slice(2);
    var readers = {};
    function normalize(key, value) {
        if (key === "flip" || key === "mirror") {
            if (value === true || value === "On" || value === "Yes" || value === "true")
                return "On";
            if (value === false || value === "Off" || value === "No" || value === "false")
                return "Off";
        } else if (key === "backgroundMode") {
            if (value === "Off" || value === "Additive") return value;
        } else if (key === "backgroundColor") {
            if (typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value)) return value;
        } else {
            if (value !== null && String(value).trim() !== "" && isFinite(Number(value)))
                return Math.max(0, Math.min(key === "blur" ? 10 : 1, Number(value)));
        }
        throw new Error("Invalid " + key + " output control: " + value);
    }
    definitions.forEach(function(definition) {
        var key = definition[0];
        var name = prefix ? prefix + key.charAt(0).toUpperCase() + key.slice(1) : key;
        var method = name.charAt(0).toUpperCase() + name.slice(1);
        var write = "set" + method;
        var read = "get" + method;
        var existing = algo.properties.filter(function(property) {
            return property.split("|")[0] === "name:" + name;
        })[0];
        if (existing) {
            existing.split("|").forEach(function(field) {
                if (field.indexOf("read:") === 0) read = field.slice(5);
            });
            if (typeof algo[read] !== "function")
                throw new Error("Missing reader for output control " + name);
        } else {
            if (algo[write] || algo[read])
                throw new Error("Output control method collision for " + name);
            var value = normalize(key, options.defaults && options.defaults[key] !== undefined
                ? options.defaults[key] : definition[4]);
            algo[write] = function(next) { value = normalize(key, next); };
            algo[read] = function() { return value; };
            // The desk dims a setting while its needs are not met, and says them.
            var needs = [options.needs, (key === "backgroundColor" || key === "backgroundBrightness") &&
                (prefix ? prefix + "BackgroundMode" : "backgroundMode") + "=Additive"].filter(Boolean).join("&");
            algo.properties.push("name:" + name + (needs ? "|needs:" + needs : "") + "|type:" + definition[2] +
                "|display:" + display + definition[1] +
                (definition[3] ? "|values:" + definition[3] : "") +
                "|write:" + write + "|read:" + read);
        }
        readers[key] = function() { return normalize(key, algo[read]()); };
    });
    return function() {
        var result = {};
        definitions.forEach(function(definition) {
            result[definition[0]] = readers[definition[0]]();
        });
        return result;
    };
};

HSVUtil.applyStripTransforms = function(map, width, height, opts) {
    opts = opts || {};
    var n = width * height;
    if (n <= 0) return map;
    var brightness = parseFloat(opts.brightness);
    if (!isFinite(brightness)) brightness = 1;
    brightness = HSVUtil.clamp01(brightness);
    var sigma = Math.max(0, Math.min(10, parseFloat(opts.blur) || 0));
    var identity = opts.flip !== "On" && opts.mirror !== "On" &&
        opts.backgroundMode !== "Additive" && brightness === 1 && sigma === 0;
    if (identity) {
        for (var i = 0; i < map.length; i++) {
            if (!isFinite(map[i]) || map[i] < 0 || map[i] > 1) {
                identity = false;
                break;
            }
        }
        if (identity) return map;
    }
    var pixels = new Array(n);
    for (var i = 0; i < n; i++) {
        var o = i * 3;
        pixels[i] = HSVUtil.hsvToRgb(map[o], map[o + 1], map[o + 2]);
    }
    if (opts.flip === "On") pixels.reverse();
    if (opts.mirror === "On") {
        var mirrored = new Array(n * 2);
        for (var i = 0; i < n; i++) {
            mirrored[i] = pixels[n - 1 - i];
            mirrored[n + i] = pixels[i];
        }
        var folded = new Array(n);
        for (var i = 0; i < n; i++) {
            var a = mirrored[i * 2];
            var b = mirrored[i * 2 + 1];
            folded[i] = [
                Math.max(a[0], b[0]),
                Math.max(a[1], b[1]),
                Math.max(a[2], b[2])
            ];
        }
        pixels = folded;
    }
    if (opts.backgroundMode === "Additive") {
        var bg = HSVUtil.parseHexRgb(opts.backgroundColor || "#000000");
        var bgScale = parseFloat(opts.backgroundBrightness);
        if (!isFinite(bgScale)) bgScale = 1;
        bgScale = HSVUtil.clamp01(bgScale);
        for (var i = 0; i < n; i++) {
            pixels[i][0] += bg[0] * bgScale;
            pixels[i][1] += bg[1] * bgScale;
            pixels[i][2] += bg[2] * bgScale;
        }
    }
    for (var i = 0; i < n; i++) {
        pixels[i][0] *= brightness;
        pixels[i][1] *= brightness;
        pixels[i][2] *= brightness;
    }
    if (sigma > 0 && n > 3) {
        var radius = Math.max(1, Math.min(Math.floor((n - 1) / 2), Math.round(4 * sigma)));
        var kernel = new Array(radius * 2 + 1);
        var sum = 0;
        for (var d = -radius; d <= radius; d++) {
            var w = Math.exp(-d * d / (2 * sigma * sigma));
            kernel[d + radius] = w;
            sum += w;
        }
        for (var k = 0; k < kernel.length; k++) kernel[k] /= sum;
        var blurred = new Array(n);
        for (var i = 0; i < n; i++) {
            var rgb = [0, 0, 0];
            for (var d = -radius; d <= radius; d++) {
                var j = i + d;
                if (j < 0 || j >= n) continue;
                var w = kernel[d + radius];
                rgb[0] += pixels[j][0] * w;
                rgb[1] += pixels[j][1] * w;
                rgb[2] += pixels[j][2] * w;
            }
            blurred[i] = rgb;
        }
        pixels = blurred;
    }
    return HSVUtil.writeRgbPixels(map, pixels);
};

/**
 * Resample an array to a new size using linear interpolation.
 * Matches numpy.interp behaviour over an evenly spaced grid.
 */
HSVUtil.interpolate = function(arr, size) {
    if (arr.length === 0) return new Array(size).fill(0);
    if (arr.length === size) return arr.slice();
    if (arr.length === 1) return new Array(size).fill(arr[0]);
    if (size === 1) return [arr[0]];

    var result = new Array(size);
    var ratio = (arr.length - 1) / (size - 1);
    for (var i = 0; i < size; i++) {
        var pos = i * ratio;
        var lo = Math.floor(pos);
        var hi = Math.min(lo + 1, arr.length - 1);
        var t = pos - lo;
        result[i] = arr[lo] * (1 - t) + arr[hi] * t;
    }
    return result;
};

/** Clamp x into [0, 1]. */
HSVUtil.clamp01 = function(x) {
    return x < 0 ? 0 : (x > 1 ? 1 : x);
};

/** Wrap x into [0, 1) (positive modulo 1). */
HSVUtil.mod1 = function(x) {
    var m = x - Math.floor(x);
    // A tiny negative x rounds x - floor(x) up to exactly 1.
    return m < 1 ? m : 0;
};

/** Wrap x into [0, n) (positive modulo n). */
HSVUtil.wrap = function(x, n) {
    return ((x % n) + n) % n;
};

/** Triangle wave, period 1, range [0, 1]. f(0)=0, f(0.5)=1, f(1)=0. */
HSVUtil.triangle = function(x) {
    return 1 - Math.abs(2 * HSVUtil.mod1(x) - 1);
};

/** Sine wave normalized to [0, 1] with period 1. */
HSVUtil.sin01 = function(x) {
    return 0.5 + 0.5 * Math.sin(2 * Math.PI * x);
};


/***********************************************************************
 * Time / beat helpers
 ***********************************************************************/

/**
 * LedFX-compatible sawtooth 0->1.
 * Loops every 65.536/modifier seconds (65536/modifier ms).
 */
HSVUtil.time01 = function(modifier, timestepMs) {
    if (modifier <= 0 || !isFinite(modifier) || !isFinite(timestepMs)) return 0;
    var period = 65536.0 / modifier;
    return (timestepMs % period) / period;
};

/***********************************************************************
 * 2D Simplex noise (public domain, Stefan Gustavson). Range -1 to 1.
 ***********************************************************************/
HSVUtil._grad3 = [[1,1,0],[-1,1,0],[1,-1,0],[-1,-1,0],[1,0,1],[-1,0,1],[1,0,-1],[-1,0,-1],[0,1,1],[0,-1,1],[0,1,-1],[0,-1,-1]];
HSVUtil._perm = (function() {
    var p = [151,160,137,91,90,15,131,13,201,95,96,53,194,233,7,225,140,36,103,30,69,142,8,99,37,240,21,10,23,190,6,148,247,120,234,75,0,26,197,62,94,252,219,203,117,35,11,32,57,177,33,88,237,149,56,87,174,20,125,136,171,168,68,175,74,165,71,134,139,48,27,166,77,146,158,231,83,111,229,122,60,211,133,230,220,105,92,41,55,46,245,40,244,102,143,54,65,25,63,161,1,216,80,73,209,76,132,187,208,89,18,169,200,196,135,130,116,188,159,86,164,100,109,198,173,186,3,64,52,217,226,250,124,123,5,202,38,147,118,126,255,82,85,212,207,206,59,227,47,16,58,17,182,189,28,42,223,183,170,213,119,248,152,2,44,154,163,70,221,153,101,155,167,43,172,9,129,22,39,253,19,98,108,110,79,113,224,232,178,185,112,104,218,246,97,228,251,34,242,193,238,210,144,12,191,179,162,241,81,51,145,235,249,14,239,107,49,192,214,31,181,199,106,157,184,84,204,176,115,121,50,45,127,4,150,254,138,236,205,93,222,114,67,29,24,72,243,141,128,195,78,66,215,61,156,180];
    var perm = new Array(512);
    for (var i = 0; i < 512; i++) perm[i] = p[i & 255];
    return perm;
})();

HSVUtil.simplex2d = function(xin, yin) {
    var F2 = 0.5 * (Math.sqrt(3) - 1);
    var G2 = (3 - Math.sqrt(3)) / 6;
    var perm = HSVUtil._perm;
    var grad3 = HSVUtil._grad3;

    var s = (xin + yin) * F2;
    var i = Math.floor(xin + s);
    var j = Math.floor(yin + s);
    var t = (i + j) * G2;
    var X0 = i - t;
    var Y0 = j - t;
    var x0 = xin - X0;
    var y0 = yin - Y0;

    var i1, j1;
    if (x0 > y0) { i1 = 1; j1 = 0; }
    else { i1 = 0; j1 = 1; }

    var x1 = x0 - i1 + G2;
    var y1 = y0 - j1 + G2;
    var x2 = x0 - 1 + 2 * G2;
    var y2 = y0 - 1 + 2 * G2;

    var ii = i & 255;
    var jj = j & 255;
    var gi0 = perm[ii + perm[jj]] % 12;
    var gi1 = perm[ii + i1 + perm[jj + j1]] % 12;
    var gi2 = perm[ii + 1 + perm[jj + 1]] % 12;

    var n0 = 0, n1 = 0, n2 = 0;
    var t0 = 0.5 - x0 * x0 - y0 * y0;
    if (t0 >= 0) { t0 *= t0; n0 = t0 * t0 * (grad3[gi0][0] * x0 + grad3[gi0][1] * y0); }
    var t1 = 0.5 - x1 * x1 - y1 * y1;
    if (t1 >= 0) { t1 *= t1; n1 = t1 * t1 * (grad3[gi1][0] * x1 + grad3[gi1][1] * y1); }
    var t2 = 0.5 - x2 * x2 - y2 * y2;
    if (t2 >= 0) { t2 *= t2; n2 = t2 * t2 * (grad3[gi2][0] * x2 + grad3[gi2][1] * y2); }

    return 70 * (n0 + n1 + n2);
};

/**
 * 3D simplex noise. Range approximately -1..1.
 */
HSVUtil.simplex3d = function(xin, yin, zin) {
    var F3 = 1 / 3;
    var G3 = 1 / 6;
    var perm = HSVUtil._perm;
    var grad3 = HSVUtil._grad3;

    var s = (xin + yin + zin) * F3;
    var i = Math.floor(xin + s);
    var j = Math.floor(yin + s);
    var k = Math.floor(zin + s);
    var t = (i + j + k) * G3;
    var X0 = i - t;
    var Y0 = j - t;
    var Z0 = k - t;
    var x0 = xin - X0;
    var y0 = yin - Y0;
    var z0 = zin - Z0;

    var i1, j1, k1, i2, j2, k2;
    if (x0 >= y0) {
        if (y0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 1; k2 = 0; }
        else if (x0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 0; k2 = 1; }
        else { i1 = 0; j1 = 0; k1 = 1; i2 = 1; j2 = 0; k2 = 1; }
    } else {
        if (y0 < z0) { i1 = 0; j1 = 0; k1 = 1; i2 = 0; j2 = 1; k2 = 1; }
        else if (x0 < z0) { i1 = 0; j1 = 1; k1 = 0; i2 = 0; j2 = 1; k2 = 1; }
        else { i1 = 0; j1 = 1; k1 = 0; i2 = 1; j2 = 1; k2 = 0; }
    }

    var x1 = x0 - i1 + G3;
    var y1 = y0 - j1 + G3;
    var z1 = z0 - k1 + G3;
    var x2 = x0 - i2 + 2 * G3;
    var y2 = y0 - j2 + 2 * G3;
    var z2 = z0 - k2 + 2 * G3;
    var x3 = x0 - 1 + 3 * G3;
    var y3 = y0 - 1 + 3 * G3;
    var z3 = z0 - 1 + 3 * G3;

    var ii = i & 255;
    var jj = j & 255;
    var kk = k & 255;
    var gi0 = perm[ii + perm[jj + perm[kk]]] % 12;
    var gi1 = perm[ii + i1 + perm[jj + j1 + perm[kk + k1]]] % 12;
    var gi2 = perm[ii + i2 + perm[jj + j2 + perm[kk + k2]]] % 12;
    var gi3 = perm[ii + 1 + perm[jj + 1 + perm[kk + 1]]] % 12;

    var n0 = 0, n1 = 0, n2 = 0, n3 = 0;
    var t0 = 0.6 - x0 * x0 - y0 * y0 - z0 * z0;
    if (t0 > 0) { t0 *= t0; n0 = t0 * t0 * (grad3[gi0][0] * x0 + grad3[gi0][1] * y0 + grad3[gi0][2] * z0); }
    var t1 = 0.6 - x1 * x1 - y1 * y1 - z1 * z1;
    if (t1 > 0) { t1 *= t1; n1 = t1 * t1 * (grad3[gi1][0] * x1 + grad3[gi1][1] * y1 + grad3[gi1][2] * z1); }
    var t2 = 0.6 - x2 * x2 - y2 * y2 - z2 * z2;
    if (t2 > 0) { t2 *= t2; n2 = t2 * t2 * (grad3[gi2][0] * x2 + grad3[gi2][1] * y2 + grad3[gi2][2] * z2); }
    var t3 = 0.6 - x3 * x3 - y3 * y3 - z3 * z3;
    if (t3 > 0) { t3 *= t3; n3 = t3 * t3 * (grad3[gi3][0] * x3 + grad3[gi3][1] * y3 + grad3[gi3][2] * z3); }
    return 32 * (n0 + n1 + n2 + n3);
};

HSVUtil.audioSeconds = function(audio) {
    if (audio && audio.timing && isFinite(audio.timing.deltaSeconds))
        return Math.max(0, audio.timing.deltaSeconds);
    if (audio && isFinite(audio.dt) && isFinite(audio.bpm) && audio.bpm > 0)
        return Math.max(0, audio.dt * 60 / audio.bpm);
    return 0;
};

/**
 * Time since the previous render in 20 ms frames, the MasterTimer tick that the
 * per-render constants were tuned at. Pass it to smoothFollow/attackRelease or use
 * Math.pow(k, frames) so effects look the same at any render rate.
 */
HSVUtil.elapsedFrames = function(audio) {
    return HSVUtil.audioSeconds(audio) * 50;
};

/**
 * Setter input from the engine is any string. Returns the number clamped to
 * [min, max], or previous when the input is not a finite number.
 */
HSVUtil.parseNumber = function(value, previous, min, max) {
    var n = parseFloat(value);
    if (!isFinite(n))
        return previous;
    return Math.min(max, Math.max(min, n));
};

HSVUtil.audioIdentityKey = function(audio, previous) {
    audio = audio || {};
    var profile = String(audio.profileId === undefined ? "legacy" : audio.profileId);
    var source = audio.sourceId || "";
    if (previous && audio.available === false && (!source || audio.status === "reset") &&
        previous.indexOf(profile + "|") === 0)
        return previous;
    return profile + "|" + (audio.sourceEpoch || 0) + "|" +
        (audio.configRevision || 0) + "|" + source;
};

/**
 * Store the audio identity in state.audioKey and the size in state.geometryKey.
 * Returns true when either changed, so the caller resets its state.
 */
HSVUtil.audioStateChanged = function(state, audio, width, height) {
    var audioKey = HSVUtil.audioIdentityKey(audio, state.audioKey);
    var geometryKey = width + "|" + height;
    var changed = audioKey !== state.audioKey || geometryKey !== state.geometryKey;
    state.audioKey = audioKey;
    state.geometryKey = geometryKey;
    return changed;
};

/**
 * Events of type key since the last frame: audio.events.delta[key] floored, at least 0.
 * Without a finite delta, 1 when legacyFired is truthy, else 0.
 */
HSVUtil.eventCount = function(audio, key, legacyFired) {
    var delta = audio && audio.events && audio.events.delta;
    if (delta && isFinite(delta[key])) {
        var count = Math.floor(delta[key]);
        return count > 0 ? count : 0;
    }
    return legacyFired ? 1 : 0;
};

HSVUtil.powerForRange = function(audio, range, useRaw) {
    if (!audio) return 0;
    var raw = useRaw && audio.powers ? (audio.powers.raw || {}) : {};
    var beat = HSVUtil.clamp01(useRaw && isFinite(raw.beat) ? raw.beat : (audio.beat || 0));
    var bass = HSVUtil.clamp01(useRaw && isFinite(raw.bass) ? raw.bass : (audio.bass || 0));
    var low = HSVUtil.clamp01(useRaw && isFinite(raw.low) ? raw.low : (audio.low || 0));
    var mid = HSVUtil.clamp01(useRaw && isFinite(raw.mid) ? raw.mid : (audio.mid || 0));
    var high = HSVUtil.clamp01(useRaw && isFinite(raw.high) ? raw.high : (audio.high || 0));
    if (range === "Beat") return beat;
    if (range === "Bass") return bass;
    if (range === "Mids") return mid;
    if (range === "High") return high;
    if (range === "Lows") return low;
    return HSVUtil.clamp01((beat + bass) * 0.5);
};

HSVUtil.aggressiveTopEndBias = function(x, boost) {
    x = HSVUtil.clamp01(x);
    boost = HSVUtil.clamp01(boost);
    var aggressive = 1 - Math.pow(1 - x, 4);
    return (1 - boost) * x + boost * aggressive;
};

/***********************************************************************
 * Effect building blocks shared by several audio scripts
 ***********************************************************************/

/** Hue from a to b along the shortest arc, t in [0, 1], result in [0, 1). */
HSVUtil.lerpHue = function(a, b, t) {
    var d = b - a;
    if (d > 0.5) d -= 1.0;
    else if (d < -0.5) d += 1.0;
    var h = a + d * t;
    return h < 0 ? h + 1.0 : (h >= 1.0 ? h - 1.0 : h);
};

/** Weighted circular mean of hues. Non-positive weights are ignored; 0 when none remain. */
HSVUtil.hueMean = function(hues, weights) {
    var sx = 0, sy = 0, tw = 0;
    for (var i = 0; i < hues.length; i++) {
        var w = weights[i];
        if (w <= 0) continue;
        var a = hues[i] * Math.PI * 2;
        sx += Math.cos(a) * w;
        sy += Math.sin(a) * w;
        tw += w;
    }
    if (tw <= 0) return 0;
    var angle = Math.atan2(sy, sx);
    if (angle < 0) angle += Math.PI * 2;
    return angle / (Math.PI * 2);
};

/**
 * Box blur of a strip of {h, s, v} over radius neighbours on each side; edge pixels
 * average the neighbours that exist. Colors mix in RGB, so hues wrap and black adds no hue.
 */
HSVUtil.blurStrip = function(strip, radius) {
    var n = strip.length;
    var rgb = new Array(n), out = new Array(n);
    for (var i = 0; i < n; i++)
        rgb[i] = HSVUtil.hsvToRgb(strip[i].h, strip[i].s, strip[i].v);
    for (var j = 0; j < n; j++) {
        var r = 0, g = 0, b = 0, c = 0;
        for (var k = Math.max(0, j - radius); k <= Math.min(n - 1, j + radius); k++) {
            r += rgb[k][0]; g += rgb[k][1]; b += rgb[k][2]; c++;
        }
        out[j] = HSVUtil.rgbToHsv(r / c, g / c, b / c);
    }
    return out;
};

/** Add brightness v at pixel (x, y); the brighter contributor keeps its hue and saturation. */
HSVUtil.addPixel = function(map, width, height, x, y, h, s, v) {
    if (x < 0 || x >= width || y < 0 || y >= height) return;
    var i = (y * width + x) * 3;
    var ev = map[i + 2];
    if (v > ev) { map[i] = h; map[i + 1] = s; }
    map[i + 2] = Math.min(1, ev + v);
};

/**
 * Add brightness v at map index i. Hue and saturation move toward (h, s) by v's share of
 * the summed brightness; a pixel darker than 0.001 takes (h, s) outright.
 */
HSVUtil.blendPixel = function(map, i, h, s, v) {
    var ev = map[i + 2];
    if (ev < 0.001) {
        map[i] = h;
        map[i + 1] = s;
    } else {
        var t = v / Math.max(0.001, ev + v);
        map[i] = HSVUtil.lerpHue(map[i], h, t);
        map[i + 1] = map[i + 1] * (1 - t) + s * t;
    }
    map[i + 2] = Math.min(1, ev + v);
};

/**
 * Visit every pixel of the Bresenham line from (x0, y0) to (x1, y1), both ends included.
 * Endpoints must be integers.
 */
HSVUtil.walkLine = function(x0, y0, x1, y1, visit) {
    if (!isFinite(x0 + y0 + x1 + y1)) return;
    var dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
    var dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
    var err = dx + dy;
    var guard = dx - dy + 2;
    while (true) {
        visit(x0, y0);
        if (x0 === x1 && y0 === y1) break;
        if (--guard < 0) break;
        var e2 = 2 * err;
        if (e2 >= dy) { err += dy; x0 += sx; }
        if (e2 <= dx) { err += dx; y0 += sy; }
    }
};

/**
 * The part of values between fractions start and end of its length (either order),
 * widened to whole entries. [] when nothing is left.
 */
HSVUtil.rangeSlice = function(values, start, end) {
    if (!values || !values.length) return [];
    var lo = Math.min(start, end);
    var hi = Math.max(start, end);
    var from = Math.max(0, Math.floor(lo * values.length));
    var to = Math.min(values.length, Math.ceil(hi * values.length));
    return to > from ? values.slice(from, to) : [];
};

/**
 * Split values into count consecutive bands, the first (length % count) one entry wider.
 * Each band is {start, width, peak}; peak is its largest value clamped to [0, 1].
 */
HSVUtil.bandPeaks = function(values, count) {
    var baseWidth = Math.floor(values.length / count);
    var extra = values.length - baseWidth * count;
    var start = 0;
    var bands = new Array(count);
    for (var b = 0; b < count; b++) {
        var width = baseWidth + (b < extra ? 1 : 0);
        var peak = 0;
        for (var i = start; i < start + width; i++)
            peak = Math.max(peak, HSVUtil.clamp01(values[i]));
        bands[b] = {start: start, width: width, peak: peak};
        start += width;
    }
    return bands;
};

HSVUtil.hexToHsv = function(hex) {
    var rgb = HSVUtil.parseHexRgb(hex);
    return HSVUtil.rgbToHsv(rgb[0], rgb[1], rgb[2]);
};

/** Index of the loudest of audio.low, audio.mid, audio.high (0, 1, 2); ties go to the lower band. */
HSVUtil.dominantBand = function(audio) {
    var bands = [audio.low, audio.mid, audio.high];
    return bands.indexOf(Math.max.apply(null, bands));
};

/**
 * One step of the Smoothing control's follower: fast rise, slow fall.
 * smoothing is the 0..10 control value. Without frames the step is one render;
 * with frames it covers that many reference frames.
 */
HSVUtil.smoothFollow = function(current, target, smoothing, frames) {
    var s = smoothing / 10.0;
    var alpha = target > current ? 0.5 * (1 - s) + 0.05 : 0.02 + 0.03 * (1 - s);
    if (frames !== undefined)
        alpha = 1 - Math.pow(1 - alpha, frames);
    return current + alpha * (target - current);
};

/**
 * Move current toward target at rate rise when target is above it, else at rate fall.
 * Without frames the step is one render; with frames it covers that many reference frames.
 */
HSVUtil.attackRelease = function(current, target, rise, fall, frames) {
    var alpha = target > current ? rise : fall;
    if (frames !== undefined)
        alpha = 1 - Math.pow(1 - alpha, frames);
    return current + alpha * (target - current);
};

/**
 * Bar build-up: energy accumulates in state.bar until a downbeat releases half of it
 * as state.flash (capped at 1), which then decays by flashDecay per call.
 */
HSVUtil.barEnvelope = function(state, energy, dt, downbeat, flashDecay) {
    state.bar += energy * dt;
    if (downbeat) {
        state.flash = Math.min(1, state.bar * 0.5);
        state.bar = 0;
    }
    state.flash *= flashDecay;
};

/** With loud music, the brightest light keeps this level or more between the peaks of a script. */
HSVUtil.LEAST_LEVEL = 0.35;

/** The most lights of a small group. */
HSVUtil.SMALL_GROUP = 32;

/**
 * How loud the music is, from 0 to 1, in state.loudness: silent at -50 dB, loud at -30 dB. It needs 2 s of
 * silence to fall from 1 to 0, so a gap between 2 kicks is not silence.
 */
HSVUtil.heldLoudness = function(state, audio) {
    var now = HSVUtil.clamp01((audio.volume.rmsDb + 50) / 20);
    state.loudness = Math.max(now, (state.loudness || 0) - 0.01 * HSVUtil.elapsedFrames(audio));
    return state.loudness;
};

/**
 * value from 0 to 1, where 1 is its highest level of the last seconds, in state[key]. That level falls by half
 * in 3 s, and it is never below 0.05, so that noise does not become movement.
 */
HSVUtil.ofPeak = function(state, key, value, audio) {
    var fallen = (state[key] || 0) * Math.pow(0.5, HSVUtil.elapsedFrames(audio) / 150);
    state[key] = Math.max(0.05, value, fallen);
    return value / state[key];
};

/**
 * The levels of a music script that does not flash on purpose. On a group of at most SMALL_GROUP lights, with
 * loud music the brightest light moves between LEAST_LEVEL and full, as the script moves below its highest level
 * of the last seconds. While the script draws almost nothing, the level of the loudest band gives the movement.
 * The other lights keep their ratio to the brightest one. While all lights of the script are dark, the last one
 * that was bright stays on in its last colour, or 1 light in the colour of the loudest band before the script
 * showed one. All of it is dark about 2 s after the music stops.
 * A larger group stays as the script draws it. With `options.fullPeaks`, for a script with low peaks, with loud
 * music the highest level of the last seconds of a larger group becomes full. A light gets the less of this the
 * darker it is, so the dark places stay. A light with a background, which the operator sets, stays as drawn.
 * With `options.raiseOnly`, for a script that also gives light in silence, a small group gets only this raise of
 * its peaks, and nothing goes dark.
 */
HSVUtil.keepLit = function(algo, options) {
    var draw = algo.rgbMap, state = {};
    var setting = function(name, unset) {
        var read = algo["get" + name] || algo["getReference" + name] || algo["getLedFx" + name];
        return read ? read() : unset;
    };
    // The level follows the Brightness setting of the operator. Some scripts start below 1.
    var full = setting("Brightness", 1);
    algo.rgbMap = function(width, height, rgb, step, audio) {
        var map = draw.apply(this, arguments);
        var small = width * height <= HSVUtil.SMALL_GROUP;
        if (!audio || !(small || (options && options.fullPeaks))) return map;
        var loudness = HSVUtil.heldLoudness(state, audio);
        // New colours of the operator: the last colour of the script is an old one.
        var key = JSON.stringify([width, height, algo.colors]);
        if (state.key !== key) {
            state.key = key;
            state.last = null;
        }
        if (setting("BackgroundMode") === "Additive") return map;
        var top = 0;
        for (var i = 3; i < map.length; i += 3) if (map[i + 2] > map[top + 2]) top = i;
        var level = HSVUtil.clamp01(map[top + 2]);
        if (level >= 0.05) state.last = {at: top, h: map[top], s: map[top + 1], v: 1};
        var drawn = HSVUtil.ofPeak(state, "level", level, audio);
        // The lights go dark in the last quarter of the fall of the loudness.
        var loud = Math.min(1, 4 * loudness);
        var allowed = Math.min(1, setting("Brightness", 1) / full);
        if (!small || (options && options.raiseOnly)) {
            var more = loud * Math.max(0, allowed / state.level - 1);
            var raised = new Float32Array(map);
            for (var k = 2; k < raised.length; k += 3) {
                var v = Math.min(1, raised[k]);
                raised[k] = v * (1 + more * Math.pow(v / state.level, 2));
            }
            return raised;
        }
        var band = HSVUtil.ofPeak(state, "band", HSVUtil.clamp01(Math.max(audio.low, audio.mid, audio.high)), audio);
        // How much the script draws: its mean in about 1 s. From 0.3 on, its own movement is enough.
        state.draws = HSVUtil.attackRelease(state.draws || 0, drawn, 0.02, 0.02, HSVUtil.elapsedFrames(audio));
        var moves = Math.max(drawn, band * (1 - Math.min(1, state.draws / 0.3)));
        var colours = algo.colors || [];
        var shown = state.last || colours[HSVUtil.dominantBand(audio) % colours.length];
        if (!shown) return map;
        var music = loud * shown.v * allowed;
        var wanted = music * (HSVUtil.LEAST_LEVEL + (1 - HSVUtil.LEAST_LEVEL) * moves);
        var lit = new Float32Array(map);
        if (level > 0) {
            for (var j = 2; j < lit.length; j += 3) lit[j] = Math.min(1, lit[j]) * wanted / level;
        } else {
            lit.set([shown.h, shown.s, wanted], shown.at || 0);
        }
        return lit;
    };
};

/** The user's palette, or LedFx's red/green/blue default when fewer than two colors are set. */
HSVUtil.ledFxGradientStops = function(algo) {
    if (algo.hasUserColors && Array.isArray(algo.colors) && algo.colors.length >= 2)
        return algo.colors;
    return [
        {h: 0 / 3, s: 1, v: 1},
        {h: 1 / 3, s: 1, v: 1},
        {h: 2 / 3, s: 1, v: 1}
    ];
};

/**
 * LedFx pixel color: the gradient's RGB at t, pulled toward its brightest channel
 * by 1 - s, scaled by v and returned as unclipped HSV.
 */
HSVUtil.ledFxColor = function(stops, t, s, v) {
    var base = HSVUtil.gradientRgbAt(stops, t);
    var max = Math.max(base[0], Math.max(base[1], base[2]));
    return HSVUtil.rgbToHsvUnclipped(
        (base[0] + (max - base[0]) * (1 - s)) * v,
        (base[1] + (max - base[1]) * (1 - s)) * v,
        (base[2] + (max - base[2]) * (1 - s)) * v);
};

/** Write linear RGB pixels ([r, g, b], each clipped to [0, 1]) into the HSV map. */
HSVUtil.writeRgbPixels = function(map, pixels) {
    for (var i = 0; i < pixels.length; i++) {
        var hsv = HSVUtil.rgbToHsv(pixels[i][0], pixels[i][1], pixels[i][2]);
        var o = i * 3;
        map[o] = hsv.h;
        map[o + 1] = hsv.s;
        map[o + 2] = hsv.v;
    }
    return map;
};

/**
 * Turn a Reference mode's linear RGB pixels into the HSV map, apply the
 * algo.reference* strip controls and, when algo.referenceDiagnostics is set,
 * record the frame before and after the transforms in algo.referenceFrame.
 */
HSVUtil.referenceOutput = function(algo, pixels, width, height) {
    var n = pixels.length;
    var map = HSVUtil.createMap(width, height);
    for (var i = 0; i < n; i++) {
        var hsv = HSVUtil.rgbToHsvUnclipped(pixels[i][0], pixels[i][1], pixels[i][2]);
        map[i * 3] = hsv.h;
        map[i * 3 + 1] = hsv.s;
        map[i * 3 + 2] = hsv.v;
    }
    HSVUtil.applyStripTransforms(map, width, height, {
        flip: algo.referenceFlip,
        mirror: algo.referenceMirror,
        backgroundMode: algo.referenceBackgroundMode,
        backgroundColor: algo.referenceBackgroundColor,
        backgroundBrightness: algo.referenceBackgroundBrightness,
        brightness: algo.referenceBrightness,
        blur: algo.referenceBlur
    });
    if (algo.referenceDiagnostics) {
        var transformed = new Array(n);
        for (var j = 0; j < n; j++) {
            var o = j * 3;
            transformed[j] = HSVUtil.hsvToRgb(map[o], map[o + 1], map[o + 2]);
        }
        algo.referenceFrame = {pre: pixels, transformed: transformed};
    }
    return map;
};

/**
 * Body of Audio Noise and Audio Smoke: noise(x, y, z) sampled over the matrix, scrolled by
 * algo.presetSpeed, zoomed in by the lows impulse and colored through algo.colors. Adds the
 * strip transform controls and returns the rgbMap function.
 */
HSVUtil.noiseFieldRenderer = function(algo, noise) {
    var readOutputControls = HSVUtil.attachStripTransformControls(algo);
    var state = { audioKey: "", geometryKey: "", x: 0, y: 0, z: 0, lowsImpulse: 0 };

    return function(width, height, rgb, step, audio) {
        var map = HSVUtil.createMap(width, height);
        if (HSVUtil.audioStateChanged(state, audio, width, height)) {
            state.x = Math.random();
            state.y = Math.random();
            state.z = Math.random();
            state.lowsImpulse = 0;
        }
        var dt = HSVUtil.audioSeconds(audio);
        if (algo.presetSpeed > 0 && dt > 0) {
            var rawLow = HSVUtil.powerForRange(audio, "Lows", true);
            var target = rawLow * algo.presetMultiplier;
            state.lowsImpulse = HSVUtil.attackRelease(state.lowsImpulse, target, 0.99, algo.presetImpulseDecay,
                                                      HSVUtil.elapsedFrames(audio));
        }
        var mov = 0.5 * algo.presetSpeed * dt;
        state.x += mov;
        state.z += mov;
        if (height > 1) state.y += mov;
        var baseScaleX = algo.presetZoom / Math.max(1, width);
        var baseScaleY = algo.presetZoom / Math.max(1, height);
        var bassX = baseScaleX * state.lowsImpulse;
        var bassY = height > 1 ? baseScaleY * state.lowsImpulse : (baseScaleY * state.lowsImpulse * (1 / Math.max(1, width)));
        var scaleX = baseScaleX + bassX;
        var scaleY = baseScaleY + bassY;
        var noiseX = state.x - (scaleX * height * 0.5);
        var noiseY = state.y - (scaleY * width * 0.5);
        for (var y = 0; y < height; y++) {
            for (var x = 0; x < width; x++) {
                var nx = noiseX + scaleX * y;
                var ny = noiseY + scaleY * x;
                var n = noise(nx, ny, state.z);
                var t = HSVUtil.clamp01((n * algo.presetStretch + 1) * 0.5);
                var color = HSVUtil.gradientLedfxAt(algo.colors, t);
                var i = (y * width + x) * 3;
                map[i] = color.h;
                map[i + 1] = color.s;
                map[i + 2] = color.v;
            }
        }
        return HSVUtil.applyStripTransforms(map, width, height, readOutputControls());
    };
};

// Copyright (c) 2026 Andre Bossard.
// The shapes of the desk (the files shape*.js). A shape has no sound: the host gives it the beat of the desk in `algo.beat`,
// so it stays on the beat at each speed.
(function () {
    var SETTINGS = {
        beats: ["list", "Beats for 1 cycle", "1,2,4,8,16", "4"],
        flashes: ["list", "Flashes in 1 beat", "1,2,4,8", "4"],
        along: ["list", "Along", "Columns,Rows,Both", "Columns"],
        spread: ["range", "Spread", "0,100", 100],
        size: ["range", "Size", "0,100", 100]
    };
    /** The part of `value` after the last whole number. */
    HSVUtil.part = function (value) { return value - Math.floor(value); };
    HSVUtil.wave = function (turns) { return Math.sin(turns * 2 * Math.PI); };
    /** A number from 0 to 1 that looks random, and is the same for the same `n`. */
    HSVUtil.chance = function (n) { return HSVUtil.part(Math.sin(n * 127.1 + 3.7) * 43758.5); };
    /**
     * A shape. `first`: its settings, with the value that each one starts with, or null for the usual one.
     * `draw(at, beats, now)` gives 1 light: its brightness, from 0 to 1, or its hue, its saturation and its brightness.
     * `at`: its place along the shape and across it, from 0 to 1. `beats`: the beats in cycles.
     * `now`: `go`, the part of the cycle that the light is in, `size` from 0 to 1, `light` and `lights`.
     */
    HSVUtil.shape = function (name, first, draw) {
        var algo = { apiVersion: 3, name: name, author: "Andre Bossard", shape: true, usesAudio: false, properties: [], beat: 0 }, now = {};
        Object.keys(first).forEach(function (key) {
            var is = SETTINGS[key], values = is[2].split(",");
            now[key] = first[key] === null ? is[3] : first[key];
            algo["set_" + key] = function (value) {
                if (is[0] === "range") now[key] = Math.max(0, Math.min(100, Number(value) || 0));
                else if (values.indexOf(String(value)) >= 0) now[key] = String(value);
            };
            algo["get_" + key] = function () { return now[key]; };
            algo.properties.push("name:" + key + "|type:" + is[0] + "|display:" + is[1] + "|values:" + is[2] + "|write:set_" + key + "|read:get_" + key);
        });
        algo.rgbMapStepCount = function () { return 1; };
        algo.rgbMapSetColors = function () {};
        algo.rgbMap = function (columns, rows) {
            var map = HSVUtil.createMap(columns, rows), lights = columns * rows, size = now.size / 100, colour = algo.colors[0];
            var beats = algo.beat * (now.flashes ? Number(now.flashes) : 1 / Number(now.beats));
            for (var light = 0; light < lights; light++) {
                var x = (light % columns + 0.5) / columns, y = (Math.floor(light / columns) + 0.5) / rows;
                var at = now.along === "Rows" ? [y, x] : now.along === "Both" ? [(x * columns + y * rows) / (columns + rows), y] : [x, y];
                var go = HSVUtil.part(beats - at[0] * (now.spread === undefined ? 0 : now.spread / 100));
                var is = draw(at, beats, { go: go, size: size, light: light, lights: lights });
                if (typeof is === "number") is = [colour.h, colour.s, colour.v * (1 - size * (1 - Math.min(1, is)))];
                map.set(is, light * 3);
            }
            return map;
        };
        return algo;
    };
    /** Slow clouds, from 0 to 1. */
    HSVUtil.clouds = function (at, beats) { return 0.5 + 0.25 * (HSVUtil.wave(at[0] * 1.7 + beats) + HSVUtil.wave(at[1] * 0.8 - beats * 0.7 + at[0])); };
})();
