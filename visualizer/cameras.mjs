import * as T from 'three';

export function createCameras(presets, canvas, onChange) {
  const camera = new T.PerspectiveCamera(48, 1, 0.025, 65);
  const target = new T.Vector3(),
    orbit = new T.Spherical();
  let lens = presets[0],
    orbiting = false,
    lastX = 0,
    lastY = 0;
  function set(preset) {
    lens = { ...preset };
    camera.up.fromArray(preset.up ?? [0, 1, 0]);
    camera.position.fromArray(preset.position);
    target.fromArray(preset.target);
    camera.lookAt(target);
    resize();
    onChange(lens);
  }
  function resize() {
    camera.aspect = Math.max(0.1, canvas.clientWidth / Math.max(1, canvas.clientHeight));
    camera.setFocalLength(lens.focalLength);
    // Keep the whole garage on screen in a portrait top view as well.
    if (lens.id === 'top' && camera.aspect < 1)
      camera.fov = T.MathUtils.radToDeg(
        2 * Math.atan(Math.tan(T.MathUtils.degToRad(camera.fov / 2)) / camera.aspect),
      );
    camera.updateProjectionMatrix();
  }
  function inspect(spec, room) {
    const anchor = new T.Vector3(...spec.position);
    if (spec.mount === 'ceiling') anchor.y -= spec.kind === 'pixels' ? 0.04 : 0.16;
    else if (spec.mount === 'floor') anchor.y += 0.2;
    if (spec.kind === 'pixels') {
      const rotation = new T.Euler(...spec.rotation.map(T.MathUtils.degToRad));
      const distance = Math.min(room.height - 0.28, spec.length * 0.45);
      const offset = new T.Vector3(0, -distance, 0.035).applyEuler(rotation);
      const up = new T.Vector3(0, 0, 1).applyEuler(rotation);
      const width = spec.length * 1.08;
      set({
        id: 'fixture',
        name: spec.name,
        position: anchor.clone().add(offset).toArray(),
        target: anchor.toArray(),
        up: up.toArray(),
        focalLength: Math.round(((camera.getFilmWidth() * distance) / width) * 10) / 10,
        aperture: 5.6,
        focusDistance: offset.length(),
      });
      return;
    }
    let offset;
    if (spec.kind === 'haze' || spec.mount === 'wall') {
      offset = new T.Vector3(0.38, 0.16, 1.16).applyEuler(
        new T.Euler(...spec.rotation.map(T.MathUtils.degToRad)),
      );
    } else offset = new T.Vector3(0.82, -0.69, 1.16);
    const p = anchor.clone().add(offset);
    p.x = T.MathUtils.clamp(p.x, -room.width / 2 + 0.16, room.width / 2 - 0.16);
    p.y = T.MathUtils.clamp(p.y, 0.2, room.height - 0.32);
    p.z = T.MathUtils.clamp(p.z, -room.length / 2 + 0.22, room.length / 2 - 0.22);
    set({
      id: 'fixture',
      name: spec.name,
      position: p.toArray(),
      target: anchor.toArray(),
      focalLength: 38,
      aperture: 4,
      focusDistance: p.distanceTo(anchor),
    });
  }
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    orbiting = true;
    lastX = e.clientX;
    lastY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!orbiting) return;
    const dx = e.clientX - lastX,
      dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    if (!dx && !dy) return;
    orbit.setFromVector3(camera.position.clone().sub(target));
    orbit.theta -= dx * 0.007;
    orbit.phi = T.MathUtils.clamp(orbit.phi - dy * 0.007, 0.045, Math.PI - 0.045);
    camera.up.set(0, 1, 0);
    camera.position.setFromSpherical(orbit).add(target);
    camera.lookAt(target);
    if (lens.id !== 'orbit') {
      lens = { ...lens, id: 'orbit', name: 'Orbit' };
      onChange(lens);
    }
  });
  canvas.addEventListener('pointerup', () => {
    orbiting = false;
  });
  canvas.addEventListener('lostpointercapture', () => {
    orbiting = false;
  });
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const delta = camera.position.clone().sub(target);
      const distance = T.MathUtils.clamp(delta.length() * Math.exp(e.deltaY * 0.0014), 0.18, 29);
      camera.position.copy(target).add(delta.setLength(distance));
      camera.lookAt(target);
      lens = { ...lens, id: 'orbit', name: 'Orbit', focusDistance: distance };
      onChange(lens);
    },
    { passive: false },
  );
  set(presets[0]);
  return {
    camera,
    set,
    inspect,
    resize,
    get lens() {
      return lens;
    },
  };
}
