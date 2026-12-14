import { expect, test } from "bun:test";
import { join } from "node:path";
import { fullCommit } from "../core/commit";
import { interactiveTarget, type InteractiveRequest, type LaunchEvidence } from "../launch/interactive";
import { launchRequest } from "../launch/request";
import { specLayout } from "../pr/groups";
import { planClaudeLaunch } from "../runtime/claude/interactive";
import { inspectCandidate } from "../runtime/codex/candidate";
import { planCodexLaunch } from "../runtime/codex/launch";
import type { RuntimeSession, SourceRef } from "../runtime/sessions";
import { pilotCommandRefusal } from "../runtime/workflow-capabilities";
import type { Workspace } from "../workspaces/list";
import { phaseEdges, phaseState } from "./factories";

const codex = { runtime: "codex", key: "primary" } as const;
const claude = { runtime: "claude", key: "primary" } as const;
const commit = "c".repeat(40);
const revision = "sha256:" + "a".repeat(64);
const cwd = "/trees/John's project";
const branch = "feat/checkout-pr-b";
const root = "/plugin cache/release";
const skill = root + "/skills/spec/SKILL.md";
const args = ["execute", "checkout", "phase-2a"];

function request(overrides: Partial<InteractiveRequest> = {}): InteractiveRequest {
  return { args, source: codex, cwd, root, commit, revision, ...overrides };
}

function workspace(overrides: Partial<Workspace> = {}): Workspace {
  return { path: cwd, branch, head: commit, locked: false, prunable: false, detached: false, isMain: false, ...overrides };
}

function layout(pr = "B", ids = ["2a"], done = false) {
  const phases = ids.map((id) => phaseState({ id, done, edges: phaseEdges({ pr }) }));
  return specLayout({ spec: { name: "checkout", dir: "/docs/specs/checkout" }, phases, hasProgress: true });
}

function evidence(overrides: Partial<LaunchEvidence> = {}, source: SourceRef = codex): LaunchEvidence {
  return {
    published: layout(), checkout: layout(), placement: { kind: "found", path: cwd, branch },
    clean: true, worktrees: [workspace()], installation: { root, skill, source, revision, version: "2.0.0" },
    snapshot: { sessions: [], coverage: [{ source, state: "complete" }] }, ...overrides,
  };
}

test("the requested launch phase is normalized once and the legacy resume grammar stays unchanged", () => {
  expect(launchRequest(args)).toEqual({ ok: true, value: { subCommand: "execute", spec: "checkout", target: "2a", hold: false } });
  expect(launchRequest(["resume", "checkout", "2a"]).ok).toBeFalse();
  expect(launchRequest(["resume", "checkout", "2a"], "interactive").ok).toBeTrue();
});

test("a selected commit must have the full object name", () => {
  expect(fullCommit(commit)).toBeTrue();
  expect(fullCommit("a".repeat(64))).toBeTrue();
  expect(fullCommit("a".repeat(12))).toBeFalse();
});

test("the selected package's own fingerprint binds both plans to its canonical skill", () => {
  const inspected = inspectCandidate(join(import.meta.dir, "../../../.."));
  if (!inspected.ok) throw Error(inspected.reason);
  const { root, revision } = inspected.value;
  const skill = join(root, "skills/spec/SKILL.md");
  for (const source of [claude, codex]) {
    const input = request({ source, root, revision });
    const installation = { ...inspected.value, source, skill };
    const observed = evidence({ installation }, source);
    const plan = source.runtime === "claude" ? planClaudeLaunch(input, observed, { TMUX: "1" }) : planCodexLaunch(input, observed);
    if (!plan.ok) throw Error(plan.reason);
    expect(plan.value.target.installation).toEqual(installation);
    observed.installation.revision = "changed";
    expect(plan.value.target.installation.revision).toBe(revision);
    expect(interactiveTarget(input, observed).ok).toBeFalse();
  }
});

test("Codex carries only explicit cwd, installed skill and request, no model, permissions or invented identity", () => {
  const plan = planCodexLaunch(request(), evidence());
  if (!plan.ok) throw Error(plan.reason);
  expect(plan.value.kind).toBe("thread-plan");
  expect(plan.value.start).toEqual({ cwd });
  expect(plan.value.name).toBe("checkout execute 2a");
  expect(plan.value.input[1]).toEqual({ type: "skill", name: "spec", path: skill });
  const text = plan.value.input[0].text;
  expect(text).toContain("receiveInteractiveLaunch()");
  expect(JSON.parse(text.split("\n")[1]!)).toEqual({
    request: "execute checkout 2a", commit, branch, group: "B", cwd, skill, revision, version: "2.0.0",
  });
  expect(text).not.toContain("/spec-driven:spec");
  expect(plan.value).not.toHaveProperty("threadId");
  expect(plan.value).not.toHaveProperty("turnId");
});

test("an interactive resume stays on the original phase and ends at Stage A", () => {
  const args = ["resume", "checkout", "phase-2a"];
  const plan = planCodexLaunch(request({ args }), evidence());
  if (!plan.ok) throw Error(plan.reason);
  expect(plan.value.input[0].text).toContain("resume checkout 2a");
  expect(plan.value.input[0].text).toContain("Stage A only");
  const shell = planClaudeLaunch(request({ source: claude, args }), evidence({}, claude), { TMUX: "1" });
  if (!shell.ok) throw Error(shell.reason);
  expect(shell.value.terminal.argv).toEqual(["tmux", "new-window", "-d", "-n", "checkout resume 2a", "-c", cwd,
    "claude -n 'checkout resume 2a' '/spec-driven:spec resume checkout 2a'"]);
});

test("Claude keeps the user's selected model, effort and terminal priority", () => {
  const env = { SPEC_LAUNCH_MODEL: "custom:family[1m]", SPEC_LAUNCH_EFFORT: "MAX", ORCA_CLI_COMMAND: "/bin/orca", TMUX: "1" };
  const plan = planClaudeLaunch(request({ source: claude }), evidence({}, claude), env);
  if (!plan.ok) throw Error(plan.reason);
  expect(plan.value.kind).toBe("terminal-plan");
  expect(plan.value.target).toMatchObject({ cwd, branch, commit, installation: { source: claude, revision, root, skill } });
  expect(plan.value.terminal.argv).toEqual(["/bin/orca", "agent", "launch", "--agent", "claude", "--worktree", "path:" + cwd,
    "--focus", "--model", "custom:family[1m]", "--effort", "max", "--prompt", "/spec-driven:spec execute checkout 2a"]);
  expect(plan.value).not.toHaveProperty("sessionId");
});

test("unsupported terminals, settings and hosts fail without a fallback invocation", () => {
  const input = request({ source: claude });
  const observed = evidence({}, claude);
  for (const env of [{}, { ORCA_CLI_COMMAND: "/bin/orca", SPEC_LAUNCH_EFFORT: "max" }, { TMUX: "1", SPEC_LAUNCH_EFFORT: "unknown" },
    { KITTY_WINDOW_ID: "2\n" }, { ORCA_CLI_COMMAND: "x\x1b" }]) {
    expect(planClaudeLaunch(input, observed, env).ok).toBeFalse();
  }
  expect(planClaudeLaunch(request(), evidence(), { TMUX: "1" }).ok).toBeFalse();
  expect(planCodexLaunch(input, observed).ok).toBeFalse();
});

test("unknown, stale or conflicting skill, release and execution source refuse planning", () => {
  const { installation } = evidence();
  expect(interactiveTarget(request({ root: "/other-release" }), evidence()).ok).toBeFalse();
  for (const change of [{ root: "/other" }, { skill: root + "/skills/spec-execute/SKILL.md" }, { revision: "sha256:" + "b".repeat(64) },
    { version: "" }, { source: claude }, { source: { ...codex, key: "secondary" } }]) {
    expect(interactiveTarget(request(), evidence({ installation: { ...installation, ...change } })).ok).toBeFalse();
  }
  expect(interactiveTarget(request({ revision: "bad" }), evidence({ installation: { ...installation, revision: "bad" } })).ok).toBeFalse();
});

test("a launch cannot choose a different mode, spec or phase through options or brief arguments", () => {
  for (const words of [["execute", "checkout"], ["execute", "other", "2a"], ["execute", "../checkout", "2a"], ["review", "checkout", "2a"],
    ["execute", "checkout", "2a\n"], ["execute", "checkout", "2A"], ["execute", "checkout", "next"], ["babysit", "checkout", "B"],
    [...args, "--bg", "--brief", "/x"], [...args, "--model", "opus"], [...args, "hold"]]) {
    expect(interactiveTarget(request({ args: words }), evidence()).ok).toBeFalse();
  }
  expect(pilotCommandRefusal(["launch", ...args], { kind: "local-pilot", mode: "execute", spec: "checkout", phase: "2a" })).toContain("disabled");
});

test("missing, closed, ambiguous, regrouped and moved phases never select another group", () => {
  for (const changed of [layout("A"), layout("B", ["3"]), layout("B", ["2a", "2A"]), layout("B", ["2a"], true), layout("B", [])]) {
    expect(interactiveTarget(request(), evidence({ published: changed })).ok).toBeFalse();
    expect(interactiveTarget(request(), evidence({ checkout: changed })).ok).toBeFalse();
  }
  const changed = layout();
  changed.groups.get("B")!.base = { kind: "spec-branch", branch: "feat/checkout" };
  expect(interactiveTarget(request(), evidence({ published: changed })).ok).toBeFalse();
  expect(interactiveTarget(request(), evidence({ placement: { kind: "found", path: cwd, branch: "main" } })).ok).toBeFalse();
});

test("only a uniquely assigned clean checkout at the selected commit qualifies", () => {
  expect(interactiveTarget(request({ cwd: "/other" }), evidence()).ok).toBeFalse();
  for (const worktrees of [[], [workspace(), workspace()], [workspace({ head: "a".repeat(40) })], [workspace({ locked: true })],
    [workspace({ detached: true })], [workspace({ branch: "main" })], [workspace({ path: "/other" })], [workspace({ prunable: true })]]) {
    expect(interactiveTarget(request(), evidence({ worktrees })).ok).toBeFalse();
  }
  expect(interactiveTarget(request({ commit: "short" }), evidence({ worktrees: [workspace({ head: "short" })] })).ok).toBeFalse();
  expect(interactiveTarget(request(), evidence({ clean: false })).ok).toBeFalse();
  expect(interactiveTarget(request(), evidence({ placement: { kind: "busy", path: cwd, branch, holder: "Grace" } })).ok).toBeFalse();
  expect(interactiveTarget(request(), evidence({
    placement: { kind: "added", path: cwd, branch, how: "created", setup: { copied: [] }, bootstrap: "setup" },
  })).ok).toBeFalse();
});

test("a spec-branch lane keeps its base and cannot silently switch to a ship-alone group", () => {
  const state = { spec: { name: "checkout", dir: "/docs/specs/checkout" }, hasProgress: true,
    phases: [phaseState({ id: "2a", edges: phaseEdges({ pr: "B" }) })] };
  const published = specLayout(state, { cutFrom: "main", shipAlone: [] });
  const changed = specLayout(state, { cutFrom: "main", shipAlone: ["B"] });
  expect(interactiveTarget(request(), evidence({ published, checkout: published })).ok).toBeTrue();
  expect(interactiveTarget(request(), evidence({ published, checkout: changed })).ok).toBeFalse();
  expect(interactiveTarget(request(), evidence({ published: changed })).ok).toBeFalse();
});

test("an ungrouped case variant makes a spec-branch launch ambiguous", () => {
  const state = { spec: { name: "checkout", dir: "/docs/specs/checkout" }, hasProgress: true,
    phases: [phaseState({ id: "2a", edges: phaseEdges({ pr: "B" }) }), phaseState({ id: "2A", edges: phaseEdges({ pr: undefined }) })] };
  const published = specLayout(state, { cutFrom: "main", shipAlone: [] });
  expect(published.ungrouped).toHaveLength(1);
  expect(interactiveTarget(request(), evidence({ published, checkout: published })).ok).toBeFalse();
});

test("two PR groups cannot share the selected branch through case folding", () => {
  const phases = [phaseState({ id: "2a", edges: phaseEdges({ pr: "B" }) }), phaseState({ id: "3", edges: phaseEdges({ pr: "b" }) })];
  const published = specLayout({ spec: { name: "checkout", dir: "/docs/specs/checkout" }, hasProgress: true, phases });
  expect(interactiveTarget(request(), evidence({ published })).ok).toBeFalse();
});

test("newly busy or incompletely observed workspaces stop even after a successful placement", () => {
  const other: RuntimeSession = { ref: { source: claude, id: "other" }, cwd: cwd + "/project", status: "busy",
    changedFrom: "startedAt", changedAt: "now", observedAt: "now" };
  const complete = { source: codex, state: "complete" } as const;
  const second = { source: claude, state: "complete" } as const;
  const unavailable = { source: claude, state: "unavailable", reason: "offline" } as const;
  for (const coverage of [[], [second], [complete, complete], [complete, unavailable]]) {
    expect(interactiveTarget(request(), evidence({ snapshot: { sessions: [], coverage } })).ok).toBeFalse();
  }
  const coverage = [complete, second];
  const plan = (session: RuntimeSession) => interactiveTarget(request(), evidence({ snapshot: { sessions: [session], coverage } }));
  expect(plan(other).ok).toBeFalse();
  expect(plan({ ...other, status: "idle", attention: "input" }).ok).toBeFalse();
  expect(plan({ ...other, cwd: cwd + "-other" }).ok).toBeTrue();
});
