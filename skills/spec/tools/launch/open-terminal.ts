import type { Env } from "../core/env";
import { ranOutOfTime, type Runner } from "../core/run";
import type { SessionLaunch } from "./command-line";
import type { Opened } from "./opened";
import { pickTerminal, terminalPlan } from "./terminal";

// A new Claude session in a terminal. When none can be opened, the user opens it by hand, so its place stays.
export function openTerminal(launch: SessionLaunch, env: Env, runner: Runner): Opened {
  const runYourself = `launch: run this in a new terminal: ${launch.shellLine}`;

  const plan = terminalPlan(launch, env);
  if (!plan.ok) return { line: pickTerminal(env) ? `${runYourself} (${plan.reason})` : runYourself };
  const { terminal, argv } = plan.value;
  const result = runner.run(argv, { timeoutMs: 15_000 });
  if (ranOutOfTime(result)) return { line: `launch: ${terminal} outcome unknown. Check for ${launch.title} before retrying.` };
  if (result.code === 0) return { line: `Launched: ${terminal}${terminal === "iTerm" ? tabNote(result.stdout) : ""} — ${launch.title}` };
  return { line: `${runYourself} (${terminal}: ${result.stderr.trim().split("\n")[0] ?? `exit ${result.code}`})` };
}

const LAST_SHORTCUT_TAB = 9;

function tabNote(stdout: string): string {
  const tab = stdout.trim();
  if (!/^[1-9]\d*$/.test(tab)) return "";
  return Number(tab) <= LAST_SHORTCUT_TAB ? ` tab ${tab} (⌘${tab})` : ` tab ${tab}`;
}
