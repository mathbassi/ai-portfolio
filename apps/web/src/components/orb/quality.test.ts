import { expect, it } from 'vitest';
import { createFrameMonitor } from './quality';

const feed = (monitor: (dt: number) => boolean, fps: number, seconds: number) => {
  let degraded = 0;
  for (let i = 0; i < fps * seconds; i++) if (monitor(1 / fps)) degraded++;
  return degraded;
};

it('degrades only on sustained low frame rates', () => {
  expect(feed(createFrameMonitor(45), 60, 20)).toBe(0);
  expect(feed(createFrameMonitor(45), 25, 2)).toBe(0);
  expect(feed(createFrameMonitor(45), 25, 4)).toBe(1);
});

it('ignores isolated stalls', () => {
  const monitor = createFrameMonitor(45);
  for (let i = 0; i < 10; i++) expect(monitor(2)).toBe(false);
});
