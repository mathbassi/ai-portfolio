/** Critically damped spring, integrated exactly so it is stable at any frame rate. */
export interface Spring {
  value: number;
  velocity: number;
}

export function stepSpring(spring: Spring, target: number, omega: number, dt: number) {
  const x = spring.value - target;
  const c = spring.velocity + omega * x;
  const decay = Math.exp(-omega * dt);
  spring.value = target + (x + c * dt) * decay;
  spring.velocity = (spring.velocity - omega * c * dt) * decay;
}
