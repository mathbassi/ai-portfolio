import { LIMITS, offeredTools, TOOLS, validateToolCall, type ToolCall } from '@portfolio/shared';
import { z } from 'zod';
import type { LLMTool } from '../providers/types';

let cached: LLMTool[] | undefined;

/** The shared registry, in the format of function calling. */
export function modelTools(): LLMTool[] {
  cached ??= offeredTools.map((name) => {
    const { $schema: _, ...parameters } = z.toJSONSchema(TOOLS[name].args, { io: 'input' });
    return {
      type: 'function',
      function: { name, description: TOOLS[name].description, parameters },
    };
  });
  return cached;
}

/**
 * Validates, removes repetitions and enforces the limit of one turn. Results never
 * go back to the model, so a chain of calls cannot happen.
 */
export class ToolTurn {
  readonly accepted: ToolCall[] = [];
  rejected = 0;

  accept(name: unknown, args: unknown): ToolCall | undefined {
    const result = validateToolCall(name, args);
    const repeated =
      result.ok && this.accepted.some((c) => JSON.stringify(c) === JSON.stringify(result.call));
    if (!result.ok || repeated || this.accepted.length >= LIMITS.toolCallsPerTurn) {
      this.rejected += 1;
      return undefined;
    }
    this.accepted.push(result.call);
    return result.call;
  }
}
