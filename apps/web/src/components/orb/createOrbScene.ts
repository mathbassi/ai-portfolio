import {
  AddEquation,
  BufferAttribute,
  BufferGeometry,
  CustomBlending,
  DataTexture,
  FloatType,
  GLSL3,
  Group,
  HalfFloatType,
  Matrix3,
  Mesh,
  NearestFilter,
  NoBlending,
  type Object3D,
  OneFactor,
  OneMinusSrcAlphaFactor,
  OneMinusSrcColorFactor,
  OrthographicCamera,
  PlaneGeometry,
  Points,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  type Texture,
  Vector2,
  Vector3,
  Vector4,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { haloFragment, pointsFragment, pointsVertex, quadVertex } from '../../shaders/orb';
import { simulationFragment, simulationVertex } from '../../shaders/swarm';
import { FORM, HISTORY } from './orbState';
import { buildSeeds } from './swarm';

function dataTexture(data: Float32Array<ArrayBuffer>, width: number, height: number) {
  const texture = new DataTexture(data, width, height, RGBAFormat, FloatType);
  texture.minFilter = texture.magFilter = NearestFilter;
  texture.needsUpdate = true;
  return texture;
}

/** Longest time a single simulation step may cover before the springs get imprecise. */
const MAX_STEP = 1 / 45;

/** `side`² particles, simulated on the GPU. Throws when the device cannot render to floats. */
export function createOrbScene(gl: WebGLRenderer, side: number) {
  const full = gl.extensions.has('EXT_color_buffer_float');
  if (!full && !gl.extensions.has('EXT_color_buffer_half_float')) {
    throw new Error('float render targets are not supported');
  }
  const count = side * side;
  const seeds = buildSeeds(count);
  const traits = dataTexture(seeds.traits, side, side);
  const roles = dataTexture(seeds.roles, side, side);

  const createTarget = () =>
    new WebGLRenderTarget(side, side, {
      count: 2,
      type: full ? FloatType : HalfFloatType,
      format: RGBAFormat,
      minFilter: NearestFilter,
      magFilter: NearestFilter,
      depthBuffer: false,
      generateMipmaps: false,
    });
  let current = createTarget();
  let next = createTarget();

  const shared = {
    uPositions: { value: null as Texture | null },
    uVelocities: { value: null as Texture | null },
    uTraits: { value: traits },
    uRoles: { value: roles },
    uBreath: { value: 0 },
    uConfirm: { value: -1 },
    uAudio: { value: new Vector4() },
  };
  const uniforms = {
    ...shared,
    uCenter: { value: new Vector2() },
    uUnit: { value: new Vector2(0.1, 0.1) },
    uRotation: { value: new Matrix3() },
    uDpr: { value: 1 },
    uDetail: { value: 1 },
    uOpacity: { value: 0 },
    uReveal: { value: 0 },
    uEnergy: { value: 1 },
    uBody: { value: 1 },
    uWarn: { value: 0 },
    uSaturation: { value: 1 },
    uFestive: { value: 0 },
  };
  const simulation = {
    ...shared,
    uDt: { value: 0 },
    uReset: { value: 0 },
    uSnap: { value: 0 },
    uFrom: { value: FORM.idle },
    uTo: { value: FORM.idle },
    uBlend: { value: 1 },
    uFlow: { value: 0 },
    uSpin: { value: 0 },
    uChurn: { value: 0 },
    uWave: { value: 0 },
    uWander: { value: 0 },
    uGrip: { value: 1 },
    uElapsed: { value: 0 },
    uHistory: { value: new Float32Array(HISTORY) },
    uHistoryAge: { value: 0 },
    uPointer: { value: new Vector3() },
    uShift: { value: new Vector2() },
  };

  const quad = new PlaneGeometry(2, 2);
  const stepMaterial = new ShaderMaterial({
    glslVersion: GLSL3,
    uniforms: simulation,
    vertexShader: simulationVertex,
    fragmentShader: simulationFragment,
    blending: NoBlending,
    depthTest: false,
    depthWrite: false,
  });
  const stepMesh = new Mesh(quad, stepMaterial);
  stepMesh.frustumCulled = false;
  const stepScene = new Scene().add(stepMesh);
  const stepCamera = new OrthographicCamera();

  // Screen blending on premultiplied output: light accumulates without clipping to white, and
  // alpha always covers rgb, so the canvas composites correctly over the page.
  const material = (vertexShader: string, fragmentShader: string, extent = 1) =>
    new ShaderMaterial({
      uniforms: { ...uniforms, uExtent: { value: extent } },
      vertexShader,
      fragmentShader,
      transparent: true,
      premultipliedAlpha: true,
      depthTest: false,
      depthWrite: false,
      blending: CustomBlending,
      blendEquation: AddEquation,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcColorFactor,
      blendSrcAlpha: OneFactor,
      blendDstAlpha: OneMinusSrcAlphaFactor,
    });

  // The only attribute is the texel each particle lives in.
  const texels = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) texels.set([i % side, Math.floor(i / side), 0], i * 3);
  const pointsGeometry = new BufferGeometry();
  pointsGeometry.setAttribute('position', new BufferAttribute(texels, 3));

  const objects: (Object3D & { material: ShaderMaterial })[] = [
    new Mesh(quad, material(quadVertex, haloFragment, 2.3)),
    new Points(pointsGeometry, material(pointsVertex, pointsFragment)),
  ];
  const group = new Group();
  objects.forEach((object, i) => {
    object.frustumCulled = false;
    object.renderOrder = i;
    group.add(object);
  });

  let scattered = false;
  const pass = (dt: number) => {
    shared.uPositions.value = current.textures[0]!;
    shared.uVelocities.value = current.textures[1]!;
    simulation.uDt.value = dt;
    gl.setRenderTarget(next);
    gl.render(stepScene, stepCamera);
    gl.setRenderTarget(null);
    [current, next] = [next, current];
    shared.uPositions.value = current.textures[0]!;
    shared.uVelocities.value = current.textures[1]!;
  };

  return {
    group,
    uniforms,
    simulation,
    /** Forgets every particle, e.g. after the graphics context was lost. */
    reset() {
      scattered = false;
    },
    advance(dt: number) {
      if (!scattered) {
        simulation.uReset.value = 1;
        pass(0);
        simulation.uReset.value = 0;
        scattered = true;
      }
      const steps = Math.max(1, Math.ceil(dt / MAX_STEP));
      for (let i = 0; i < steps; i++) {
        pass(dt / steps);
        simulation.uShift.value.set(0, 0);
      }
    },
    setDrawn: (drawn: number) => pointsGeometry.setDrawRange(0, Math.min(count, Math.round(drawn))),
    dispose() {
      for (const object of objects) object.material.dispose();
      for (const item of [stepMaterial, quad, pointsGeometry, traits, roles, current, next])
        item.dispose();
    },
  };
}
