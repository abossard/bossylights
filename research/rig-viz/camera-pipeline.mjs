import * as T from 'three';
import { createAtmosphere } from './beams.mjs';

const screenVertex =
  'varying vec2 uvScreen; void main(){uvScreen=uv;gl_Position=vec4(position.xy,0.,1.);}';
const sensorFragment = `
  varying vec2 uvScreen;
  uniform sampler2D image, depthMap, volume;
  uniform vec2 resolution, nearFar;
  uniform float focus, focal, fstop, sensor, exposure;
  vec3 radiance(vec2 uv){return texture2D(image,uv).rgb + texture2D(volume,uv).rgb;}
  void main(){
    float d=texture2D(depthMap,uvScreen).r;
    float z=nearFar.x*nearFar.y/(nearFar.y-d*(nearFar.y-nearFar.x));
    float coc=abs(z-focus)/max(z,.001)*focal*focal/(fstop*max(focus-focal,.001));
    float radius=clamp(.5*coc*resolution.x/sensor,0.,9.);
    vec3 color=radiance(uvScreen);
    vec3 glare=vec3(0.);
    for(int i=0;i<12;i++){
      float angle=float(i)*2.3999632;
      vec2 dir=vec2(cos(angle),sin(angle))*sqrt((float(i)+.5)/12.)/resolution;
      color+=radiance(uvScreen+dir*radius);
      vec3 source=radiance(uvScreen+dir*9.)*exposure;
      glare+=max(source-vec3(1.4),vec3(0.))/(1.+max(dot(source,vec3(.2,.7,.1)),0.)*.05);
    }
    gl_FragColor=vec4(color/13. + glare*(.08/12.)/exposure,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export function createCameraPipeline(renderer, scene, exposure) {
  const target = new T.WebGLRenderTarget(16, 16, {
    type: T.HalfFloatType,
    samples: 4,
    depthBuffer: true,
  });
  target.depthTexture = new T.DepthTexture(16, 16, T.UnsignedIntType);
  const volume = new T.WebGLRenderTarget(8, 8, { type: T.HalfFloatType, depthBuffer: false });
  const atmosphere = createAtmosphere(scene);
  const uniforms = {
    image: { value: target.texture },
    depthMap: { value: target.depthTexture },
    volume: { value: volume.texture },
    nearFar: { value: new T.Vector2() },
    resolution: { value: new T.Vector2() },
    focus: { value: 1 },
    focal: { value: 0.022 },
    fstop: { value: 4 },
    sensor: { value: 0.035 },
    exposure: { value: exposure },
  };
  const material = new T.ShaderMaterial({
    uniforms,
    vertexShader: screenVertex,
    fragmentShader: sensorFragment,
    depthTest: false,
    depthWrite: false,
  });
  const screen = new T.Scene(),
    orthographic = new T.Camera();
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  screen.add(quad);
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = exposure;
  renderer.outputColorSpace = T.SRGBColorSpace;
  return {
    resize(w, h) {
      target.setSize(w, h);
      volume.setSize(Math.max(1, Math.ceil(w / 2)), Math.max(1, Math.ceil(h / 2)));
      uniforms.resolution.value.set(w, h);
    },
    draw(camera, lens) {
      camera.layers.set(0);
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      atmosphere.setDepth(target.depthTexture, camera);
      const background = scene.background;
      scene.background = null;
      camera.layers.set(atmosphere.layer);
      renderer.setClearColor(0x000000, 0);
      renderer.setRenderTarget(volume);
      renderer.render(scene, camera);
      scene.background = background;
      camera.layers.set(0);
      uniforms.nearFar.value.set(camera.near, camera.far);
      uniforms.focus.value = lens.focusDistance;
      uniforms.focal.value = lens.focalLength * 0.001;
      uniforms.fstop.value = lens.aperture;
      uniforms.sensor.value = camera.getFilmWidth() * 0.001;
      renderer.setRenderTarget(null);
      renderer.render(screen, orthographic);
    },
  };
}
