import { startArguments } from "../runtime/claude/background";
import { claudeFlags } from "../runtime/claude/launch";
import { describe, expect, test } from "bun:test";
import type { SessionLaunch } from "../launch/command-line";
import { sessionLaunch } from "./session-launch";
import { launchArgv, pickTerminal } from "../launch/terminal";
import { launchCommand } from "../commands/launch";
import { stubRunner } from "./stub-runner";

const place = () => { throw Error("unexpected placement"); };

describe("launchCommand without a phase", () => {
  const iTerm = { TERM_PROGRAM: "iTerm.app" };

  test("opens the session and says which tab, with its ⌘ shortcut", async () => {
    const runner = stubRunner([[["osascript"], { stdout: "6\n" }]]);
    expect(await launchCommand("/work/crm", ["prep", "gift-cards"], { place, env: iTerm, runner: runner })).toBe("Launched: iTerm tab 6 (⌘6) — gift-cards prep");
    expect(runner.calls).toHaveLength(1);
  });

  test("a tab past 9 has no shortcut, and output that isn't a tab number names the terminal only", async () => {
    expect(await launchCommand("/work/crm", ["prep", "gift-cards"], { place, env: iTerm, runner: stubRunner([[["osascript"], { stdout: "12\n" }]]) })).toBe("Launched: iTerm tab 12 — gift-cards prep");
    expect(await launchCommand("/work/crm", ["prep", "gift-cards"], { place, env: iTerm, runner: stubRunner([[["osascript"], {}]]) })).toBe("Launched: iTerm — gift-cards prep");
  });

  test("without a terminal it can drive, it prints the line to run", async () => {
    const runner = stubRunner([]);
    expect(await launchCommand("/work/crm", ["prep", "gift-cards"], { place, env: {}, runner: runner })).toBe(`launch: run this in a new terminal: ${giftCards.shellLine}`);
    expect(runner.calls).toEqual([]);
  });

  test("a refused launch still hands over the line, with the reason", async () => {
    const runner = stubRunner([[["osascript"], { code: 1, stderr: "execution error: Not authorized to send Apple events to iTerm. (-1743)\n" }]]);
    expect(await launchCommand("/work/crm", ["prep", "gift-cards"], { place, env: iTerm, runner: runner })).toBe(
      `launch: run this in a new terminal: ${giftCards.shellLine} (iTerm: execution error: Not authorized to send Apple events to iTerm. (-1743))`,
    );
  });

  test("in Orca it names Orca, never the JSON the CLI prints", async () => {
    const cli = "/home/u/.config/orca/linux-orca-cli-shim/orca";
    const runner = stubRunner([[[cli, "agent", "launch"], { stdout: '{"ok":true}\n' }]]);
    expect(await launchCommand("/work/crm", ["prep", "gift-cards"], { place, env: { ORCA_CLI_COMMAND: cli }, runner: runner })).toBe("Launched: orca — gift-cards prep");
  });

  test("in kitty it names the terminal only, never the window id kitten prints as a tab", async () => {
    const runner = stubRunner([[["kitten"], { stdout: "12\n" }]]);
    expect(await launchCommand("/work/crm", ["prep", "gift-cards"], { place, env: { KITTY_WINDOW_ID: "3", KITTY_LISTEN_ON: "unix:@kitty-9" }, runner: runner })).toBe("Launched: kitty — gift-cards prep");
  });

  test("bad arguments come back as one launch line", async () => {
    expect(await launchCommand("/w", ["prep"], { place, env: iTerm, runner: stubRunner([]) })).toBe("launch: usage: launch <sub-command> <spec-name> [<phase> | <group> [hold]]");
  });
});

const giftCards: SessionLaunch = {
  title: "gift-cards prep",
  projectDir: "/work/crm",
  prompt: "/spec-driven:spec prep gift-cards",
  command: `claude -n 'gift-cards prep' '/spec-driven:spec prep gift-cards'`,
  shellLine: `cd '/work/crm' && claude -n 'gift-cards prep' '/spec-driven:spec prep gift-cards'`,
};

describe("pickTerminal", () => {
  test("tmux first, then iTerm, then Terminal.app, then kitty, else none", () => {
    expect(pickTerminal({ TMUX: "/tmp/tmux-501/default,1,0", TERM_PROGRAM: "iTerm.app" })).toBe("tmux");
    expect(pickTerminal({ TMUX: "/tmp/tmux-1000/default,1,0", KITTY_WINDOW_ID: "3" })).toBe("tmux");
    expect(pickTerminal({ TERM_PROGRAM: "iTerm.app" })).toBe("iTerm");
    expect(pickTerminal({ TERM_PROGRAM: "Apple_Terminal" })).toBe("Terminal");
    expect(pickTerminal({ KITTY_WINDOW_ID: "3", TERM: "xterm-kitty" })).toBe("kitty");
    expect(pickTerminal({ TERM_PROGRAM: "vscode" })).toBeUndefined();
    expect(pickTerminal({})).toBeUndefined();
  });

  test("a background chat of Claude only has iTerm's profile left. Under another terminal that says nothing", () => {
    expect(pickTerminal({ ITERM_PROFILE: "Default" })).toBe("iTerm");
    expect(pickTerminal({ ITERM_PROFILE: "Default", TERM_PROGRAM: "vscode" })).toBeUndefined();
    expect(pickTerminal({ ITERM_PROFILE: "Default", KITTY_WINDOW_ID: "3" })).toBe("kitty");
  });

  test("Orca before everything, even with tmux or kitty variables inherited from the shell that started it", () => {
    const orca = { ORCA_CLI_COMMAND: "/home/u/.config/orca/linux-orca-cli-shim/orca" };
    expect(pickTerminal(orca)).toBe("orca");
    expect(pickTerminal({ ...orca, TMUX: "/tmp/tmux-1000/default,1,0", KITTY_WINDOW_ID: "3" })).toBe("orca");
  });
});

describe("launchArgv", () => {
  test("Orca starts the agent in front, in the workspace that holds the project directory, through the CLI it exported", () => {
    expect(launchArgv("orca", giftCards, { ORCA_CLI_COMMAND: "/home/u/.config/orca/linux-orca-cli-shim/orca" })).toEqual([
      "/home/u/.config/orca/linux-orca-cli-shim/orca", "agent", "launch", "--agent", "claude", "--worktree", "path:/work/crm", "--focus", "--prompt", giftCards.prompt,
    ]);
  });

  test("tmux opens a named window in the project directory without switching to it", () => {
    expect(launchArgv("tmux", giftCards)).toEqual(["tmux", "new-window", "-d", "-n", "gift-cards prep", "-c", "/work/crm", giftCards.command]);
  });

  test("iTerm types the line into the tab it created, then selects the tab you were in and finds the new tab's number", () => {
    const [osascript, flag, script = ""] = launchArgv("iTerm", { ...giftCards, shellLine: `cd '/a "b"\\c' && claude` });
    expect([osascript, flag]).toEqual(["osascript", "-e"]);
    const steps = [
      "set previousTab to current tab of home",
      "set newTab to (create tab with default profile)",
      "set newSession to current session of newTab",
      `tell newSession to write text "cd '/a \\"b\\"\\\\c' && claude"`,
      "select previousTab",
      "is unique ID of newSession then return tabNumber",
    ];
    expect(steps.map((step) => script.indexOf(step))).toEqual(steps.map((step) => script.indexOf(step)).toSorted((a, b) => a - b));
    expect(steps.every((step) => script.includes(step))).toBe(true);
    expect(script).not.toContain("current session of current window");
  });

  test("iTerm with no window open creates one, and has no tab to go back to", () => {
    const script = launchArgv("iTerm", giftCards)[2] ?? "";
    expect(script).toContain("create window with default profile");
    expect(script).toContain("current session of current tab of newWindow");
  });

  test("kitty with remote control opens a split in your tab, in the project directory, keeping your focus", () => {
    expect(launchArgv("kitty", giftCards, { KITTY_WINDOW_ID: "3", KITTY_LISTEN_ON: "unix:@kitty-9", SHELL: "/usr/bin/zsh" })).toEqual([
      "kitten", "@", "--to", "unix:@kitty-9", "launch", "--type=window", "--match", "window_id:3", "--keep-focus",
      "--cwd", "/work/crm", "--title", "gift-cards prep", "/usr/bin/zsh", "-ic", giftCards.command,
    ]);
  });

  test("kitty without remote control opens a new kitty window in the project directory", () => {
    expect(launchArgv("kitty", giftCards, { KITTY_WINDOW_ID: "3", SHELL: "/usr/bin/zsh" })).toEqual([
      "kitty", "--detach", "--directory", "/work/crm", "--title", "gift-cards prep", "/usr/bin/zsh", "-ic", giftCards.command,
    ]);
    expect(launchArgv("kitty", giftCards, { KITTY_WINDOW_ID: "3" }).slice(-3)).toEqual(["/bin/sh", "-ic", giftCards.command]);
  });

  test("Terminal.app runs the line in a new window, then puts the window you were in back in front", () => {
    const script = launchArgv("Terminal", giftCards)[2] ?? "";
    expect(script).toContain(`do script "${giftCards.shellLine}"`);
    expect(script).toContain("set previousWindow to id of front window");
    expect(script).toContain("set index of window id previousWindow to 1");
    expect(script).not.toContain("activate");
  });
});

describe("sessionLaunch", () => {
  test("names the session and builds the line that starts Claude on the spec sub-command", () => {
    expect(sessionLaunch("/work/crm", ["prep", "gift-cards"])).toEqual({
      ok: true,
      value: {
        title: "gift-cards prep",
        projectDir: "/work/crm",
        prompt: "/spec-driven:spec prep gift-cards",
        command: "claude -n 'gift-cards prep' '/spec-driven:spec prep gift-cards'",
        shellLine: "cd '/work/crm' && claude -n 'gift-cards prep' '/spec-driven:spec prep gift-cards'",
      },
    });
  });

  test("quotes a project path that holds spaces or single quotes", () => {
    const launch = sessionLaunch("/Users/a/My Work/it's", ["resume", "billing"]);
    expect(launch.ok && launch.value.shellLine).toStartWith(`cd '/Users/a/My Work/it'\\''s' && `);
  });

  test("refuses an unknown sub-command or a spec name that isn't kebab-case", () => {
    expect(sessionLaunch("/w", ["deploy", "billing"])).toEqual({ ok: false, reason: "unknown sub-command deploy (prep, create, resume, execute, review, update, handoff, status, list, card, idea, babysit, oversee-crew)" });
    expect(sessionLaunch("/w", ["prep", "Gift Cards"])).toEqual({ ok: false, reason: "spec name must be kebab-case: Gift Cards" });
    expect(sessionLaunch("/w", ["prep"])).toEqual({ ok: false, reason: "usage: launch <sub-command> <spec-name> [<phase> | <group> [hold]]" });
  });
});

describe("sessionLaunch with a phase", () => {
  test("execute carries the phase in the prompt and the title", () => {
    const launch = sessionLaunch("/trees/spec-board-pr-b", ["execute", "spec-board", "phase-6"]);
    expect(launch.ok && launch.value.title).toBe("spec-board execute 6");
    expect(launch.ok && launch.value.command).toBe("claude -n 'spec-board execute 6' '/spec-driven:spec execute spec-board 6'");
  });

  test("refuses oversee-crew: it is never launched, and the refusal names the one-spec form", () => {
    expect(sessionLaunch("/w", ["oversee-crew", "billing"])).toEqual({ ok: false, reason: "oversee-crew isn't launched: type /spec oversee-crew [<spec>] in the project's main checkout" });
  });

  test("refuses a bad phase id, a phase on another sub-command, and extra words", () => {
    expect(sessionLaunch("/w", ["execute", "spec-board", "six"])).toEqual({ ok: false, reason: "not a phase id: six" });
    expect(sessionLaunch("/w", ["prep", "spec-board", "6"])).toEqual({ ok: false, reason: "a phase only goes with execute" });
    expect(sessionLaunch("/w", ["execute", "spec-board", "6", "now"])).toEqual({ ok: false, reason: "usage: launch <sub-command> <spec-name> [<phase> | <group> [hold]]" });
  });
});

describe("sessionLaunch for babysit", () => {
  test("babysit carries the PR group in the prompt and the title", () => {
    const launch = sessionLaunch("/trees/pr-babysit-pr-a", ["babysit", "pr-babysit", "A"]);
    expect(launch.ok && launch.value.title).toBe("pr-babysit babysit A");
    expect(launch.ok && launch.value.command).toBe("claude -n 'pr-babysit babysit A' '/spec-driven:spec babysit pr-babysit A'");
  });

  test("babysit hold carries hold into the prompt, keeps the title, and only babysit takes it", () => {
    const launch = sessionLaunch("/trees/pr-babysit-pr-a", ["babysit", "pr-babysit", "A", "hold"]);
    expect(launch.ok && launch.value.command).toBe("claude -n 'pr-babysit babysit A' '/spec-driven:spec babysit pr-babysit A hold'");
    expect(sessionLaunch("/w", ["execute", "pr-babysit", "6", "hold"])).toEqual({ ok: false, reason: "usage: launch <sub-command> <spec-name> [<phase> | <group> [hold]]" });
  });

  test("babysit needs a PR group token, and execute still takes only a phase", () => {
    expect(sessionLaunch("/w", ["babysit", "pr-babysit"])).toEqual({ ok: false, reason: "babysit needs a PR group: launch babysit <spec-name> <group>" });
    expect(sessionLaunch("/w", ["babysit", "pr-babysit", "a-b"])).toEqual({ ok: false, reason: "not a PR group: a-b" });
    expect(sessionLaunch("/w", ["execute", "pr-babysit", "A"])).toEqual({ ok: false, reason: "not a phase id: A" });
  });
});

describe("launch model and effort", () => {
  const cli = "/home/u/.config/orca/linux-orca-cli-shim/orca";
  const pinned: SessionLaunch = { ...giftCards, model: "opus", effort: "max" };

  test("SPEC_LAUNCH_MODEL and SPEC_LAUNCH_EFFORT start the session on that model and effort", () => {
    const launch = sessionLaunch("/work/crm", ["prep", "gift-cards"], { SPEC_LAUNCH_MODEL: "opus[1m]", SPEC_LAUNCH_EFFORT: "MAX" });
    expect(launch.ok && launch.value).toEqual({
      ...giftCards,
      command: "claude -n 'gift-cards prep' --model 'opus[1m]' --effort 'max' '/spec-driven:spec prep gift-cards'",
      shellLine: "cd '/work/crm' && claude -n 'gift-cards prep' --model 'opus[1m]' --effort 'max' '/spec-driven:spec prep gift-cards'",
      model: "opus[1m]",
      effort: "max",
    });
  });

  test("an effort claude doesn't know is refused, and blank variables change nothing", () => {
    expect(sessionLaunch("/w", ["prep", "gift-cards"], { SPEC_LAUNCH_EFFORT: "ultra" })).toEqual({ ok: false, reason: "SPEC_LAUNCH_EFFORT must be one of low, medium, high, xhigh, max, not ultra" });
    expect(sessionLaunch("/work/crm", ["prep", "gift-cards"], { SPEC_LAUNCH_MODEL: " ", SPEC_LAUNCH_EFFORT: "" })).toEqual({ ok: true, value: giftCards });
  });

  test("Orca and background workers get the same flags", () => {
    expect(launchArgv("orca", pinned, { ORCA_CLI_COMMAND: cli })).toEqual([
      cli, "agent", "launch", "--agent", "claude", "--worktree", "path:/work/crm", "--focus", "--model", "opus", "--effort", "max", "--prompt", giftCards.prompt,
    ]);
    expect(startArguments({ title: pinned.title, cwd: "/w", prompt: pinned.prompt }, claudeFlags(pinned))).toEqual(["-n", "gift-cards prep", "--model", "opus", "--effort", "max", giftCards.prompt]);
  });

  test("in Orca an effort without a model hands over the line before anything runs: orca takes --effort only with --model", async () => {
    const runner = stubRunner([]);
    expect(await launchCommand("/work/crm", ["prep", "gift-cards"], { place, env: { ORCA_CLI_COMMAND: cli, SPEC_LAUNCH_EFFORT: "max" }, runner: runner })).toBe(
      "launch: run this in a new terminal: cd '/work/crm' && claude -n 'gift-cards prep' --effort 'max' '/spec-driven:spec prep gift-cards' (orca: --effort needs --model: set SPEC_LAUNCH_MODEL too)",
    );
    expect(runner.calls).toEqual([]);
  });
});
