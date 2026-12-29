import type { Env } from "../core/env";
import type { Result } from "../core/result";
import { ranOutOfTime, type Runner } from "../core/run";
import { pickTerminal, tabPlan, type Tab, type TerminalPlan } from "./terminal";

type InTerminal =
  | { kind: "opened"; where: string }
  // It may be there.
  | { kind: "unclear"; terminal: string }
  | { kind: "not opened"; reason?: string };

// A command in a tab of its own, which doesn't take the focus.
export const openTab = (tab: Tab, env: Env, runner: Runner): InTerminal => inTerminal(tabPlan(tab, env), env, runner);

export function inTerminal(plan: Result<TerminalPlan>, env: Env, runner: Runner): InTerminal {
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
