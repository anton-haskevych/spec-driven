import type { Env } from "../core/env";
import type { Result } from "../core/result";
import { claudeFlags, type SessionLaunch } from "./command-line";
import { terminalWord } from "./request";

export type Terminal = "orca" | "tmux" | "iTerm" | "Terminal" | "kitty";

export interface TerminalPlan {
  terminal: Terminal;
  argv: string[];
}

// A command line in a folder, in a tab or window of its own.
export type Tab = Pick<SessionLaunch, "title" | "projectDir" | "command" | "shellLine">;

export function terminalPlan(launch: SessionLaunch, env: Env): Result<TerminalPlan> {
  if (pickTerminal(env) !== "orca") return tabPlan(launch, env);
  if (launch.effort && !launch.model) return { ok: false, reason: "orca: --effort needs --model: set SPEC_LAUNCH_MODEL too" };
  if (!terminalWord(env.ORCA_CLI_COMMAND ?? "")) return INVALID;
  return { ok: true, value: { terminal: "orca", argv: launchArgv("orca", launch, env) } };
}

export function tabPlan(tab: Tab, env: Env): Result<TerminalPlan> {
  const terminal = pickTerminal(env);
  if (!terminal) return { ok: false, reason: "no supported terminal" };
  if (terminal === "orca") return { ok: false, reason: "Orca only starts new chats" };
  if (terminal === "kitty" && [env.KITTY_WINDOW_ID, env.KITTY_LISTEN_ON, env.SHELL].some((word) => word && !terminalWord(word))) return INVALID;
  return { ok: true, value: { terminal, argv: tabArgv(terminal, tab, env) } };
}

const INVALID = { ok: false, reason: "invalid terminal arguments" } as const;

// Orca first: a session it hosts can inherit TMUX or KITTY_* from the shell that started Orca,
// but Orca is where the user is looking. Orca exports its CLI shim to every session it starts.
export function pickTerminal(env: Env): Terminal | undefined {
  if (env.ORCA_CLI_COMMAND) return "orca";
  if (env.TMUX) return "tmux";
  if (env.TERM_PROGRAM === "iTerm.app") return "iTerm";
  if (env.TERM_PROGRAM === "Apple_Terminal") return "Terminal";
  if (env.KITTY_WINDOW_ID) return "kitty";
  // All that a background chat of Claude knows of the terminal it was started from.
  if (env.TERM_PROGRAM === undefined && env.ITERM_PROFILE) return "iTerm";
  return undefined;
}

export function launchArgv(terminal: Terminal, launch: SessionLaunch, env: Env = {}): string[] {
  return terminal === "orca" ? orcaArgv(launch, env) : tabArgv(terminal, launch, env);
}

function tabArgv(terminal: Exclude<Terminal, "orca">, tab: Tab, env: Env): string[] {
  switch (terminal) {
    case "tmux":
      return ["tmux", "new-window", "-d", "-n", tab.title, "-c", tab.projectDir, tab.command];
    case "iTerm":
      return ["osascript", "-e", iTermScript(tab.shellLine)];
    case "Terminal":
      return ["osascript", "-e", terminalScript(tab.shellLine)];
    case "kitty":
      return kittyArgv(tab, env);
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
function kittyArgv(launch: Tab, env: Env): string[] {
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
// Whoever closed iTerm doesn't want it to come up in front of what they do now.
function iTermScript(shellLine: string): string {
  return [
    `if application "iTerm" is not running then error "iTerm doesn't run"`,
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
