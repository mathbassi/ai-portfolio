import type { AnswerSource, ChatMetrics, ContactRequest, ToolCall } from '@portfolio/shared';
import { create } from 'zustand';
import type { ContactDraft } from '../services/contact';
import { initialMachine, transition, type Machine, type MachineEvent } from './machine';

export interface MessageAction {
  call: ToolCall;
  status: 'done' | 'pending' | 'failed';
}

export interface Message {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  status: 'streaming' | 'done' | 'stopped';
  source?: AnswerSource;
  notice?: string;
  /** Lets the server recognise its own answer in the history. */
  signature?: string;
  actions: MessageAction[];
  /** Part of a message to Matheus (personal data) or a joke: never sent to the model. */
  relay?: boolean;
  /** What is about to be sent, shown for the visitor to check. */
  review?: ContactDraft;
}

interface AssistantStore {
  machine: Machine;
  messages: Message[];
  draft: string;
  /** Interim speech transcription. */
  transcript: string;
  voiceNotice: string | null;
  /** Reading aloud. On at every visit; the choice of the visitor lasts until the page reloads. */
  speechOn: boolean;
  continuous: boolean;
  /** Easter egg: the orb is laughing. */
  joking: boolean;
  /** Small screens: whether the conversation sheet is open. */
  sheetOpen: boolean;
  announcement: string;
  /** The live orb cannot run here, so the static drawing takes its place. */
  orbStatic: boolean;
  /** Set while the visitor is writing a message to Matheus. */
  contact: ContactDraft | null;
  /** Fields of the contact page, filled by the visitor or by the conversation. */
  contactFields: ContactRequest;
  /** Whether the server has somewhere to deliver it. */
  canMessage: boolean;
  metrics: ChatMetrics | null;
  graphics: { fps: number; particles: number; dpr: number } | null;
  dispatch: (event: MachineEvent) => void;
  add: (message: Omit<Message, 'id' | 'actions'>) => string;
  patch: (id: string, change: (message: Message) => Partial<Message>) => void;
}

export const EMPTY_CONTACT: ContactRequest = { name: '', email: '', message: '' };

let counter = 0;

export const useAssistant = create<AssistantStore>((set) => ({
  machine: initialMachine,
  messages: [],
  draft: '',
  transcript: '',
  voiceNotice: null,
  speechOn: true,
  continuous: false,
  joking: false,
  sheetOpen: false,
  announcement: '',
  orbStatic: false,
  contact: null,
  contactFields: EMPTY_CONTACT,
  canMessage: true,
  metrics: null,
  graphics: null,
  dispatch: (event) => set((s) => ({ machine: transition(s.machine, event) })),
  add: (message) => {
    const id = `m${++counter}`;
    set((s) => ({ messages: [...s.messages, { ...message, id, actions: [] }] }));
    return id;
  },
  patch: (id, change) =>
    set((s) => ({
      messages: s.messages.map((m) => (m.id === id ? { ...m, ...change(m) } : m)),
    })),
}));

export const isBusy = (m: Machine) =>
  m.phase === 'thinking' ||
  m.phase === 'preparing' ||
  m.phase === 'speaking' ||
  m.phase === 'executing_tool';
