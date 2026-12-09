
// Coarse 3D Eulerian air and haze simulation over the garage volume.
// Deterministic CPU solver (fixed sub-steps) uploading density to an R16F Data3DTexture.
import * as THREE from 'three';

const NX = 24;
const NY = 12;
const NZ = 48;
const SY = NX;
const SZ = NX * NY;
const N = NX * NY * NZ;

const FIXED_DT = 1 / 30;
const MAX_SUBSTEPS = 4;
const PRESSURE_ITERS = 8;
const MAX_SPEED = 4.2;

// IEEE-754 float32 to binary16 conversion tables (Jeroen van der Zijp).
const HALF_BASE = new Uint16Array(512);
const HALF_SHIFT = new Uint8Array(512);
for (let i = 0; i < 256; i++) {
  const e = i - 127;
  if (e < -24) {
    HALF_BASE[i] = 0x0000;
    HALF_BASE[i | 0x100] = 0x8000;
    HALF_SHIFT[i] = 24;
    HALF_SHIFT[i | 0x100] = 24;
  } else if (e < -14) {
    HALF_BASE[i] = 0x0400 >>> (-e - 14);
    HALF_BASE[i | 0x100] = HALF_BASE[i] | 0x8000;
    HALF_SHIFT[i] = -e - 1;
    HALF_SHIFT[i | 0x100] = -e - 1;
  } else if (e <= 15) {
    HALF_BASE[i] = (e + 15) << 10;
    HALF_BASE[i | 0x100] = HALF_BASE[i] | 0x8000;
    HALF_SHIFT[i] = 13;
    HALF_SHIFT[i | 0x100] = 13;
  } else if (e < 128) {
    HALF_BASE[i] = 0x7c00;
    HALF_BASE[i | 0x100] = 0xfc00;
    HALF_SHIFT[i] = 24;
    HALF_SHIFT[i | 0x100] = 24;
  } else {
    HALF_BASE[i] = 0x7c00;
    HALF_BASE[i | 0x100] = 0xfc00;
    HALF_SHIFT[i] = 13;
    HALF_SHIFT[i | 0x100] = 13;
  }
}

const f32Scratch = new Float32Array(1);
const u32Scratch = new Uint32Array(f32Scratch.buffer);

function clamp(v, lo, hi) {
  return v >= lo ? (v <= hi ? v : hi) : lo;
}

function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

function hash3(ix, iy, iz, seed) {
  let h =
    Math.imul(ix, 374761393) ^
    Math.imul(iy, 668265263) ^
    Math.imul(iz, 2147483647) ^
    Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function valueNoise3(x, y, z, seed) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const tx = x - ix;
  const ty = y - iy;
  const tz = z - iz;
  const ux = tx * tx * tx * (tx * (tx * 6 - 15) + 10);
  const uy = ty * ty * ty * (ty * (ty * 6 - 15) + 10);
  const uz = tz * tz * tz * (tz * (tz * 6 - 15) + 10);
  const c000 = hash3(ix, iy, iz, seed);
  const c100 = hash3(ix + 1, iy, iz, seed);
  const c010 = hash3(ix, iy + 1, iz, seed);
  const c110 = hash3(ix + 1, iy + 1, iz, seed);
  const c001 = hash3(ix, iy, iz + 1, seed);
  const c101 = hash3(ix + 1, iy, iz + 1, seed);
  const c011 = hash3(ix, iy + 1, iz + 1, seed);
  const c111 = hash3(ix + 1, iy + 1, iz + 1, seed);
  const nx00 = c000 + (c100 - c000) * ux;
  const nx10 = c010 + (c110 - c010) * ux;
  const nx01 = c001 + (c101 - c001) * ux;
  const nx11 = c011 + (c111 - c011) * ux;
  const nxy0 = nx00 + (nx10 - nx00) * uy;
  const nxy1 = nx01 + (nx11 - nx01) * uy;
  return nxy0 + (nxy1 - nxy0) * uz;
}

function readVec3(src, out) {
  if (!src) return false;
  if (Array.isArray(src) || ArrayBuffer.isView(src)) {
    out[0] = src[0] ?? 0;
    out[1] = src[1] ?? 0;
    out[2] = src[2] ?? 0;
    return true;
  }
  if (typeof src.x === 'number') {
    out[0] = src.x;
    out[1] = src.y ?? 0;
    out[2] = src.z ?? 0;
    return true;
  }
  return false;
}

export function createAir(room = {}) {
  const width = Math.max(0.1, room.width ?? 5);
  const height = Math.max(0.1, room.height ?? 2.6);
  const length = Math.max(0.1, room.length ?? 12);
  const decaySeconds = Math.max(1, room.airDecaySeconds ?? 90);

  const minX = -width * 0.5;
  const minY = 0;
  const minZ = -length * 0.5;

  const dx = width / NX;
  const dy = height / NY;
  const dz = length / NZ;
  const invDx = NX / width;
  const invDy = NY / height;
  const invDz = NZ / length;
  const inv2dx = 0.5 * invDx;
  const inv2dy = 0.5 * invDy;
  const inv2dz = 0.5 * invDz;
  const invDx2 = invDx * invDx;
  const invDy2 = invDy * invDy;
  const invDz2 = invDz * invDz;
  const invDiag = 0.5 / (invDx2 + invDy2 + invDz2);
  const cellScale = (dx + dy + dz) / 3;

  let u = new Float32Array(N);
  let v = new Float32Array(N);
  let w = new Float32Array(N);
  let u2 = new Float32Array(N);
  let v2 = new Float32Array(N);
  let w2 = new Float32Array(N);

  let p = new Float32Array(N);
  let p2 = new Float32Array(N);
  const div = new Float32Array(N);

  let d = new Float32Array(N);
  let d2 = new Float32Array(N);
  let dU32 = new Uint32Array(d.buffer);
  let d2U32 = new Uint32Array(d2.buffer);

  const basePattern = new Float32Array(N);
  const halfData = new Uint16Array(N);

  const texture = new THREE.Data3DTexture(halfData, NX, NY, NZ);
  texture.format = THREE.RedFormat;
  texture.type = THREE.HalfFloatType;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.wrapR = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = false;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;

  // Separable 1D trig tables avoid per-cell trig calls during room drift forcing.
  const sx1 = new Float32Array(NX);
  const cx1 = new Float32Array(NX);
  const sx2 = new Float32Array(NX);
  const cx2 = new Float32Array(NX);
  const sy1 = new Float32Array(NY);
  const cy1 = new Float32Array(NY);
  const sy2 = new Float32Array(NY);
  const cy2 = new Float32Array(NY);
  const sz1 = new Float32Array(NZ);
  const cz1 = new Float32Array(NZ);
  const sz2 = new Float32Array(NZ);
  const cz2 = new Float32Array(NZ);
  const sz3 = new Float32Array(NZ);

  for (let ix = 0; ix < NX; ix++) {
    const xn = (ix + 0.5) / NX;
    sx1[ix] = Math.sin(Math.PI * xn);
    cx1[ix] = Math.cos(Math.PI * xn);
  }
  for (let iy = 0; iy < NY; iy++) {
    const yn = (iy + 0.5) / NY;
    sy1[iy] = Math.sin(Math.PI * yn);
    cy1[iy] = Math.cos(Math.PI * yn);
  }
  for (let iz = 0; iz < NZ; iz++) {
    const zn = (iz + 0.5) / NZ;
    sz1[iz] = Math.sin(Math.PI * zn);
    cz1[iz] = Math.cos(Math.PI * zn);
  }

  // Build deterministic stratified room haze pattern with exact mean 1.0.
  let patSum = 0;
  for (let iz = 0; iz < NZ; iz++) {
    const wz = minZ + (iz + 0.5) * dz;
    const zOff = iz * SZ;
    for (let iy = 0; iy < NY; iy++) {
      const yn = (iy + 0.5) / NY;
      const wy = minY + (iy + 0.5) * dy;
      const strat =
        (0.76 + 0.42 * smoothstep(0.0, 0.46, yn)) * (1.0 - 0.14 * smoothstep(0.82, 1.0, yn));
      const yzOff = zOff + iy * SY;
      for (let ix = 0; ix < NX; ix++) {
        const wx = minX + (ix + 0.5) * dx;
        const nLarge = valueNoise3(wx * 0.38, wy * 0.65, wz * 0.3, 17);
        const nMed = valueNoise3(wx * 0.85, wy * 1.35, wz * 0.7, 53);
        const layer = Math.sin((yn * 3.6 + nLarge * 1.35) * Math.PI * 2) * 0.5 + 0.5;
        const val = strat * (0.48 + 0.92 * (0.62 * nLarge + 0.38 * nMed)) * (0.86 + 0.28 * layer);
        basePattern[yzOff + ix] = val;
        patSum += val;
      }
    }
  }
  const invPatMean = N / Math.max(patSum, 1e-6);
  for (let i = 0; i < N; i++) basePattern[i] *= invPatMean;

  const tmpPos = new Float32Array(3);
  const tmpDir = new Float32Array(3);
  let initialized = false;
  let simTime = 0;
  let accum = 0;
  let currentMean = 0;
  let displayScale = 1;
  let lastTarget = -1;

  function copyNeumann(field) {
    for (let iz = 0; iz < NZ; iz++) {
      const zOff = iz * SZ;
      for (let iy = 0; iy < NY; iy++) {
        const row = zOff + iy * SY;
        field[row] = field[row + 1];
        field[row + NX - 1] = field[row + NX - 2];
      }
    }
    const topOff = (NY - 1) * SY;
    const topIn = (NY - 2) * SY;
    for (let iz = 0; iz < NZ; iz++) {
      const zOff = iz * SZ;
      for (let ix = 0; ix < NX; ix++) {
        field[zOff + ix] = field[zOff + SY + ix];
        field[zOff + topOff + ix] = field[zOff + topIn + ix];
      }
    }
    const backOff = (NZ - 1) * SZ;
    const backIn = (NZ - 2) * SZ;
    for (let k = 0; k < SZ; k++) {
      field[k] = field[SZ + k];
      field[backOff + k] = field[backIn + k];
    }
  }

  function applyVelocityBounds() {
    for (let iz = 0; iz < NZ; iz++) {
      const zOff = iz * SZ;
      for (let iy = 0; iy < NY; iy++) {
        const l = zOff + iy * SY;
        const r = l + NX - 1;
        u[l] = 0;
        u[r] = 0;
        v[l] *= 0.96;
        v[r] *= 0.96;
        w[l] *= 0.96;
        w[r] *= 0.96;
      }
    }
    const topOff = (NY - 1) * SY;
    for (let iz = 0; iz < NZ; iz++) {
      const zOff = iz * SZ;
      for (let ix = 0; ix < NX; ix++) {
        const b = zOff + ix;
        const t = zOff + topOff + ix;
        v[b] = 0;
        v[t] = 0;
        u[b] *= 0.96;
        u[t] *= 0.96;
        w[b] *= 0.96;
        w[t] *= 0.96;
      }
    }
    const backOff = (NZ - 1) * SZ;
    for (let k = 0; k < SZ; k++) {
      const f = k;
      const b = backOff + k;
      w[f] = 0;
      w[b] = 0;
      u[f] *= 0.96;
      u[b] *= 0.96;
      v[f] *= 0.96;
      v[b] *= 0.96;
    }
  }

  function projectPressure(iters, warmFactor) {
    div.fill(0);
    for (let iz = 1; iz < NZ - 1; iz++) {
      const zOff = iz * SZ;
      for (let iy = 1; iy < NY - 1; iy++) {
        let idx = zOff + iy * SY + 1;
        const end = idx + NX - 2;
        for (; idx < end; idx++) {
          div[idx] =
            (u[idx + 1] - u[idx - 1]) * inv2dx +
            (v[idx + SY] - v[idx - SY]) * inv2dy +
            (w[idx + SZ] - w[idx - SZ]) * inv2dz;
        }
      }
    }

    if (warmFactor > 0) {
      for (let i = 0; i < N; i++) p[i] *= warmFactor;
    } else {
      p.fill(0);
    }

    for (let iter = 0; iter < iters; iter++) {
      for (let iz = 1; iz < NZ - 1; iz++) {
        const zOff = iz * SZ;
        for (let iy = 1; iy < NY - 1; iy++) {
          let idx = zOff + iy * SY + 1;
          const end = idx + NX - 2;
          for (; idx < end; idx++) {
            p2[idx] =
              ((p[idx - 1] + p[idx + 1]) * invDx2 +
                (p[idx - SY] + p[idx + SY]) * invDy2 +
                (p[idx - SZ] + p[idx + SZ]) * invDz2 -
                div[idx]) *
              invDiag;
          }
        }
      }
      copyNeumann(p2);
      const tmp = p;
      p = p2;
      p2 = tmp;
    }

    for (let iz = 1; iz < NZ - 1; iz++) {
      const zOff = iz * SZ;
      for (let iy = 1; iy < NY - 1; iy++) {
        let idx = zOff + iy * SY + 1;
        const end = idx + NX - 2;
        for (; idx < end; idx++) {
          u[idx] = clamp(u[idx] - (p[idx + 1] - p[idx - 1]) * inv2dx, -MAX_SPEED, MAX_SPEED);
          v[idx] = clamp(v[idx] - (p[idx + SY] - p[idx - SY]) * inv2dy, -MAX_SPEED, MAX_SPEED);
          w[idx] = clamp(w[idx] - (p[idx + SZ] - p[idx - SZ]) * inv2dz, -MAX_SPEED, MAX_SPEED);
        }
      }
    }
    applyVelocityBounds();
  }

  function initState(initialDensity) {
    initialized = true;
    simTime = 0;
    accum = 0;
    p.fill(0);

    // Seed gentle divergence-free initial room swirl from curl of a damped vector potential.
    for (let iz = 0; iz < NZ; iz++) {
      const wz = minZ + (iz + 0.5) * dz;
      const zEnv = sz1[iz];
      const zOff = iz * SZ;
      for (let iy = 0; iy < NY; iy++) {
        const wy = minY + (iy + 0.5) * dy;
        const yzEnv = sy1[iy] * zEnv;
        const yzOff = zOff + iy * SY;
        for (let ix = 0; ix < NX; ix++) {
          const wx = minX + (ix + 0.5) * dx;
          const env = sx1[ix] * yzEnv;
          const idx = yzOff + ix;
          u2[idx] = env * (valueNoise3(wx * 0.42 + 3.1, wy * 0.7, wz * 0.32, 101) - 0.5);
          v2[idx] = env * (valueNoise3(wx * 0.42, wy * 0.7 + 7.3, wz * 0.32, 211) - 0.5);
          w2[idx] = env * (valueNoise3(wx * 0.42, wy * 0.7, wz * 0.32 + 5.7, 307) - 0.5);
        }
      }
    }

    u.fill(0);
    v.fill(0);
    w.fill(0);
    const curlScale = 0.24;
    for (let iz = 1; iz < NZ - 1; iz++) {
      const zOff = iz * SZ;
      for (let iy = 1; iy < NY - 1; iy++) {
        let idx = zOff + iy * SY + 1;
        const end = idx + NX - 2;
        for (; idx < end; idx++) {
          u[idx] =
            ((w2[idx + SY] - w2[idx - SY]) * inv2dy - (v2[idx + SZ] - v2[idx - SZ]) * inv2dz) *
            curlScale;
          v[idx] =
            ((u2[idx + SZ] - u2[idx - SZ]) * inv2dz - (w2[idx + 1] - w2[idx - 1]) * inv2dx) *
            curlScale;
          w[idx] =
            ((v2[idx + 1] - v2[idx - 1]) * inv2dx - (u2[idx + SY] - u2[idx - SY]) * inv2dy) *
            curlScale;
        }
      }
    }
    applyVelocityBounds();
    projectPressure(4, 0);

    const target = clamp(initialDensity, 0, 1);
    for (let i = 0; i < N; i++) d[i] = basePattern[i] * target;
    currentMean = target;
    displayScale = 1;
  }

  function addRoomDriftAndSettling(h) {
    const p1 = simTime * 0.11;
    const p2 = simTime * 0.17 + 1.3;
    const p3 = simTime * 0.07 + 2.4;

    for (let ix = 0; ix < NX; ix++) {
      const a = 2 * Math.PI * ((ix + 0.5) / NX) + p2;
      sx2[ix] = Math.sin(a);
      cx2[ix] = Math.cos(a);
    }
    for (let iy = 0; iy < NY; iy++) {
      const a = 2 * Math.PI * ((iy + 0.5) / NY) + p1 * 0.7;
      sy2[iy] = Math.sin(a);
      cy2[iy] = Math.cos(a);
    }
    for (let iz = 0; iz < NZ; iz++) {
      const zn = (iz + 0.5) / NZ;
      const a = 3 * Math.PI * zn - p1;
      sz2[iz] = Math.sin(a);
      cz2[iz] = Math.cos(a);
      sz3[iz] = Math.sin(2 * Math.PI * zn + p3);
    }

    const meanRef = currentMean;
    for (let iz = 1; iz < NZ - 1; iz++) {
      const zOff = iz * SZ;
      const sz1v = sz1[iz];
      const cz1v = cz1[iz];
      const sz2v = sz2[iz];
      const cz2v = cz2[iz];
      const sz3v = sz3[iz];
      for (let iy = 1; iy < NY - 1; iy++) {
        const yzOff = zOff + iy * SY;
        const sy1v = sy1[iy];
        const cy1v = cy1[iy];
        const sy2v = sy2[iy];
        const cy2v = cy2[iy];
        // Mild convective roll: cool metal garage door at z = -6 sinks slightly.
        const fvConv = -0.014 * sy1v * cz1v;
        const fwConv = 0.022 * cy1v * sz1v;
        for (let ix = 1; ix < NX - 1; ix++) {
          const idx = yzOff + ix;
          const fu = 0.032 * sx1[ix] * (cy1v * sz2v + 0.55 * sy2v * cz2v);
          const fv =
            fvConv +
            0.022 * sy1v * (cx2[ix] * cz2v - 0.5 * sx2[ix] * sz3v) -
            0.012 * (d[idx] - meanRef);
          const fw = fwConv + 0.03 * sz1v * (sx2[ix] * sy2v - 0.5 * cx1[ix] * cy2v);
          u[idx] += h * fu;
          v[idx] += h * fv;
          w[idx] += h * fw;
        }
      }
    }
  }

  function addHeaterBuoyancy(h, heaters) {
    if (!heaters || !heaters.length) return;
    const rx = 0.65;
    const ry = 0.65;
    const rz = 0.65;
    const invSx2 = 1 / (0.34 * 0.34);
    const invSy2 = 1 / (0.38 * 0.38);
    const invSz2 = 1 / (0.34 * 0.34);

    for (let hi = 0; hi < heaters.length; hi++) {
      const heater = heaters[hi];
      const heat = clamp(heater?.heat ?? 0, 0, 1.5);
      if (heat <= 0.001 || !readVec3(heater.position, tmpPos)) continue;

      const hx = tmpPos[0];
      const hy = tmpPos[1];
      const hz = tmpPos[2];
      const ix0 = Math.max(1, Math.floor((hx - rx - minX) * invDx));
      const ix1 = Math.min(NX - 2, Math.ceil((hx + rx - minX) * invDx));
      const iy0 = Math.max(1, Math.floor((hy - ry - minY) * invDy));
      const iy1 = Math.min(NY - 2, Math.ceil((hy + ry - minY) * invDy));
      const iz0 = Math.max(1, Math.floor((hz - rz - minZ) * invDz));
      const iz1 = Math.min(NZ - 2, Math.ceil((hz + rz - minZ) * invDz));

      const swayU = Math.sin(simTime * 0.72 + hi * 2.13) * 0.09 * heat * h;
      const swayW = Math.cos(simTime * 0.58 + hi * 1.47) * 0.09 * heat * h;
      const lift = 0.68 * heat * h;

      for (let iz = iz0; iz <= iz1; iz++) {
        const dzw = minZ + (iz + 0.5) * dz - hz;
        const zTerm = dzw * dzw * invSz2;
        const zOff = iz * SZ;
        for (let iy = iy0; iy <= iy1; iy++) {
          const dyw = minY + (iy + 0.5) * dy - hy;
          const yzTerm = zTerm + dyw * dyw * invSy2;
          if (yzTerm > 4.5) continue;
          const yzOff = zOff + iy * SY;
          for (let ix = ix0; ix <= ix1; ix++) {
            const dxw = minX + (ix + 0.5) * dx - hx;
            const arg = yzTerm + dxw * dxw * invSx2;
            if (arg > 4.5) continue;
            const g = Math.exp(-arg);
            const idx = yzOff + ix;
            u[idx] += swayU * g;
            v[idx] += lift * g;
            w[idx] += swayW * g;
          }
        }
      }
    }
  }

  function addHazerVelocity(h, hazer) {
    if (!hazer) return;
    const output = clamp(hazer.output ?? hazer.haze ?? 0, 0, 1);
    const fan = clamp(hazer.fan ?? 0, 0, 1);
    const jetPower = Math.max(output * 0.55, fan);
    if (jetPower <= 0.001) return;
    if (!readVec3(hazer.position, tmpPos) || !readVec3(hazer.direction, tmpDir)) return;

    const dirLen = Math.hypot(tmpDir[0], tmpDir[1], tmpDir[2]);
    if (dirLen < 1e-5) return;
    const dirX = tmpDir[0] / dirLen;
    const dirY = tmpDir[1] / dirLen;
    const dirZ = tmpDir[2] / dirLen;

    // Deterministic orthonormal basis around nozzle axis for eddy shedding.
    let ax = 0;
    let ay = 1;
    let az = 0;
    if (Math.abs(dirY) > 0.9) {
      ax = 1;
      ay = 0;
    }
    let pAx = ay * dirZ - az * dirY;
    let pAy = az * dirX - ax * dirZ;
    let pAz = ax * dirY - ay * dirX;
    const pALen = Math.hypot(pAx, pAy, pAz) || 1;
    pAx /= pALen;
    pAy /= pALen;
    pAz /= pALen;
    const pBx = dirY * pAz - dirZ * pAy;
    const pBy = dirZ * pAx - dirX * pAz;
    const pBz = dirX * pAy - dirY * pAx;

    const px = tmpPos[0];
    const py = tmpPos[1];
    const pz = tmpPos[2];
    const endX = px + dirX * 0.9;
    const endY = py + dirY * 0.9;
    const endZ = pz + dirZ * 0.9;
    const pad = 0.55;

    const ix0 = Math.max(1, Math.floor((Math.min(px, endX) - pad - minX) * invDx));
    const ix1 = Math.min(NX - 2, Math.ceil((Math.max(px, endX) + pad - minX) * invDx));
    const iy0 = Math.max(1, Math.floor((Math.min(py, endY) - pad - minY) * invDy));
    const iy1 = Math.min(NY - 2, Math.ceil((Math.max(py, endY) + pad - minY) * invDy));
    const iz0 = Math.max(1, Math.floor((Math.min(pz, endZ) - pad - minZ) * invDz));
    const iz1 = Math.min(NZ - 2, Math.ceil((Math.max(pz, endZ) + pad - minZ) * invDz));

    const vJet = 0.65 + 2.15 * jetPower;
    for (let iz = iz0; iz <= iz1; iz++) {
      const rzw = minZ + (iz + 0.5) * dz - pz;
      const zOff = iz * SZ;
      for (let iy = iy0; iy <= iy1; iy++) {
        const ryw = minY + (iy + 0.5) * dy - py;
        const yzOff = zOff + iy * SY;
        for (let ix = ix0; ix <= ix1; ix++) {
          const rxw = minX + (ix + 0.5) * dx - px;
          const along = rxw * dirX + ryw * dirY + rzw * dirZ;
          if (along < -0.15 || along > 0.92) continue;
          const perp2 = Math.max(0, rxw * rxw + ryw * ryw + rzw * rzw - along * along);
          const rad = 0.22 + Math.max(0, along) * 0.28;
          const rNorm2 = perp2 / (rad * rad);
          if (rNorm2 > 4.0) continue;
          const axial = smoothstep(-0.15, 0.14, along) * (1 - smoothstep(0.32, 0.92, along));
          const wJet = Math.exp(-rNorm2) * axial;
          if (wJet <= 1e-4) continue;

          const swayA = Math.sin(simTime * 3.1 + along * 5.0) * 0.16 * vJet;
          const swayB = Math.cos(simTime * 2.3 + along * 4.2) * 0.16 * vJet;
          const tu = dirX * vJet + pAx * swayA + pBx * swayB;
          const tv = dirY * vJet + pAy * swayA + pBy * swayB;
          const tw = dirZ * vJet + pAz * swayA + pBz * swayB;
          const blend = 1 - Math.exp(-h * 7.5 * wJet);
          const idx = yzOff + ix;
          u[idx] += (tu - u[idx]) * blend;
          v[idx] += (tv - v[idx]) * blend;
          w[idx] += (tw - w[idx]) * blend;
        }
      }
    }
  }

  function addHazerDensity(h, hazer) {
    if (!hazer) return 0;
    const output = clamp(hazer.output ?? hazer.haze ?? 0, 0, 1);
    if (output <= 0.001) return 0;
    if (!readVec3(hazer.position, tmpPos) || !readVec3(hazer.direction, tmpDir)) return output;

    const dirLen = Math.hypot(tmpDir[0], tmpDir[1], tmpDir[2]);
    if (dirLen < 1e-5) return output;
    const dirX = tmpDir[0] / dirLen;
    const dirY = tmpDir[1] / dirLen;
    const dirZ = tmpDir[2] / dirLen;

    const px = tmpPos[0];
    const py = tmpPos[1];
    const pz = tmpPos[2];
    const endX = px + dirX * 0.6;
    const endY = py + dirY * 0.6;
    const endZ = pz + dirZ * 0.6;
    const pad = 0.45;

    const ix0 = Math.max(0, Math.floor((Math.min(px, endX) - pad - minX) * invDx));
    const ix1 = Math.min(NX - 1, Math.ceil((Math.max(px, endX) + pad - minX) * invDx));
    const iy0 = Math.max(0, Math.floor((Math.min(py, endY) - pad - minY) * invDy));
    const iy1 = Math.min(NY - 1, Math.ceil((Math.max(py, endY) + pad - minY) * invDy));
    const iz0 = Math.max(0, Math.floor((Math.min(pz, endZ) - pad - minZ) * invDz));
    const iz1 = Math.min(NZ - 1, Math.ceil((Math.max(pz, endZ) + pad - minZ) * invDz));

    const gain = h * output * 3.8;
    for (let iz = iz0; iz <= iz1; iz++) {
      const rzw = minZ + (iz + 0.5) * dz - pz;
      const zOff = iz * SZ;
      for (let iy = iy0; iy <= iy1; iy++) {
        const ryw = minY + (iy + 0.5) * dy - py;
        const yzOff = zOff + iy * SY;
        for (let ix = ix0; ix <= ix1; ix++) {
          const rxw = minX + (ix + 0.5) * dx - px;
          const along = rxw * dirX + ryw * dirY + rzw * dirZ;
          if (along < -0.12 || along > 0.6) continue;
          const perp2 = Math.max(0, rxw * rxw + ryw * ryw + rzw * rzw - along * along);
          const rad = 0.18 + Math.max(0, along) * 0.24;
          const rNorm2 = perp2 / (rad * rad);
          if (rNorm2 > 4.0) continue;
          const axial = smoothstep(-0.12, 0.12, along) * (1 - smoothstep(0.24, 0.6, along));
          d[yzOff + ix] += gain * Math.exp(-rNorm2) * axial;
        }
      }
    }
    return output;
  }

  function addVorticityConfinement(h) {
    // Reuse u2/v2/w2 for curl components and div for curl magnitude.
    for (let iz = 1; iz < NZ - 1; iz++) {
      const zOff = iz * SZ;
      for (let iy = 1; iy < NY - 1; iy++) {
        let idx = zOff + iy * SY + 1;
        const end = idx + NX - 2;
        for (; idx < end; idx++) {
          const cx = (w[idx + SY] - w[idx - SY]) * inv2dy - (v[idx + SZ] - v[idx - SZ]) * inv2dz;
          const cy = (u[idx + SZ] - u[idx - SZ]) * inv2dz - (w[idx + 1] - w[idx - 1]) * inv2dx;
          const cz = (v[idx + 1] - v[idx - 1]) * inv2dx - (u[idx + SY] - u[idx - SY]) * inv2dy;
          u2[idx] = cx;
          v2[idx] = cy;
          w2[idx] = cz;
          div[idx] = Math.sqrt(cx * cx + cy * cy + cz * cz);
        }
      }
    }

    const eps = 0.55 * cellScale * h;
    const maxKick = 0.6 * h;
    for (let iz = 2; iz < NZ - 2; iz++) {
      const zOff = iz * SZ;
      for (let iy = 2; iy < NY - 2; iy++) {
        let idx = zOff + iy * SY + 2;
        const end = idx + NX - 4;
        for (; idx < end; idx++) {
          const gx = (div[idx + 1] - div[idx - 1]) * inv2dx;
          const gy = (div[idx + SY] - div[idx - SY]) * inv2dy;
          const gz = (div[idx + SZ] - div[idx - SZ]) * inv2dz;
          const invLen = 1 / (Math.sqrt(gx * gx + gy * gy + gz * gz) + 1e-5);
          const nx = gx * invLen;
          const ny = gy * invLen;
          const nz = gz * invLen;
          const cx = u2[idx];
          const cy = v2[idx];
          const cz = w2[idx];
          let fx = (ny * cz - nz * cy) * eps;
          let fy = (nz * cx - nx * cz) * eps;
          let fz = (nx * cy - ny * cx) * eps;
          const mag = Math.sqrt(fx * fx + fy * fy + fz * fz);
          if (mag > maxKick) {
            const s = maxKick / mag;
            fx *= s;
            fy *= s;
            fz *= s;
          }
          u[idx] += fx;
          v[idx] += fy;
          w[idx] += fz;
        }
      }
    }
  }

  function swapVelocity() {
    let tmp = u;
    u = u2;
    u2 = tmp;
    tmp = v;
    v = v2;
    v2 = tmp;
    tmp = w;
    w = w2;
    w2 = tmp;
  }

  function swapDensity() {
    const tmp = d;
    d = d2;
    d2 = tmp;
    const tmpU = dU32;
    dU32 = d2U32;
    d2U32 = tmpU;
  }

  function advectVelocity(h) {
    const scaleX = h * invDx;
    const scaleY = h * invDy;
    const scaleZ = h * invDz;
    const maxX = NX - 1.0001;
    const maxY = NY - 1.0001;
    const maxZ = NZ - 1.0001;
    const drag = Math.exp(-h * 0.16);

    for (let iz = 0; iz < NZ; iz++) {
      const zOff = iz * SZ;
      for (let iy = 0; iy < NY; iy++) {
        const yzOff = zOff + iy * SY;
        for (let ix = 0; ix < NX; ix++) {
          const idx = yzOff + ix;
          let bx = ix - scaleX * u[idx];
          let by = iy - scaleY * v[idx];
          let bz = iz - scaleZ * w[idx];
          bx = bx >= 0 ? (bx <= maxX ? bx : maxX) : 0;
          by = by >= 0 ? (by <= maxY ? by : maxY) : 0;
          bz = bz >= 0 ? (bz <= maxZ ? bz : maxZ) : 0;

          const x0 = bx | 0;
          const y0 = by | 0;
          const z0 = bz | 0;
          const tx = bx - x0;
          const ty = by - y0;
          const tz = bz - z0;
          const mx = 1 - tx;
          const my = 1 - ty;
          const mz = 1 - tz;

          const w000 = mx * my * mz;
          const w100 = tx * my * mz;
          const w010 = mx * ty * mz;
          const w110 = tx * ty * mz;
          const w001 = mx * my * tz;
          const w101 = tx * my * tz;
          const w011 = mx * ty * tz;
          const w111 = tx * ty * tz;

          const b000 = x0 + y0 * SY + z0 * SZ;
          const b100 = b000 + 1;
          const b010 = b000 + SY;
          const b110 = b010 + 1;
          const b001 = b000 + SZ;
          const b101 = b001 + 1;
          const b011 = b010 + SZ;
          const b111 = b011 + 1;

          u2[idx] =
            (u[b000] * w000 +
              u[b100] * w100 +
              u[b010] * w010 +
              u[b110] * w110 +
              u[b001] * w001 +
              u[b101] * w101 +
              u[b011] * w011 +
              u[b111] * w111) *
            drag;
          v2[idx] =
            (v[b000] * w000 +
              v[b100] * w100 +
              v[b010] * w010 +
              v[b110] * w110 +
              v[b001] * w001 +
              v[b101] * w101 +
              v[b011] * w011 +
              v[b111] * w111) *
            drag;
          w2[idx] =
            (w[b000] * w000 +
              w[b100] * w100 +
              w[b010] * w010 +
              w[b110] * w110 +
              w[b001] * w001 +
              w[b101] * w101 +
              w[b011] * w011 +
              w[b111] * w111) *
            drag;
        }
      }
    }
    swapVelocity();
  }

  function diffuseScalar(src, dst, ax, ay, az) {
    const invDenom = 1 / (1 + 2 * (ax + ay + az));
    for (let iz = 1; iz < NZ - 1; iz++) {
      const zOff = iz * SZ;
      for (let iy = 1; iy < NY - 1; iy++) {
        let idx = zOff + iy * SY + 1;
        const end = idx + NX - 2;
        for (; idx < end; idx++) {
          dst[idx] =
            (src[idx] +
              (src[idx - 1] + src[idx + 1]) * ax +
              (src[idx - SY] + src[idx + SY]) * ay +
              (src[idx - SZ] + src[idx + SZ]) * az) *
            invDenom;
        }
      }
    }
    copyNeumann(dst);
  }

  function advectDensity(h) {
    const scaleX = h * invDx;
    const scaleY = h * invDy;
    const scaleZ = h * invDz;
    const maxX = NX - 1.0001;
    const maxY = NY - 1.0001;
    const maxZ = NZ - 1.0001;

    for (let iz = 0; iz < NZ; iz++) {
      const zOff = iz * SZ;
      for (let iy = 0; iy < NY; iy++) {
        const yzOff = zOff + iy * SY;
        for (let ix = 0; ix < NX; ix++) {
          const idx = yzOff + ix;
          let bx = ix - scaleX * u[idx];
          let by = iy - scaleY * v[idx];
          let bz = iz - scaleZ * w[idx];
          bx = bx >= 0 ? (bx <= maxX ? bx : maxX) : 0;
          by = by >= 0 ? (by <= maxY ? by : maxY) : 0;
          bz = bz >= 0 ? (bz <= maxZ ? bz : maxZ) : 0;

          const x0 = bx | 0;
          const y0 = by | 0;
          const z0 = bz | 0;
          const tx = bx - x0;
          const ty = by - y0;
          const tz = bz - z0;
          const mx = 1 - tx;
          const my = 1 - ty;
          const mz = 1 - tz;

          const b000 = x0 + y0 * SY + z0 * SZ;
          const b010 = b000 + SY;
          const b001 = b000 + SZ;
          const b011 = b010 + SZ;

          const c00 = d[b000] * mx + d[b000 + 1] * tx;
          const c10 = d[b010] * mx + d[b010 + 1] * tx;
          const c01 = d[b001] * mx + d[b001 + 1] * tx;
          const c11 = d[b011] * mx + d[b011 + 1] * tx;
          d2[idx] = (c00 * my + c10 * ty) * mz + (c01 * my + c11 * ty) * tz;
        }
      }
    }
    swapDensity();
  }

  function fixedStep(h, targetDensity, ambient, hazer, heaters) {
    simTime += h;

    addRoomDriftAndSettling(h);
    addHeaterBuoyancy(h, heaters);
    addHazerVelocity(h, hazer);
    addVorticityConfinement(h);

    advectVelocity(h);

    const nuVel = 0.008;
    const vAx = nuVel * h * invDx2;
    const vAy = nuVel * h * invDy2;
    const vAz = nuVel * h * invDz2;
    diffuseScalar(u, u2, vAx, vAy, vAz);
    diffuseScalar(v, v2, vAx, vAy, vAz);
    diffuseScalar(w, w2, vAx, vAy, vAz);
    swapVelocity();
    applyVelocityBounds();

    projectPressure(PRESSURE_ITERS, 0.8);

    const hazerOutput = addHazerDensity(h, hazer);
    advectDensity(h);

    const nuDens = 0.005;
    diffuseScalar(d, d2, nuDens * h * invDx2, nuDens * h * invDy2, nuDens * h * invDz2);
    swapDensity();

    // Natural haze decay plus slight settling on the cold floor and bare garage door.
    const decay = Math.exp(-h / decaySeconds);
    for (let i = 0; i < N; i++) {
      d[i] = d[i] > 0 ? d[i] * decay : 0;
    }
    for (let iz = 0; iz < NZ; iz++) {
      const zOff = iz * SZ;
      for (let ix = 0; ix < NX; ix++) d[zOff + ix] *= 0.996;
    }
    for (let iy = 0; iy < NY; iy++) {
      const yOff = iy * SY;
      for (let ix = 0; ix < NX; ix++) d[yOff + ix] *= 0.997;
    }

    let sum = 0;
    let sumSq = 0;
    for (let i = 0; i < N; i++) {
      const val = d[i];
      sum += val;
      sumSq += val * val;
    }
    let mean = sum / N;

    if (targetDensity <= 1e-5) {
      if (hazerOutput <= 1e-4) {
        d.fill(0);
        currentMean = 0;
      } else {
        currentMean = mean;
      }
      return;
    }

    if (mean <= 1e-5) {
      for (let i = 0; i < N; i++) d[i] = basePattern[i] * targetDensity;
      currentMean = targetDensity;
      return;
    }

    // Fill room smoothly when ambient haze rises rapidly above current grid mean.
    if (targetDensity > mean * 1.35 && ambient > mean) {
      const add = Math.min(targetDensity - mean, ambient - mean);
      if (add > 0) {
        for (let i = 0; i < N; i++) d[i] += basePattern[i] * add;
        mean += add;
      }
    }

    // Counter coarse-grid numerical smoothing so long steady sessions keep slow layers.
    const variance = Math.max(0, sumSq / N - mean * mean);
    const relStd = Math.sqrt(variance) / Math.max(mean, 1e-5);
    if (relStd < 0.24 && hazerOutput < 0.05) {
      const rate = h * 0.14 * ((0.24 - relStd) / 0.24);
      const keep = 1 - rate;
      const zPos = (simTime * 0.25) % NZ;
      const zShift0 = Math.floor(zPos);
      const zShift1 = (zShift0 + 1) % NZ;
      const zFrac = zPos - zShift0;
      const zKeep = 1 - zFrac;
      let newSum = 0;
      for (let iz = 0; iz < NZ; iz++) {
        const s0 = (((iz - zShift0) % NZ) + NZ) % NZ;
        const s1 = (((iz - zShift1) % NZ) + NZ) % NZ;
        const dstOff = iz * SZ;
        const src0 = s0 * SZ;
        const src1 = s1 * SZ;
        for (let k = 0; k < SZ; k++) {
          const pat = basePattern[src0 + k] * zKeep + basePattern[src1 + k] * zFrac;
          const nv = d[dstOff + k] * keep + pat * mean * rate;
          d[dstOff + k] = nv;
          newSum += nv;
        }
      }
      mean = newSum / N;
    }

    const scale = targetDensity / Math.max(mean, 1e-6);
    const cap = Math.max(2.6 * targetDensity, 2.2);
    let finalSum = 0;
    let clipped = false;
    for (let i = 0; i < N; i++) {
      let val = d[i] * scale;
      if (val > cap) {
        val = cap;
        clipped = true;
      }
      d[i] = val;
      finalSum += val;
    }
    if (clipped && ambient > 1e-4) {
      const deficit = targetDensity - finalSum / N;
      if (deficit > 1e-5) {
        finalSum = 0;
        for (let i = 0; i < N; i++) {
          const val = Math.min(cap, d[i] + deficit * basePattern[i]);
          d[i] = val;
          finalSum += val;
        }
      }
    }
    currentMean = finalSum / N;
  }

  function packTexture(scale) {
    if (scale === 1) {
      for (let i = 0; i < N; i++) {
        const bits = dU32[i];
        const e = bits >>> 23;
        halfData[i] = HALF_BASE[e] + ((bits & 0x007fffff) >>> HALF_SHIFT[e]);
      }
    } else if (scale <= 0) {
      halfData.fill(0);
    } else {
      for (let i = 0; i < N; i++) {
        f32Scratch[0] = d[i] * scale;
        const bits = u32Scratch[0];
        const e = bits >>> 23;
        halfData[i] = HALF_BASE[e] + ((bits & 0x007fffff) >>> HALF_SHIFT[e]);
      }
    }
    texture.needsUpdate = true;
  }

  function step(dt, inputs = {}) {
    const cfg = typeof inputs === 'number' ? { density: inputs } : inputs ?? {};
    const targetDensity = clamp(cfg.density ?? 0, 0, 1);
    const ambient = clamp(cfg.ambient ?? targetDensity, 0, 1);

    if (cfg.reset || !initialized) {
      initState(targetDensity);
      lastTarget = targetDensity;
      packTexture(1);
    }

    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, FIXED_DT * MAX_SUBSTEPS) : 0;
    accum += safeDt;

    let steps = 0;
    while (accum >= FIXED_DT - 1e-6 && steps < MAX_SUBSTEPS) {
      accum = Math.max(0, accum - FIXED_DT);
      fixedStep(FIXED_DT, targetDensity, ambient, cfg.hazer, cfg.heaters);
      steps++;
    }

    if (steps > 0) {
      displayScale = 1;
      lastTarget = targetDensity;
      packTexture(1);
    } else if (Math.abs(targetDensity - lastTarget) > 1e-4) {
      lastTarget = targetDensity;
      if (currentMean > 1e-5) {
        displayScale = targetDensity / currentMean;
        packTexture(displayScale);
      } else if (targetDensity > 1e-5) {
        for (let i = 0; i < N; i++) d[i] = basePattern[i] * targetDensity;
        currentMean = targetDensity;
        displayScale = 1;
        packTexture(1);
      } else {
        displayScale = 0;
        packTexture(0);
      }
    }
  }

  function sample(x, y, z) {
    if (!initialized || displayScale <= 0) return 0;
    const gx = clamp((x - minX) * invDx - 0.5, 0, NX - 1);
    const gy = clamp((y - minY) * invDy - 0.5, 0, NY - 1);
    const gz = clamp((z - minZ) * invDz - 0.5, 0, NZ - 1);

    const x0 = Math.min(NX - 1, gx | 0);
    const y0 = Math.min(NY - 1, gy | 0);
    const z0 = Math.min(NZ - 1, gz | 0);
    const x1 = Math.min(NX - 1, x0 + 1);
    const y1 = Math.min(NY - 1, y0 + 1);
    const z1 = Math.min(NZ - 1, z0 + 1);

    const tx = gx - x0;
    const ty = gy - y0;
    const tz = gz - z0;
    const mx = 1 - tx;
    const my = 1 - ty;
    const mz = 1 - tz;

    const z0Off = z0 * SZ;
    const z1Off = z1 * SZ;
    const y0Off = y0 * SY;
    const y1Off = y1 * SY;

    const c00 = d[z0Off + y0Off + x0] * mx + d[z0Off + y0Off + x1] * tx;
    const c10 = d[z0Off + y1Off + x0] * mx + d[z0Off + y1Off + x1] * tx;
    const c01 = d[z1Off + y0Off + x0] * mx + d[z1Off + y0Off + x1] * tx;
    const c11 = d[z1Off + y1Off + x0] * mx + d[z1Off + y1Off + x1] * tx;
    const val = (c00 * my + c10 * ty) * mz + (c01 * my + c11 * ty) * tz;
    return val * displayScale;
  }

  function dispose() {
    texture.dispose();
  }

  return { texture, step, sample, dispose };
}
