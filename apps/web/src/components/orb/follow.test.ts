import { expect, it } from 'vitest';
import { stepSpring } from './follow';

const travel = (fps: number, seconds: number) => {
  const spring = { value: 0, velocity: 0 };
  let peak = 0;
  for (let i = 0; i < fps * seconds; i++) {
    stepSpring(spring, 100, 8, 1 / fps);
    peak = Math.max(peak, spring.value);
  }
  return { ...spring, peak };
};

it('settles on the target without overshooting', () => {
  const end = travel(60, 3);
  expect(end.value).toBeCloseTo(100, 3);
  expect(end.peak).toBeLessThanOrEqual(100.0001);
});

it('is frame-rate independent', () => {
  expect(travel(30, 0.3).value).toBeCloseTo(travel(120, 0.3).value, 6);
});
