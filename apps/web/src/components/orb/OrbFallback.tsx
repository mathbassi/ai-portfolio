import type { AssistantState } from './contract';

const POINTS = 2600;
const LAYERS = [
  { color: '#1C4FB0', opacity: 0.55 },
  { color: '#287CFF', opacity: 0.7 },
  { color: '#4DEBFF', opacity: 0.85 },
];

/** The front of the live orb at rest: evenly spaced dots, grouped from the dark to the lit side. */
const DOTS = (() => {
  const paths = LAYERS.map(() => '');
  for (let i = 0; i < POINTS; i++) {
    const y = 1 - (2 * (i + 0.5)) / POINTS;
    const r = Math.sqrt(1 - y * y);
    const a = ((i * 0.61803399) % 1) * 2 * Math.PI;
    const [x, z] = [r * Math.sin(a), r * Math.cos(a)];
    if (z < 0) continue;
    const light = x * 0.67 + y * 0.67 + z * 0.3;
    const layer = light > 0.72 ? 2 : light > 0.2 ? 1 : 0;
    const reach =
      95 +
      19 * Math.sin(2.1 * x + 0.9) * Math.sin(1.8 * y - 0.7) +
      11 * Math.sin(3 * z + 0.6) +
      7 * Math.sin(4 * y + 2 * x - 1);
    paths[layer] +=
      `M${(100 + x * reach * 1.06).toFixed(1)} ${(100 - y * reach * 0.98).toFixed(1)}h0`;
  }
  return paths;
})();

/** Static rendering of the orb. Fills its parent; the sphere spans 72% like the live version. */
export default function OrbFallback({ state = 'idle' }: { state?: AssistantState }) {
  const off = state === 'offline';
  const tint = state === 'error' ? '#F2C078' : off ? '#8090A8' : null;
  return (
    <svg
      viewBox="-39 -39 278 278"
      width="100%"
      height="100%"
      aria-hidden="true"
      focusable="false"
      style={{ display: 'block', pointerEvents: 'none', overflow: 'visible' }}
    >
      <g fill="none" strokeWidth="1.1" strokeLinecap="round" opacity={off ? 0.5 : 1}>
        {LAYERS.map(({ color, opacity }, i) => (
          <path key={color} d={DOTS[i]} stroke={tint ?? color} opacity={opacity} />
        ))}
      </g>
    </svg>
  );
}
