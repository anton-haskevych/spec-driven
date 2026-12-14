import { expect, test } from "bun:test";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { invitedTerminal } from "../launch/interactive-request-claude";
import type { PendingInteractiveLaunch } from "../launch/managed-terminal-state";
import { inCheckout, prepareClaude } from "../runtime/claude/launch";
import { CLAUDE_CODE_SOURCE, legacyClaudeRef } from "../sessions/own";
import { terminalPlan } from "../launch/terminal";

function attempt(): PendingInteractiveLaunch {
  return {
    schemaVersion: 1, id: crypto.randomUUID(), target: {
      mode: "execute", spec: "alpha", phase: "2a", group: "default", branch: "feat/alpha",
      cwd: "/work/assigned alpha", commit: "c".repeat(40), installation: {
        source: CLAUDE_CODE_SOURCE, root: "/plugin", revision: "sha256:" + "a".repeat(64),
        version: "1.2.3", skill: "/plugin/skills/spec/SKILL.md",
      },
    },
  };
}

test("private Claude invitations bind exactly one reservation without changing the approved placement or settings", () => {
  const saved = attempt();
  for (const settings of [{ TMUX: "fixture" }, { TERM_PROGRAM: "iTerm.app" }, { TERM_PROGRAM: "Apple_Terminal" },
    { KITTY_WINDOW_ID: "42" }, { KITTY_WINDOW_ID: "42", KITTY_LISTEN_ON: "unix:/unused" }]) {
    const env = { ...settings, SPEC_LAUNCH_MODEL: "sonnet", SPEC_LAUNCH_EFFORT: "high" };
    const ordinary = prepareClaude({ subCommand: "execute", spec: "alpha", target: "2a", hold: false }, env);
    if (!ordinary.ok) throw Error(ordinary.reason);
    const normal = terminalPlan(inCheckout(saved.target.cwd, ordinary.value), env);
    if (!normal.ok) throw Error(normal.reason);
    const result = invitedTerminal(saved, env);
    if (!result) throw Error("no invitation");
    const addition = " --session-id " + saved.id;
    expect(result.approved).toEqual(normal.value.argv);
    expect(result.argv.filter(arg => arg.includes(addition))).toHaveLength(1);
    expect(result.argv).toEqual(result.approved.map(arg => arg.replaceAll("claude -n ", "claude" + addition + " -n ")));
    expect(result.argv.join(" ")).toContain("/spec-driven:spec execute alpha 2a");
  }
});

test("unbound terminals, other sources, observed roots and invalid IDs cannot send an invitation", () => {
  const saved = attempt();
  const env = { TMUX: "fixture" };
  for (const id of ["", "external", saved.id + " --model bad", saved.id + "\n"])
    expect(invitedTerminal({ ...saved, id }, env)).toBeUndefined();
  expect(invitedTerminal(saved, {})).toBeUndefined();
  expect(invitedTerminal(saved, { ...env, ORCA_CLI_COMMAND: "orca" })).toBeUndefined();
  expect(invitedTerminal({ ...saved, observed: { ref: legacyClaudeRef(saved.id), firstTurn: "one" } }, env)).toBeUndefined();
  expect(invitedTerminal({ ...saved, target: { ...saved.target, mode: "resume" } }, env)).toBeUndefined();
  saved.target.installation.source = LOCAL_CODEX;
  expect(invitedTerminal(saved, env)).toBeUndefined();
});
