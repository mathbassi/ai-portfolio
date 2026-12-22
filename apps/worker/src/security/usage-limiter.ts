import { LIMITS } from '@portfolio/shared';
import { DurableObject } from 'cloudflare:workers';
import { takeMessage, type ContactLedger } from '../contact';
import { count, fits, refreshSpeech, type SpeechLedger, type SpeechLimits } from '../speech/budget';
import { acquire, refresh, settle, type LedgerLimits, type LedgerState } from './budget';
import { MinuteCounter } from './rate-limit';

/**
 * Single global instance that counts estimated neurons, concurrent model calls and spoken characters.
 * Methods are synchronous, so two requests can never read the same balance.
 */
export class UsageLimiter extends DurableObject {
  private readonly requests = new MinuteCounter();

  /** False when this visitor used up the current minute. */
  takeRequest(key: string, limit: number): boolean {
    return this.requests.take(key, limit, Date.now());
  }

  private load(): LedgerState {
    return refresh(this.ctx.storage.kv.get<LedgerState>('ledger'), Date.now());
  }

  acquire(neurons: number, limits: LedgerLimits) {
    const state = this.load();
    const result = acquire(state, neurons, limits, crypto.randomUUID(), Date.now());
    if (result.ok) this.ctx.storage.kv.put('ledger', state);
    return result;
  }

  settle(id: string, neurons: number, exhausted: boolean) {
    const state = this.load();
    settle(state, id, neurons, exhausted);
    this.ctx.storage.kv.put('ledger', state);
  }

  isExhausted(neurons: number, limits: LedgerLimits) {
    return this.load().used + neurons > limits.dailyNeurons;
  }

  private loadSpeech(): SpeechLedger {
    return refreshSpeech(this.ctx.storage.kv.get<SpeechLedger>('speech'), Date.now());
  }

  spendSpeech(chars: number, limits: SpeechLimits): boolean {
    const state = this.loadSpeech();
    if (!fits(state, chars, limits)) return false;
    count(state, chars);
    this.ctx.storage.kv.put('speech', state);
    return true;
  }

  refundSpeech(chars: number): void {
    const state = this.loadSpeech();
    count(state, -chars);
    this.ctx.storage.kv.put('speech', state);
  }

  /** False when the messages of the day are over. */
  spendMessage(): boolean {
    const state = takeMessage(this.ctx.storage.kv.get<ContactLedger>('contact'), Date.now());
    if (state) this.ctx.storage.kv.put('contact', state);
    return !!state;
  }

  /** Key that signs the answers. Created on first use. */
  signingSecret(): string {
    const saved = this.ctx.storage.kv.get<string>('signing-secret');
    if (saved) return saved;
    const secret = crypto.randomUUID() + crypto.randomUUID();
    this.ctx.storage.kv.put('signing-secret', secret);
    return secret;
  }

  /** Room for one more block of text, not only for one character. */
  speechHasRoom(limits: SpeechLimits): boolean {
    return fits(this.loadSpeech(), LIMITS.speechChars, limits);
  }
}
