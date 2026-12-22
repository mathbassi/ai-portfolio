import { useSyncExternalStore } from 'react';
import { useAssistant } from '../../stores/assistant';

const never = () => () => undefined;

/** Technical readout, only with ?debug=1. */
export function Diagnostics() {
  const enabled = useSyncExternalStore(
    never,
    () => new URLSearchParams(location.search).has('debug'),
    () => false,
  );
  const { graphics, metrics, machine } = useAssistant();
  if (!enabled) return null;
  const rows: [string, string | number | null | undefined][] = [
    ['state', machine.phase],
    ['fps', graphics?.fps],
    ['particles', graphics?.particles],
    ['dpr', graphics?.dpr],
    ['model', metrics?.model],
    ['first token ms', metrics?.timeToFirstTokenMs],
    ['total ms', metrics?.totalMs],
    ['tools', metrics?.toolCalls],
    ['fallback', metrics ? String(metrics.fallback) : null],
    [metrics?.estimated ? 'tokens (est.)' : 'tokens', metrics?.completionTokens],
    ['neurons (est.)', metrics?.neurons],
  ];
  return (
    <dl className="fixed right-4 bottom-4 z-20 grid grid-cols-[auto_auto] gap-x-4 rounded bg-deep/95 p-3 font-mono text-[11px] text-soft">
      {rows.map(([name, value]) => (
        <div key={name} className="contents">
          <dt>{name}</dt>
          <dd className="text-right text-ink">{value ?? '–'}</dd>
        </div>
      ))}
    </dl>
  );
}
