import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Component, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { Matrix4, Euler } from 'three';
import type { OrbProps } from './contract';
import { createOrbScene } from './createOrbScene';
import { stepSpring } from './follow';
import { createOrbMotion, smoothing, stepOrbMotion } from './orbState';
import { createFrameMonitor, detectProfile, type QualityProfile } from './quality';

export type OrbComponentProps = OrbProps & {
  /**
   * WebGL threw, lost its context for good, or cannot sustain 15 fps at the lowest quality.
   * Unmount the orb and show OrbFallback instead.
   */
  onFail?: () => void;
};

const SPHERE_RATIO = 0.72;
/** The simulation never needs more than ~72 fps, even on high refresh rate displays. */
const MIN_FRAME = 1 / 80;
const RESTORE_TIMEOUT = 4000;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

function usePointer() {
  const pointer = useRef({ x: 0, y: 0, active: false, moved: 0 });
  useEffect(() => {
    const p = pointer.current;
    const move = (e: PointerEvent) => {
      p.x = e.clientX;
      p.y = e.clientY;
      p.active = true;
      p.moved = performance.now();
    };
    const end = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') p.active = false;
    };
    const leave = () => {
      p.active = false;
    };
    const options = { passive: true } as const;
    addEventListener('pointermove', move, options);
    addEventListener('pointerdown', move, options);
    addEventListener('pointerup', end, options);
    addEventListener('pointercancel', end, options);
    document.documentElement.addEventListener('pointerleave', leave, options);
    addEventListener('blur', leave);
    return () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerdown', move);
      removeEventListener('pointerup', end);
      removeEventListener('pointercancel', end);
      document.documentElement.removeEventListener('pointerleave', leave);
      removeEventListener('blur', leave);
    };
  }, []);
  return pointer;
}

function OrbScene({ profile, ...props }: OrbComponentProps & { profile: QualityProfile }) {
  const { anchor, onFail } = props;
  const renderer = useThree((s) => s.gl);
  const canvas = renderer.domElement;
  const setDpr = useThree((s) => s.setDpr);
  const pointer = usePointer();
  const orb = useMemo(() => createOrbScene(renderer, profile.side), [renderer, profile]);
  useEffect(() => () => orb.dispose(), [orb]);

  const level = useRef(0);
  const sim = useRef({
    motion: createOrbMotion(props.state),
    monitor: createFrameMonitor(45),
    unusable: createFrameMonitor(15),
    x: { value: 0, velocity: 0 },
    y: { value: 0, velocity: 0 },
    size: { value: 0, velocity: 0 },
    target: { x: 0, y: 0, size: 0 },
    placed: false,
    missing: 0,
    opacity: 0,
    reveal: 0,
    scale: 1,
    pointer: { x: 0, y: 0, strength: 0, yaw: 0, pitch: 0 },
    pending: 0,
    dirty: true,
    stats: { time: 0, frames: 0, particles: 0 },
    matrix: new Matrix4(),
    euler: new Euler(),
  });

  useEffect(() => {
    let timer = 0;
    const lost = () => {
      timer = window.setTimeout(() => onFail?.(), RESTORE_TIMEOUT);
    };
    const restored = () => {
      clearTimeout(timer);
      orb.reset();
      sim.current.dirty = true;
    };
    canvas.addEventListener('webglcontextlost', lost);
    canvas.addEventListener('webglcontextrestored', restored);
    return () => {
      clearTimeout(timer);
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('webglcontextrestored', restored);
    };
  }, [canvas, onFail, orb]);

  // A positive priority hands rendering over to us, so idle frames can be skipped.
  useFrame(({ gl, scene, camera, size, viewport }, rawDelta) => {
    const s = sim.current;
    const { state, sampleAudio, reducedMotion, onStats } = props;

    if (!reducedMotion) {
      if (level.current < profile.levels.length - 1) {
        if (s.monitor(rawDelta)) {
          level.current++;
          setDpr(profile.levels[level.current]!.dpr);
          s.dirty = true;
        }
      } else if (s.unusable(rawDelta)) {
        onFail?.(); // e.g. software rendering: the static fallback serves better
      }
    }

    s.stats.time += rawDelta;
    if (s.stats.time >= 1) {
      const { time, frames, particles } = s.stats;
      onStats?.({ fps: Math.round(frames / time), particles, dpr: viewport.dpr });
      s.stats.time = s.stats.frames = 0;
    }

    s.pending += rawDelta;
    if (s.pending < MIN_FRAME) return;
    const compact = s.size.value * SPHERE_RATIO < 200;
    const calm = (state === 'idle' || state === 'offline') && compact;
    const still = Math.abs(s.x.velocity) + Math.abs(s.y.velocity) + Math.abs(s.size.velocity) < 2;
    const resting = calm && still && s.pointer.strength < 0.02 && s.opacity > 0.99;
    const dt = Math.min(s.pending, 0.1);

    // --- Placement -------------------------------------------------------------------------
    const rect = anchor.current?.getBoundingClientRect();
    const present = rect !== undefined && rect.width > 1 && rect.height > 1;
    const visible =
      present &&
      rect.bottom > 0 &&
      rect.right > 0 &&
      rect.top < size.height &&
      rect.left < size.width;
    if (present && visible) {
      const next = {
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
        size: Math.min(rect.width, rect.height),
      };
      const shift =
        Math.abs(next.x - s.target.x) +
        Math.abs(next.y - s.target.y) +
        Math.abs(next.size - s.target.size);
      if (shift > 0.1) s.dirty = true;
      s.target = next;
      s.missing = 0;
      if (!s.placed || s.opacity < 0.02 || reducedMotion) {
        s.x = { value: next.x, velocity: 0 };
        s.y = { value: next.y, velocity: 0 };
        s.size = { value: next.size, velocity: 0 };
        s.placed = true;
      }
    } else {
      s.missing += dt;
    }

    if (resting && !s.dirty && s.pending < 1 / 33) return;
    s.pending = 0;

    const before = { x: s.x.value, y: s.y.value };
    stepSpring(s.x, s.target.x, 8.5, dt);
    stepSpring(s.y, s.target.y, 8.5, dt);
    stepSpring(s.size, s.target.size, 7, dt);

    // Layouts may unmount the anchor for a moment while they swap: hold before fading.
    const shown = s.placed && s.missing < 0.45 ? 1 : 0;
    s.opacity += (shown - s.opacity) * smoothing(shown ? 5 : 7, dt);
    if (Math.abs(shown - s.opacity) < 0.003) s.opacity = shown;
    s.reveal = reducedMotion ? 1 : Math.min(1, s.reveal + (s.placed ? dt / 1.9 : 0));

    const settling = stepOrbMotion(s.motion, state, sampleAudio(), dt, reducedMotion);
    const animating = !reducedMotion || settling || s.opacity !== shown;
    if (!s.dirty && (!animating || (s.opacity === 0 && shown === 0))) return;
    s.dirty = false;

    // --- Pointer ---------------------------------------------------------------------------
    const { params, phase, audio } = s.motion;
    const radius = Math.max(1, (s.size.value * SPHERE_RATIO) / 2);
    const p = pointer.current;
    const px = (p.x - s.x.value) / radius;
    const py = (s.y.value - p.y) / radius;
    const reach = p.active && !reducedMotion ? 1 : 0;
    const proximity = reach * clamp01(1.9 - Math.hypot(px, py)) ** 1.5;
    const kp = smoothing(6, dt);
    // Snap to the entry point so the attraction never sweeps across the orb.
    const kf = s.pointer.strength < 0.02 ? 1 : smoothing(11, dt);
    s.pointer.x += (px - s.pointer.x) * kf;
    s.pointer.y += (py - s.pointer.y) * kf;
    s.pointer.strength += (Math.min(1, proximity) - s.pointer.strength) * kp;
    const nx = reach * Math.max(-1, Math.min(1, (p.x - s.x.value) / (size.width * 0.6)));
    const ny = reach * Math.max(-1, Math.min(1, (p.y - s.y.value) / (size.height * 0.6)));
    s.pointer.yaw += (nx * 0.42 - s.pointer.yaw) * smoothing(3, dt);
    s.pointer.pitch += (ny * 0.32 - s.pointer.pitch) * smoothing(3, dt);

    // --- Uniforms --------------------------------------------------------------------------
    const u = orb.uniforms;
    const unit = radius * params.scale;
    const cx = s.x.value + s.pointer.yaw * radius * 0.07;
    const cy = s.y.value + s.pointer.pitch * radius * 0.07;
    u.uCenter.value.set((cx / size.width) * 2 - 1, 1 - (cy / size.height) * 2);
    u.uUnit.value.set((2 * unit) / size.width, (2 * unit) / size.height);
    s.euler.set(s.pointer.pitch, s.pointer.yaw, 0);
    u.uRotation.value.setFromMatrix4(s.matrix.makeRotationFromEuler(s.euler));
    u.uDpr.value = viewport.dpr;
    u.uOpacity.value = s.opacity;
    u.uReveal.value = 1 - (1 - s.reveal) ** 3;
    u.uEnergy.value = params.energy;
    u.uBody.value = params.body;
    u.uWarn.value = params.warn;
    u.uSaturation.value = params.saturation;
    u.uFestive.value = params.festive;
    u.uBreath.value = s.motion.breath;
    u.uConfirm.value = s.motion.confirm;
    u.uAudio.value.set(audio.level, audio.low, audio.mid, audio.high);

    // --- Particles -------------------------------------------------------------------------
    const { form, history, historyAge, elapsed } = s.motion;
    const m = orb.simulation;
    m.uSnap.value = reducedMotion ? 1 : 0;
    m.uFrom.value = form.from;
    m.uTo.value = form.to;
    m.uBlend.value = form.blend;
    m.uFlow.value = phase.flow;
    m.uSpin.value = phase.spin;
    m.uChurn.value = phase.churn;
    m.uWave.value = phase.wave;
    m.uWander.value = params.wander;
    m.uGrip.value = params.grip;
    m.uElapsed.value = elapsed;
    m.uHistory.value = history;
    m.uHistoryAge.value = historyAge;
    m.uPointer.value.set(s.pointer.x, s.pointer.y, s.pointer.strength);
    const limit = (v: number) => Math.max(-0.15, Math.min(0.15, v / radius));
    m.uShift.value.set(limit(s.x.value - before.x), limit(before.y - s.y.value));
    orb.advance(dt);

    const detail = clamp01((radius * 2 - 70) / 330);
    u.uDetail.value = detail * detail * (3 - 2 * detail);
    // Constant visual density: a small orb needs far fewer particles.
    const share = Math.min(1, Math.max(0.05, (radius * 2) / profile.fullSize) ** 1.5);
    const drawn = profile.side ** 2 * share * profile.levels[level.current]!.density;
    orb.setDrawn(drawn);

    gl.render(scene, camera);

    s.stats.frames++;
    s.stats.particles = Math.round(drawn);
  }, 1);

  return <primitive object={orb.group} dispose={null} />;
}

class OrbBoundary extends Component<{ onFail?: () => void; children: ReactNode }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch() {
    this.props.onFail?.();
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

export default function Orb(props: OrbComponentProps) {
  const [profile] = useState(detectProfile);
  const [hidden, setHidden] = useState(() => document.hidden);
  useEffect(() => {
    const update = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);

  return (
    <OrbBoundary onFail={props.onFail}>
      <div
        aria-hidden="true"
        style={{ position: 'fixed', inset: 0, zIndex: 0, pointerEvents: 'none' }}
      >
        <Canvas
          flat
          linear
          dpr={profile.levels[0]!.dpr}
          frameloop={hidden ? 'never' : 'always'}
          gl={{
            alpha: true,
            premultipliedAlpha: true,
            antialias: profile.levels[0]!.dpr < 1.5,
            depth: false,
            stencil: false,
            powerPreference: 'high-performance',
          }}
          style={{ pointerEvents: 'none' }}
        >
          <OrbScene {...props} profile={profile} />
        </Canvas>
      </div>
    </OrbBoundary>
  );
}
