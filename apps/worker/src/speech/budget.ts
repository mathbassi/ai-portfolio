import type { Config, Env } from '../env';

export interface SpeechLimits {
  monthlyChars: number;
  dailyChars: number;
}
export interface SpeechLedger {
  day: string;
  daily: number;
  monthly: number;
}

export interface SpeechBudget {
  /** Counts the characters before the call. False means there is no room, or nobody is counting. */
  spend(chars: number): Promise<boolean>;
  refund(chars: number): Promise<void>;
  hasRoom(): Promise<boolean>;
}

/** Google Cloud bills by calendar month in Pacific time, so the count turns over with it. */
const pacificDay = (now: number) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);

export function refreshSpeech(state: SpeechLedger | undefined, now: number): SpeechLedger {
  const day = pacificDay(now);
  if (!state) return { day, daily: 0, monthly: 0 };
  return {
    day,
    daily: state.day === day ? state.daily : 0,
    monthly: state.day.slice(0, 7) === day.slice(0, 7) ? state.monthly : 0,
  };
}

export const fits = (state: SpeechLedger, chars: number, limits: SpeechLimits) =>
  state.daily + chars <= limits.dailyChars && state.monthly + chars <= limits.monthlyChars;

/** A negative amount is a refund. */
export function count(state: SpeechLedger, chars: number): void {
  state.daily = Math.max(0, state.daily + chars);
  state.monthly = Math.max(0, state.monthly + chars);
}

/** Beyond the free characters Google charges, so any doubt about the count is a refusal. */
export function durableSpeechBudget(env: Env, config: Config): SpeechBudget {
  const limits: SpeechLimits = {
    monthlyChars: config.speechMonthlyChars,
    dailyChars: config.speechDailyChars,
  };
  const stub = () => {
    if (!env.USAGE) throw new Error('missing USAGE binding');
    return env.USAGE.get(env.USAGE.idFromName('global'));
  };
  return {
    async spend(chars) {
      try {
        return await stub().spendSpeech(chars, limits);
      } catch {
        return false;
      }
    },
    async refund(chars) {
      await Promise.resolve()
        .then(() => stub().refundSpeech(chars))
        .catch(() => undefined);
    },
    async hasRoom() {
      try {
        return await stub().speechHasRoom(limits);
      } catch {
        return false;
      }
    },
  };
}
