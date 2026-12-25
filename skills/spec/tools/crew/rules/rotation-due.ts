// When an overseer's chat is long enough to go on in a fresh one. An unknown window counts as large, and an unknown size is
// never due: a broken reading would open a new chat every few minutes.

const AT_TOKENS = 650_000;
// Most steps add far less, but one was seen to add 40,471 (Codex). In a small window such a step can pass this mark and the
// end at once. Then the app summarizes the chat first, and the hooks move the crew after that.
const BEFORE_THE_END = 32_000;

export interface ChatSize { tokens?: number; window?: number }

export const rotationDue = ({ tokens, window = Infinity }: ChatSize): boolean =>
  tokens !== undefined && tokens >= Math.min(AT_TOKENS, window - BEFORE_THE_END);
