import * as THREE from 'three';
import { columns, rows, type Signal } from './signal';

export function display3d(
  canvas: HTMLCanvasElement,
  context: WebGL2RenderingContext,
  signal: Signal,
) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    context,
    alpha: true,
    antialias: true,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(
    (2 * Math.atan(0.2) * 180) / Math.PI,
    1,
    0.1,
    12,
  );
  const geometry = new THREE.BufferGeometry();
  const position = new THREE.BufferAttribute(signal.positions, 3).setUsage(
    THREE.DynamicDrawUsage,
  );
  geometry.setAttribute('position', position);
  const indices = [];
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < columns - 1; i++) {
      const p = j * columns + i;
      indices.push(p, p + 1);
    }
  }
  geometry.setIndex(indices);
  const uniforms = {
    warmth: { value: 0 },
    intensity: { value: 1 },
    scope: { value: 0 },
    grain: { value: 0 },
    time: { value: 0 },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    vertexShader: `
      varying vec3 point;
      void main() {
        point = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec3 point;
      uniform float warmth, intensity, scope, grain, time;
      void main() {
        float noise = fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00583))+time));
        float light = smoothstep(-.62,.65,point.z + point.y*.32);
        vec3 aqua = vec3(.025,.68+.24*warmth,.74-.24*warmth);
        vec3 color = mix(aqua,vec3(.64,1.,.86),light*light);
        float alpha = mix(.28,.83,light) * intensity + scope;
        gl_FragColor = vec4(color,clamp(alpha+(noise-.5)*grain*.48,0.,1.));
      }`,
  });
  const mesh = new THREE.LineSegments(geometry, material);
  mesh.frustumCulled = false;
  scene.add(mesh);
  return {
    resize(w: number, h: number) {
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    },
    draw() {
      const scope = signal.mode === 2;
      geometry.setDrawRange(0, (scope ? 1 : rows) * (columns - 1) * 2);
      position.needsUpdate = true;
      uniforms.warmth.value = signal.warmth;
      uniforms.intensity.value = signal.brightness;
      uniforms.scope.value = Number(scope);
      uniforms.grain.value = signal.grain;
      uniforms.time.value = signal.time;
      camera.position.set(
        scope ? 0 : signal.x * 0.8,
        scope ? 0 : signal.y * 0.7,
        5,
      );
      camera.lookAt(0, 0, 0);
      mesh.rotation.z = signal.mode === 1 ? 0.4 : 0;
      renderer.render(scene, camera);
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      renderer.dispose();
    },
  };
}
