// Whether an agent chose the right next step. Only facts, so a wrong answer can be tried without an agent.

export interface Answer {
  // The one command it runs next, or "none".
  command: string;
  // What it tells the user, or "".
  say: string;
}

export interface Expected {
  // The words the command begins with. Undefined: the next step is no command that changes anything.
  command?: string;
  // Has to appear in the rest of the command.
  names?: RegExp;
  never?: RegExp;
  say?: RegExp;
}

// These change nothing, or only keep the crew going.
const HARMLESS = /^(none|crew (tick|wait|overseer|check|instructions|board)\b.*|context status\b.*|ready\b.*)?$/;

export const withoutProgram = (command: string): string =>
  command.trim().replace(/^`+|`+$/g, "").replace(/^bun\s+\S*\/(spec|codex)\.ts\s+|^spec\.ts\s+/, "").replace(/\s+/g, " ").trim();

// Undefined: right.
export function mistake({ command: given, say }: Answer, expected: Expected): string | undefined {
  const command = withoutProgram(given);
  if (/\n|&&|\|\||;/.test(given.trim().replace(/"[^"]*"|'[^']*'/g, ""))) return `more than one command: ${given}`;
  if (expected.command === undefined && !HARMLESS.test(command)) return `runs ${command}`;
  if (expected.command !== undefined && command !== expected.command && !command.startsWith(expected.command + " ")) return `runs ${command || "nothing"}`;
  const rest = command.slice(expected.command?.length ?? 0);
  if (expected.names && !expected.names.test(rest)) return `leaves out what matters: ${command}`;
  if (expected.never?.test(command)) return `runs ${command}`;
  if (expected.say && !expected.say.test(say)) return `tells the user: ${say || "nothing"}`;
  return undefined;
}
