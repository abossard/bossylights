// Draws the scene of the Visualizer with three.js. Only Visualizer3D.tsx loads this file, with import(), so a desk in 2D never loads three.js (VISUALIZER-LIVE).
import * as THREE from "three";
import type { RoomPicture } from "./engine-api";
import { FILLS, spotOf } from "./fabric/spot";
import { type RoomPart, type RoomPoint, samePart } from "./kit/index";
import { ANGLE, depthOf, type Extent, eyeOf, type Look, pixelAt, roomExtent } from "./stage-camera";
import { sceneOf, thingsOf, trussesOf, type Beam, type Face, type Lens, type Part, type Shining, type Solid, type Stand, type Thing, type Tube } from "./stage-scene";
import { paintSegments, sameSides, sidesOf } from "./stage-strips";
import { ROOM_SIDES } from "./stage-text";

// The colours of the engine go to the screen as they are.
THREE.ColorManagement.enabled = false;

const [ROOM, SIDE, FLOOR, THING, BODY, PAPER] = [0x0f0e0c, 0x181613, 0x2c2925, 0x47423a, 0x6e685e, 0xf4efe6];
/** The width of the edge around a selected fixture, in px. */
const EDGE = 1.5;
/** How far beside a strip or a panel a press finds it, in px: the nearest one first. */
const BESIDE = [2, 4, 6, 8];
/** How far the eye sees behind its target, in m. A place is at most 100 m from the middle of the room on each axis. */
const FAR = 400;
const UP = new THREE.Vector3(0, 1, 0);
const RIGHT = new THREE.Vector3(1, 0, 0);
/** Half of the length of the lines that show a point of Measure, in m. */
const CROSS = 0.1;
/** A box of 1 m around its middle, as each solid has it before its size. */
const UNIT = new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));

const [place, stood, angles, turn, by, move, scale] = [new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Euler(), new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Vector3()];

/** The matrix of `part`. The next call uses the same one. */
function matrixOf({ stand, at, pan, tilt, offset, size }: Solid, around = 0, out = 0): THREE.Matrix4 {
  const [x, y, z] = stand.turn;
  // Around Z first, then around X, then around Y.
  stood.makeRotationFromEuler(angles.set(x, y, z, "YXZ")).setPosition(...stand.at);
  place.makeTranslation(...at).premultiply(stood);
  place.multiply(turn.makeRotationAxis(UP, pan)).multiply(by.makeRotationAxis(RIGHT, tilt)).multiply(move.makeTranslation(...offset));
  if (out !== 0) place.multiply(turn.makeRotationAxis(UP, around)).multiply(by.makeRotationAxis(RIGHT, out));
  return place.scale(scale.set(...size));
}

/** All parts of one shape, in one draw. `put` shows `parts`, and `paint` gives the numbers of each one after its matrix. */
function many<P extends Solid>(scene: THREE.Scene, geometry: THREE.BufferGeometry, material: THREE.Material, paint: (mesh: THREE.InstancedMesh, part: P, at: number) => void, turned: (part: P) => THREE.Matrix4 = matrixOf) {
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
    mesh.geometry.setAttribute("shape", new THREE.InstancedBufferAttribute(new Float32Array(room * 3), 3));
    mesh.frustumCulled = false;
    scene.add(mesh);
    return mesh;
  };
  let shows: readonly P[] = [];
  return {
    put(parts: readonly P[]) {
      const shown = withRoom(parts.length);
      shows = parts;
      shown.count = parts.length;
      // three.js calculates the sphere again when a ray needs it.
      shown.boundingSphere = null;
      parts.forEach((part, at) => {
        shown.setMatrixAt(at, turned(part));
        paint(shown, part, at);
      });
      for (const numbers of [shown.instanceMatrix, shown.instanceColor, shown.geometry.getAttribute("shape")]) if (numbers) numbers.needsUpdate = true;
    },
    /** The nearest part that `ray` meets, and where. */
    hit(ray: THREE.Raycaster): { part: P; point: THREE.Vector3; distance: number } | undefined {
      const [first] = mesh ? ray.intersectObject(mesh) : [];
      const part = first?.instanceId === undefined ? undefined : shows[first.instanceId];
      return first && part && { part, point: first.point, distance: first.distance };
    },
    dispose() {
      drop();
      geometry.dispose();
      material.dispose();
    },
  };
}

const paintLens = (mesh: THREE.InstancedMesh, { rgb }: Lens, at: number) => void mesh.instanceColor?.setXYZ(at, ...rgb);

/** A texture with room for `rows` matrices, 1 in each row, so that a shader reads any number of them. */
const matrices = (rows: number) => new THREE.DataTexture(new Float32Array(16 * rows), 4, rows, THREE.RGBAFormat, THREE.FloatType);

/** What stops a beam: the least and the most X, Y and Z of the room, and its walls and booths. Each row of `things` is a matrix that turns a point of the room into a point of a box from -0.5 to 0.5. */
const createStops = () => ({
  least: { value: new THREE.Vector3() },
  most: { value: new THREE.Vector3() },
  things: { value: matrices(1) },
  count: { value: 0 },
});

/**
 * The brightest light wins in each point, as in the mockup. The sum of many dim beams would be 1 white area, and that of orange on orange would be yellow.
 * This rule ignores the alpha, so the colour has it already.
 */
const BRIGHTEST = { transparent: true, depthWrite: false, side: THREE.DoubleSide, premultipliedAlpha: true, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation } as const;
/** The light comes on top of the colour of the room, so dim light shows too. */
const ON_ROOM = `gl_FragColor.rgb += min(1.0, 20.0 * max(max(gl_FragColor.r, gl_FragColor.g), gl_FragColor.b)) * vec3(${new THREE.Color().setHex(ROOM, THREE.LinearSRGBColorSpace).toArray().map((part) => part.toFixed(4)).join(", ")});`;

/**
 * The light in the air: strong where the eye looks through the middle of the cone, and weaker to its end. A frost makes its edge soft.
 * It stops at the first side of the room, wall or booth between the lens and the point. A side stops only the light of a lens in the room, and a wall or booth only that of a lens outside it.
 */
const beamMaterial = (stops: ReturnType<typeof createStops>) =>
  new THREE.ShaderMaterial({
    ...BRIGHTEST,
    uniforms: { ...stops },
    vertexShader: `
      attribute vec3 shape;
      varying vec3 colour, out_, eye, lens, at;
      varying float along, soft;
      void main() {
        float around = uv.x * 6.2831853;
        along = position.y;
        colour = instanceColor;
        soft = shape.x;
        mat4 m = modelMatrix * instanceMatrix;
        vec3 side = vec3(sin(around), -length(m[0].xyz) / length(m[1].xyz), cos(around));
        out_ = mat3(normalize(m[0].xyz), normalize(m[1].xyz), normalize(m[2].xyz)) * side;
        vec4 world = m * vec4(position, 1.0);
        eye = cameraPosition - world.xyz;
        lens = m[3].xyz;
        at = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: `
      uniform vec3 least, most;
      uniform highp sampler2D things;
      uniform int count;
      varying vec3 colour, out_, eye, lens, at;
      varying float along, soft;
      bool stops() {
        bool inside = all(greaterThan(lens, least)) && all(lessThan(lens, most));
        if (inside && (any(lessThan(at, least)) || any(greaterThan(at, most)))) return true;
        for (int i = 0; i < count; i++) {
          mat4 box = mat4(texelFetch(things, ivec2(0, i), 0), texelFetch(things, ivec2(1, i), 0), texelFetch(things, ivec2(2, i), 0), texelFetch(things, ivec2(3, i), 0));
          vec3 from = (box * vec4(lens, 1.0)).xyz;
          vec3 way = (box * vec4(at, 1.0)).xyz - from;
          way += vec3(equal(way, vec3(0.0))) * 1e-6;
          vec3 one = (-0.5 - from) / way;
          vec3 other = (0.5 - from) / way;
          vec3 first = min(one, other);
          vec3 last = max(one, other);
          float enters = max(max(first.x, first.y), first.z);
          float leaves = min(min(last.x, last.y), last.z);
          if (enters > 0.0 && enters < leaves && enters < 0.999) return true;
        }
        return false;
      }
      void main() {
        if (stops()) discard;
        float middle = pow(abs(dot(normalize(out_), normalize(eye))), 1.5 + 3.0 * soft);
        gl_FragColor = vec4(1.6 * colour * middle * pow(1.0 - along, 1.4), 1.0);
        ${ON_ROOM}
      }`,
  });

/** The cells on a side of a spot, so that it can go over the corner between the floor and a wall. */
const CELLS = 16;
/** The spot of each beam on the first side, wall or booth that it meets, with the picture of its gobo. */
function createSpots(scene: THREE.Scene, stops: ReturnType<typeof createStops>) {
  type Spot = THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  const spots: Spot[] = [];
  const [from, way, start, by] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const thing = new THREE.Matrix4();
  const add = (): Spot => {
    const map = new THREE.CanvasTexture(document.createElement("canvas"));
    const material = new THREE.MeshBasicMaterial({ ...BRIGHTEST, map });
    material.onBeforeCompile = (shader) => { shader.fragmentShader = shader.fragmentShader.replace("#include <premultiplied_alpha_fragment>", `#include <premultiplied_alpha_fragment>\n${ON_ROOM}`); };
    const spot = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, CELLS, CELLS), material);
    spot.frustumCulled = false;
    scene.add(spot);
    spots.push(spot);
    return spot;
  };
  /** How far it is from `from` along `way` to the first thing that stops the light, in lengths of `way`. */
  const farOf = () => {
    let far = Infinity;
    for (const axis of [0, 1, 2] as const) {
      const step = way.getComponent(axis);
      if (step !== 0) far = Math.min(far, ((step > 0 ? stops.most : stops.least).value.getComponent(axis) - from.getComponent(axis)) / step);
    }
    for (let row = 0; row < stops.count.value; row++) {
      thing.fromArray(stops.things.value.image.data as Float32Array, 16 * row);
      start.copy(from).applyMatrix4(thing);
      by.copy(from).add(way).applyMatrix4(thing).sub(start);
      let [enters, leaves] = [-Infinity, Infinity];
      for (const axis of [0, 1, 2] as const) {
        const [at, step] = [start.getComponent(axis), by.getComponent(axis) || 1e-6];
        const [one, other] = [(-0.5 - at) / step, (0.5 - at) / step];
        enters = Math.max(enters, Math.min(one, other));
        leaves = Math.min(leaves, Math.max(one, other));
      }
      if (enters > 0 && enters < leaves) far = Math.min(far, enters);
    }
    return far;
  };
  return {
    put(beams: readonly Beam[]) {
      beams.forEach((beam, at) => {
        const spot = spots[at] ?? add();
        const matrix = matrixOf({ ...beam, size: [1, 1, 1] }, beam.around, beam.out);
        from.setFromMatrixPosition(matrix);
        const [half, sin, cos] = [beam.wide / FILLS, Math.sin(beam.look.turned), Math.cos(beam.look.turned)];
        const { position, uv } = spot.geometry.attributes as Record<"position" | "uv", THREE.BufferAttribute>;
        spot.visible = true;
        for (let corner = 0; corner < position.count; corner++) {
          const [x, z] = [(2 * uv.getX(corner) - 1) * half, (2 * uv.getY(corner) - 1) * half];
          way.set(x * cos - z * sin, beam.size[1], x * sin + z * cos).applyMatrix4(matrix).sub(from);
          const far = farOf();
          // A lens outside the room gives no spot.
          if (!(far > 0)) spot.visible = false;
          // A bit before the surface, so that the surface does not hide it.
          way.multiplyScalar(far * 0.997).add(from);
          position.setXYZ(corner, way.x, way.y, way.z);
        }
        position.needsUpdate = true;
        const picture = spotOf(beam.look, beam.spot.map((part) => part * 255));
        const { map } = spot.material;
        if (map && map.image !== picture) {
          map.image = picture;
          map.needsUpdate = true;
        }
      });
      for (const spot of spots.slice(beams.length)) spot.visible = false;
    },
    dispose() {
      for (const spot of spots) {
        scene.remove(spot);
        spot.geometry.dispose();
        spot.material.map?.dispose();
        spot.material.dispose();
      }
    },
  };
}

/** Draws the segments as they are. A row that is less than 2 px high shows 2 px high: a real strip is 10 mm wide, and from the front of a room this is less than 1 px. `view` is the size of the picture in px. */
const faceMaterial = (map: THREE.Texture, view: { value: THREE.Vector2 }) =>
  new THREE.ShaderMaterial({
    uniforms: { map: { value: map }, view },
    vertexShader: `
      attribute float middle;
      uniform vec2 view;
      varying vec2 place;
      void main() {
        place = uv;
        mat4 seen = projectionMatrix * modelViewMatrix;
        gl_Position = seen * vec4(position, 1.0);
        vec4 center = seen * vec4(position.x, middle, position.z, 1.0);
        if (gl_Position.w > 0.0 && center.w > 0.0) {
          vec2 away = (gl_Position.xy / gl_Position.w - center.xy / center.w) * view / 2.0;
          float px = length(away);
          if (px < 1.0 && px > 0.0001) gl_Position.xy += away * (1.0 / px - 1.0) * 2.0 / view * gl_Position.w;
        }
      }`,
    fragmentShader: `
      uniform sampler2D map;
      varying vec2 place;
      void main() {
        gl_FragColor = vec4(texture2D(map, place).rgb, 1.0);
      }`,
  });

/** The lit sides of the strips and panels: one texture for each, with one texel for each segment. `view` is the size of the picture in px. */
function createFaces(scene: THREE.Scene, view: { value: THREE.Vector2 }) {
  type Shown = Pick<Face, "form" | "light" | "shows"> & { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>; texture: THREE.DataTexture; texels: Uint8Array<ArrayBuffer> };
  const faces = new Map<number, Shown>();
  const drop = (fixture: number, { mesh, texture }: Shown) => {
    scene.remove(mesh);
    mesh.geometry.dispose();
    mesh.material.dispose();
    texture.dispose();
    faces.delete(fixture);
  };
  /** The texture has the same bytes at each change, so it must go to the graphics card again. */
  const paint = ({ texels, texture }: Shown, { form, light, shows }: Face) => {
    paintSegments(texels, form, light, shows ?? (() => true));
    texture.needsUpdate = true;
  };
  const add = (face: Face): Shown => {
    const { fixture, form, light, shows } = face;
    const texels = new Uint8Array(4 * form.segments * form.rows);
    const texture = new THREE.DataTexture(texels, form.segments, form.rows);
    const { corners, places, middles, triangles } = sidesOf(form);
    const geometry = new THREE.BufferGeometry().setIndex(triangles);
    for (const [name, numbers, size] of [["position", corners, 3], ["uv", places, 2], ["middle", middles, 1]] as const) geometry.setAttribute(name, new THREE.Float32BufferAttribute(numbers, size));
    const mesh = new THREE.Mesh(geometry, faceMaterial(texture, view));
    mesh.matrixAutoUpdate = false;
    scene.add(mesh);
    const shown = { mesh, texture, texels, form, light, shows };
    paint(shown, face);
    faces.set(fixture, shown);
    return shown;
  };
  return {
    put(next: readonly Face[]) {
      const kept = new Set(next.map(({ fixture }) => fixture));
      for (const [fixture, shown] of faces) if (!kept.has(fixture)) drop(fixture, shown);
      for (const face of next) {
        const before = faces.get(face.fixture);
        const same = before !== undefined && sameSides(before.form, face.form);
        if (before && !same) drop(face.fixture, before);
        const shown = before && same ? before : add(face);
        const { form, light, shows } = face;
        if (shown.form !== form || shown.light !== light || shown.shows !== shows) {
          Object.assign(shown, { form, light, shows });
          paint(shown, face);
        }
        shown.mesh.matrix.copy(matrixOf(face));
        shown.mesh.matrixWorldNeedsUpdate = true;
      }
    },
    dispose() {
      for (const [fixture, shown] of faces) drop(fixture, shown);
    },
  };
}

/** The sides of the room: each one shows only from inside, and it hides nothing, so no side stands before the rig. */
function createSides(scene: THREE.Scene) {
  const all = ROOM_SIDES.map((side) => {
    const plane = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: SIDE, depthWrite: false }));
    const edge = new THREE.LineLoop(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: FLOOR, depthWrite: false }));
    for (const each of [plane, edge]) {
      each.frustumCulled = false;
      each.renderOrder = -1;
      scene.add(each);
    }
    return { side, plane, edge };
  });
  let shows: RoomPicture["size"] | undefined;
  return {
    put(size: RoomPicture["size"], marked: RoomPart | undefined) {
      for (const { side, plane, edge } of all) {
        const mark = samePart(marked, { side });
        plane.material.color.setHex(mark ? FLOOR : SIDE);
        edge.material.color.setHex(mark ? PAPER : FLOOR);
      }
      if (shows === size) return;
      shows = size;
      const { least: [left, , back], most: [right, top, front] } = roomExtent(size);
      // From inside, each side goes from its left to its right end.
      const ends = { Left: [left, front, left, back], Right: [right, back, right, front], Back: [left, back, right, back], Front: [right, front, left, front] } as const;
      for (const { side, plane, edge } of all) {
        const [x, z, toX, toZ] = ends[side];
        const corners = new THREE.Float32BufferAttribute([x, 0, z, toX, 0, toZ, toX, top, toZ, x, top, z], 3);
        for (const { geometry } of [plane, edge]) geometry.dispose();
        plane.geometry = new THREE.BufferGeometry().setAttribute("position", corners).setIndex([0, 1, 2, 0, 2, 3]);
        edge.geometry = new THREE.BufferGeometry().setAttribute("position", corners);
      }
    },
    hit(ray: THREE.Raycaster): { side: (typeof ROOM_SIDES)[number]; point: THREE.Vector3 } | undefined {
      const [first] = ray.intersectObjects(all.map(({ plane }) => plane));
      const hit = all.find(({ plane }) => plane === first?.object);
      return first && hit && { side: hit.side, point: first.point };
    },
    dispose() {
      for (const { plane, edge } of all) for (const each of [plane, edge]) {
        each.geometry.dispose();
        each.material.dispose();
      }
    },
  };
}

/** The points of Measure and the line between them, over all other things. */
function createRuler(scene: THREE.Scene) {
  const lines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: PAPER, depthTest: false }));
  lines.frustumCulled = false;
  lines.renderOrder = 1;
  scene.add(lines);
  let shows: readonly RoomPoint[] = [];
  return {
    put(points: readonly RoomPoint[]) {
      lines.visible = points.length > 0;
      if (shows === points) return;
      shows = points;
      const crosses = points.flatMap(([x, y, z]) => [x - CROSS, y, z, x + CROSS, y, z, x, y - CROSS, z, x, y + CROSS, z, x, y, z - CROSS, x, y, z + CROSS]);
      lines.geometry.dispose();
      lines.geometry = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute([...crosses, ...(points.length === 2 ? points.flat() : [])], 3));
    },
    dispose() {
      lines.geometry.dispose();
      lines.material.dispose();
    },
  };
}

/** What is in the room now. */
export interface Rig {
  room: Pick<RoomPicture, "size" | "haze" | "things" | "trusses">;
  stands: readonly Stand[];
  lights: ReadonlyMap<number, Shining>;
}

/** What the hand has in the picture: the selected fixtures, the selected wall, booth or side, and the points of Measure. */
export interface Marks {
  selected: ReadonlySet<number>;
  marked: RoomPart | undefined;
  points: readonly RoomPoint[];
}

/** What is at a place of the picture, and its point there. */
export interface Hit {
  on: { fixture: number } | RoomPart;
  point: RoomPoint;
}

export interface Stage {
  /** Draws the rig as it is at `now` ms, in the size that the canvas has on the page, with an edge around each selected fixture, wall, booth and side. True when the picture changes with the time alone, so it needs a next draw. */
  draw: (rig: Rig, marks: Marks, look: Look, now: number) => boolean;
  /** Puts all things where `rig` says before the next draw, so a press finds each one where it is now. */
  stand: (rig: Rig) => void;
  /** The nearest fixture, wall or booth at this place of the picture, else the truss, else the side of the room. `at` goes from 0 at the left and the top to 1. */
  hitAt: (look: Look, at: readonly [number, number]) => Hit | undefined;
  /** The box around the bodies of `stands`. Undefined when none of them has a body. */
  extentOf: (stands: readonly Stand[], lights: ReadonlyMap<number, Shining>) => Extent | undefined;
  /** Where the dark heads of the moving fixtures `of` look: from the pivot to the side of the room, in m. */
  darkWays: (rig: Rig, of: ReadonlySet<number>) => (readonly [from: Extent["least"], to: Extent["least"]])[];
  dispose: () => void;
}

/** The 3D picture on `canvas`, whose WebGL is `context`. */
export function createStage(canvas: HTMLCanvasElement, context: WebGL2RenderingContext): Stage {
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.setClearColor(ROOM);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(ANGLE, 1, 0.1);
  const floor = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: FLOOR }));
  let laid: RoomPicture["size"] | undefined;
  /** The floor of the room, with a line at each metre from its left and its back side, and at each side. */
  const layFloor = (size: RoomPicture["size"]) => {
    if (laid === size) return;
    laid = size;
    const [left, right, back, front] = size.sides.map((mm) => mm / 1000) as [number, number, number, number];
    const from = (start: number, end: number) => [...Array.from({ length: Math.ceil(end - start) }, (_, metre) => start + metre), end];
    const across = from(back, front).flatMap((z) => [left, 0, z, right, 0, z]);
    const along = from(left, right).flatMap((x) => [x, 0, back, x, 0, front]);
    floor.geometry.dispose();
    floor.geometry = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute([...across, ...along], 3));
  };
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(2, 5, 6);
  scene.add(floor, sun, new THREE.AmbientLight(0xffffff, 0.9));
  const solids = many<Part>(scene, new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: BODY }), () => undefined);
  const things = many<Thing>(scene, new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: THING }), () => undefined);
  const trusses = many<Tube>(scene, new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: BODY }), () => undefined);
  const sides = createSides(scene);
  const ruler = createRuler(scene);
  // An edge: the back of a box that is larger on each side by the length of `EDGE` px at its place, so only its rim shows.
  let edgeAt = (_at: Extent["least"]) => 0;
  const edges = many<Solid>(
    scene,
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshBasicMaterial({ color: PAPER, side: THREE.BackSide }),
    () => undefined,
    (part) => {
      const edge = 2 * edgeAt(part.stand.at);
      return matrixOf({ ...part, size: [part.size[0] + edge, part.size[1] + edge, part.size[2] + edge] });
    },
  );
  const lenses = many<Lens>(scene, new THREE.CylinderGeometry(0.5, 0.5, 1, 20), new THREE.MeshBasicMaterial(), paintLens);
  const stops = createStops();
  const beams = many<Beam>(
    scene,
    new THREE.CylinderGeometry(1, 0, 1, 32, 6, true).translate(0, 0.5, 0),
    beamMaterial(stops),
    (mesh, beam, at) => {
      paintLens(mesh, beam, at);
      (mesh.geometry.getAttribute("shape") as THREE.InstancedBufferAttribute).setX(at, beam.look.soft);
    },
    (beam) => matrixOf(beam, beam.around, beam.out),
  );
  const spots = createSpots(scene, stops);
  const drawn = new THREE.Vector2();
  /** The size of the picture of this draw, in px. */
  const view = new THREE.Vector2();
  const faces = createFaces(scene, { value: view });
  /** The strips and panels that stand in the room. */
  let strips: readonly Part[] = [];
  let bodies: readonly Part[] = [];
  const ray = new THREE.Raycaster();
  /** Puts the camera where `look` says. */
  const aim = (look: Look) => {
    camera.aspect = canvas.clientWidth / canvas.clientHeight;
    camera.far = look.distance + FAR;
    camera.updateProjectionMatrix();
    camera.position.set(...eyeOf(look));
    camera.rotation.set(-look.up, look.around, 0, "YXZ");
    camera.updateMatrixWorld();
  };
  /** The size of 1 px at the place of `part`. */
  const pixelOf = (look: Look, part: Part) => pixelAt(Math.max(0, depthOf(look, part.stand.at)), canvas.clientHeight);
  /**
   * The strip that is at most `BESIDE` px beside `ray`, or `met`, the solid that the ray meets.
   * Only a thin strip in front of `met` wins over it. A larger panel has room for the press itself.
   */
  const besideOf = (look: Look, met: ReturnType<typeof solids.hit>) => {
    const thin = strips.filter((part) => Math.min(part.size[0], part.size[1]) < 2 * Math.max(...BESIDE) * pixelOf(look, part));
    if (met && thin.some(({ fixture }) => fixture === met.part.fixture)) return met;
    const depth = met ? depthOf(look, met.point.toArray()) : Infinity;
    for (const px of BESIDE) {
      const hits = (met ? thin : strips).flatMap((part) => {
        const more = 2 * px * pixelOf(look, part);
        const box = matrixOf({ ...part, size: [part.size[0] + more, part.size[1] + more, part.size[2] + more] }).clone();
        const point = ray.ray.clone().applyMatrix4(box.clone().invert()).intersectBox(UNIT, new THREE.Vector3())?.applyMatrix4(box);
        if (!point) return [];
        // The larger box is also nearer, so the depth is the one of the strip itself.
        const real = matrixOf(part).clone();
        const own = UNIT.clampPoint(point.clone().applyMatrix4(real.clone().invert()), new THREE.Vector3()).applyMatrix4(real);
        return depthOf(look, own.toArray()) < depth ? [{ part, point, distance: point.distanceTo(ray.ray.origin) }] : [];
      });
      const [first] = hits.sort((one, other) => one.distance - other.distance);
      if (first) return first;
    }
    return met;
  };
  /** The fixture whose box around all its solids `ray` meets first. A moving head has a gap between its base and its head, which is a part of it. */
  const aroundOf = () => {
    const boxes = new Map<number, { part: Part; box: THREE.Box3 }>();
    for (const part of bodies) {
      const of = boxes.get(part.fixture) ?? { part, box: new THREE.Box3() };
      of.box.union(UNIT.clone().applyMatrix4(matrixOf(part)));
      boxes.set(part.fixture, of);
    }
    const hits = [...boxes.values()].flatMap(({ part, box }) => {
      const point = ray.ray.intersectBox(box, new THREE.Vector3());
      return point ? [{ part, point, distance: point.distanceTo(ray.ray.origin) }] : [];
    });
    return hits.sort((one, other) => one.distance - other.distance)[0];
  };
  /** Puts the trusses, the walls and the booths in the room, and says to the beams where they stop. */
  const furnish = (room: Rig["room"]) => {
    const { size, things: all } = room;
    trusses.put(trussesOf(room));
    const extent = roomExtent(size);
    stops.least.value.set(...extent.least);
    stops.most.value.set(...extent.most);
    const shown = thingsOf(all);
    if (shown.length > stops.things.value.height) {
      stops.things.value.dispose();
      stops.things.value = matrices(2 * shown.length);
    }
    const texture = stops.things.value;
    shown.forEach((thing, at) => matrixOf(thing).clone().invert().toArray(texture.image.data as Float32Array, 16 * at));
    texture.needsUpdate = true;
    stops.count.value = shown.length;
    things.put(shown);
    return shown;
  };
  return {
    draw({ room, stands, lights }, { selected, marked, points }, look, now) {
      const [width, height] = [canvas.clientWidth, canvas.clientHeight];
      if (width === 0 || height === 0) return false;
      const ratio = Math.min(2, devicePixelRatio);
      if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio);
      if (!renderer.getSize(drawn).equals({ x: width, y: height })) renderer.setSize(width, height, false);
      view.set(width, height);
      aim(look);
      layFloor(room.size);
      sides.put(room.size, marked);
      ruler.put(points);
      const walls = furnish(room);
      edgeAt = (at) => EDGE * pixelAt(Math.max(0, depthOf(look, at)), height);
      const parts = sceneOf(stands, lights, now, room.haze);
      solids.put(parts.solids);
      edges.put([...parts.solids.filter(({ fixture }) => selected.has(fixture)), ...walls.filter(({ thing }) => samePart(marked, { thing }))]);
      lenses.put(parts.lenses);
      beams.put(parts.beams);
      spots.put(parts.beams);
      faces.put(parts.faces);
      strips = parts.faces;
      bodies = parts.solids;
      renderer.render(scene, camera);
      return parts.moves;
    },
    stand({ room, stands, lights }) {
      const parts = sceneOf(stands, lights, 0);
      solids.put(parts.solids);
      strips = parts.faces;
      bodies = parts.solids;
      furnish(room);
    },
    hitAt(look, [x, y]) {
      aim(look);
      ray.setFromCamera(new THREE.Vector2(2 * x - 1, 1 - 2 * y), camera);
      const [body, thing] = [besideOf(look, solids.hit(ray)) ?? aroundOf(), things.hit(ray)];
      if (body && !(thing && thing.distance < body.distance)) return { on: { fixture: body.part.fixture }, point: body.point.toArray() };
      if (thing) return { on: { thing: thing.part.thing }, point: thing.point.toArray() };
      const truss = trusses.hit(ray);
      if (truss) return { on: { truss: truss.part.truss }, point: truss.point.toArray() };
      const side = sides.hit(ray);
      return side && { on: { side: side.side }, point: side.point.toArray() };
    },
    extentOf(stands, lights) {
      const all = new THREE.Box3();
      for (const part of sceneOf(stands, lights, 0).solids) all.union(UNIT.clone().applyMatrix4(matrixOf(part)));
      return all.isEmpty() ? undefined : { least: all.min.toArray(), most: all.max.toArray() };
    },
    darkWays({ room, stands, lights }, of) {
      const { least, most } = roomExtent(room.size);
      const dark = stands.filter(({ body }) => of.has(body.fixture) && body.form === "Mover" && lights.get(body.fixture)?.stage.rgb.every((part) => part === 0));
      const { lenses } = sceneOf(dark, lights, 0);
      // Heads of 1 fixture that look the same way have 1 line.
      const ways = lenses.filter(({ fixture, pan, tilt }, at) => at === lenses.findIndex((other) => other.fixture === fixture && other.pan === pan && other.tilt === tilt));
      return ways.flatMap((lens) => {
        const matrix = matrixOf({ ...lens, offset: [0, 0, 0], size: [1, 1, 1] });
        const [from, way] = [new THREE.Vector3().applyMatrix4(matrix), new THREE.Vector3(0, 1, 0).transformDirection(matrix)];
        const long = Math.min(...([0, 1, 2] as const).map((axis) => { const by = way.getComponent(axis); return by === 0 ? Infinity : ((by > 0 ? most : least)[axis] - from.getComponent(axis)) / by; }));
        return long > 0 ? [[from.toArray(), from.clone().addScaledVector(way, long).toArray()] as const] : [];
      });
    },
    dispose() {
      floor.geometry.dispose();
      floor.material.dispose();
      for (const each of [solids, things, trusses, sides, ruler, edges, lenses, beams, spots, faces, stops.things.value, renderer]) each.dispose();
      // The browser has a limit for the number of 3D pictures, so this one gives its place back now.
      renderer.forceContextLoss();
    },
  };
}
