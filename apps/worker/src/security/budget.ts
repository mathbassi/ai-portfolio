import { estimateNeurons, type Config, type Env } from '../env';

export type AcquireResult =
  | { ok: true; id: string }
  | { ok: false; reason: 'quota_exhausted' | 'busy' | 'provider_unavailable' };

export interface ModelBudget {
  /** Reserves the worst case of a call and one concurrency slot. */
  acquire(neurons: number): Promise<AcquireResult>;
  /** Replaces the reservation with the cost. `exhausted` closes the day. */
  settle(id: string, neurons: number, exhausted: boolean): Promise<void>;
  isExhausted(): Promise<boolean>;
}

export interface LedgerLimits {
  dailyNeurons: number;
  maxConcurrent: number;
  leaseMs: number;
}
export interface LedgerState {
  /** UTC day, the same reset as the Workers AI allocation. */
  day: string;
  used: number;
  leases: { id: string; neurons: number; expires: number }[];
}

const utcDay = (now: number) => new Date(now).toISOString().slice(0, 10);

/** Rolls the day over and turns expired leases into spent neurons, the safe assumption. */
export function refresh(state: LedgerState | undefined, now: number): LedgerState {
  const day = utcDay(now);
  const leases = state?.leases ?? [];
  const live = leases.filter((l) => l.expires > now);
  const lost = leases.filter((l) => l.expires <= now).reduce((sum, l) => sum + l.neurons, 0);
  return { day, used: state?.day === day ? state.used + lost : 0, leases: live };
}

const reserved = (state: LedgerState) => state.leases.reduce((sum, l) => sum + l.neurons, 0);

export function acquire(
  state: LedgerState,
  neurons: number,
  limits: LedgerLimits,
  id: string,
  now: number,
): AcquireResult {
  if (state.leases.length >= limits.maxConcurrent) return { ok: false, reason: 'busy' };
  if (state.used + reserved(state) + neurons > limits.dailyNeurons) {
    return { ok: false, reason: 'quota_exhausted' };
  }
  state.leases.push({ id, neurons, expires: now + limits.leaseMs });
  return { ok: true, id };
}

export function settle(state: LedgerState, id: string, neurons: number, exhausted: boolean) {
  const position = state.leases.findIndex((l) => l.id === id);
  // Unknown means it expired and was already counted.
  if (position >= 0) {
    state.leases.splice(position, 1);
    state.used += neurons;
  }
  if (exhausted) state.used = Number.MAX_SAFE_INTEGER;
}

/** Any failure of the Durable Object denies the model call: without a count there is no limit. */
export function durableBudget(env: Env, config: Config): ModelBudget {
  const limits: LedgerLimits = {
    dailyNeurons: config.dailyNeuronBudget,
    maxConcurrent: config.maxConcurrent,
    leaseMs: config.totalTimeoutMs * 2,
  };
  const stub = () => {
    if (!env.USAGE) throw new Error('missing USAGE binding');
    return env.USAGE.get(env.USAGE.idFromName('global'));
  };
  return {
    async acquire(neurons) {
      try {
        return await stub().acquire(neurons, limits);
      } catch {
        return { ok: false, reason: 'provider_unavailable' };
      }
    },
    async settle(id, neurons, exhausted) {
      // If this fails the lease expires and its full reservation is counted.
      await Promise.resolve()
        .then(() => stub().settle(id, neurons, exhausted))
        .catch(() => undefined);
    },
    async isExhausted() {
      try {
        // A typical call: the day is over when it no longer fits, not only at zero.
        const typical = estimateNeurons(config, { promptTokens: 3000, completionTokens: 350 });
        return await stub().isExhausted(typical, limits);
      } catch {
        return true;
      }
    },
  };
}
