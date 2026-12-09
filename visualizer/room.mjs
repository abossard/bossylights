
import * as T from 'three';

function mulberry32(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(ix, iy, seed) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function tileNoise2(x, y, px, py, seed) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const ix0 = ((x0 % px) + px) % px;
  const iy0 = ((y0 % py) + py) % py;
  const ix1 = (ix0 + 1) % px;
  const iy1 = (iy0 + 1) % py;
  const a = hash2(ix0, iy0, seed);
  const b = hash2(ix1, iy0, seed);
  const c = hash2(ix0, iy1, seed);
  const d = hash2(ix1, iy1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm2(u, v, px, py, octaves, seed) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let fx = px;
  let fy = py;
  for (let o = 0; o < octaves; o++) {
    sum += amp * tileNoise2(u * fx, v * fy, fx, fy, seed + o * 97);
    norm += amp;
    amp *= 0.5;
    fx *= 2;
    fy *= 2;
  }
  return sum / norm;
}

function clampByte(v) {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

function smoothstep(e0, e1, x) {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

function configureTexture(
  tex,
  { srgb = false, repeat = [1, 1], wrapS = T.RepeatWrapping, wrapT = T.RepeatWrapping, anisotropy = 8 } = {},
) {
  tex.wrapS = wrapS;
  tex.wrapT = wrapT;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.colorSpace = srgb ? T.SRGBColorSpace : T.NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = T.LinearMipmapLinearFilter;
  tex.magFilter = T.LinearFilter;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

// Canvas Y runs top-down while OpenGL V runs bottom-up, so dH/dv = -dH/dy -> ny = +dH/dy.
function heightToNormalTexture(height, w, h, strength, opts = {}) {
  const { tileX = true, tileY = true } = opts;
  const [c, g] = makeCanvas(w, h);
  const img = g.createImageData(w, h);
  const d = img.data;
  const sx = tileX ? (x) => ((x % w) + w) % w : (x) => (x < 0 ? 0 : x >= w ? w - 1 : x);
  const sy = tileY ? (y) => ((y % h) + h) % h : (y) => (y < 0 ? 0 : y >= h ? h - 1 : y);
  for (let y = 0; y < h; y++) {
    const ym = sy(y - 1) * w;
    const yc = y * w;
    const yp = sy(y + 1) * w;
    for (let x = 0; x < w; x++) {
      const xm = sx(x - 1);
      const xp = sx(x + 1);
      const dx = (height[yc + xp] - height[yc + xm]) * 0.5 * strength;
      const dy = (height[yp + x] - height[ym + x]) * 0.5 * strength;
      let nx = -dx;
      let ny = dy;
      let nz = 1;
      const inv = 1 / Math.hypot(nx, ny, nz);
      nx *= inv;
      ny *= inv;
      nz *= inv;
      const i = (yc + x) * 4;
      d[i] = clampByte((nx * 0.5 + 0.5) * 255 + 0.5);
      d[i + 1] = clampByte((ny * 0.5 + 0.5) * 255 + 0.5);
      d[i + 2] = clampByte((nz * 0.5 + 0.5) * 255 + 0.5);
      d[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return configureTexture(new T.CanvasTexture(c), { ...opts, srgb: false });
}

function createMoltonTextures(anisotropy) {
  const w = 512;
  const h = 512;
  const [colCanvas, colCtx] = makeCanvas(w, h);
  const [rghCanvas, rghCtx] = makeCanvas(w, h);
  const colImg = colCtx.createImageData(w, h);
  const rghImg = rghCtx.createImageData(w, h);
  const height = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    const v = 1 - y / (h - 1);
    const hemBand = 1 - smoothstep(0.032, 0.044, v);
    const hemGroove = Math.exp(-Math.pow((v - 0.036) / 0.0028, 2));
    const topBand = smoothstep(0.955, 0.972, v);
    const topPinch = smoothstep(0.84, 1.0, v);
    const floorDust = (1 - smoothstep(0.0, 0.022, v)) * 0.85;

    for (let x = 0; x < w; x++) {
      const u = x / w;
      const idx = y * w + x;
      const p = idx * 4;

      const weaveA = Math.sin((x + y * 0.35) * 1.65) * 0.5 + Math.sin((y - x * 0.2) * 1.85) * 0.5;
      const nap = fbm2(u, v, 32, 8, 3, 411) - 0.5;
      const micro = hash2(x, y, 919) - 0.5;
      const crease = fbm2(u, v, 10, 3, 3, 173) - 0.5;
      const pinchWave = topPinch * Math.sin(u * Math.PI * 10 + nap * 2.2) * 0.35;
      const stitch = hemGroove * (Math.sin(x * 1.45) > 0.25 ? 1 : 0.35);

      height[idx] =
        weaveA * 0.07 +
        nap * 0.34 +
        micro * 0.09 +
        crease * 0.42 +
        pinchWave +
        hemBand * 0.26 -
        hemGroove * 0.38 -
        stitch * 0.14 +
        topBand * 0.18;

      const dustPatch = floorDust * (0.5 + 0.5 * fbm2(u, v, 14, 14, 2, 607));
      const shade =
        234 +
        nap * 18 +
        crease * 16 +
        micro * 10 -
        hemGroove * 34 -
        stitch * 14 +
        dustPatch * 22;
      const c = clampByte(shade);
      colImg.data[p] = c;
      colImg.data[p + 1] = c;
      colImg.data[p + 2] = clampByte(shade + 2);
      colImg.data[p + 3] = 255;

      const rough = 247 + nap * 7 + micro * 5 - hemBand * 7 + floorDust * 5;
      const r = clampByte(Math.max(232, Math.min(254, rough)));
      rghImg.data[p] = r;
      rghImg.data[p + 1] = r;
      rghImg.data[p + 2] = r;
      rghImg.data[p + 3] = 255;
    }
  }
  colCtx.putImageData(colImg, 0, 0);
  rghCtx.putImageData(rghImg, 0, 0);

  const opts = { wrapS: T.RepeatWrapping, wrapT: T.ClampToEdgeWrapping, anisotropy };
  return {
    map: configureTexture(new T.CanvasTexture(colCanvas), { ...opts, srgb: true }),
    roughnessMap: configureTexture(new T.CanvasTexture(rghCanvas), { ...opts, srgb: false }),
    normalMap: heightToNormalTexture(height, w, h, 3.2, { ...opts, tileX: true, tileY: false }),
  };
}

function createDrapeGeometry(span, height, seed, { topSag = true, bottomHem = true } = {}) {
  const segX = Math.max(18, Math.round(span * 22));
  const segY = 20;
  const geom = new T.PlaneGeometry(span, height, segX, segY);
  const pos = geom.attributes.position;
  const uv = geom.attributes.uv;
  const colors = new Float32Array(pos.count * 3);

  const hookCount = Math.max(2, Math.round(span / 0.27));
  const hookStep = span / hookCount;
  const hookJitter = new Float32Array(hookCount + 1);
  const rand = mulberry32(seed);
  for (let i = 0; i <= hookCount; i++) hookJitter[i] = rand();

  const phaseA = rand() * Math.PI * 2;
  const phaseB = rand() * Math.PI * 2;
  const phaseC = rand() * Math.PI * 2;

  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i);
    const ly = pos.getY(i);
    const px = lx + span * 0.5;
    // Clamped: float rounding at the bottom edge would give Math.pow(v, 3.2) a negative base (NaN).
    const v = Math.min(1, Math.max(0, (ly + height * 0.5) / height));

    const hookPos = px / hookStep;
    const hookIdx = Math.min(hookCount - 1, Math.max(0, Math.floor(hookPos)));
    const frac = hookPos - hookIdx;

    // Deep vertical folds gather at hooks and soften slightly toward the weighted bottom hem.
    const drift =
      Math.sin(px * 0.85 + phaseA) * 0.24 +
      Math.sin(px * 1.9 + phaseB) * 0.14;
    const primary = Math.cos(hookPos * Math.PI * 2 + drift);
    const secondary = Math.sin(px * 11.4 + phaseC) * 0.26 + Math.sin(px * 5.2 + phaseA) * 0.22;
    const ampMod = 0.84 + 0.16 * Math.sin(px * 1.35 + phaseB);
    const hemSoften = bottomHem ? 0.78 + 0.22 * smoothstep(0, 0.055, v) : 1;
    const topPinch = 1 - 0.18 * Math.pow(v, 5);
    const rawFold = (primary * 0.72 + secondary * 0.28) * ampMod * hemSoften * topPinch;

    const hemFlare = bottomHem ? (1 - smoothstep(0, 0.045, v)) * 0.0045 : 0;
    const zDisp = 0.021 + rawFold * 0.0185 + hemFlare;

    let yDisp = ly;
    if (topSag) {
      const sagDepth = 0.015 + hookJitter[hookIdx] * 0.007;
      const catenary = 4 * frac * (1 - frac);
      yDisp -= sagDepth * catenary * Math.pow(v, 3.2);
    }

    pos.setXYZ(i, lx, yDisp, zDisp);
    uv.setX(i, px / 1.45);

    const depthNorm = Math.max(0, Math.min(1, (zDisp - 0.003) / 0.039));
    const cavity = (0.5 + 0.5 * depthNorm) * (0.9 + 0.1 * (1 - Math.pow(v, 4)));
    const floorShadow = bottomHem ? 0.84 + 0.16 * smoothstep(0, 0.06, v) : 1;
    const shade = cavity * floorShadow;
    colors[i * 3] = shade;
    colors[i * 3 + 1] = shade;
    colors[i * 3 + 2] = shade;
  }

  geom.setAttribute('color', new T.BufferAttribute(colors, 3));
  pos.needsUpdate = true;
  uv.needsUpdate = true;
  geom.computeVertexNormals();
  return { geom, hookCount, hookStep };
}

function drawBootPrint(ctx, x, y, angle, lenPx, widPx, alpha, isRight) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  if (isRight) ctx.scale(-1, 1);

  const grad = ctx.createRadialGradient(0, -lenPx * 0.14, widPx * 0.1, 0, -lenPx * 0.14, lenPx * 0.42);
  grad.addColorStop(0, `rgba(236,233,225,${alpha})`);
  grad.addColorStop(0.75, `rgba(228,225,218,${alpha * 0.55})`);
  grad.addColorStop(1, 'rgba(228,225,218,0)');
  ctx.fillStyle = grad;

  ctx.beginPath();
  ctx.ellipse(-widPx * 0.04, -lenPx * 0.22, widPx * 0.48, lenPx * 0.31, -0.06, 0, Math.PI * 2);
  ctx.fill();

  ctx.beginPath();
  ctx.ellipse(widPx * 0.04, lenPx * 0.29, widPx * 0.38, lenPx * 0.2, 0.04, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = `rgba(242,239,232,${alpha * 0.55})`;
  for (let t = -3; t <= 2; t++) {
    ctx.fillRect(-widPx * 0.36, -lenPx * 0.22 + t * lenPx * 0.07, widPx * 0.68, lenPx * 0.025);
  }
  ctx.restore();
}

function createFloorTextures(roomW, roomL, anisotropy) {
  const W = 1024;
  const H = 2048;
  const [colCanvas, colCtx] = makeCanvas(W, H);
  const colImg = colCtx.createImageData(W, H);
  const rand = mulberry32(42071);

  const seamUs = [1 / 3, 2 / 3];
  const runTints = [-5, 3, -2];

  // Neutral base is sRGB 188 so material.color = floorColor * 2 reproduces floorColor accurately
  // while leaving headroom above the base tone for pale dust footprints and scuffs.
  for (let y = 0; y < H; y++) {
    const v = y / H;
    const rowNoise = (hash2(0, y >> 2, 701) - 0.5) * 4;
    for (let x = 0; x < W; x++) {
      const u = x / W;
      const run = u < seamUs[0] ? 0 : u < seamUs[1] ? 1 : 2;
      const pileStreak = (hash2(x >> 1, y >> 4, 313 + run * 19) - 0.5) * 14;
      const fibre = (hash2(x, y, 509) - 0.5) * 20;
      const val = 188 + runTints[run] + pileStreak + fibre + rowNoise;
      const i = (y * W + x) * 4;
      colImg.data[i] = clampByte(val);
      colImg.data[i + 1] = clampByte(val);
      colImg.data[i + 2] = clampByte(val + 1);
      colImg.data[i + 3] = 255;
    }
  }
  colCtx.putImageData(colImg, 0, 0);

  // Broad pile-direction brushing patches from traffic.
  for (let i = 0; i < 65; i++) {
    const x = rand() * W;
    const y = rand() * H;
    const rx = 45 + rand() * 140;
    const ry = 80 + rand() * 240;
    const ang = (rand() - 0.5) * 0.9;
    const bright = rand() > 0.45;
    colCtx.save();
    colCtx.translate(x, y);
    colCtx.rotate(ang);
    const g = colCtx.createRadialGradient(0, 0, 0, 0, 0, ry);
    g.addColorStop(0, bright ? 'rgba(218,216,212,0.065)' : 'rgba(138,140,145,0.075)');
    g.addColorStop(1, 'rgba(188,188,190,0)');
    colCtx.scale(rx / ry, 1);
    colCtx.fillStyle = g;
    colCtx.beginPath();
    colCtx.arc(0, 0, ry, 0, Math.PI * 2);
    colCtx.fill();
    colCtx.restore();
  }

  // Longitudinal seams of the fabric runs and one transverse butt joint.
  for (const su of seamUs) {
    const sx = Math.round(su * W);
    colCtx.fillStyle = 'rgba(132,134,138,0.52)';
    colCtx.fillRect(sx - 1, 0, 2, H);
    colCtx.fillStyle = 'rgba(208,208,210,0.16)';
    colCtx.fillRect(sx + 1, 0, 3, H);
    colCtx.fillStyle = 'rgba(154,156,160,0.22)';
    colCtx.fillRect(sx - 4, 0, 3, H);
  }
  const crossY = Math.round(H * 0.62);
  colCtx.fillStyle = 'rgba(136,138,142,0.44)';
  colCtx.fillRect(Math.round(seamUs[1] * W), crossY, W, 2);

  // Faint drag scuffs from flight cases, stands and cables.
  for (let i = 0; i < 58; i++) {
    const x0 = (0.08 + rand() * 0.84) * W;
    const y0 = (0.05 + rand() * 0.9) * H;
    const len = 35 + rand() * 145;
    const ang = rand() * Math.PI * 2;
    const cx = x0 + Math.cos(ang + 0.35) * len * 0.5;
    const cy = y0 + Math.sin(ang + 0.35) * len * 0.5;
    const x1 = x0 + Math.cos(ang) * len;
    const y1 = y0 + Math.sin(ang) * len;
    colCtx.strokeStyle = `rgba(224,220,214,${0.04 + rand() * 0.08})`;
    colCtx.lineWidth = 2 + rand() * 8;
    colCtx.lineCap = 'round';
    colCtx.beginPath();
    colCtx.moveTo(x0, y0);
    colCtx.quadraticCurveTo(cx, cy, x1, y1);
    colCtx.stroke();
  }

  // Dusty footprints walking from the service door, garage door and around the rig.
  const toCanvas = (wx, wz) => [((wx + roomW * 0.5) / roomW) * W, ((wz + roomL * 0.5) / roomL) * H];
  const bootLen = (0.29 / roomL) * H;
  const bootWid = (0.11 / roomW) * W;
  const trails = [
    { start: [-2.25, roomL * 0.13], end: [-0.25, -2.4], steps: 11, strength: 0.18 },
    { start: [-2.2, roomL * 0.13 - 0.12], end: [0.9, 2.3], steps: 9, strength: 0.15 },
    { start: [-0.35, -roomL * 0.5 + 0.45], end: [0.55, -1.6], steps: 8, strength: 0.17 },
    { start: [0.1, -roomL * 0.5 + 0.5], end: [-1.4, -2.8], steps: 6, strength: 0.14 },
    { start: [-1.55, 4.35], end: [-0.4, 1.4], steps: 7, strength: 0.12 },
  ];
  for (const trail of trails) {
    const dx = trail.end[0] - trail.start[0];
    const dz = trail.end[1] - trail.start[1];
    const heading = Math.atan2(dx, -dz);
    const nx = -dz / Math.hypot(dx, dz);
    const nz = dx / Math.hypot(dx, dz);
    for (let s = 0; s < trail.steps; s++) {
      const t = s / Math.max(1, trail.steps - 1);
      const isRight = s % 2 === 1;
      const side = (isRight ? 1 : -1) * 0.11;
      const wx = trail.start[0] + dx * t + nx * side + (rand() - 0.5) * 0.06;
      const wz = trail.start[1] + dz * t + nz * side + (rand() - 0.5) * 0.06;
      const [px, py] = toCanvas(wx, wz);
      const fade = (1 - t * 0.72) * trail.strength * (0.75 + rand() * 0.5);
      drawBootPrint(colCtx, px, py, heading + (rand() - 0.5) * 0.18, bootLen, bootWid, fade, isRight);
    }
  }

  // Subtle perimeter darkening along the wall edges.
  const edge = Math.round(W * 0.045);
  const leftG = colCtx.createLinearGradient(0, 0, edge, 0);
  leftG.addColorStop(0, 'rgba(115,116,120,0.28)');
  leftG.addColorStop(1, 'rgba(115,116,120,0)');
  colCtx.fillStyle = leftG;
  colCtx.fillRect(0, 0, edge, H);
  const rightG = colCtx.createLinearGradient(W, 0, W - edge, 0);
  rightG.addColorStop(0, 'rgba(115,116,120,0.28)');
  rightG.addColorStop(1, 'rgba(115,116,120,0)');
  colCtx.fillStyle = rightG;
  colCtx.fillRect(W - edge, 0, edge, H);

  // Macro roughness map (strictly matte, 0.93..0.995).
  const rW = 512;
  const rH = 1024;
  const [rghCanvas, rghCtx] = makeCanvas(rW, rH);
  const rghImg = rghCtx.createImageData(rW, rH);
  for (let y = 0; y < rH; y++) {
    const v = y / rH;
    for (let x = 0; x < rW; x++) {
      const u = x / rW;
      const patch = fbm2(u, v, 6, 14, 3, 881);
      const grain = (hash2(x, y, 223) - 0.5) * 6;
      const nearSeam = Math.min(Math.abs(u - seamUs[0]), Math.abs(u - seamUs[1])) < 0.005 ? -8 : 0;
      const r = clampByte(241 + patch * 12 + grain + nearSeam);
      const i = (y * rW + x) * 4;
      rghImg.data[i] = r;
      rghImg.data[i + 1] = r;
      rghImg.data[i + 2] = r;
      rghImg.data[i + 3] = 255;
    }
  }
  rghCtx.putImageData(rghImg, 0, 0);

  // Tileable micro-fibre felt normal map with subtle directional pile.
  const nS = 512;
  const nHeight = new Float32Array(nS * nS);
  for (let y = 0; y < nS; y++) {
    const v = y / nS;
    for (let x = 0; x < nS; x++) {
      const u = x / nS;
      const pile = fbm2(u, v, 28, 10, 3, 1301) - 0.5;
      const tuft = fbm2(u, v, 64, 64, 2, 1409) - 0.5;
      const micro = hash2(x, y, 1511) - 0.5;
      nHeight[y * nS + x] = pile * 0.55 + tuft * 0.35 + micro * 0.28;
    }
  }

  return {
    map: configureTexture(new T.CanvasTexture(colCanvas), {
      srgb: true,
      wrapS: T.ClampToEdgeWrapping,
      wrapT: T.ClampToEdgeWrapping,
      anisotropy,
    }),
    roughnessMap: configureTexture(new T.CanvasTexture(rghCanvas), {
      srgb: false,
      wrapS: T.ClampToEdgeWrapping,
      wrapT: T.ClampToEdgeWrapping,
      anisotropy,
    }),
    normalMap: heightToNormalTexture(nHeight, nS, nS, 3.4, {
      repeat: [roomW / 0.55, roomL / 0.55],
      wrapS: T.RepeatWrapping,
      wrapT: T.RepeatWrapping,
      anisotropy,
      tileX: true,
      tileY: true,
    }),
  };
}

function createStyrofoamTextures(anisotropy) {
  const S = 512;
  const G = 72;
  const ptsX = new Float32Array(G * G);
  const ptsY = new Float32Array(G * G);
  const cellTint = new Float32Array(G * G);
  const rand = mulberry32(99371);
  for (let i = 0; i < G * G; i++) {
    ptsX[i] = 0.16 + rand() * 0.68;
    ptsY[i] = 0.16 + rand() * 0.68;
    cellTint[i] = rand() - 0.5;
  }

  const [colCanvas, colCtx] = makeCanvas(S, S);
  const [rghCanvas, rghCtx] = makeCanvas(S, S);
  const colImg = colCtx.createImageData(S, S);
  const rghImg = rghCtx.createImageData(S, S);
  const height = new Float32Array(S * S);

  for (let y = 0; y < S; y++) {
    const fy = (y / S) * G;
    const cy = Math.floor(fy);
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const fx = (x / S) * G;
      const cx = Math.floor(fx);
      const u = x / S;

      let d1 = 99;
      let d2 = 99;
      let bestIdx = 0;
      for (let oy = -1; oy <= 1; oy++) {
        const gy = (cy + oy + G) % G;
        for (let ox = -1; ox <= 1; ox++) {
          const gx = (cx + ox + G) % G;
          const idx = gy * G + gx;
          const dx = cx + ox + ptsX[idx] - fx;
          const dy = cy + oy + ptsY[idx] - fy;
          const dist = dx * dx + dy * dy;
          if (dist < d1) {
            d2 = d1;
            d1 = dist;
            bestIdx = idx;
          } else if (dist < d2) {
            d2 = dist;
          }
        }
      }
      const r1 = Math.sqrt(d1);
      const r2 = Math.sqrt(d2);
      const edge = r2 - r1;

      const beadDome = smoothstep(0.0, 0.24, edge);
      const pore = edge < 0.045 && r1 > 0.42 ? 1 - smoothstep(0.0, 0.045, edge) : 0;
      const grain = (hash2(x, y, 3313) - 0.5) * 0.09;
      const macro = fbm2(u, v, 6, 6, 3, 2111) - 0.5;
      const tint = cellTint[bestIdx];

      const hIdx = y * S + x;
      height[hIdx] = beadDome * 0.65 - pore * 0.55 + tint * 0.14 + grain + macro * 0.18;

      const cVal = 247 + beadDome * 6 - (1 - beadDome) * 24 - pore * 38 + tint * 7 + macro * 8 + grain * 18;
      const c = clampByte(cVal);
      const p = hIdx * 4;
      colImg.data[p] = c;
      colImg.data[p + 1] = c;
      colImg.data[p + 2] = clampByte(cVal - 2);
      colImg.data[p + 3] = 255;

      const r = clampByte(242 + (1 - beadDome) * 11 + pore * 12 + tint * 5 + grain * 12);
      rghImg.data[p] = r;
      rghImg.data[p + 1] = r;
      rghImg.data[p + 2] = r;
      rghImg.data[p + 3] = 255;
    }
  }
  colCtx.putImageData(colImg, 0, 0);
  rghCtx.putImageData(rghImg, 0, 0);

  // Each 0.5 x 1.0 m panel gets 1 x 2 repeats of this 0.5 x 0.5 m EPS bead tile.
  const opts = { repeat: [1, 2], wrapS: T.RepeatWrapping, wrapT: T.RepeatWrapping, anisotropy };
  return {
    map: configureTexture(new T.CanvasTexture(colCanvas), { ...opts, srgb: true }),
    roughnessMap: configureTexture(new T.CanvasTexture(rghCanvas), { ...opts, srgb: false }),
    normalMap: heightToNormalTexture(height, S, S, 2.8, { ...opts, tileX: true, tileY: true }),
  };
}

function createGarageDoorTextures(anisotropy) {
  const W = 1024;
  const H = 512;
  const [colCanvas, colCtx] = makeCanvas(W, H);
  const [rghCanvas, rghCtx] = makeCanvas(W, H);
  const colImg = colCtx.createImageData(W, H);
  const rghImg = rghCtx.createImageData(W, H);
  const height = new Float32Array(W * H);

  const rand = mulberry32(60413);
  const dents = [];
  for (let i = 0; i < 11; i++) {
    dents.push({
      u: 0.08 + rand() * 0.84,
      v: 0.05 + rand() * 0.62,
      ru: 0.011 + rand() * 0.024,
      rv: 0.018 + rand() * 0.036,
      depth: 0.35 + rand() * 0.55,
      scuff: rand() > 0.35 ? 0.5 + rand() * 0.5 : 0,
    });
  }

  const baseR = 0x51;
  const baseG = 0x5b;
  const baseB = 0x61;

  for (let y = 0; y < H; y++) {
    const v = 1 - y / (H - 1);
    const secF = v * 6;
    const secIdx = Math.min(5, Math.floor(secF));
    const sv = secF - secIdx;

    // Pressed horizontal ribs plus beveled top/bottom section lips.
    const lip = smoothstep(0.0, 0.055, sv) * smoothstep(0.0, 0.055, 1 - sv);
    const ribCenters = [0.22, 0.41, 0.59, 0.78];
    let ribH = 0;
    let ribShadow = 0;
    for (const rc of ribCenters) {
      const dist = (sv - rc) / 0.026;
      const bump = Math.exp(-dist * dist);
      const groove = Math.exp(-Math.pow((sv - (rc - 0.024)) / 0.014, 2));
      ribH += bump * 0.32 - groove * 0.16;
      ribShadow += groove * 8;
    }

    const bottomGrime = (1 - smoothstep(0.0, 0.14, v)) * 0.8;
    const jointShade = (1 - lip) * 14;
    const panelTone = (hash2(secIdx, 17, 515) - 0.5) * 6;

    for (let x = 0; x < W; x++) {
      const u = x / W;
      const idx = y * W + x;

      const orangePeel = (fbm2(u, v, 96, 48, 2, 733) - 0.5) * 0.08;
      const oilCan = (fbm2(u, v, 5, 6, 2, 829) - 0.5) * 0.22;
      const sprayMottle = (fbm2(u, v, 14, 8, 3, 941) - 0.5) * 7;

      let dentH = 0;
      let dentScuff = 0;
      for (const d of dents) {
        const du = (u - d.u) / d.ru;
        const dv = (v - d.v) / d.rv;
        const r2 = du * du + dv * dv;
        if (r2 < 5.5) {
          const core = Math.exp(-r2);
          const rim = Math.exp(-Math.pow(Math.sqrt(r2) - 1.35, 2) * 3.5) * 0.14;
          dentH += (-core + rim) * d.depth;
          dentScuff += core * d.scuff;
        }
      }

      // Subtle vertical drip streaks below the 4 upper windows.
      let drip = 0;
      if (v < 0.74 && v > 0.22) {
        for (let wi = 0; wi < 4; wi++) {
          const wu = 0.5 + (wi - 1.5) * 0.224;
          const dw = Math.abs(Math.abs(u - wu) - 0.088);
          if (dw < 0.012) drip += (1 - dw / 0.012) * smoothstep(0.22, 0.74, v) * 0.45;
        }
      }

      const handleDist = Math.hypot((u - 0.5) * 2.2, (v - 0.32) * 2.8);
      const handleSmudge = Math.exp(-handleDist * handleDist * 22);

      height[idx] = lip * 0.35 + ribH + oilCan + orangePeel + dentH;

      const grime = bottomGrime * (0.55 + 0.45 * fbm2(u, v, 18, 12, 2, 1021));
      const p = idx * 4;
      const delta = panelTone + sprayMottle - jointShade - ribShadow - grime * 16 - drip * 11 + dentScuff * 16;
      colImg.data[p] = clampByte(baseR + delta + grime * 4);
      colImg.data[p + 1] = clampByte(baseG + delta + grime * 2);
      colImg.data[p + 2] = clampByte(baseB + delta - grime * 3);
      colImg.data[p + 3] = 255;

      const rough =
        90 +
        sprayMottle * 2.2 +
        grime * 62 +
        drip * 32 +
        handleSmudge * 34 +
        dentScuff * 48 +
        (1 - lip) * 40;
      const r = clampByte(Math.max(72, Math.min(188, rough)));
      rghImg.data[p] = r;
      rghImg.data[p + 1] = r;
      rghImg.data[p + 2] = r;
      rghImg.data[p + 3] = 255;
    }
  }
  colCtx.putImageData(colImg, 0, 0);
  rghCtx.putImageData(rghImg, 0, 0);

  const opts = { wrapS: T.ClampToEdgeWrapping, wrapT: T.ClampToEdgeWrapping, anisotropy };
  return {
    map: configureTexture(new T.CanvasTexture(colCanvas), { ...opts, srgb: true }),
    roughnessMap: configureTexture(new T.CanvasTexture(rghCanvas), { ...opts, srgb: false }),
    normalMap: heightToNormalTexture(height, W, H, 3.0, { ...opts, tileX: false, tileY: false }),
  };
}

function createSteelTextures(anisotropy) {
  const S = 256;
  const [rghCanvas, rghCtx] = makeCanvas(S, S);
  const rghImg = rghCtx.createImageData(S, S);
  const height = new Float32Array(S * S);

  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const brush = fbm2(u, v, 8, 48, 3, 4409) - 0.5;
      const spangle = fbm2(u, v, 18, 18, 2, 4517) - 0.5;
      const idx = y * S + x;
      height[idx] = brush * 0.45 + spangle * 0.35;
      const r = clampByte(104 + spangle * 34 + brush * 22);
      const p = idx * 4;
      rghImg.data[p] = r;
      rghImg.data[p + 1] = r;
      rghImg.data[p + 2] = r;
      rghImg.data[p + 3] = 255;
    }
  }
  rghCtx.putImageData(rghImg, 0, 0);

  const opts = { repeat: [2, 2], wrapS: T.RepeatWrapping, wrapT: T.RepeatWrapping, anisotropy };
  return {
    roughnessMap: configureTexture(new T.CanvasTexture(rghCanvas), { ...opts, srgb: false }),
    normalMap: heightToNormalTexture(height, S, S, 1.4, { ...opts, tileX: true, tileY: true }),
  };
}

export function createRoom(scene, room, renderer) {
  const { width: w, height: h, length: l } = room;
  const x = w / 2;
  const z = l / 2;
  const work = room.workLight;
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  scene.background = new T.Color(0x15191c);

  const moltonTex = createMoltonTextures(aniso);
  const floorTex = createFloorTextures(w, l, aniso);
  const styroTex = createStyrofoamTextures(aniso);
  const doorTex = createGarageDoorTextures(aniso);
  const steelTex = createSteelTextures(aniso);

  const wallBase = new T.Color(room.wallColor);
  const molton = new T.MeshPhysicalMaterial({
    color: wallBase,
    vertexColors: true,
    map: moltonTex.map,
    normalMap: moltonTex.normalMap,
    normalScale: new T.Vector2(0.75, 0.75),
    roughnessMap: moltonTex.roughnessMap,
    roughness: 1,
    metalness: 0,
    specularIntensity: 0.06,
    sheen: 0.52,
    sheenRoughness: 0.74,
    sheenColor: wallBase.clone().multiplyScalar(2.6).addScalar(0.032),
  });

  const backing = new T.MeshStandardMaterial({
    color: wallBase.clone().multiplyScalar(0.65),
    roughness: 0.96,
    metalness: 0,
  });

  const floorMat = new T.MeshPhysicalMaterial({
    color: new T.Color(room.floorColor).multiplyScalar(2.0),
    map: floorTex.map,
    normalMap: floorTex.normalMap,
    normalScale: new T.Vector2(0.75, 0.75),
    roughnessMap: floorTex.roughnessMap,
    roughness: 1,
    metalness: 0,
    specularIntensity: 0,
    sheen: 0.14,
    sheenRoughness: 0.9,
    sheenColor: new T.Color(0.04, 0.04, 0.045),
  });

  const ceilingMat = new T.MeshPhysicalMaterial({
    color: new T.Color(room.ceilingColor),
    map: styroTex.map,
    normalMap: styroTex.normalMap,
    normalScale: new T.Vector2(0.85, 0.85),
    roughnessMap: styroTex.roughnessMap,
    roughness: 1,
    metalness: 0,
    specularIntensity: 0.06,
  });

  const doorEnamel = new T.MeshPhysicalMaterial({
    color: 0xffffff,
    map: doorTex.map,
    normalMap: doorTex.normalMap,
    normalScale: new T.Vector2(1.1, 1.1),
    roughnessMap: doorTex.roughnessMap,
    roughness: 1,
    metalness: 0.3,
    clearcoat: 0.78,
    clearcoatRoughness: 0.14,
    clearcoatNormalMap: doorTex.normalMap,
    clearcoatNormalScale: new T.Vector2(0.85, 0.85),
  });

  const enamel = new T.MeshPhysicalMaterial({
    color: 0x515b61,
    metalness: 0.32,
    roughness: 0.42,
    clearcoat: 0.45,
    clearcoatRoughness: 0.22,
  });

  const steel = new T.MeshStandardMaterial({
    color: 0x8a9193,
    metalness: 0.78,
    roughness: 1,
    roughnessMap: steelTex.roughnessMap,
    normalMap: steelTex.normalMap,
    normalScale: new T.Vector2(0.35, 0.35),
  });

  const dark = new T.MeshStandardMaterial({ color: 0x222628, roughness: 0.78, metalness: 0.08 });
  const trackMat = new T.MeshStandardMaterial({ color: 0x2c3033, roughness: 0.48, metalness: 0.65 });
  const windowMat = new T.MeshStandardMaterial({
    color: 0xaebec2,
    emissive: 0xc4d6da,
    emissiveIntensity: 3 * work,
    roughness: 0.22,
  });
  const lampMat = new T.MeshBasicMaterial({ color: new T.Color(4.5, 3.55, 2.65).multiplyScalar(work) });

  const groups = Object.fromEntries(
    ['base', 'left', 'right', 'front', 'rear', 'roof'].map((key) => {
      const group = new T.Group();
      scene.add(group);
      return [key, group];
    }),
  );

  const boxes = new Map();
  const matrix = new T.Matrix4();
  const stamp = new T.Object3D();
  function box(side, mat, sx, sy, sz, px, py, pz) {
    if (!boxes.has(side)) boxes.set(side, new Map());
    const part = boxes.get(side);
    if (!part.has(mat)) part.set(mat, []);
    stamp.position.set(px, py, pz);
    stamp.rotation.set(0, 0, 0);
    stamp.scale.set(sx, sy, sz);
    stamp.updateMatrix();
    part.get(mat).push(stamp.matrix.clone());
  }

  // Floor: thick dark stage felt plane over a solid backing slab.
  const floorPlane = new T.Mesh(new T.PlaneGeometry(w, l), floorMat);
  floorPlane.rotation.x = -Math.PI / 2;
  floorPlane.receiveShadow = true;
  groups.base.add(floorPlane);
  box('base', backing, w, 0.1, l, 0, -0.052, 0);

  // Light-tight outer shell walls behind the hanging drapes.
  box('left', backing, 0.09, h, l, -x - 0.045, h / 2, 0);
  box('right', backing, 0.09, h, l, x + 0.045, h / 2, 0);
  box('front', backing, w, h, 0.09, 0, h / 2, -z - 0.045);
  box('rear', backing, w, h, 0.09, 0, h / 2, z + 0.045);

  // Molton drape helper: places a 3D pleated curtain with track and hooks inside a wall group.
  const drapeTopY = h - 0.048;
  const trackY = h - 0.024;
  function addDrapePanel(side, span, bottomY, topY, seed, place) {
    const height = topY - bottomY;
    const { geom, hookCount, hookStep } = createDrapeGeometry(span, height, seed, {
      topSag: topY > h - 0.1,
      bottomHem: bottomY < 0.08,
    });
    const mesh = new T.Mesh(geom, molton);
    mesh.receiveShadow = true;
    const cy = bottomY + height * 0.5;
    place(mesh, cy);
    groups[side].add(mesh);

    const track = new T.Mesh(new T.BoxGeometry(span, 0.022, 0.024), trackMat);
    track.receiveShadow = true;
    place(track, trackY, 0.018);
    groups[side].add(track);

    const hookGeo = new T.BoxGeometry(0.008, 0.028, 0.012);
    const hooks = new T.InstancedMesh(hookGeo, steel, hookCount + 1);
    for (let i = 0; i <= hookCount; i++) {
      stamp.position.set(-span * 0.5 + i * hookStep, 0, 0);
      stamp.rotation.set(0, 0, 0);
      stamp.scale.set(1, 1, 1);
      stamp.updateMatrix();
      hooks.setMatrixAt(i, stamp.matrix);
    }
    hooks.instanceMatrix.needsUpdate = true;
    place(hooks, trackY - 0.018, 0.02);
    groups[side].add(hooks);
  }

  // Garage door bounds at z = -z and service door bounds on the left wall.
  const dw = w * 0.76;
  const dh = h * 0.82;
  const dx = -w * 0.035;
  const doorZ = l * 0.13;

  // Left wall drapes split around the service door, with a valance above it.
  const svcMin = doorZ - 0.5;
  const svcMax = doorZ + 0.5;
  addDrapePanel('left', svcMin + z, 0.004, drapeTopY, 101, (obj, py, inset = 0.003) => {
    obj.position.set(-x + inset, py, (-z + svcMin) * 0.5);
    obj.rotation.y = Math.PI / 2;
  });
  addDrapePanel('left', z - svcMax, 0.004, drapeTopY, 102, (obj, py, inset = 0.003) => {
    obj.position.set(-x + inset, py, (svcMax + z) * 0.5);
    obj.rotation.y = Math.PI / 2;
  });
  addDrapePanel('left', svcMax - svcMin, 2.09, drapeTopY, 103, (obj, py, inset = 0.003) => {
    obj.position.set(-x + inset, py, doorZ);
    obj.rotation.y = Math.PI / 2;
  });

  // Right wall continuous drape.
  addDrapePanel('right', l, 0.004, drapeTopY, 201, (obj, py, inset = 0.003) => {
    obj.position.set(x - inset, py, 0);
    obj.rotation.y = -Math.PI / 2;
  });

  // Rear wall continuous drape.
  addDrapePanel('rear', w, 0.004, drapeTopY, 301, (obj, py, inset = 0.003) => {
    obj.position.set(0, py, z - inset);
    obj.rotation.y = Math.PI;
  });

  // Front wall drapes framing both sides of the sectional garage door.
  const frontLeftEnd = dx - dw * 0.5 - 0.08;
  const frontRightStart = dx + dw * 0.5 + 0.08;
  if (frontLeftEnd > -x + 0.1) {
    addDrapePanel('front', frontLeftEnd + x, 0.004, drapeTopY, 401, (obj, py, inset = 0.003) => {
      obj.position.set((-x + frontLeftEnd) * 0.5, py, -z + inset);
    });
  }
  if (x - frontRightStart > 0.1) {
    addDrapePanel('front', x - frontRightStart, 0.004, drapeTopY, 402, (obj, py, inset = 0.003) => {
      obj.position.set((frontRightStart + x) * 0.5, py, -z + inset);
    });
  }

  // Ceiling: dark backing slab plus instanced 0.5 x 1.0 m styrofoam panels with uneven edges and hairline gaps.
  box('roof', backing, w, 0.06, l, 0, h + 0.055, 0);
  const cols = Math.max(1, Math.round(w / 0.5));
  const rows = Math.max(1, Math.round(l / 1.0));
  const panelW = w / cols;
  const panelL = l / rows;
  const panelCount = cols * rows;
  const panels = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), ceilingMat, panelCount);
  panels.receiveShadow = true;
  const ceilRand = mulberry32(77123);
  const tintColor = new T.Color();
  let pIdx = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const hasGap = ceilRand() < 0.18;
      const gapW = hasGap ? 0.0055 + ceilRand() * 0.004 : 0.0022;
      const gapL = hasGap ? 0.005 + ceilRand() * 0.004 : 0.0022;
      const ox = (ceilRand() - 0.5) * (hasGap ? 0.003 : 0.0012);
      const oz = (ceilRand() - 0.5) * (hasGap ? 0.003 : 0.0012);
      const oy = (ceilRand() - 0.5) * 0.007;

      stamp.position.set(-x + (c + 0.5) * panelW + ox, h + 0.016 + oy, -z + (r + 0.5) * panelL + oz);
      stamp.rotation.set(
        (ceilRand() - 0.5) * 0.008,
        ceilRand() > 0.5 ? Math.PI : 0,
        (ceilRand() - 0.5) * 0.008,
      );
      stamp.scale.set(panelW - gapW, 0.032, panelL - gapL);
      stamp.updateMatrix();
      panels.setMatrixAt(pIdx, stamp.matrix);

      const tone = 0.958 + ceilRand() * 0.042;
      const warm = (ceilRand() - 0.5) * 0.012;
      tintColor.setRGB(tone + warm, tone, tone - warm);
      panels.setColorAt(pIdx, tintColor);
      pIdx++;
    }
  }
  panels.instanceMatrix.needsUpdate = true;
  if (panels.instanceColor) panels.instanceColor.needsUpdate = true;
  groups.roof.add(panels);

  // Sectional garage door at z = -z: frame, 6 UV-mapped enamel panels, ribs, glazed windows, handle, hinges and tracks.
  box('front', dark, dw + 0.14, dh + 0.08, 0.075, dx, dh / 2, -z + 0.038);
  box('front', dark, dw + 0.02, 0.028, 0.068, dx, 0.014, -z + 0.092);

  for (let j = 0; j < 6; j++) {
    const secH = dh / 6;
    const cy = (j + 0.5) * secH;
    const panelGeo = new T.BoxGeometry(dw, secH - 0.012, 0.055);
    const uvAttr = panelGeo.attributes.uv;
    const v0 = j / 6;
    const v1 = (j + 1) / 6;
    for (let k = 0; k < uvAttr.count; k++) {
      uvAttr.setY(k, v0 + uvAttr.getY(k) * (v1 - v0));
    }
    uvAttr.needsUpdate = true;
    const panelMesh = new T.Mesh(panelGeo, doorEnamel);
    panelMesh.position.set(dx, cy, -z + 0.091);
    panelMesh.receiveShadow = true;
    groups.front.add(panelMesh);

    for (const f of [0.22, 0.78]) {
      box('front', enamel, dw - 0.03, 0.008, 0.003, dx, cy + (f - 0.5) * secH, -z + 0.12);
    }

    if (j > 0) {
      const hingeY = j * secH;
      for (const hx of [-dw * 0.47, -dw * 0.16, dw * 0.16, dw * 0.47]) {
        box('front', steel, 0.048, 0.085, 0.016, dx + hx, hingeY, -z + 0.124);
      }
    }
  }

  for (let i = 0; i < 4; i++) {
    const cx = dx + (i - 1.5) * dw * 0.224;
    box('front', dark, dw * 0.195, 0.175, 0.028, cx, dh * 0.76, -z + 0.132);
    box('front', windowMat, dw * 0.175, 0.132, 0.024, cx, dh * 0.76, -z + 0.136);
  }

  // Door rails, mounting brackets, overhead ceiling tracks and torsion spring assembly.
  const trackLength = Math.min(dh + 0.22, l * 0.4);
  for (const sign of [-1, 1]) {
    const rx = dx + sign * (dw / 2 + 0.045);
    box('front', steel, 0.046, dh + 0.16, 0.086, rx, (dh + 0.16) / 2, -z + 0.11);
    box('front', dark, 0.022, dh + 0.12, 0.056, rx - sign * 0.008, (dh + 0.12) / 2, -z + 0.118);
    for (let by = 0.28; by < dh; by += 0.48) {
      box('front', steel, 0.075, 0.045, 0.024, rx + sign * 0.028, by, -z + 0.068);
    }
    box('roof', steel, 0.036, 0.068, trackLength, rx, h - 0.17, -z + trackLength / 2);
    for (const tz of [-z + trackLength * 0.48, -z + trackLength - 0.12]) {
      box('roof', steel, 0.024, 0.17, 0.024, rx, h - 0.085, tz);
    }
  }
  const torsionShaft = new T.Mesh(new T.CylinderGeometry(0.015, 0.015, dw + 0.16, 12), steel);
  torsionShaft.rotation.z = Math.PI / 2;
  torsionShaft.position.set(dx, dh + 0.095, -z + 0.095);
  torsionShaft.receiveShadow = true;
  groups.front.add(torsionShaft);
  for (const sign of [-1, 1]) {
    const spring = new T.Mesh(new T.CylinderGeometry(0.028, 0.028, 0.42, 12), dark);
    spring.rotation.z = Math.PI / 2;
    spring.position.set(dx + sign * 0.36, dh + 0.095, -z + 0.095);
    spring.receiveShadow = true;
    groups.front.add(spring);
  }
  box('front', steel, 0.055, 0.11, 0.08, dx, dh + 0.095, -z + 0.075);

  // Door handle escutcheon, T-bar grip, lock cylinder and lower lift handle.
  box('front', dark, 0.155, 0.078, 0.014, dx, dh * 0.32, -z + 0.125);
  box('front', steel, 0.024, 0.024, 0.038, dx, dh * 0.32, -z + 0.144);
  box('front', dark, 0.14, 0.022, 0.022, dx, dh * 0.32, -z + 0.164);
  const lockCyl = new T.Mesh(new T.CylinderGeometry(0.011, 0.011, 0.018, 12), steel);
  lockCyl.rotation.x = Math.PI / 2;
  lockCyl.position.set(dx + 0.048, dh * 0.32, -z + 0.132);
  groups.front.add(lockCyl);
  box('front', dark, 0.22, 0.028, 0.036, dx, dh * 0.11, -z + 0.136);

  // Surface-mounted conduit, work lamps, service door and galvanized ceiling channels.
  for (const [side, sign] of [
    ['left', -1],
    ['right', 1],
  ]) {
    const xx = sign * x;
    box(side, steel, 0.026, 0.025, l, xx - sign * 0.078, h * 0.76, 0);
    for (let k = -z + 0.17; k < z; k += 1.5) {
      box(side, dark, 0.048, 0.065, 0.025, xx - sign * 0.078, h * 0.76, k);
    }
    for (const p of [-0.28, 0.3]) {
      const lz = l * p;
      box(side, dark, 0.09, 0.115, 0.3, xx - sign * 0.05, h * 0.73, lz);
      box(side, lampMat, 0.11, 0.048, 0.22, xx - sign * 0.067, h * 0.73, lz);
    }
  }
  box('left', steel, 0.05, 2.07, 0.94, -x + 0.028, 1.035, doorZ);
  box('left', enamel, 0.054, 2.02, 0.87, -x + 0.045, 1.01, doorZ);
  box('left', dark, 0.085, 0.027, 0.135, -x + 0.09, 0.96, doorZ - 0.3);
  for (let k = -z + 0.4; k < z; k += 1.55) {
    box('roof', steel, w, 0.055, 0.043, 0, h - 0.028, k);
  }

  for (const [side, materials] of boxes) {
    for (const [mat, transforms] of materials) {
      const mesh = new T.InstancedMesh(new T.BoxGeometry(), mat, transforms.length);
      transforms.forEach((m, i) => mesh.setMatrixAt(i, matrix.copy(m)));
      mesh.instanceMatrix.needsUpdate = true;
      mesh.receiveShadow = true;
      groups[side].add(mesh);
    }
  }

  const hemisphere = new T.HemisphereLight(0xe7edf3, 0x9e8976, 1.85 * work);
  scene.add(hemisphere);
  const key = new T.DirectionalLight(0xdde9f2, 3.0 * work);
  key.position.set(-2, 3.5, -5);
  key.target.position.set(1, 0, 1);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -w, right: w, top: l / 2, bottom: -l / 2, far: 20 });
  key.shadow.normalBias = 0.012;
  scene.add(key, key.target);
  const fill = new T.PointLight(0xffdbac, 13 * work, 12, 2);
  fill.position.set(x - 0.25, h - 0.32, -l * 0.25);
  scene.add(fill);

  const envScene = new T.Scene();
  envScene.background = new T.Color(0.1, 0.12, 0.14);
  for (const [p, c] of [
    [
      [0, 3, -2],
      [3.5, 3.8, 4],
    ],
    [
      [-3, 1, 1],
      [1.8, 1.45, 1.15],
    ],
  ]) {
    const card = new T.Mesh(
      new T.PlaneGeometry(4, 2),
      new T.MeshBasicMaterial({ color: new T.Color(...c), side: T.DoubleSide }),
    );
    card.position.set(...p);
    card.lookAt(0, 0, 0);
    envScene.add(card);
  }
  const pmrem = new T.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(envScene, 0).texture;
  scene.environmentIntensity = 0.52 * work;
  pmrem.dispose();
  envScene.traverse((o) => {
    o.geometry?.dispose();
    o.material?.dispose();
  });

  const lampColor = lampMat.color.clone();
  const background = scene.background.clone();
  return {
    setWorkLight(level) {
      hemisphere.intensity = 1.85 * work * level;
      key.intensity = 3.0 * work * level;
      fill.intensity = 13 * work * level;
      windowMat.emissiveIntensity = 3 * work * level;
      lampMat.color.copy(lampColor).multiplyScalar(level);
      scene.environmentIntensity = 0.52 * work * level;
      scene.background.copy(background).multiplyScalar(level);
    },
    cutaway(camera) {
      const p = camera.position;
      groups.roof.visible = p.y < h + 0.01;
      groups.left.visible = p.x > -x;
      groups.right.visible = p.x < x;
      groups.front.visible = p.z > -z;
      groups.rear.visible = p.z < z;
    },
  };
}
