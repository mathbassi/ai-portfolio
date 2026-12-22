export function createRandom(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const gaussian = (random: () => number) =>
  Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());

export const KIND = { skin: 0, dust: 1 } as const;

/**
 * What makes each particle an individual: four random traits, its job, its tone (0 = pale,
 * 1 = blue to cyan) and its own offset from the crowd. Jobs are interleaved, so drawing only the
 * first n particles is still a faithful orb.
 */
export function buildSeeds(count: number, seed = 29) {
  const random = createRandom(seed);
  const traits = new Float32Array(count * 4);
  const roles = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const kind = random() < 0.95 ? KIND.skin : KIND.dust;
    const tone = random() < 0.35 ? 0 : 1;
    traits.set([random(), random(), random(), random()], i * 4);
    roles.set([kind, tone, gaussian(random), gaussian(random)], i * 4);
  }
  return { traits, roles };
}
