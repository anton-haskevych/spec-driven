import type { Env } from "../core/env";
import type { Result } from "../core/result";
import { claudeFlags, type SessionLaunch } from "./command-line";
import { terminalWord } from "./request";

export type Terminal = "orca" | "tmux" | "iTerm" | "Terminal" | "kitty";

export interface TerminalPlan {
  terminal: Terminal;
  argv: string[];
}

export function terminalPlan(launch: SessionLaunch, env: Env): Result<TerminalPlan> {
  const terminal = pickTerminal(env);
  if (!terminal) return { ok: false, reason: "no supported terminal" };
  if (terminal === "orca" && launch.effort && !launch.model) {
    return { ok: false, reason: "orca: --effort needs --model: set SPEC_LAUNCH_MODEL too" };
  }
  if ((terminal === "orca" && !terminalWord(env.ORCA_CLI_COMMAND ?? ""))
    || (terminal === "kitty" && [env.KITTY_WINDOW_ID, env.KITTY_LISTEN_ON, env.SHELL].some((word) => word && !terminalWord(word)))) {
    return { ok: false, reason: "invalid terminal arguments" };
  }
  return { ok: true, value: { terminal, argv: launchArgv(terminal, launch, env) } };
}

// Orca first: a session it hosts can inherit TMUX or KITTY_* from the shell that started Orca,
// but Orca is where the user is looking. Orca exports its CLI shim to every session it starts.
export function pickTerminal(env: Env): Terminal | undefined {
  if (env.ORCA_CLI_COMMAND) return "orca";
  if (env.TMUX) return "tmux";
  if (env.TERM_PROGRAM === "iTerm.app") return "iTerm";
  if (env.TERM_PROGRAM === "Apple_Terminal") return "Terminal";
  if (env.KITTY_WINDOW_ID) return "kitty";
  return undefined;
}

export function launchArgv(terminal: Terminal, launch: SessionLaunch, env: Env = {}): string[] {
  switch (terminal) {
    case "tmux":
      return ["tmux", "new-window", "-d", "-n", launch.title, "-c", launch.projectDir, launch.command];
    case "iTerm":
      return ["osascript", "-e", iTermScript(launch.shellLine)];
    case "Terminal":
      return ["osascript", "-e", terminalScript(launch.shellLine)];
    case "kitty":
      return kittyArgv(launch, env);
    case "orca":
      return orcaArgv(launch, env);
  }
}

// Chat or terminal follows the user's Chat | CLI choice, and Orca titles the tab itself.
// `--focus` because Orca (seen on 1.4.279) leaves a chat launched in the background out of the
// sidebar until it is opened from session history: it runs, but nobody can see it.
// Never a bare `orca` on Linux: that is the GNOME screen reader.
function orcaArgv(launch: SessionLaunch, env: Env): string[] {
  const orca = env.ORCA_CLI_COMMAND || "orca";
  return [orca, "agent", "launch", "--agent", "claude", "--worktree", `path:${launch.projectDir}`, "--focus", ...claudeFlags(launch), "--prompt", launch.prompt];
}

// With kitty's remote control on (`listen_on`, which puts KITTY_LISTEN_ON in every child's
// environment) the session opens as a split in the tab of the window that ran launch, placed by
// that tab's layout, and your window keeps the focus; without it, as a new kitty window. The
// command runs in an interactive shell of the user's, so `claude` resolves from their PATH.
function kittyArgv(launch: SessionLaunch, env: Env): string[] {
  const run = [env.SHELL || "/bin/sh", "-ic", launch.command];
  if (env.KITTY_LISTEN_ON) {
    const here = env.KITTY_WINDOW_ID ? ["--match", `window_id:${env.KITTY_WINDOW_ID}`] : [];
    return ["kitten", "@", "--to", env.KITTY_LISTEN_ON, "launch", "--type=window", ...here, "--keep-focus", "--cwd", launch.projectDir, "--title", launch.title, ...run];
  }
  return ["kitty", "--detach", "--directory", launch.projectDir, "--title", launch.title, ...run];
}

// Writes into the session the script created, never `current session`: whatever is in front at that
// instant may be another launch's tab or the one the user just clicked. iTerm 3.6 can't read a tab's
// `index` (-1728), so the tab number is found by session id. `claude -n` titles the tab itself.
function iTermScript(shellLine: string): string {
  return [
    `tell application "iTerm"`,
    `  if (count of windows) = 0 then`,
    `    set newWindow to (create window with default profile)`,
    `    tell current session of current tab of newWindow to write text ${appleScriptString(shellLine)}`,
    `    return 1`,
    `  end if`,
    `  set home to current window`,
    `  set previousTab to current tab of home`,
    `  tell home to set newTab to (create tab with default profile)`,
    `  set newSession to current session of newTab`,
    `  tell newSession to write text ${appleScriptString(shellLine)}`,
    `  select previousTab`,
    `  repeat with tabNumber from 1 to count of tabs of home`,
    `    if unique ID of current session of tab tabNumber of home is unique ID of newSession then return tabNumber`,
    `  end repeat`,
    `end tell`,
  ].join("\n");
}

// By id: `front window` is resolved by position, and after `do script` the new window is in front.
function terminalScript(shellLine: string): string {
  return [
    `tell application "Terminal"`,
    `  set hadWindow to (count of windows) > 0`,
    `  if hadWindow then set previousWindow to id of front window`,
    `  do script ${appleScriptString(shellLine)}`,
    `  if hadWindow then set index of window id previousWindow to 1`,
    `end tell`,
  ].join("\n");
}

function appleScriptString(text: string): string {
  return `"${text.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
}
