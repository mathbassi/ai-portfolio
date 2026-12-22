import type { LLMUsage } from './providers/types';
import type { UsageLimiter } from './security/usage-limiter';

type Var = string | number | undefined;

export interface Env {
  ASSETS?: Fetcher;
  AI?: Ai;
  USAGE?: DurableObjectNamespace<UsageLimiter>;
  RATE_LIMIT_IP?: RateLimit;
  RATE_LIMIT_SESSION?: RateLimit;
  /** Audio of ready-made answers. Optional: without it they are generated again. */
  SPEECH_CACHE?: KVNamespace;
  ENVIRONMENT?: string;
  AI_PROVIDER?: string;
  AI_MODEL?: string;
  AI_TEMPERATURE?: Var;
  NEURONS_PER_M_INPUT?: Var;
  NEURONS_PER_M_OUTPUT?: Var;
  DAILY_NEURON_BUDGET?: Var;
  VISITOR_REQUESTS_PER_MINUTE?: Var;
  MAX_CONCURRENT_MODEL_CALLS?: Var;
  FIRST_TOKEN_TIMEOUT_MS?: Var;
  TOTAL_TIMEOUT_MS?: Var;
  ALLOWED_ORIGINS?: string;
  DIAGNOSTICS?: string;
  TELEMETRY?: string;
  SPEECH_PROVIDER?: string;
  SPEECH_MODEL?: string;
  SPEECH_VOICE?: string;
  SPEECH_MONTHLY_CHARS?: Var;
  SPEECH_DAILY_CHARS?: Var;
  SPEECH_TIMEOUT_MS?: Var;
  /** Optional secrets, one per provider. Without it the browser reads aloud with its own voice. */
  GEMINI_API_KEY?: string;
  GOOGLE_TTS_API_KEY?: string;
  /** Optional secrets: the form that receives the messages to Matheus, and its three fields. */
  CONTACT_FORM_URL?: string;
  CONTACT_FORM_FIELDS?: string;
  /** Optional secret. */
  IP_HASH_SALT?: string;
}

export interface Config {
  provider: 'cloudflare' | 'mock' | 'fallback';
  model: string;
  temperature: number;
  neuronsPerMInput: number;
  neuronsPerMOutput: number;
  dailyNeuronBudget: number;
  maxConcurrent: number;
  visitorPerMinute: number;
  firstTokenTimeoutMs: number;
  totalTimeoutMs: number;
  allowedOrigins: string[];
  allowLocalhost: boolean;
  speechProvider: 'gemini' | 'google' | 'mock' | 'off';
  speechModel: string;
  speechVoice: string;
  speechMonthlyChars: number;
  speechDailyChars: number;
  speechTimeoutMs: number;
  diagnostics: boolean;
}

const number = (value: Var, fallback: number) => {
  const parsed = value === undefined || value === '' ? NaN : Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
};

export function readConfig(env: Env): Config {
  const provider = env.AI_PROVIDER ?? 'cloudflare';
  const speech = env.SPEECH_PROVIDER;
  return {
    provider:
      provider === 'mock'
        ? 'mock'
        : provider === 'cloudflare' && env.AI
          ? 'cloudflare'
          : 'fallback',
    model: env.AI_MODEL || '@cf/zai-org/glm-4.7-flash',
    temperature: number(env.AI_TEMPERATURE, 0.3),
    neuronsPerMInput: number(env.NEURONS_PER_M_INPUT, 5500),
    neuronsPerMOutput: number(env.NEURONS_PER_M_OUTPUT, 36400),
    dailyNeuronBudget: number(env.DAILY_NEURON_BUDGET, 9000),
    maxConcurrent: number(env.MAX_CONCURRENT_MODEL_CALLS, 4),
    visitorPerMinute: number(env.VISITOR_REQUESTS_PER_MINUTE, 30),
    firstTokenTimeoutMs: number(env.FIRST_TOKEN_TIMEOUT_MS, 8000),
    totalTimeoutMs: number(env.TOTAL_TIMEOUT_MS, 25000),
    allowedOrigins: (env.ALLOWED_ORIGINS ?? '')
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean),
    allowLocalhost: env.ENVIRONMENT === 'mock' || env.ENVIRONMENT === 'development',
    speechProvider:
      speech === 'gemini' || speech === 'google' || speech === 'mock' ? speech : 'off',
    speechModel: env.SPEECH_MODEL || 'gemini-3.8-flash-tts',
    speechVoice: env.SPEECH_VOICE || 'Charon',
    speechMonthlyChars: number(env.SPEECH_MONTHLY_CHARS, 900_000),
    speechDailyChars: number(env.SPEECH_DAILY_CHARS, 60_000),
    speechTimeoutMs: number(env.SPEECH_TIMEOUT_MS, 12000),
    diagnostics: env.DIAGNOSTICS === 'true',
  };
}

/** Always an estimate: Workers AI does not report the neurons of a call. */
export const estimateNeurons = (config: Config, usage: LLMUsage) =>
  Math.ceil(
    (usage.promptTokens * config.neuronsPerMInput +
      usage.completionTokens * config.neuronsPerMOutput) /
      1e6,
  );
