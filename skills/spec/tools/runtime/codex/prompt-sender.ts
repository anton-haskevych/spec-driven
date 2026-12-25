// The prompt hook of Codex 0.179 comes for what a person types, steers in or queues, and doesn't say who it was. Another
// thread or an automation can only be told by the wrapper in the text. A wrong guess wakes an overseer once for nothing.
const NOT_A_PERSON = /^\s*<(codex_delegation|heartbeat|automation)[\s>_]/;
// For the chat it was typed in: `/compact`, `$spec …` or a skill picked from the list, `[$spec](/…/SKILL.md) …`.
const COMMAND = /^\s*(\/[\w:-]+(\s|$)|\[?\$[\w:-]+)/;

export const isPersonsPrompt = (prompt: unknown): boolean =>
  typeof prompt === "string" && prompt.trim() !== "" && !NOT_A_PERSON.test(prompt) && !COMMAND.test(prompt);
