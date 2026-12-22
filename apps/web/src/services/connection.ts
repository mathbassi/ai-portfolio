import { setServerVoice } from './speech';
import { useAssistant } from '../stores/assistant';

/** Long enough for the state to be read instead of flashing by. It never blocks a question. */
const MIN_VISIBLE = 1600;
const TIMEOUT = 8000;

const ATTEMPTS = 3;
const RETRY_AFTER = 1200;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function isLimited(signal: AbortSignal, attempt = 1): Promise<boolean> {
  try {
    const response = await fetch('/api/health', {
      signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT)]),
    });
    const body = (await response.json()) as {
      limited?: boolean;
      speech?: boolean;
      contact?: boolean;
    };
    if (response.ok) {
      setServerVoice(body.speech === true);
      useAssistant.setState({ canMessage: body.contact !== false });
      return body.limited === true;
    }
  } catch {
    /* unreachable: try again below */
  }
  if (signal.aborted || attempt === ATTEMPTS) return true;
  await wait(RETRY_AFTER);
  return isLimited(signal, attempt + 1);
}

/** Finds out whether answers are available, now and whenever the network comes back. */
export function watchConnection(): () => void {
  const { dispatch } = useAssistant.getState();
  const phase = () => useAssistant.getState().machine.phase;
  let current = new AbortController();

  const connect = async () => {
    current.abort();
    const { signal } = (current = new AbortController());
    dispatch({ type: 'connect' });
    const [limited] = await Promise.all([isLimited(signal), wait(MIN_VISIBLE)]);
    // Anything the visitor started meanwhile knows better.
    if (!signal.aborted && phase() === 'connecting') dispatch({ type: 'availability', limited });
  };
  const online = () => {
    if (phase() === 'offline') void connect();
  };
  const offline = () => {
    current.abort();
    dispatch({ type: 'availability', limited: true });
  };

  void connect();
  addEventListener('online', online);
  addEventListener('offline', offline);
  return () => {
    current.abort();
    removeEventListener('online', online);
    removeEventListener('offline', offline);
  };
}
