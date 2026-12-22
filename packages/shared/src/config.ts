/** Limits shared by client and server. The server is the one that enforces them. */
export const LIMITS = {
  messageChars: 2000,
  /** Name of who leaves a message to Matheus. */
  nameChars: 100,
  historyTurns: 6,
  historyMessageChars: 1200,
  answerTokens: 350,
  toolCallsPerTurn: 2,
  contextChars: 7000,
  /** One block of text read aloud. An answer is spoken in several. */
  speechChars: 400,
  bodyBytes: 64 * 1024,
} as const;
