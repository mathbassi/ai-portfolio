import { LAUGH } from './swarm';

/**
 * The orb is projected in its own local frame (unit sphere) and placed by uCenter/uUnit, so it
 * stays undistorted wherever it sits in the viewport. All fragments output premultiplied colour.
 */
const uniforms = /* glsl */ `
precision highp float;
uniform vec2 uCenter;      // NDC
uniform vec2 uUnit;        // NDC per orb radius
uniform mat3 uRotation;    // parallax only, the swarm turns by itself
uniform float uDpr;
uniform float uDetail;     // 0 = tiny orb, 1 = full size
uniform float uOpacity;
uniform float uReveal;
uniform float uEnergy;
uniform float uBody;
uniform float uWarn;
uniform float uSaturation;
uniform float uBreath;
uniform float uConfirm;    // 0..1, negative when at rest
uniform vec4 uAudio;       // level, low, mid, high
`;

const palette = /* glsl */ `
const vec3 BLUE = vec3(0.157, 0.486, 1.000);
const vec3 CYAN = vec3(0.302, 0.922, 1.000);
vec3 ramp(vec3 low, vec3 middle, vec3 high, float e) {
  return mix(mix(low, middle, smoothstep(0.0, 0.5, e)), high, smoothstep(0.42, 1.0, e));
}
/** One family of blues; the pale tone only adds a cooler highlight. */
vec3 swarmColor(float tone, float e) {
  vec3 pale = ramp(vec3(0.06, 0.16, 0.46), vec3(0.32, 0.58, 0.96), vec3(0.88, 0.97, 1.0), e);
  vec3 cyan = ramp(vec3(0.02, 0.13, 0.48), BLUE, CYAN, e);
  vec3 amber = ramp(vec3(0.34, 0.09, 0.05), vec3(0.86, 0.40, 0.20), vec3(1.0, 0.84, 0.60), e);
  vec3 c = mix(pale, cyan, tone);
  c = mix(c, amber * mix(1.0, 0.82, tone), uWarn);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  return mix(vec3(l) * vec3(0.88, 1.0, 1.20), c, uSaturation);
}
`;

export const pointsVertex = /* glsl */ `
${uniforms}${palette}
precision highp sampler2D;
uniform sampler2D uPositions;
uniform sampler2D uVelocities;
uniform sampler2D uTraits;
uniform sampler2D uRoles;
uniform float uFestive;    // 1 = the colours of the laughing face
varying vec3 vColor;
varying float vAlpha;
varying float vSoft;
const float CAMERA = 3.6;

/** Green, blue and purple across the drop, mint for the face and pink for the tongue. */
vec3 festive(vec2 p, float who, float dust, float e) {
  if (dust < 0.5 && who >= ${LAUGH.tongue}) return vec3(1.0, 0.36, 0.54);
  if (dust < 0.5 && who >= ${LAUGH.eyes}) return vec3(0.62, 1.0, 0.84);
  float d = dot(p, vec2(-0.72, 0.69));
  vec3 c = mix(vec3(0.16, 0.38, 1.0), vec3(0.08, 0.95, 0.72), smoothstep(0.1, 0.85, d));
  c = mix(c, vec3(0.68, 0.20, 1.0), smoothstep(-0.05, -0.75, d));
  return mix(c * 0.8, mix(c, vec3(1.0), 0.25), smoothstep(0.3, 1.0, e));
}

void main() {
  ivec2 at = ivec2(position.xy);
  vec4 self = texelFetch(uPositions, at, 0);
  vec4 motion = texelFetch(uVelocities, at, 0);
  vec4 t = texelFetch(uTraits, at, 0);
  vec4 role = texelFetch(uRoles, at, 0);

  vec3 v = uRotation * self.xyz;
  float k = CAMERA / (CAMERA - v.z);
  gl_Position = vec4(uCenter + v.xy * k * uUnit, 0.0, 1.0);

  float depth = smoothstep(-1.05, 1.0, v.z);
  float haste = min(length(motion.xyz) * 0.35, 0.5);
  float energy = (motion.w + haste) * mix(0.72, 1.05, depth) * mix(0.8, 1.05, uEnergy);
  float alpha = self.w * mix(0.35, 1.0, depth) * uEnergy * (1.0 + haste * 0.5);

  // A few free particles near the lens go out of focus.
  float bokeh = role.x > 0.5 && t.x > 0.955 ? 1.0 : 0.0;
  float px = (0.75 + 0.95 * depth) * (0.75 + 0.85 * t.z * t.z);
  px *= uDpr * mix(0.8, 1.0, uDetail) * mix(1.0, 3.6, bokeh);
  alpha *= mix(1.0, 0.24, bokeh);
  // Sub-pixel points shimmer: keep a minimum footprint and trade the size for opacity.
  float footprint = max(px, 1.6);
  gl_PointSize = footprint + 0.6;
  vAlpha = clamp(alpha * (px * px) / (footprint * footprint), 0.0, 1.0) * uReveal * uOpacity;
  vColor = swarmColor(role.y, clamp(energy, 0.0, 1.2));
  vColor = mix(vColor, festive(self.xy, t.w, role.x, energy), uFestive);
  vSoft = bokeh;
  if (vAlpha < 0.004) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`;

export const pointsFragment = /* glsl */ `
precision mediump float;
varying vec3 vColor;
varying float vAlpha;
varying float vSoft;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = mix(1.0 - smoothstep(0.35, 1.0, d), (1.0 - smoothstep(0.55, 1.0, d)) * 0.7, vSoft) * vAlpha;
  gl_FragColor = vec4(vColor * a, a);
}
`;

/** Billboard quad. uExtent is the half size in orb radii. */
export const quadVertex = /* glsl */ `
${uniforms}
uniform float uExtent;
varying vec2 vPosition;
void main() {
  vPosition = position.xy * uExtent;
  gl_Position = vec4(uCenter + vPosition * uUnit, 0.0, 1.0);
}
`;

/** Quiet light behind the swarm: it gives the drop a body. */
export const haloFragment = /* glsl */ `
${uniforms}${palette}
uniform float uExtent;
varying vec2 vPosition;
float gradientNoise(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
  float r = length(vPosition);
  float edge = 1.0 - smoothstep(uExtent * 0.5, uExtent, r);
  float d = r - 0.98;
  float inside = 1.0 - smoothstep(0.0, 1.15, r);
  float air = exp(-max(d, 0.0) * 3.4) * smoothstep(0.0, 1.0, r);
  float heart = exp(-r * r * 3.0);

  float gain = uEnergy * (1.0 + uBreath * 0.10 + uAudio.x * 0.6);
  vec3 deep = swarmColor(1.0, 0.0);
  vec3 bright = swarmColor(1.0, 0.45);
  vec3 color = deep * (0.16 * inside + 0.10 * air) * uBody * uBody * gain;
  color += bright * heart * 0.05 * gain;
  if (uConfirm >= 0.0) {
    float ring = (r - uConfirm * 1.9) / (0.012 + 0.035 * uConfirm);
    color += bright * exp(-ring * ring) * pow(1.0 - uConfirm, 1.8) * 0.5;
  }
  color *= edge * uOpacity * uReveal;
  float peak = max(color.r, max(color.g, color.b));
  color = max(color + (gradientNoise(gl_FragCoord.xy) - 0.5) / 255.0 * smoothstep(0.0, 0.004, peak), 0.0);
  gl_FragColor = vec4(color, max(color.r, max(color.g, color.b)));
}
`;
