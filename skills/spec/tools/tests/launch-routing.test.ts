import { expect, test } from "bun:test";
import type { Board, ReadyRow } from "../board/model";
import { buildBoard } from "../board/lanes";
import { offerFor } from "../board/people";
import type { LaunchEvidence } from "../launch/interactive";
import { nextSessions, routeContinuations, type RoutingEvidence } from "../launch/routing";
import { prBranch } from "../plan/docs/pr-doc";
import { specLayout } from "../pr/groups";
import { planClaudeLaunch } from "../runtime/claude/interactive";
import { planCodexLaunch } from "../runtime/codex/launch";
import type { SourceRef } from "../runtime/sessions";
import type { ManagedTarget } from "../trees/managed-state";
import { board, boardInputs, flightRow, NOW, readyRow, specFixture, workspaceView } from "./board-factories";
import { phaseEdges, phaseState } from "./factories";

const claude = { runtime: "claude", key: "primary" } as const;
const codex = { runtime: "codex", key: "primary" } as const;
const session = { source: claude, id: "current" };
const base = { branch: "main", head: "a".repeat(40), url: "/origin" };

function installation(source: SourceRef): LaunchEvidence["installation"] {
  const root = "/plugins/" + source.runtime;
  return { source, root, skill: root + "/skills/spec/SKILL.md", version: "1.0", revision: "sha256:" + "f".repeat(64) };
}

function target(group: string): ManagedTarget {
  return { path: "/trees/" + group, branch: prBranch("alpha", group), head: "c".repeat(40), base };
}

function row(phase: string, group = "A"): ReadyRow {
  return readyRow({ phase, prGroup: group, owner: "Anton", target: { workspace: target(group).path } });
}

const first = row("2a");
const second = row("3", "B");
const third = row("4");
const rows = [first, second, third];

function ready(choices = rows): Board {
  return board({ me: "Anton H", lanes: { ...board().lanes, ready: choices }, base: { ...board().base, sha: base.head } });
}

function evidence(overrides: Partial<RoutingEvidence> = {}): RoutingEvidence {
  return { session, board: ready(), targets: [target("A"), target("B")], installations: [installation(claude), installation(codex)], ...overrides };
}

const menu = nextSessions(session, ready(), rows);
const select = (reply: string, overrides?: Partial<RoutingEvidence>, host?: string) =>
  routeContinuations({ reply, host }, menu, evidence(overrides));

test("use the displayed order across board reranking, preserving reply order and deferring further phases in the same tree", () => {
  for (const reply of ["start 2 and 3 and 1", "2 3 1 1", "2, 3, 1"]) {
    const result = select(reply, { board: ready([third, first, second]) });
    if (!result.ok) throw Error(result.reason);
    expect(result.value.routes.map(({ request }) => request.args)).toEqual([["execute", "alpha", "3"], ["execute", "alpha", "4"]]);
    expect(result.value.deferred).toEqual([1]);
  }
  for (const reply of ["1", "go", "YES", "1 1"]) {
    const result = select(reply);
    if (!result.ok) throw Error(result.reason);
    expect(result.value.routes).toHaveLength(1);
    expect(result.value.routes[0]?.request.args).toEqual(["execute", "alpha", "2a"]);
  }
});

test("numbers only answer the latest Next sessions block in this session and checkout", () => {
  expect(routeContinuations({ reply: "1" }, undefined, evidence()).ok).toBeFalse();
  for (const reply of ["", "1 4", "1 0", "one", "-1", "1.0", "1e0", "1 and", "1 or 2", "1 --bg", "1\n2"]) {
    expect(select(reply).ok).toBeFalse();
  }
  for (const change of [{ id: "other" }, { source: codex }, { source: { ...claude, key: "other" } }]) {
    expect(select("1", { session: { ...session, ...change } }).ok).toBeFalse();
  }
  for (const change of [{ repo: "other" }, { here: "/other" }, { me: "Someone Else" }]) {
    expect(select("1", { board: { ...ready(), ...change } }).ok).toBeFalse();
  }
});

test("a kept or unknown owner's display row does not authorize execution", () => {
  for (const owner of ["Taras", "?", "Anton"]) {
    const current = offerFor({ ...ready([{ ...first, owner }]), me: owner === "Anton" ? undefined : "Anton H" }, "me", first.spec);
    expect(current.lanes.ready).toHaveLength(1);
    const shown = nextSessions(session, current, current.lanes.ready);
    expect(routeContinuations({ reply: "1" }, shown, evidence({ board: current })).ok).toBeFalse();
  }
  const current = ready([{ ...first, owner: undefined }]);
  expect(routeContinuations({ reply: "1" }, nextSessions(session, current, current.lanes.ready), evidence({ board: current })).ok).toBeTrue();
});

test("stale or ambiguous choices stop the batch even when the other selected row is ready", () => {
  const changes: Partial<ReadyRow>[] = [
    { next: "review" }, { phase: "2A" }, { prGroup: "B" }, { owner: "Taras" }, { title: "New work" },
    { safe: false }, { treeBusy: "held" }, { readyIn: { workspace: "/trees/A", needs: ["1"] } },
    { onlyOn: "feature" }, { target: undefined }, { target: { newWorktree: "alpha" } }, { target: { workspace: "/moved" } },
  ];
  for (const changed of [[], [first, first], [first, row("2A")], ...changes.map((change) => [{ ...first, ...change }])]) {
    expect(select("2 1", { board: ready([...changed, second]) }).ok).toBeFalse();
  }
  for (const change of [{ sessions: "offline" }, { observation: ["pending"] }, { duplicates: ["alpha"] }]) {
    expect(select("1", { board: { ...ready(), footer: { ...ready().footer, ...change } } }).ok).toBeFalse();
  }
  expect(select("1", { board: { ...ready(), base: { ...ready().base, mode: "offline" } } }).ok).toBeFalse();
});

test("a new tree, held display row, or unrelated mode cannot quietly become an execute request", () => {
  for (const change of [{ treeBusy: "held" }, { next: "review" as const }, { target: { newWorktree: "alpha" } }]) {
    const shown = nextSessions(session, ready(), [{ ...first, ...change }]);
    expect(routeContinuations({ reply: "1" }, shown, evidence()).ok).toBeFalse();
  }
});

test("the original board snapshot survives reorder or edits and a newly held phase leaves the ready lane", () => {
  const fixture = specFixture("alpha", { phases: [phaseState({ id: "2a", edges: phaseEdges({ pr: "A" }) })] });
  const tree = target("A");
  const inputs = boardInputs([fixture], {
    base: { ...ready().base, fetch: { ok: true, value: undefined } },
    workspaces: [workspaceView(tree.path, [], { branch: tree.branch })],
  });
  const current = buildBoard(inputs, NOW, "Anton H");
  const shown = nextSessions(session, current, current.lanes.ready);
  const route = () => routeContinuations({ reply: "1" }, shown, evidence({ board: current }));
  expect(route().ok).toBeTrue();
  current.lanes.inFlight.push(flightRow({ phase: "2A", holder: "Other" }));
  expect(route().ok).toBeFalse();
  current.lanes.inFlight.pop();
  current.lanes.ready[0]!.title = "Replaced";
  expect(route().ok).toBeFalse();
});

test("case aliases and spec names colliding with a PR branch are ambiguous", () => {
  const shown = nextSessions(session, ready(), [first, row("2A")]);
  expect(routeContinuations({ reply: "1" }, shown, evidence()).ok).toBeFalse();
  const otherSpec = { ...third, spec: "alpha-pr-a", prGroup: undefined };
  for (const alias of [otherSpec, row("5", "a")]) expect(select("1", { board: ready([first, alias]) }).ok).toBeFalse();
});

test("one branch and one path must identify the same assignment on the current base", () => {
  const assignment = target("A");
  const changed = [{ branch: "wrong" }, { path: "/another" }, { base: { ...base, head: "d".repeat(40) } }, { head: "abc" }];
  for (const targets of [[], [assignment, assignment], ...changed.map((change) => [{ ...assignment, ...change }]),
    [assignment, { ...assignment, path: "/other" }], [assignment, { ...assignment, branch: "other" }]]) {
    expect(select("1", { targets }).ok).toBeFalse();
  }
});

test("unsupported and ambiguous overrides refuse without silently retrying the current runtime", () => {
  for (const host of ["", "auto", "opus", "codex --model other"]) expect(select("1", {}, host).ok).toBeFalse();
  const other = installation({ ...codex, key: "secondary" });
  const installations = [...evidence().installations, other];
  expect(select("1", { installations }, "codex").ok).toBeFalse();
  expect(select("1", { installations: [installation(claude)] }, "codex").ok).toBeFalse();
  const own = { ...session, source: other.source };
  const result = routeContinuations({ reply: "1" }, nextSessions(own, ready(), rows), evidence({ session: own, installations }));
  if (!result.ok) throw Error(result.reason);
  expect(result.value.routes[0]?.request.source).toEqual(other.source);
});

test("both host defaults and both explicit switches feed the existing native planners for the exact selected phase", () => {
  for (const source of [claude, codex]) for (const host of [undefined, source === claude ? "codex" : "claude"]) {
    const own = { ...session, source };
    const result = routeContinuations({ reply: "1", host }, nextSessions(own, ready(), rows), evidence({ session: own }));
    if (!result.ok) throw Error(result.reason);
    const { request, assignment } = result.value.routes[0]!;
    const selected = (host ?? source.runtime) === "codex" ? codex : claude;
    const { path, branch, head } = assignment;
    const phases = [phaseState({ id: "2a", edges: phaseEdges({ pr: "A" }) })];
    const layout = specLayout({ spec: { name: "alpha", dir: "/specs/alpha" }, hasProgress: true, phases });
    const observed: LaunchEvidence = {
      installation: installation(selected), published: layout, checkout: layout, clean: true,
      snapshot: { sessions: [], coverage: [{ source: selected, state: "complete" }] },
      placement: { kind: "found", path, branch },
      worktrees: [{ path, branch, head, isMain: false, detached: false, locked: false, prunable: false }],
    };
    const plan = selected === codex ? planCodexLaunch(request, observed) : planClaudeLaunch(request, observed, { TMUX: "1" });
    if (!plan.ok) throw Error(plan.reason);
    expect(plan.value.target).toMatchObject({ spec: "alpha", phase: "2a", cwd: path, branch, installation: installation(selected) });
  }
});

test("a menu cannot target the initiating checkout or the main checkout", () => {
  for (const cwd of ["/repo", "/main"]) {
    const current = { ...ready([{ ...first, target: { workspace: cwd } }]), mainCheckout: "/main" };
    const shown = nextSessions(session, current, current.lanes.ready);
    const observed = evidence({ board: current, targets: [{ ...target("A"), path: cwd }] });
    expect(routeContinuations({ reply: "1" }, shown, observed).ok).toBeFalse();
  }
});
