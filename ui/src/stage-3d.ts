// Draws the scene of the Visualizer with three.js. Only Visualizer3D.tsx loads this file, with import(), so a desk in 2D never loads three.js (VISUALIZER-LIVE).
import * as THREE from "three";
import { ANGLE, eyeOf, floorOf, sceneOf, type Beam, type Face, type Lens, type Look, type Part, type Shining, type Stand } from "./stage-scene";

// The colours of the engine go to the screen as they are.
THREE.ColorManagement.enabled = false;

const [ROOM, FLOOR, BODY] = [0x0f0e0c, 0x2c2925, 0x6e685e];
const UP = new THREE.Vector3(0, 1, 0);
const RIGHT = new THREE.Vector3(1, 0, 0);

const [place, turn, by, move, scale] = [new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Vector3()];

/** The matrix of `part`. The next call uses the same one. */
function matrixOf({ at, pan, tilt, offset, size }: Part, around = 0, out = 0): THREE.Matrix4 {
  place.makeTranslation(...at);
  place.multiply(turn.makeRotationAxis(UP, pan)).multiply(by.makeRotationAxis(RIGHT, tilt)).multiply(move.makeTranslation(...offset));
  if (out !== 0) place.multiply(turn.makeRotationAxis(UP, around)).multiply(by.makeRotationAxis(RIGHT, out));
  return place.scale(scale.set(...size));
}

/** All parts of one shape, in one draw. `put` shows `parts`, and `paint` gives the numbers of each one after its matrix. */
function many<P extends Part>(scene: THREE.Scene, geometry: THREE.BufferGeometry, material: THREE.Material, paint: (mesh: THREE.InstancedMesh, part: P, at: number) => void, turned: (part: P) => THREE.Matrix4 = matrixOf) {
  let mesh: THREE.InstancedMesh | undefined;
  const drop = () => {
    if (!mesh) return;
    scene.remove(mesh);
    mesh.geometry.dispose();
    mesh.dispose();
  };
  const withRoom = (count: number): THREE.InstancedMesh => {
    if (mesh && mesh.instanceMatrix.count >= count) return mesh;
    drop();
    const room = Math.max(16, 2 * count);
    mesh = new THREE.InstancedMesh(geometry.clone(), material, room);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(room * 3).fill(1), 3);
    mesh.geometry.setAttribute("gobo", new THREE.InstancedBufferAttribute(new Float32Array(room * 2), 2));
    mesh.frustumCulled = false;
    scene.add(mesh);
    return mesh;
  };
  return {
    put(parts: readonly P[]) {
      const shown = withRoom(parts.length);
      shown.count = parts.length;
      parts.forEach((part, at) => {
        shown.setMatrixAt(at, turned(part));
        paint(shown, part, at);
      });
      for (const numbers of [shown.instanceMatrix, shown.instanceColor, shown.geometry.getAttribute("gobo")]) if (numbers) numbers.needsUpdate = true;
    },
    dispose() {
      drop();
      geometry.dispose();
      material.dispose();
    },
  };
}

const paintLens = (mesh: THREE.InstancedMesh, { rgb }: Lens, at: number) => void mesh.instanceColor?.setXYZ(at, ...rgb);

/** The light in the air: strong where the eye looks through the middle of the cone, and weaker to its end. A gobo cuts it into rays. */
const beamMaterial = () =>
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute vec2 gobo;
      varying vec3 colour, out_, eye;
      varying vec2 pattern;
      varying float along, around;
      void main() {
        around = uv.x * 6.2831853;
        along = position.y;
        colour = instanceColor;
        pattern = gobo;
        mat4 m = modelMatrix * instanceMatrix;
        vec3 side = vec3(sin(around), -length(m[0].xyz) / length(m[1].xyz), cos(around));
        out_ = mat3(normalize(m[0].xyz), normalize(m[1].xyz), normalize(m[2].xyz)) * side;
        vec4 world = m * vec4(position, 1.0);
        eye = cameraPosition - world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: `
      varying vec3 colour, out_, eye;
      varying vec2 pattern;
      varying float along, around;
      void main() {
        float middle = pow(abs(dot(normalize(out_), normalize(eye))), 1.5);
        float rays = pattern.x > 0.0 ? smoothstep(-0.2, 0.2, sin(pattern.x * (around + pattern.y))) : 1.0;
        gl_FragColor = vec4(1.6 * colour * middle * rays * pow(1.0 - along, 1.4), 1.0);
      }`,
  });

/** The lit sides of the pixel panels: one texture for each, with one texel for each pixel. */
function createFaces(scene: THREE.Scene) {
  type Shown = { mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>; texture: THREE.DataTexture; pixels: Face["pixels"]; columns: number };
  const faces = new Map<number, Shown>();
  // The first pixel is at the top left, and three.js has it at the bottom left.
  const plane = new THREE.PlaneGeometry(1, 1);
  plane.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2));
  const drop = (fixture: number, { mesh, texture }: Shown) => {
    scene.remove(mesh);
    mesh.material.dispose();
    texture.dispose();
    faces.delete(fixture);
  };
  const add = ({ fixture, pixels, columns }: Face): Shown => {
    const texture = new THREE.DataTexture(pixels, columns, pixels.length / 4 / columns);
    texture.needsUpdate = true;
    const mesh = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ map: texture }));
    mesh.matrixAutoUpdate = false;
    scene.add(mesh);
    const shown = { mesh, texture, pixels, columns };
    faces.set(fixture, shown);
    return shown;
  };
  return {
    put(next: readonly Face[]) {
      const kept = new Set(next.map(({ fixture }) => fixture));
      for (const [fixture, shown] of faces) if (!kept.has(fixture)) drop(fixture, shown);
      for (const face of next) {
        const before = faces.get(face.fixture);
        const same = before?.columns === face.columns && before.pixels.length === face.pixels.length;
        if (before && !same) drop(face.fixture, before);
        const shown = before && same ? before : add(face);
        if (shown.pixels !== face.pixels) {
          shown.pixels = face.pixels;
          shown.texture.image.data = face.pixels;
          shown.texture.needsUpdate = true;
        }
        shown.mesh.matrix.copy(matrixOf(face));
        shown.mesh.matrixWorldNeedsUpdate = true;
      }
    },
    dispose() {
      for (const [fixture, shown] of faces) drop(fixture, shown);
      plane.dispose();
    },
  };
}

export interface Stage {
  /** Draws the rig as it is at `now` ms, in the size that the canvas has on the page. True when the picture changes with the time alone, so it needs a next draw. */
  draw: (stands: readonly Stand[], lights: ReadonlyMap<number, Shining>, look: Look, now: number) => boolean;
  dispose: () => void;
}

/** The 3D picture on `canvas`, whose WebGL is `context`. */
export function createStage(canvas: HTMLCanvasElement, context: WebGL2RenderingContext): Stage {
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.setClearColor(ROOM);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(ANGLE, 1, 0.1);
  let floor: { metres: number; lines: THREE.GridHelper } | undefined;
  /** A floor of `metres` by `metres` with a line at each metre. */
  const layFloor = (metres: number) => {
    if (floor?.metres === metres) return;
    dropFloor();
    floor = { metres, lines: new THREE.GridHelper(metres, metres, FLOOR, FLOOR) };
    scene.add(floor.lines);
  };
  const dropFloor = () => {
    if (floor) scene.remove(floor.lines);
    floor?.lines.dispose();
  };
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(2, 5, 6);
  scene.add(sun, new THREE.AmbientLight(0xffffff, 0.9));
  const solids = many<Part>(scene, new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: BODY }), () => undefined);
  const lenses = many<Lens>(scene, new THREE.CylinderGeometry(0.5, 0.5, 1, 20), new THREE.MeshBasicMaterial(), paintLens);
  const beams = many<Beam>(
    scene,
    new THREE.CylinderGeometry(1, 0, 1, 32, 6, true).translate(0, 0.5, 0),
    beamMaterial(),
    (mesh, beam, at) => {
      paintLens(mesh, beam, at);
      (mesh.geometry.getAttribute("gobo") as THREE.InstancedBufferAttribute).setXY(at, beam.rays, beam.turned);
    },
    (beam) => matrixOf(beam, beam.around, beam.out),
  );
  const faces = createFaces(scene);
  const size = new THREE.Vector2();
  return {
    draw(stands, lights, look, now) {
      const [width, height] = [canvas.clientWidth, canvas.clientHeight];
      if (width === 0 || height === 0) return false;
      const ratio = Math.min(2, devicePixelRatio);
      if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio);
      if (!renderer.getSize(size).equals({ x: width, y: height })) renderer.setSize(width, height, false);
      const { eye, middle, far } = eyeOf(stands, look, width / height);
      camera.aspect = width / height;
      camera.far = far;
      camera.updateProjectionMatrix();
      camera.position.set(...eye);
      camera.lookAt(...middle);
      layFloor(floorOf(stands));
      const parts = sceneOf(stands, lights, now);
      solids.put(parts.solids);
      lenses.put(parts.lenses);
      beams.put(parts.beams);
      faces.put(parts.faces);
      renderer.render(scene, camera);
      return parts.moves;
    },
    dispose() {
      dropFloor();
      for (const each of [solids, lenses, beams, faces, renderer]) each.dispose();
      // The browser has a limit for the number of 3D pictures, so this one gives its place back now.
      renderer.forceContextLoss();
    },
  };
}
