import { expect, it } from 'vitest';
import { buildSeeds, KIND } from './swarm';

it('keeps every job and tone in any share of the particles', () => {
  const { roles } = buildSeeds(16_384);
  const drawn = Array.from({ length: 1000 }, (_, i) => [roles[i * 4], roles[i * 4 + 1]]);
  for (const kind of Object.values(KIND)) {
    for (const tone of [0, 1]) {
      expect(drawn.filter(([k, t]) => k === kind && t === tone).length).toBeGreaterThan(5);
    }
  }
});
