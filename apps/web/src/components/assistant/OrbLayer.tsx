import {
  Component,
  useCallback,
  useEffect,
  useState,
  lazy,
  Suspense,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from 'react';
import { sampleAudio } from '../../services/audio';
import { orbStateOf } from '../../stores/machine';
import { useAssistant } from '../../stores/assistant';
import type { OrbProps } from '../orb/contract';
import { supportsWebGL } from '../orb/webgl';

const Orb = lazy(() => import('../orb/Orb'));

class Boundary extends Component<{ onFail: () => void; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError = () => ({ failed: true });
  override componentDidCatch() {
    this.props.onFail();
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

const REDUCED = '(prefers-reduced-motion: reduce)';
const subscribe = (notify: () => void) => {
  const query = matchMedia(REDUCED);
  query.addEventListener('change', notify);
  return () => query.removeEventListener('change', notify);
};
let webgl: boolean | undefined;
const never = () => () => undefined;

const onStats: OrbProps['onStats'] = (graphics) => useAssistant.setState({ graphics });

export function OrbLayer({ anchor }: { anchor: RefObject<HTMLDivElement | null> }) {
  const state = useAssistant((s) => (s.joking ? 'joking' : orbStateOf(s.machine.phase)));
  const [failed, setFailed] = useState(false);
  const onFail = useCallback(() => setFailed(true), []);
  const reducedMotion = useSyncExternalStore(
    subscribe,
    () => matchMedia(REDUCED).matches,
    () => false,
  );
  // False while hydrating, so the server markup matches.
  const ready = useSyncExternalStore(
    never,
    () => (webgl ??= supportsWebGL()),
    () => false,
  );
  // Never while the live orb is still loading: it forms by itself, out of nothing.
  useEffect(() => useAssistant.setState({ orbStatic: failed || !supportsWebGL() }), [failed]);
  return (
    <div className="orb-layer" data-state={state} aria-hidden="true">
      {ready && !failed && (
        <Boundary onFail={onFail}>
          <Suspense>
            <Orb
              state={state}
              anchor={anchor}
              sampleAudio={sampleAudio}
              reducedMotion={reducedMotion}
              onStats={onStats}
              onFail={onFail}
            />
          </Suspense>
        </Boundary>
      )}
    </div>
  );
}
