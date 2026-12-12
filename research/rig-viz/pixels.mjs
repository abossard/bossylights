import * as T from 'three';

export function createPixels(spec, scene, defaults) {
  const optics = { lensRadiance: 3, spillCandela: 30, fullAngle: 150, ...defaults, ...spec.optics };
  const root = new T.Group();
  root.position.fromArray(spec.position);
  root.rotation.set(...spec.rotation.map(T.MathUtils.degToRad));
  scene.add(root);
  const step = spec.length / spec.pixels;
  const housing = new T.Mesh(
    new T.BoxGeometry(spec.length, 0.027, 0.048),
    new T.MeshStandardMaterial({ color: 0x545963, roughness: 0.46, metalness: 0.42 }),
  );
  root.add(housing);
  const lens = new T.InstancedMesh(
    new T.BoxGeometry(step * 0.9, 0.013, 0.042),
    new T.MeshBasicMaterial({ color: 0xffffff }),
    spec.pixels,
  );
  root.add(lens);
  const matrix = new T.Matrix4();
  const color = new T.Color();
  for (let i = 0; i < spec.pixels; i++) {
    matrix.makeTranslation((i + 0.5) * step - spec.length / 2, -0.019, 0);
    lens.setMatrixAt(i, matrix);
    lens.setColorAt(i, color.setRGB(0.045, 0.048, 0.055));
  }
  lens.instanceColor.setUsage(T.DynamicDrawUsage);

  // Three light samples distribute reflected light along the 5 m strip.
  const groups = Math.min(3, spec.pixels);
  const spill = Array.from({ length: groups }, (_, i) => {
    const light = new T.SpotLight(0xffffff, 0, 7, T.MathUtils.degToRad(optics.fullAngle / 2), 0.65, 2);
    light.position.set(((i + 0.5) / groups - 0.5) * spec.length, -0.09, 0);
    light.target.position.set(light.position.x, -1, 0);
    root.add(light, light.target);
    return light;
  });
  let previous = null;
  // Mean drive of the line in linear RGB, from 0 to 2 (colour plus white).
  const mean = [0, 0, 0];
  return {
    root,
    update(bytes) {
      if (bytes === previous) return mean;
      previous = bytes;
      const sums = spill.map(() => [0, 0, 0, 0]);
      for (let i = 0; i < spec.pixels; i++) {
        const k = spec.address - 1 + i * 4;
        const white = bytes[k + 3] / 255;
        const r = bytes[k] / 255 + white,
          g = bytes[k + 1] / 255 + white,
          b = bytes[k + 2] / 255 + white;
        lens.setColorAt(
          i,
          color.setRGB(
            0.045 + optics.lensRadiance * r,
            0.048 + optics.lensRadiance * g,
            0.055 + optics.lensRadiance * b,
          ),
        );
        const sum = sums[Math.floor((i * groups) / spec.pixels)];
        sum[0] += r;
        sum[1] += g;
        sum[2] += b;
        sum[3]++;
      }
      lens.instanceColor.needsUpdate = true;
      spill.forEach((light, i) => {
        const [r, g, b, count] = sums[i],
          max = Math.max(r, g, b, 0.00001);
        light.color.setRGB(r / max, g / max, b / max);
        light.intensity = (optics.spillCandela * max) / count;
      });
      for (let c = 0; c < 3; c++) mean[c] = sums.reduce((n, sum) => n + sum[c], 0) / spec.pixels;
      return mean;
    },
  };
}
