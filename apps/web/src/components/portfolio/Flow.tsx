import type { Localized } from '@portfolio/shared';
import { useRoute } from '../../hooks/useLocale';

/** The real steps of a project, drawn small in the list and labelled on its page. */
export function FlowMark({ steps }: { steps: number }) {
  if (steps < 2) return null;
  const gap = 26;
  return (
    <svg
      width={(steps - 1) * gap + 10}
      height="12"
      aria-hidden="true"
      className="text-blue transition-colors duration-300 group-hover:text-cyan"
    >
      <line x1="5" x2={(steps - 1) * gap + 5} y1="6" y2="6" stroke="var(--color-line)" />
      {Array.from({ length: steps }, (_, i) => (
        <circle key={i} cx={i * gap + 5} cy="6" r={i === steps - 1 ? 4 : 2.5} fill="currentColor" />
      ))}
    </svg>
  );
}

export function FlowDiagram({ steps }: { steps: Localized[] }) {
  const { locale } = useRoute();
  return (
    <ol className="flex flex-col sm:flex-row">
      {steps.map((step, i) => (
        <li
          key={i}
          className="relative flex-1 sm:last:flex-none max-sm:pb-7 max-sm:pl-7 sm:pt-7 sm:pr-4"
        >
          {i < steps.length - 1 && (
            <svg
              aria-hidden="true"
              className="absolute overflow-visible max-sm:top-2 max-sm:left-[5px] max-sm:h-full max-sm:w-px sm:top-[5px] sm:left-1.5 sm:h-px sm:w-full"
            >
              <line
                className="flow-line sm:hidden"
                x1="0"
                x2="0"
                y1="0"
                y2="100%"
                stroke="var(--color-blue)"
                strokeWidth="1.5"
              />
              <line
                className="flow-line max-sm:hidden"
                x1="0"
                x2="100%"
                y1="0"
                y2="0"
                stroke="var(--color-blue)"
                strokeWidth="1.5"
              />
            </svg>
          )}
          <span
            aria-hidden="true"
            className={`absolute rounded-full max-sm:top-1.5 max-sm:left-0 sm:top-0 sm:left-0 ${
              i === steps.length - 1
                ? 'size-[11px] bg-cyan'
                : 'size-[11px] bg-blue ring-4 ring-void'
            }`}
          />
          <span className="text-[15px] leading-snug">{step[locale]}</span>
        </li>
      ))}
    </ol>
  );
}
