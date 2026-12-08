import * as THREE from "three";

function clampByte(value) {
  return Math.max(0, Math.min(255, Number(value) || 0));
}

function byte(frame, fixture, offset) {
  return clampByte(frame?.values?.[fixture.channelStart + offset]);
}

function pairedByte(frame, fixture, coarseOffset, fineOffset) {
  return (byte(frame, fixture, coarseOffset) * 256 + byte(frame, fixture, fineOffset)) /
    65_535;
}

function outputColor(red, green, blue, white = 0) {
  const peak = Math.max(red, green, blue, white, 1);
  return [
    Math.min(1, (red + white) / peak),
    Math.min(1, (green + white) / peak),
    Math.min(1, (blue + white) / peak),
  ];
}

function disposeScene(scene, renderer) {
  const geometries = new Set();
  const materials = new Set();
  scene.traverse((object) => {
    if (object.geometry) geometries.add(object.geometry);
    const list = Array.isArray(object.material)
      ? object.material
      : object.material
        ? [object.material]
        : [];
    for (const material of list) materials.add(material);
  });
  geometries.forEach((geometry) => geometry.dispose());
  materials.forEach((material) => material.dispose());
  renderer.renderLists.dispose();
  renderer.dispose();
}

function box(width, height, depth, material, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
  mesh.position.set(x, y, z);
  return mesh;
}

function emissiveMaterial(color = 0x17232d) {
  return new THREE.MeshStandardMaterial({
    color,
    emissive: 0x000000,
    emissiveIntensity: 0,
    metalness: 0.18,
    roughness: 0.5,
  });
}

function luminous(mesh, rgb, intensity) {
  mesh.material.color.setRGB(0.025 + rgb[0] * 0.12, 0.035 + rgb[1] * 0.12, 0.045 + rgb[2] * 0.12);
  mesh.material.emissive.setRGB(...rgb);
  mesh.material.emissiveIntensity = Math.max(0, intensity) * 2.25;
}

function setFixtureIdentity(root, fixture) {
  root.name = fixture.name;
  root.userData.fixtureId = fixture.id;
  root.traverse((object) => {
    object.userData.fixtureId = fixture.id;
  });
}

function createRoom(scene, room) {
  const floorMaterial = new THREE.MeshStandardMaterial({
    color: room.floorColor ?? 0x56585b,
    metalness: 0.04,
    roughness: 0.92,
  });
  const wallMaterial = new THREE.MeshStandardMaterial({
    color: room.wallColor ?? 0x3b4145,
    metalness: 0.02,
    roughness: 0.88,
    side: THREE.DoubleSide,
  });
  const ceilingRail = new THREE.MeshStandardMaterial({
    color: room.ceilingColor ?? 0x34383d,
    metalness: 0.3,
    roughness: 0.62,
  });

  scene.add(box(room.width, 0.08, room.length, floorMaterial, 0, -0.04, 0));
  scene.add(box(room.width, room.height, 0.08, wallMaterial, 0, room.height / 2, -room.length / 2));
  scene.add(box(0.08, room.height, room.length, wallMaterial, -room.width / 2, room.height / 2, 0));
  scene.add(box(room.width * 0.76, room.height * 0.72, 0.04, wallMaterial, -0.08, room.height * 0.36, -room.length / 2 + 0.07));

  for (let z = -room.length / 2 + 0.35; z < room.length / 2; z += 1.55) {
    scene.add(box(room.width, 0.025, 0.025, ceilingRail, 0, room.height - 0.045, z));
  }
  for (let x = -room.width / 2; x <= room.width / 2; x += room.width / 2) {
    scene.add(box(0.025, 0.025, room.length, ceilingRail, x, room.height - 0.08, 0));
  }

  const gridMaterial = new THREE.LineBasicMaterial({
    color: 0x7d929d,
    transparent: true,
    opacity: 0.16,
  });
  const points = [];
  for (let x = -room.width / 2; x <= room.width / 2; x += 1) {
    points.push(new THREE.Vector3(x, 0.006, -room.length / 2), new THREE.Vector3(x, 0.006, room.length / 2));
  }
  for (let z = -room.length / 2; z <= room.length / 2; z += 1) {
    points.push(new THREE.Vector3(-room.width / 2, 0.006, z), new THREE.Vector3(room.width / 2, 0.006, z));
  }
  scene.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(points), gridMaterial));
}

function selectionMarker(fixture) {
  const material = new THREE.MeshBasicMaterial({
    color: 0x35e6ff,
    transparent: true,
    opacity: 0.78,
    side: THREE.DoubleSide,
    depthTest: false,
  });
  if (fixture.kind === "pixels") {
    const marker = new THREE.Mesh(new THREE.PlaneGeometry(fixture.length, 0.075), material);
    marker.rotation.x = -Math.PI / 2;
    marker.position.set(0, 0.018, 0);
    return marker;
  }
  const marker = new THREE.Mesh(new THREE.RingGeometry(0.18, 0.23, 24), material);
  marker.rotation.x = -Math.PI / 2;
  marker.position.set(0, 0.018, 0);
  return marker;
}

function anchorFixture(scene, fixture) {
  const root = new THREE.Group();
  root.position.fromArray(fixture.pose.position);
  root.userData.fixtureId = fixture.id;
  scene.add(root);
  const marker = selectionMarker(fixture);
  marker.position.set(fixture.pose.position[0], 0.018, fixture.pose.position[2]);
  marker.userData.fixtureId = fixture.id;
  scene.add(marker);
  return { root, marker };
}

function createMoverVisual(scene, fixture) {
  const { root, marker } = anchorFixture(scene, fixture);
  const dark = new THREE.MeshStandardMaterial({ color: 0x232b31, metalness: 0.42, roughness: 0.5 });
  root.add(box(0.42, 0.055, 0.3, dark, 0, -0.36, 0));
  root.add(box(0.055, 0.28, 0.06, dark, -0.2, -0.2, 0));
  root.add(box(0.055, 0.28, 0.06, dark, 0.2, -0.2, 0));

  const motion = new THREE.Group();
  const body = box(0.38, 0.3, 0.48, dark, 0, -0.13, 0);
  motion.add(body);
  root.add(motion);
  const spot = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.035, 20), emissiveMaterial());
  spot.rotation.x = Math.PI / 2;
  spot.position.set(0, -0.11, 0.265);
  motion.add(spot);
  const washes = [-0.16, 0.16].flatMap((x) =>
    [-0.06, 0.06].map((y) => {
      const lens = new THREE.Mesh(
        new THREE.SphereGeometry(0.045, 12, 8),
        emissiveMaterial(),
      );
      lens.position.set(x, y - 0.13, 0.25);
      motion.add(lens);
      return lens;
    }),
  );
  const pool = new THREE.Mesh(
    new THREE.CircleGeometry(0.78, 24),
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  pool.rotation.x = -Math.PI / 2;
  pool.position.set(fixture.pose.position[0], 0.012, fixture.pose.position[2] + 1.25);
  scene.add(pool);
  setFixtureIdentity(root, fixture);
  return { fixture, root, marker, motion, spot, washes, pool };
}

function createBallVisual(scene, fixture) {
  const { root, marker } = anchorFixture(scene, fixture);
  const metal = new THREE.MeshStandardMaterial({ color: 0x20272c, metalness: 0.48, roughness: 0.42 });
  root.add(box(0.36, 0.045, 0.27, metal, 0, -0.31, 0));
  root.add(box(0.055, 0.26, 0.055, metal, -0.17, -0.2, 0));
  root.add(box(0.055, 0.26, 0.055, metal, 0.17, -0.2, 0));
  const motion = new THREE.Group();
  motion.add(new THREE.Mesh(new THREE.SphereGeometry(0.2, 18, 12), metal));
  motion.position.y = -0.12;
  root.add(motion);
  const lenses = Array.from({ length: 10 }, (_, index) => {
    const angle = (index / 10) * Math.PI * 2;
    const direction = new THREE.Vector3(Math.sin(angle), (index % 3 - 1) * 0.42, Math.cos(angle)).normalize();
    const lens = new THREE.Mesh(new THREE.SphereGeometry(0.043, 10, 7), emissiveMaterial());
    lens.position.copy(direction).multiplyScalar(0.195);
    motion.add(lens);
    return lens;
  });
  const pool = new THREE.Mesh(
    new THREE.CircleGeometry(0.66, 24),
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  pool.rotation.x = -Math.PI / 2;
  pool.position.set(fixture.pose.position[0], 0.014, fixture.pose.position[2] + 0.75);
  scene.add(pool);
  setFixtureIdentity(root, fixture);
  return { fixture, root, marker, motion, lenses, pool };
}

function createPanelVisual(scene, fixture, kind) {
  const { root, marker } = anchorFixture(scene, fixture);
  const shell = new THREE.MeshStandardMaterial({
    color: 0x252d33,
    metalness: 0.38,
    roughness: 0.48,
  });
  const width = kind === "uv" ? 0.72 : 0.68;
  root.add(box(width, 0.42, 0.12, shell));
  const lensCount = kind === "uv" ? 1 : 4;
  const lenses = Array.from({ length: lensCount }, (_, index) => {
    const lens = new THREE.Mesh(
      new THREE.BoxGeometry(lensCount === 1 ? width * 0.82 : 0.13, 0.1, 0.025),
      emissiveMaterial(),
    );
    lens.position.set(lensCount === 1 ? 0 : (index - 1.5) * 0.145, 0, 0.074);
    root.add(lens);
    return lens;
  });
  const halo = new THREE.Mesh(
    new THREE.RingGeometry(0.2, 0.26, 24),
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  halo.position.z = 0.08;
  root.add(halo);
  setFixtureIdentity(root, fixture);
  return { fixture, root, marker, lenses, halo, kind };
}

function createHazerVisual(scene, fixture) {
  const { root, marker } = anchorFixture(scene, fixture);
  const shell = new THREE.MeshStandardMaterial({ color: 0x293136, metalness: 0.34, roughness: 0.57 });
  root.add(box(0.38, 0.48, 0.4, shell, 0, 0.24, 0));
  root.add(box(0.18, 0.12, 0.21, shell, 0, 0.46, 0.05));
  const plumeMaterial = new THREE.MeshBasicMaterial({
    color: 0xb9d9dc,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const plume = new THREE.Mesh(new THREE.SphereGeometry(0.62, 18, 10), plumeMaterial);
  plume.scale.set(0.7, 0.42, 1);
  plume.position.set(0, 0.63, 0.55);
  root.add(plume);
  setFixtureIdentity(root, fixture);
  return { fixture, root, marker, plume };
}

function createPixelVisual(scene, fixture) {
  const { root, marker } = anchorFixture(scene, fixture);
  const shell = new THREE.MeshStandardMaterial({ color: 0x39434a, metalness: 0.38, roughness: 0.48 });
  root.add(box(fixture.length, 0.035, 0.08, shell));
  // Exaggerate the emitter depth so a single edited pixel reads at overlay size.
  const lensHeight = 0.085;
  const geometry = new THREE.BoxGeometry(
    (fixture.length / fixture.pixels) * 0.92,
    0.08,
    0.34,
  );
  const material = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const pixels = new THREE.InstancedMesh(geometry, material, fixture.pixels);
  pixels.instanceMatrix.setUsage(THREE.StaticDrawUsage);
  const matrix = new THREE.Matrix4();
  for (let index = 0; index < fixture.pixels; index++) {
    matrix.makeTranslation(
      ((index + 0.5) / fixture.pixels - 0.5) * fixture.length,
      lensHeight,
      0,
    );
    pixels.setMatrixAt(index, matrix);
  }
  pixels.instanceColor = new THREE.InstancedBufferAttribute(
    new Float32Array(fixture.pixels * 3),
    3,
  );
  pixels.instanceColor.setUsage(THREE.DynamicDrawUsage);
  root.add(pixels);
  const sample = new THREE.Object3D();
  sample.position.set(
    -fixture.length / 2 + fixture.length / (fixture.pixels * 2),
    lensHeight,
    0,
  );
  root.add(sample);
  setFixtureIdentity(root, fixture);
  return { fixture, root, marker, pixels, sample };
}

function buildVisuals(scene, patch) {
  return patch.fixtures.map((fixture) => {
    if (fixture.kind === "mover") return createMoverVisual(scene, fixture);
    if (fixture.kind === "ball") return createBallVisual(scene, fixture);
    if (fixture.kind === "uv") return createPanelVisual(scene, fixture, "uv");
    if (fixture.kind === "strobe") return createPanelVisual(scene, fixture, "strobe");
    if (fixture.kind === "haze") return createHazerVisual(scene, fixture);
    if (fixture.kind === "pixels") return createPixelVisual(scene, fixture);
    throw new Error(`Unsupported garage fixture ${fixture.kind}`);
  });
}

function updateVisual(visual, frame, selectedFixtureId) {
  const { fixture } = visual;
  visual.marker.visible = selectedFixtureId === fixture.id;

  if (fixture.kind === "mover") {
    const pan = pairedByte(frame, fixture, 0, 1);
    const tilt = pairedByte(frame, fixture, 2, 3);
    visual.motion.rotation.y = (pan - 0.5) * Math.PI * 1.45;
    visual.motion.rotation.x = (tilt - 0.5) * Math.PI * 0.7;
    const spotLevel = byte(frame, fixture, 5) / 255;
    luminous(visual.spot, [1, 0.96, 0.84], spotLevel);
    const wash = outputColor(
      byte(frame, fixture, 15) / 255,
      byte(frame, fixture, 16) / 255,
      byte(frame, fixture, 17) / 255,
      byte(frame, fixture, 18) / 255,
    );
    const washLevel = byte(frame, fixture, 13) / 255;
    visual.washes.forEach((lens) => luminous(lens, wash, washLevel));
    visual.pool.material.color.setRGB(...wash);
    visual.pool.material.opacity = washLevel * Math.max(...wash) * 0.22;
  } else if (fixture.kind === "ball") {
    const pan = pairedByte(frame, fixture, 0, 1);
    const tilt = pairedByte(frame, fixture, 2, 3);
    visual.motion.rotation.y = (pan - 0.5) * Math.PI * 1.55;
    visual.motion.rotation.x = (tilt - 0.5) * Math.PI * 0.65;
    const master = byte(frame, fixture, 5) / 255;
    let peak = 0;
    let red = 0;
    let green = 0;
    let blue = 0;
    visual.lenses.forEach((lens, index) => {
      const offset = 7 + index * 4;
      const rgb = outputColor(
        byte(frame, fixture, offset) / 255,
        byte(frame, fixture, offset + 1) / 255,
        byte(frame, fixture, offset + 2) / 255,
        byte(frame, fixture, offset + 3) / 255,
      );
      const level = master * Math.max(...rgb);
      luminous(lens, rgb, level);
      peak += level;
      red += rgb[0] * level;
      green += rgb[1] * level;
      blue += rgb[2] * level;
    });
    const average = peak ? [red / peak, green / peak, blue / peak] : [0, 0, 0];
    visual.pool.material.color.setRGB(...average);
    visual.pool.material.opacity = Math.min(0.24, peak * 0.025);
  } else if (fixture.kind === "uv") {
    const level = byte(frame, fixture, 0) / 255;
    luminous(visual.lenses[0], [0.34, 0.015, 1], level);
    visual.halo.material.color.setRGB(0.34, 0.015, 1);
    visual.halo.material.opacity = (byte(frame, fixture, 1) / 255) * 0.3;
  } else if (fixture.kind === "strobe") {
    const red = byte(frame, fixture, 0) / 255;
    const green = byte(frame, fixture, 1) / 255;
    const blue = byte(frame, fixture, 2) / 255;
    const warm = byte(frame, fixture, 3) / 255;
    const cold = byte(frame, fixture, 4) / 255;
    visual.lenses.forEach((lens, index) => {
      const rgb = index < 2 ? [red, green, blue] : [warm + cold * 0.8, warm * 0.8 + cold, warm * 0.55 + cold];
      luminous(lens, rgb, Math.max(...rgb));
    });
    const frost = byte(frame, fixture, 6) / 255;
    visual.halo.material.color.setRGB(1, 0.94, 0.82);
    visual.halo.scale.setScalar(1 + frost * 0.65);
    visual.halo.material.opacity = (byte(frame, fixture, 5) / 255) * 0.2 + frost * 0.09;
  } else if (fixture.kind === "haze") {
    const pump = byte(frame, fixture, 0) / 255;
    const fan = byte(frame, fixture, 1) / 255;
    visual.plume.material.opacity = pump * 0.16;
    visual.plume.scale.set(0.45 + fan * 0.45, 0.28 + pump * 0.28, 0.72 + fan * 0.6);
  } else if (fixture.kind === "pixels") {
    const color = new THREE.Color();
    for (let pixel = 0; pixel < fixture.pixels; pixel++) {
      const offset = pixel * 4;
      const white = byte(frame, fixture, offset + 3) / 255;
      color.setRGB(
        0.035 + byte(frame, fixture, offset) / 255 * 1.4 + white,
        0.045 + byte(frame, fixture, offset + 1) / 255 * 1.4 + white,
        0.055 + byte(frame, fixture, offset + 2) / 255 * 1.4 + white,
      );
      visual.pixels.setColorAt(pixel, color);
    }
    visual.pixels.instanceColor.needsUpdate = true;
  }
}

function projectSample(sample, camera, canvas) {
  sample.updateWorldMatrix(true, false);
  const projected = new THREE.Vector3().setFromMatrixPosition(sample.matrixWorld).project(camera);
  const x = (projected.x + 1) / 2;
  const y = (1 - projected.y) / 2;
  canvas.dataset.sampleX = x.toFixed(6);
  canvas.dataset.sampleY = y.toFixed(6);
  canvas.dataset.sampleCanvasX = String(Math.round(x * canvas.width));
  canvas.dataset.sampleCanvasY = String(Math.round(y * canvas.height));
}

export function createGarageRenderer(
  canvas,
  patch,
  { onSelectFixture, onStatus } = {},
) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: false,
    antialias: false,
    depth: true,
    powerPreference: "low-power",
    preserveDrawingBuffer: true,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setClearColor(0x071019, 1);
  renderer.info.autoReset = true;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x071019);
  scene.add(new THREE.HemisphereLight(0xd9edf5, 0x1e252b, 1.8));
  const key = new THREE.DirectionalLight(0xe7f4f8, 2.4);
  key.position.set(5, 8, 5);
  scene.add(key);
  createRoom(scene, patch.room);
  const visuals = buildVisuals(scene, patch);
  const rowOne = visuals.find((visual) => visual.fixture.id === "strip1");
  const camera = new THREE.OrthographicCamera(-8, 8, 5, -5, 0.1, 60);
  camera.position.set(7.4, 6.2, 10.5);
  camera.up.set(0, 1, 0);
  camera.lookAt(0, 0.9, -0.85);
  let lastState = null;
  let disposed = false;
  let contextLost = false;
  let observer;
  let cachedWidth = 0;
  let cachedHeight = 0;
  let cachedRatio = 0;

  canvas.dataset.engine = `three.js r${THREE.REVISION}`;
  canvas.dataset.webgl = "ready";
  canvas.dataset.sampleFixture = "strip1";
  canvas.dataset.samplePixel = "0";
  canvas.dataset.sampleChannel = String(
    rowOne?.fixture.channelStart ?? "",
  );

  function resize() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width <= 0 || height <= 0) {
      cachedWidth = 0;
      cachedHeight = 0;
      cachedRatio = 0;
      return null;
    }
    const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
    if (
      width === cachedWidth &&
      height === cachedHeight &&
      ratio === cachedRatio
    ) {
      return false;
    }
    cachedWidth = width;
    cachedHeight = height;
    cachedRatio = ratio;
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false);
    const viewHeight = Math.max(patch.room.height * 3.3, patch.room.length * 0.76);
    const viewWidth = viewHeight * (width / height);
    camera.left = -viewWidth / 2;
    camera.right = viewWidth / 2;
    camera.top = viewHeight / 2;
    camera.bottom = -viewHeight / 2;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
    return true;
  }

  function draw(next) {
    if (disposed || contextLost || !next) return false;
    lastState = next;
    if (resize() === null) return false;
    for (const visual of visuals) {
      updateVisual(visual, next.frame, next.selectedFixtureId);
    }
    scene.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);
    renderer.render(scene, camera);
    if (rowOne?.sample) {
      projectSample(rowOne.sample, camera, canvas);
      canvas.dataset.sampleRgbw = [0, 1, 2, 3]
        .map((offset) => byte(next.frame, rowOne.fixture, offset))
        .join(",");
    }
    canvas.dataset.renderFrame = String(
      Number(canvas.dataset.renderFrame ?? 0) + 1,
    );
    return true;
  }

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  function selectAt(event) {
    if (!onSelectFixture || contextLost) return;
    const bounds = canvas.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    pointer.set(
      ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
      -((event.clientY - bounds.top) / bounds.height) * 2 + 1,
    );
    raycaster.setFromCamera(pointer, camera);
    const hit = raycaster.intersectObjects(
      visuals.map((visual) => visual.root),
      true,
    )[0];
    if (hit?.object.userData.fixtureId) onSelectFixture(hit.object.userData.fixtureId);
  }

  function handleLost(event) {
    event.preventDefault();
    contextLost = true;
    canvas.dataset.webgl = "lost";
    onStatus?.("lost", "WebGL context was lost. The last mixer values remain available below.");
  }

  function handleRestored() {
    contextLost = false;
    canvas.dataset.webgl = "restored";
    onStatus?.("restored", "");
    draw(lastState);
  }

  canvas.addEventListener("pointerup", selectAt);
  canvas.addEventListener("webglcontextlost", handleLost);
  canvas.addEventListener("webglcontextrestored", handleRestored);
  if (typeof ResizeObserver === "function") {
    observer = new ResizeObserver(() => {
      if (lastState && resize() === true) draw(lastState);
    });
    observer.observe(canvas);
  }

  resize();
  onStatus?.("ready", "");

  return {
    render(next) {
      return draw(next);
    },
    resize() {
      if (lastState) draw(lastState);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      observer?.disconnect();
      canvas.removeEventListener("pointerup", selectAt);
      canvas.removeEventListener("webglcontextlost", handleLost);
      canvas.removeEventListener("webglcontextrestored", handleRestored);
      disposeScene(scene, renderer);
    },
  };
}
