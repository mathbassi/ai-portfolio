import type { AssistantState } from '../components/orb/contract';

/** `preparing` waits for the audio of the answer. The orb draws it as a connection in progress. */
export type Phase = Exclude<AssistantState, 'joking'> | 'preparing';
export const orbStateOf = (phase: Phase): AssistantState =>
  phase === 'preparing' ? 'connecting' : phase;

/**
 * `rest` is where the assistant settles between interactions: idle, or offline
 * while answers are coming from the limited mode. `executing_tool` is a brief
 * overlay that hands back to whatever was happening before it. `connecting` lasts
 * until we know whether answers are available.
 */
export interface Machine {
  phase: Phase;
  rest: 'idle' | 'offline';
  resume: Phase | null;
}

export type MachineEvent =
  | {
      type:
        | 'connect'
        | 'send'
        | 'prepare'
        | 'speak'
        | 'listen'
        | 'tool'
        | 'tool_done'
        | 'fail'
        | 'settle';
    }
  | { type: 'availability'; limited: boolean };

export const initialMachine: Machine = { phase: 'connecting', rest: 'idle', resume: null };

export function transition(m: Machine, event: MachineEvent): Machine {
  switch (event.type) {
    case 'connect':
      return { ...m, phase: 'connecting', resume: null };
    case 'send':
      return { ...m, phase: 'thinking', resume: null };
    case 'listen':
      return { ...m, phase: 'listening', resume: null };
    case 'prepare':
    case 'speak': {
      const phase = event.type === 'speak' ? 'speaking' : 'preparing';
      return m.phase === 'executing_tool' ? { ...m, resume: phase } : { ...m, phase };
    }
    case 'tool':
      return m.phase === 'executing_tool' ? m : { ...m, phase: 'executing_tool', resume: m.phase };
    case 'tool_done':
      return m.phase === 'executing_tool' ? { ...m, phase: m.resume ?? m.rest, resume: null } : m;
    case 'fail':
      return { ...m, phase: 'error', resume: null };
    case 'settle':
      return m.phase === 'executing_tool'
        ? { ...m, resume: m.rest }
        : { ...m, phase: m.rest, resume: null };
    case 'availability': {
      const rest = event.limited ? 'offline' : 'idle';
      const resting = m.phase === m.rest || m.phase === 'connecting';
      return {
        phase: resting ? rest : m.phase,
        rest,
        resume: m.resume === m.rest ? rest : m.resume,
      };
    }
  }
}
