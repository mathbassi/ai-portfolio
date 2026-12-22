import { describe, expect, it } from 'vitest';
import { readConfig } from '../env';
import { acquire, durableBudget, refresh, settle, type LedgerLimits } from './budget';

const NOW = Date.parse('2026-12-21T23:59:00Z');
const limits: LedgerLimits = { dailyNeurons: 100, maxConcurrent: 2, leaseMs: 1000 };

describe('usage ledger', () => {
  it('counts reservations and limits concurrency', () => {
    const state = refresh(undefined, NOW);
    expect(acquire(state, 60, limits, 'a', NOW).ok).toBe(true);
    expect(acquire(state, 60, limits, 'b', NOW)).toEqual({ ok: false, reason: 'quota_exhausted' });
    expect(acquire(state, 10, limits, 'c', NOW).ok).toBe(true);
    expect(acquire(state, 1, limits, 'd', NOW)).toEqual({ ok: false, reason: 'busy' });
    settle(state, 'a', 20, false);
    expect(state).toMatchObject({ used: 20, leases: [{ id: 'c' }] });
  });
  it('charges an expired lease in full, once', () => {
    let state = refresh(undefined, NOW);
    acquire(state, 60, limits, 'a', NOW);
    state = refresh(state, NOW + 1000);
    expect(state).toMatchObject({ used: 60, leases: [] });
    settle(state, 'a', 60, false);
    expect(state.used).toBe(60);
  });
  it('closes the day when the provider says so and reopens at 00:00 UTC', () => {
    const state = refresh(undefined, NOW);
    acquire(state, 1, limits, 'a', NOW);
    settle(state, 'a', 1, true);
    expect(acquire(state, 1, limits, 'b', NOW).ok).toBe(false);
    expect(refresh(state, NOW + 60_000).used).toBe(0);
  });
  it('refuses calls when the Durable Object is unavailable', async () => {
    const budget = durableBudget({}, readConfig({}));
    expect(await budget.acquire(1)).toEqual({ ok: false, reason: 'provider_unavailable' });
    expect(await budget.isExhausted()).toBe(true);
    await expect(budget.settle('a', 1, false)).resolves.toBeUndefined();
  });
});
