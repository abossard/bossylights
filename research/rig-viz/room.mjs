import * as T from 'three';

function surfaceTexture(kind, repeats) {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  let seed = 178306;
  const random = () => (seed = (1664525 * seed + 1013904223) >>> 0) / 4294967296;
  const pixels = g.createImageData(512, 512);
  for (let y = 0; y < 512; y++)
    for (let x = 0; x < 512; x++) {
      const i = (y * 512 + x) * 4;
      // Styrofoam tiles have a fine groove. Molton drapes hang in soft vertical folds.
      const bed = kind === 'tile' ? x % 128 < 2 || y % 128 < 2 : false;
      const fold = kind === 'drape' ? Math.sin(x / 13) * 9 + Math.sin(x / 5.3 + 1.7) * 4 : 0;
      const n =
        190 + random() * 37 + Math.sin(y / 71) * 4 + Math.cos(x / 91 + y / 52) * 4 + fold - (bed ? 28 : 0);
      pixels.data.set([n, n, n, 255], i);
    }
  g.putImageData(pixels, 0, 0);
  for (let i = 0; i < 130; i++) {
    const x = random() * 512,
      y = random() * 512,
      r = 6 + random() * 57;
    const s = g.createRadialGradient(x, y, 0, x, y, r);
    s.addColorStop(0, 'rgba(32,35,38,0.045)');
    s.addColorStop(1, 'rgba(32,35,38,0)');
    g.fillStyle = s;
    g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  const tex = new T.CanvasTexture(c);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.repeat.set(...repeats);
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createRoom(scene, room, renderer) {
  const { width: w, height: h, length: l } = room;
  const x = w / 2,
    z = l / 2;
  const work = room.workLight;
  scene.background = new T.Color(0x15191c);
  // Black molton on the walls and a thick dark fabric on the floor: they swallow light.
  // The ceiling is white fireproof styrofoam: where a beam hits it, it glows.
  const wall = new T.MeshStandardMaterial({
    color: room.wallColor,
    map: surfaceTexture('drape', [l / 1.2, 1]),
    roughness: 1,
  });
  const end = wall.clone();
  end.map = surfaceTexture('drape', [w / 1.2, 1]);
  const floor = new T.MeshStandardMaterial({
    color: room.floorColor,
    map: surfaceTexture('felt', [w / 2.4, l / 2.4]),
    roughness: 1,
  });
  const ceiling = new T.MeshStandardMaterial({
    color: room.ceilingColor,
    map: surfaceTexture('tile', [w / 2, l / 2]),
    roughness: 1,
  });
  const enamel = new T.MeshStandardMaterial({ color: 0x515b61, metalness: 0.36, roughness: 0.48 });
  const steel = new T.MeshStandardMaterial({ color: 0x838a8b, metalness: 0.7, roughness: 0.42 });
  const dark = new T.MeshStandardMaterial({ color: 0x252a2c, roughness: 0.72 });
  const groove = new T.MeshStandardMaterial({ color: 0x474948, roughness: 0.95 });
  const windowMat = new T.MeshStandardMaterial({
    color: 0xaebec2,
    emissive: 0xc4d6da,
    emissiveIntensity: 3 * work,
    roughness: 0.25,
  });
  const lampMat = new T.MeshBasicMaterial({ color: new T.Color(4.5, 3.55, 2.65).multiplyScalar(work) });
  const groups = Object.fromEntries(
    ['base', 'left', 'right', 'front', 'rear', 'roof'].map((key) => {
      const group = new T.Group();
      scene.add(group);
      return [key, group];
    }),
  );
  const boxes = new Map(),
    matrix = new T.Matrix4(),
    stamp = new T.Object3D();
  function box(side, mat, sx, sy, sz, px, py, pz) {
    if (!boxes.has(side)) boxes.set(side, new Map());
    const part = boxes.get(side);
    if (!part.has(mat)) part.set(mat, []);
    stamp.position.set(px, py, pz);
    stamp.scale.set(sx, sy, sz);
    stamp.updateMatrix();
    part.get(mat).push(stamp.matrix.clone());
  }
  box('base', floor, w, 0.1, l, 0, -0.05, 0);
  box('left', wall, 0.09, h, l, -x - 0.045, h / 2, 0);
  box('right', wall, 0.09, h, l, x + 0.045, h / 2, 0);
  box('front', end, w, h, 0.09, 0, h / 2, -z - 0.045);
  box('rear', end, w, h, 0.09, 0, h / 2, z + 0.045);
  box('roof', ceiling, w, 0.08, l, 0, h + 0.04, 0);
  // Sectional garage door. Raised ribs, rails, four glazed panels and handle.
  const dw = w * 0.76,
    dh = h * 0.82,
    dx = -w * 0.035;
  box('front', dark, dw + 0.12, dh + 0.07, 0.07, dx, dh / 2, -z + 0.04);
  for (let j = 0; j < 6; j++) {
    const cy = ((j + 0.5) * dh) / 6;
    box('front', enamel, dw, dh / 6 - 0.018, 0.055, dx, cy, -z + 0.091);
    // The pressed ribs share the panel finish and rise 2 mm from its face.
    for (const f of [0.23, 0.77])
      box('front', enamel, dw - 0.035, 0.009, 0.002, dx, cy + ((f - 0.5) * dh) / 6, -z + 0.1195);
  }
  for (let i = 0; i < 4; i++) {
    const cx = dx + (i - 1.5) * dw * 0.224;
    box('front', dark, dw * 0.195, 0.175, 0.028, cx, dh * 0.76, -z + 0.14);
    box('front', windowMat, dw * 0.177, 0.135, 0.033, cx, dh * 0.76, -z + 0.145);
  }
  for (const sign of [-1, 1]) {
    box('front', steel, 0.044, dh, 0.085, dx + sign * (dw / 2 + 0.042), dh / 2, -z + 0.11);
    const trackLength = Math.min(dh + 0.22, l * 0.4);
    box(
      'roof',
      steel,
      0.035,
      0.07,
      trackLength,
      dx + sign * (dw / 2 + 0.042),
      h - 0.17,
      -z + trackLength / 2,
    );
  }
  box('front', dark, 0.25, 0.036, 0.055, dx, dh * 0.32, -z + 0.15);
  // Service door, surface-mounted conduit, plinths and galvanized ceiling channels.
  for (const [side, sign] of [
    ['left', -1],
    ['right', 1],
  ]) {
    const xx = sign * x;
    box(side, groove, 0.06, 0.15, l, xx - sign * 0.025, 0.075, 0);
    box(side, steel, 0.026, 0.025, l, xx - sign * 0.078, h * 0.76, 0);
    for (let k = -z + 0.17; k < z; k += 1.5)
      box(side, dark, 0.048, 0.065, 0.025, xx - sign * 0.078, h * 0.76, k);
    for (const p of [-0.28, 0.3]) {
      const lz = l * p;
      box(side, dark, 0.09, 0.115, 0.3, xx - sign * 0.05, h * 0.73, lz);
      box(side, lampMat, 0.11, 0.048, 0.22, xx - sign * 0.067, h * 0.73, lz);
    }
  }
  const doorZ = l * 0.13;
  box('left', steel, 0.05, 2.07, 0.94, -x + 0.028, 1.035, doorZ);
  box('left', enamel, 0.054, 2.02, 0.87, -x + 0.045, 1.01, doorZ);
  box('left', dark, 0.085, 0.027, 0.135, -x + 0.09, 0.96, doorZ - 0.3);
  for (let k = -z + 0.4; k < z; k += 1.55) box('roof', enamel, w, 0.065, 0.043, 0, h - 0.035, k);
  for (const [side, materials] of boxes)
    for (const [mat, transforms] of materials) {
      const mesh = new T.InstancedMesh(new T.BoxGeometry(), mat, transforms.length);
      transforms.forEach((m, i) => mesh.setMatrixAt(i, matrix.copy(m)));
      mesh.receiveShadow = true;
      groups[side].add(mesh);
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
  // A studio environment gives powder coat and machined lens rings broad reflections.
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
    // The work lights from 0 (off: only the fixtures light the room) to 1 (as in scene.json).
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
