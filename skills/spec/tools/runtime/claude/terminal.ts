import type { Env } from "../../core/env";
import type { Result } from "../../core/result";
import type { Runner } from "../../core/run";
import { inTerminal } from "../../launch/open-terminal";
import type { Opened } from "../../launch/opened";
import { terminalWord } from "../../launch/request";
import { pickTerminal, tabPlan, type TerminalPlan } from "../../launch/terminal";
import { claudeFlags, type SessionLaunch } from "./launch";

// A new Claude session in a terminal. When none can be opened, the user opens it by hand, so its place stays.
export function openTerminal(launch: SessionLaunch, env: Env, runner: Runner): Opened {
  const { title, shellLine } = launch, opened = inTerminal(terminalPlan(launch, env), env, runner);
  switch (opened.kind) {
    case "opened": return { confirmed:true, line: `Launched: ${opened.where} — ${title}` };
    case "unclear": return { uncertain:true, line: `launch: ${opened.terminal} outcome unknown. Check for ${title} before retrying.` };
    case "not opened": return { line: `launch: run this in a new terminal: ${shellLine}${opened.reason === undefined ? "" : ` (${opened.reason})`}` };
  }
}

function terminalPlan(launch: SessionLaunch, env: Env): Result<TerminalPlan> {
  if (pickTerminal(env) !== "orca") return tabPlan(launch, env);
  if (launch.effort && !launch.model) return { ok: false, reason: "orca: --effort needs --model: set SPEC_LAUNCH_MODEL too" };
  if (!terminalWord(env.ORCA_CLI_COMMAND ?? "")) return { ok: false, reason: "invalid terminal arguments" };
  return { ok: true, value: { terminal: "orca", argv: orcaArgv(launch, env) } };
}

// Chat or terminal follows the user's Chat | CLI choice, and Orca titles the tab itself.
// `--focus` because Orca (seen on 1.4.279) leaves a chat launched in the background out of the
// sidebar until it is opened from session history: it runs, but nobody can see it.
// Never a bare `orca` on Linux: that is the GNOME screen reader.
function orcaArgv(launch: SessionLaunch, env: Env): string[] {
  const orca = env.ORCA_CLI_COMMAND || "orca";
  return [orca, "agent", "launch", "--agent", "claude", "--worktree", `path:${launch.projectDir}`, "--focus", ...claudeFlags(launch), "--prompt", launch.prompt];
}
