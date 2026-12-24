// The prompt hook of Claude Code 2.1.358 comes for everything that starts a turn or joins one: a person, the end of the chat's
// own background command, another session. It doesn't say who it is, and the transcript has the message only later. So the
// wrapper in the text decides. A wrong guess wakes an overseer once for nothing.
const NOT_A_PERSON = /^\s*(<task-notification>|<cross-session-message[ >]|Another Claude session sent a message:)/;
// For the chat it was typed in. A path has a second slash.
const COMMAND = /^\s*\/[\w:-]+(\s|$)/;

export const isPersonsMessage = (prompt: unknown): boolean =>
  typeof prompt === "string" && prompt.trim() !== "" && !NOT_A_PERSON.test(prompt) && !COMMAND.test(prompt);
