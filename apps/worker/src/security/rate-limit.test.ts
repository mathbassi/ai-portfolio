import { describe, expect, it } from 'vitest';
import { MinuteCounter, network } from './rate-limit';

describe('visitor limit', () => {
  it('counts each visitor apart and starts again in the next minute', () => {
    const counter = new MinuteCounter();
    const now = 60_000 * 1000;
    const taken = Array.from({ length: 5 }, () => counter.take('a', 3, now));
    expect(taken).toEqual([true, true, true, false, false]);
    expect(counter.take('b', 3, now + 59_999)).toBe(true);
    expect(counter.take('a', 3, now + 59_999)).toBe(false);
    expect(counter.take('a', 3, now + 60_000)).toBe(true);
  });

  it('treats an IPv6 /64 as one visitor', () => {
    expect(network('2001:db8:1:2:aaaa::1')).toBe('2001:db8:1:2');
    expect(network('2001:0DB8:1:2:3:4:5:6')).toBe('2001:db8:1:2');
    expect(network('2001:db8::1')).toBe('2001:db8:0:0');
    expect(network('2001:db8:1:3::1')).not.toBe(network('2001:db8:1:2::1'));
    expect(network('203.0.113.9')).toBe('203.0.113.9');
  });
});
