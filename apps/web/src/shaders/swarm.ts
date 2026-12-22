import { HISTORY } from '../components/orb/orbState';

/** Who draws what in the laughing face, by the last trait of each particle. */
export const LAUGH = { eyes: '0.80', mouth: '0.87', tongue: '0.935' } as const;

/**
 * One step of the particle simulation. Every texel is one particle with its own position,
 * velocity and traits. A state only decides where a particle would like to be; springs, private
 * wandering, sound, the pointer and the orb's own movement decide how it gets there.
 *
 * Output 0 = position, light. Output 1 = velocity, heat.
 */
export const simulationVertex = /* glsl */ `
void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

export const simulationFragment = /* glsl */ `
precision highp float;
precision highp sampler2D;
layout(location = 0) out vec4 outPosition;
layout(location = 1) out vec4 outVelocity;

uniform sampler2D uPositions;
uniform sampler2D uVelocities;
uniform sampler2D uTraits;
uniform sampler2D uRoles;
uniform float uDt;
uniform float uReset;    // 1 = scatter everyone
uniform float uSnap;     // 1 = go straight to the target (reduced motion)
uniform int uFrom;
uniform int uTo;
uniform float uBlend;
uniform float uFlow;
uniform float uSpin;
uniform float uChurn;
uniform float uWave;
uniform float uWander;
uniform float uGrip;
uniform float uBreath;
uniform float uElapsed;  // seconds in the current state
uniform float uConfirm;  // 0..1, negative when at rest
uniform vec4 uAudio;     // level, low, mid, high
uniform float uHistory[${HISTORY}];
uniform float uHistoryAge;
uniform vec3 uPointer;   // xy in orb units, z = strength
uniform vec2 uShift;     // how far the orb moved since the last step, in orb units

const float TAU = 6.2831853;

vec4 t;        // traits, all 0..1
float tone;    // 0 = pale, 1 = blue to cyan
vec2 g;        // gaussian offset

struct Goal { vec3 p; float light; float heat; };

float hash(float x) { return fract(sin(x * 127.1) * 43758.5453); }
float triangle(float x) { return abs(fract(x) * 2.0 - 1.0) * 2.0 - 1.0; }
mat2 turn(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
vec3 globe(float lon, float lat) {
  return vec3(cos(lat) * sin(lon), sin(lat), cos(lat) * cos(lon));
}
/** Bright towards the silhouette, quiet in the middle. */
float rim(vec3 n) { return mix(0.16, 1.0, pow(1.0 - abs(n.z), 1.4)); }
/** Evenly spaced points: the calm order every particle comes home to. */
vec3 lattice(float pick, float points) {
  float i = floor(pick * points);
  return globe(fract(i * 0.61803399) * TAU, asin(1.0 - 2.0 * (i + 0.5) / points));
}
vec3 lattice(float pick) { return lattice(pick, 7600.0); }

/** Sound as it was a moment ago: x = 0 is now, 1 is the oldest. */
float heard(float x) {
  float at = max(clamp(x, 0.0, 1.0) * ${(HISTORY - 1).toFixed(1)} - uHistoryAge, 0.0);
  int i = int(at);
  return mix(uHistory[i], uHistory[min(i + 1, ${HISTORY - 1})], fract(at));
}

/** Free particles around the orb, each on its own orbit. */
Goal dust() {
  float r = 1.06 + 0.62 * t.y * t.y;
  float a = t.x * TAU + (uSpin * 1.6 + uChurn * 0.1) / (r * r) * (tone < 0.5 ? 1.0 : -1.0);
  vec3 p = vec3(cos(a), 0.0, sin(a)) * r;
  p.yz = turn((t.z - 0.5) * 2.6) * p.yz;
  p.xy = turn((t.w - 0.5) * 2.0) * p.xy;
  return Goal(p, 0.5 * (1.7 - r) + 0.12, 0.35 + 0.3 * t.w);
}

/** The living drop: how far its surface reaches in each direction. It never repeats a shape. */
float body(vec3 n) {
  float c = uChurn * 2.2;
  return 0.95 + uBreath * 0.012
    + 0.19 * sin(2.1 * n.x + c) * sin(1.8 * n.y - c * 0.8)
    + 0.11 * sin(3.0 * n.z + c * 0.7)
    + 0.07 * sin(4.0 * n.y + 2.0 * n.x - c * 1.1);
}
/** Surface normal of the drop, so light follows its folds like a liquid. */
vec3 relief(vec3 n) {
  const float STEP = 0.05;
  vec3 a = normalize(cross(n, abs(n.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  vec3 b = cross(n, a);
  float r = body(n);
  float da = (body(normalize(n + a * STEP)) - r) / STEP;
  float db = (body(normalize(n + b * STEP)) - r) / STEP;
  return normalize(n * r - a * da - b * db);
}
float lamp(vec3 normal) {
  return smoothstep(-0.35, 1.0, dot(normal, normalize(vec3(0.62, 0.62, 0.28))));
}
vec3 surface(float squeeze, float points) {
  vec3 n = lattice(t.x, points);
  n.xz = turn(uSpin + squeeze * n.y) * n.xz;
  n.xy = turn(-0.28) * n.xy;
  return n;
}
vec3 surface(float squeeze) { return surface(squeeze, 7600.0); }

/** The orb at rest. */
Goal skin(float squeeze) {
  vec3 n = surface(squeeze);
  vec3 normal = relief(n);
  float lit = lamp(normal);
  return Goal(n * body(n) * vec3(1.06, 0.98, 1.0), 0.10 + 0.18 * rim(normal) + 0.95 * lit * lit,
    0.18 + 0.78 * lit);
}

/** Not a sphere yet: two arcs chase each other around a ring, looking for their other half. */
Goal ring(float kind) {
  if (kind > 0.5) return dust();
  float arc = t.x < 0.5 ? 0.0 : 1.0;
  float u = fract(t.x * 2.0);                  // 0 = tail, 1 = head
  float reach = 2.35 + 0.45 * sin(uSpin * 4.0); // the gap closes and opens again
  float a = arc * 3.14159 + u * reach - uFlow * 5.2;
  float tube = mix(0.10, 0.012, sqrt(u)) * (0.4 + t.w * t.w);
  vec3 p = vec3(cos(a) * (0.86 + g.x * tube), sin(a) * (0.86 + g.x * tube), g.y * tube);
  p.yz = turn(0.95 + 0.12 * sin(uSpin * 2.0)) * p.yz;
  p.xy = turn(-0.38) * p.xy;
  float head = pow(u, 3.0);
  return Goal(p, 0.10 + 0.85 * head, 0.22 + 0.75 * head);
}

/** One side of the drop opens towards the visitor. Sound lands on its edge and sinks to the centre. */
Goal hollow(float kind) {
  const vec3 EAR = vec3(0.4215, 0.3813, 0.8228);
  if (kind > 0.5) {
    float u = fract(t.y + uFlow * (0.9 + t.z)); // drawn in from in front
    vec3 side = normalize(cross(EAR, globe(t.x * TAU, t.w - 0.5)));
    vec3 q = EAR * mix(1.5, 0.5, u) + side * mix(0.75, 0.05, u) * (0.3 + 0.7 * t.w);
    return Goal(q, sin(u * 3.1416) * (0.18 + 0.7 * uAudio.x), 0.4 + 0.5 * uAudio.x);
  }
  vec3 n = surface(0.0);
  float d = acos(clamp(dot(n, EAR), -1.0, 1.0));
  float sound = heard(1.0 - d / 1.7) * exp(-d * 0.55);
  float mouth = exp(-d * d / 0.62);
  float r = 1.0 + 0.35 * (body(n) - 0.95) - (0.50 + 0.10 * uAudio.y) * mouth;
  r += 0.10 * uAudio.x * smoothstep(0.6, 1.3, d) + 0.20 * sound * sin(d * 13.0 + uWave * 1.6);
  float lip = exp(-pow((d - 0.98) / 0.26, 2.0));
  float lit = lamp(n);
  return Goal(n * r, 0.12 + 0.14 * rim(n) + 0.32 * lit * lit + 0.34 * lip + 1.15 * sound,
    0.24 + 0.34 * lit + 0.22 * lip + 0.75 * sound);
}

/** Agents circle the core on two crossed orbits. */
vec3 agent(float index, float swarm) {
  float a = index * TAU / 3.0 + uSpin * (swarm < 0.5 ? 1.0 : -1.15) + swarm * 0.9;
  vec3 p = vec3(cos(a) * 0.86, 0.0, sin(a) * 0.86);
  p.yz = turn(1.02) * p.yz;
  p.xy = turn(swarm < 0.5 ? 0.62 : -0.62) * p.xy;
  return p;
}

Goal agents(float kind) {
  if (kind > 0.5) return dust();
  if (t.y < 0.30) {
    // The mind they report to: a small dense sphere that beats.
    vec3 n = lattice(t.x);
    n.xz = turn(uSpin * 1.6) * n.xz;
    float beat = 0.5 + 0.5 * sin(uChurn * 6.0 - n.y * 4.0);
    return Goal(n * body(n) * (0.31 + 0.02 * beat), 0.18 + 0.5 * beat * rim(n) + 0.2 * beat, 0.4 + 0.5 * beat);
  }
  float index = floor(t.x * 3.0);
  float own = fract(t.x * 3.0);
  vec3 home = agent(index, tone);
  if (t.w < 0.46) {
    // A member of a small spinning group.
    float beat = 0.5 + 0.5 * sin(uChurn * 5.0 + index * 2.1 + tone * 3.0);
    vec3 n = globe(own * TAU + uSpin * 5.0 * (t.z > 0.5 ? 1.0 : -1.0), asin((t.y - 0.65) / 0.351));
    float r = mix(0.03, 0.095, sqrt(t.z)) * (0.9 + 0.2 * beat);
    return Goal(home + n * r, 0.45 + 0.35 * beat, 0.45 + 0.4 * beat);
  }
  if (t.w < 0.80) {
    // A messenger, carrying work to an agent of the other swarm or to the core.
    float u = fract(own + uFlow * (0.9 + 0.8 * t.y));
    float to = floor(t.z * 4.0);
    vec3 end = to > 2.5 ? vec3(0.0) : agent(to, 1.0 - tone);
    vec3 bend = (home + end) * 0.5;
    bend += normalize(bend + vec3(0.001, 0.3, 0.2)) * 0.26;
    vec3 p = mix(mix(home, bend, u), mix(bend, end, u), u) + vec3(g, t.z - 0.5) * 0.011;
    float packet = pow(0.5 + 0.5 * sin(own * TAU * 2.0 + index), 4.0);
    return Goal(p, sin(u * 3.1416) * (0.16 + 0.7 * packet), 0.4 + 0.6 * packet);
  }
  float a = own * TAU + uSpin * 0.4;
  vec3 p = vec3(cos(a) * 0.86, 0.0, sin(a) * 0.86);
  p.yz = turn(1.02) * p.yz;
  p.xy = turn(tone < 0.5 ? 0.62 : -0.62) * p.xy;
  return Goal(p + vec3(g, 0.0) * 0.004, 0.22, 0.3);
}

/** The drop speaks with its whole body: every syllable swells new lobes out of it. */
Goal voice(float kind) {
  if (kind > 0.5) {
    float u = fract(t.y + uFlow * (1.2 + t.z)); // words leaving
    vec3 n = globe(t.x * TAU + uSpin, asin(t.w * 2.0 - 1.0));
    return Goal(n * (1.0 + 0.65 * u), (1.0 - u) * (0.15 + 0.9 * heard(u)), 0.4 + 0.5 * heard(u));
  }
  vec3 n = surface(0.0);
  float c = uChurn * 2.2;
  // Waves crossing at odd angles: lobes of different sizes, never a symmetrical figure.
  float lobe = 0.6 * sin(dot(n, vec3(2.9, 1.3, -1.7)) + c)
    + 0.6 * sin(dot(n, vec3(-1.6, 2.8, 1.9)) - c * 0.8 + 1.0)
    + 0.5 * sin(dot(n, vec3(1.2, -2.3, 3.1)) + c * 0.6 + 2.2);
  float peak = smoothstep(-0.1, 1.2, lobe);
  // The tips move first and the rest of the body follows.
  float sound = heard(0.22 * (1.0 - peak));
  float r = 0.38 + 0.42 * body(n) + 0.04 * lobe + sound * (0.08 + 0.58 * peak) + g.x * 0.003;
  r += sin(n.y * 16.0 - uWave * 2.5) * uAudio.z * 0.018;
  float lit = lamp(n);
  return Goal(n * r, 0.12 + 0.16 * rim(n) + 0.45 * lit * lit + sound * (0.12 + 0.75 * peak),
    0.22 + 0.42 * lit + sound * (0.15 + 0.6 * peak));
}

/** The drop cracks in two and the halves lose their alignment. */
Goal fracture(float kind) {
  if (kind > 0.5) return dust();
  float side;
  vec3 p;
  float light;
  float heat;
  if (t.w < 0.16) {
    // The edge of the crack.
    float y = t.y * 2.0 - 1.0;
    float rift = 0.10 * triangle(y * 1.55 + 0.25) + 0.05 * triangle(y * 4.3);
    side = t.z < 0.5 ? -1.0 : 1.0;
    p = vec3(rift + abs(g.x) * side * 0.008, y, sqrt(max(1.0 - y * y - rift * rift, 0.0)));
    p *= body(p);
    light = 0.75;
    heat = 0.85;
  } else {
    p = lattice(t.x);
    float rift = 0.10 * triangle(p.y * 1.55 + 0.25) + 0.05 * triangle(p.y * 4.3);
    side = p.x > rift ? 1.0 : -1.0;
    light = 0.10 + 0.55 * rim(p);
    heat = 0.3 + 0.3 * rim(p);
    p *= body(p);
  }
  p.xy = turn(side * -0.07) * p.xy;
  p.x += side * (0.10 + 0.008 * sin(uChurn * 4.0));
  p.y -= side * 0.05;
  // Slices slip sideways now and then: violent at first, rare later.
  float beat = floor(uChurn * 16.0);
  float slip = step(mix(0.45, 0.94, smoothstep(0.0, 1.6, uElapsed)), hash(beat));
  p.x += slip * (hash(floor(p.y * 9.0) + beat * 3.1) - 0.5) * 0.20;
  return Goal(p, light, heat);
}

/** Without the AI only the shell is left: the drop in sparse, unlit dots, with nothing around it. */
Goal shell(float kind) {
  vec3 n = surface(0.0, 2600.0);
  vec3 p = n * body(n) * vec3(1.06, 0.98, 1.0);
  // The far side would double the dots and break their order.
  float front = smoothstep(-0.02, 0.10, p.z);
  return Goal(p, kind > 0.5 ? 0.0 : (0.05 + 0.16 * rim(n)) * front, 0.45);
}

/** Easter egg: the same living drop, laughing with its eyes shut. */
Goal laugh(float kind) {
  if (kind > 0.5) return dust();
  float alive = 1.0 - uSnap;
  float time = uElapsed * alive;
  // Bursts of laughter with a breath in between.
  float fit = smoothstep(-0.3, 0.5, sin(time * 2.4 + 0.4)) * alive;
  float ha = (0.5 + 0.5 * sin(time * 13.0)) * fit;
  vec3 p;
  float light;
  float heat;
  if (t.w < ${LAUGH.eyes}) {
    Goal drop = skin(0.25);
    p = drop.p;
    // The light withdraws from the face, as it does from the hollow of a listening orb.
    float face = smoothstep(0.74, 0.40, length((p.xy - vec2(0.0, -0.05)) * vec2(0.95, 1.0)))
      * smoothstep(-0.1, 0.3, p.z);
    light = drop.light * (1.0 - 0.84 * face);
    heat = drop.heat;
  } else {
    float s = t.x * 2.0 - 1.0;
    float open = 0.30 + 0.09 * ha + 0.14 * uAudio.x;
    vec2 q;
    light = 0.80;
    heat = 0.86;
    if (t.w < ${LAUGH.mouth}) {
      // Eyes shut with joy: brush strokes, full in the middle and thin at the ends.
      float a = 1.5708 + s * 1.38;
      float brush = 0.024 * sqrt(1.0 - 0.9 * s * s);
      q = vec2(cos(a), sin(a) * (0.95 - 0.2 * ha)) * (0.150 + (fract(t.y * 2.0) * 2.0 - 1.0) * brush);
      q += vec2(t.y < 0.5 ? -0.33 : 0.33, 0.10 + 0.03 * ha);
    } else if (t.w < ${LAUGH.tongue}) {
      // The mouth: a lip that sags a little and a deep curve below it.
      float a = 1.5708 * (1.0 + s);
      q = t.y < 0.36
        ? vec2(0.31 * s, -0.025 * (1.0 - s * s))
        : vec2(0.31 * cos(a), -open * pow(max(sin(a), 0.0), 0.8));
      q += g * 0.0065;
      q.y -= 0.12;
    } else {
      // The tongue rests on the bottom of the mouth, softer than the lines around it.
      float x = s * 0.20;
      float low = -open * pow(1.0 - x * x / 0.0961, 0.4) + 0.025;
      float high = -open + 0.03 + 0.15 * sqrt(1.0 - s * s);
      q = vec2(x, mix(low, max(low, high), t.y) - 0.12);
      light = 0.34 + 0.3 * smoothstep(0.8, 1.0, t.y);
      heat = 0.46 + 0.2 * smoothstep(0.8, 1.0, t.y);
    }
    q *= 0.75;
    // Drawn on the drop itself, so the face breathes with it.
    vec3 n = vec3(q, sqrt(max(1.0 - dot(q, q), 0.0)));
    p = n * mix(0.98, body(n), 0.35);
  }
  // The whole body shakes with laughter, leans back and sways.
  p.yz = turn(-0.10 * fit) * p.yz;
  p.xy = turn(0.12 * sin(time * 2.1)) * p.xy;
  p *= 1.0 + vec3(-0.025, 0.045, 0.0) * ha;
  p.y += 0.05 * ha;
  return Goal(p, light, heat);
}

Goal goalOf(int form, float kind) {
  if (form == 1) return ring(kind);
  if (form == 2) return hollow(kind);
  if (form == 3) return agents(kind);
  if (form == 4) return voice(kind);
  if (form == 6) return fracture(kind);
  if (form == 7) return shell(kind);
  if (form == 8) return laugh(kind);
  if (kind > 0.5) return dust();
  return skin(form == 5 ? 0.75 : 0.0);
}

void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  t = texelFetch(uTraits, at, 0);
  vec4 role = texelFetch(uRoles, at, 0);
  tone = role.y;
  g = clamp(role.zw, -2.6, 2.6);
  vec4 self = texelFetch(uPositions, at, 0);
  vec4 motion = texelFetch(uVelocities, at, 0);

  // Everyone notices a change of state at a different moment.
  Goal goal = goalOf(uBlend > t.w * 0.7 + t.z * 0.25 ? uTo : uFrom, role.x);

  if (uSnap > 0.5) {
    outPosition = vec4(goal.p, goal.light);
    outVelocity = vec4(0.0, 0.0, 0.0, goal.heat);
    return;
  }
  if (uReset > 0.5) {
    // Unrelated to the traits that pick a destination, or the cloud would show a seam.
    vec3 n = globe(fract(t.x * 913.7 + t.z * 71.3) * TAU, asin(fract(t.y * 577.3 + t.w * 39.1) * 2.0 - 1.0));
    outPosition = vec4(n * (0.7 + 0.75 * fract(t.z * 311.9 + t.x * 17.7)), 0.0);
    outVelocity = vec4(cross(n, vec3(0.0, 1.0, 0.0)) * 0.8, 0.3);
    return;
  }

  vec3 p = self.xyz;
  vec3 v = motion.xyz;
  // The orb travels across the page and lighter particles are left behind.
  p.xy -= uShift * (0.12 + 0.5 * t.z * t.z);

  // Temperament: how firmly this one holds its place, and when it takes a stroll.
  float stroll = smoothstep(0.90, 0.95, fract(uChurn * 0.10 * (0.6 + t.x) + t.y * 7.0 + t.z));
  float grip = uGrip * mix(0.55, 1.7, t.w) * mix(1.0, 0.16, stroll);
  vec3 force = (goal.p - p) * grip - v * 2.0 * sqrt(grip) * mix(0.55, 0.95, t.x);

  vec3 clock = uChurn * (1.2 + 2.2 * t.xyz) + t.yzx * 40.0;
  vec3 urge = vec3(sin(clock.x + p.y * 4.0), sin(clock.y + p.z * 4.0), sin(clock.z + p.x * 4.0));
  force += urge * uWander * (0.25 + 1.0 * t.z * t.z + 1.4 * stroll) * (role.x > 0.5 ? 1.5 : 0.3);

  // The pointer stirs whoever is near it: drawn in from afar, never through the centre.
  vec2 away = p.xy - uPointer.xy;
  float d = length(away) + 1e-3;
  float near = exp(-d * d * 9.0) * uPointer.z * smoothstep(-0.7, 0.5, p.z);
  force.xy += near * min(uGrip / 22.0, 1.0) * (away / d * (0.16 - d) * 26.0 + vec2(-away.y, away.x) / d * 3.2);

  float r = length(p) + 1e-3;
  if (uConfirm >= 0.0) {
    float front = (r - uConfirm * 1.9) / 0.16;
    force += p / r * exp(-front * front) * (1.0 - uConfirm) * (5.0 + 7.0 * t.y);
    goal.heat += exp(-front * front) * (1.0 - uConfirm) * 0.7;
    goal.light += exp(-front * front) * (1.0 - uConfirm) * 0.5;
  }

  v += force * uDt;
  p += v * uDt;
  float ease = 1.0 - exp(-uDt * 9.0);
  outPosition = vec4(p, mix(self.w, goal.light + near * 0.25, ease));
  outVelocity = vec4(v, mix(motion.w, goal.heat + near * 0.2, ease));
}
`;
