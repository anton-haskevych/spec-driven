import type { Env } from "../core/env";
import type { Result } from "../core/result";
import { ranOutOfTime, type Runner } from "../core/run";
import type { SessionLaunch } from "./command-line";
import type { Opened } from "./opened";
import { pickTerminal, tabPlan, terminalPlan, type Tab, type TerminalPlan } from "./terminal";

type InTerminal =
  | { kind: "opened"; where: string }
  // It may be there.
  | { kind: "unclear"; terminal: string }
  | { kind: "not opened"; reason?: string };

// A new Claude session in a terminal. When none can be opened, the user opens it by hand, so its place stays.
export function openTerminal(launch: SessionLaunch, env: Env, runner: Runner): Opened {
  const { title, shellLine } = launch, opened = inTerminal(terminalPlan(launch, env), env, runner);
  switch (opened.kind) {
    case "opened": return { confirmed:true, line: `Launched: ${opened.where} — ${title}` };
    case "unclear": return { uncertain:true, line: `launch: ${opened.terminal} outcome unknown. Check for ${title} before retrying.` };
    case "not opened": return { line: `launch: run this in a new terminal: ${shellLine}${opened.reason === undefined ? "" : ` (${opened.reason})`}` };
  }
}

// A command in a tab of its own, which doesn't take the focus.
export const openTab = (tab: Tab, env: Env, runner: Runner): InTerminal => inTerminal(tabPlan(tab, env), env, runner);

function inTerminal(plan: Result<TerminalPlan>, env: Env, runner: Runner): InTerminal {
  if (!plan.ok) return { kind: "not opened", ...(pickTerminal(env) && { reason: plan.reason }) };
  const { terminal, argv } = plan.value;
  const result = runner.run(argv, { timeoutMs: 15_000 });
  if (ranOutOfTime(result)) return { kind: "unclear", terminal };
  if (result.code === 0) return { kind: "opened", where: `${terminal}${terminal === "iTerm" ? tabNote(result.stdout) : ""}` };
  return { kind: "not opened", reason: `${terminal}: ${result.stderr.trim().split("\n")[0] ?? `exit ${result.code}`}` };
}

const LAST_SHORTCUT_TAB = 9;

function tabNote(stdout: string): string {
  const tab = stdout.trim();
  if (!/^[1-9]\d*$/.test(tab)) return "";
  return Number(tab) <= LAST_SHORTCUT_TAB ? ` tab ${tab} (⌘${tab})` : ` tab ${tab}`;
}
