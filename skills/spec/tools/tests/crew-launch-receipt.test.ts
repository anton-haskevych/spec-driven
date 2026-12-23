import { withControl } from "../commands/crew/controller";
import { launchCrewSession } from "../commands/crew/launch-session";
import { activeGrant, issueGrant, writeGrant } from "../crew/run-authority";
import { attemptFile } from "../crew/pickup-evidence";
import { expect, test } from "bun:test";
import { existsSync, mkdirSync, realpathSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { crewLaunch } from "../commands/crew/launch";
import { crewTick } from "../commands/crew/tick";
import { readReservations } from "../crew/machine-participants";
import { parseRunFile, transferOwner } from "../crew/run-state";
import { nativeCrew } from "../runtime/codex/native-crew";
import type { ProbeRpc } from "../runtime/codex/probe-rpc";
import { withSessionHost } from "../runtime/crew-host";
import { LOCAL_CODEX } from "../runtime/sessions";
import { boardInputs, specFixture } from "./board-factories";
import { nativeThread } from "./codex-fixture";
import { fastCrewDeps } from "./crew-fake-deps";
import { crewTree, tickPorts } from "./crew-tick-fast";
import { phaseState } from "./factories";

const finalItems = (cwd: string, report: string) => [
  ...(report ? [{ id: "report", type: "agentMessage", phase: "final_answer", text: report }] : []),
  { id: "ci", type: "commandExecution", source: "agent", processId: null, cwd, status: "completed", exitCode: 0, command: "/bin/zsh -lc 'gh pr view'", aggregatedOutput: "merged" },
].map(item => ({ turnId: "first", item }));

function lostTurn(cwd: string, lane: string) {
  const own = { source: LOCAL_CODEX, id: "controller" };
  const calls: string[] = [];
  let input: unknown;
  let name: string | undefined;
  const state = { wrong: true, finished: false, report: "", afterName: () => {} };
  const ok = (value: unknown) => ({ ok: true as const, value });
  const page = (...data: unknown[]) => ok({ data, nextCursor: null });
  const rpc: ProbeRpc = { close() {}, async request(method, params) {
    calls.push(method);
    const thread = { ...nativeThread("worker", lane).thread, name, turns: [],
      status: state.finished ? { type: "notLoaded" } : input ? { type: "active", activeFlags: [] } : { type: "idle" } };
    if (params.threadId === own.id) return ok({ thread: { ...nativeThread(own.id, cwd).thread, status: { type: "active", activeFlags: [] } } });
    switch (method) {
      case "thread/start": return ok({ cwd: lane, thread });
      case "thread/read": return ok({ thread });
      case "thread/name/set": name = String(params.name); state.afterName(); return ok({});
      case "turn/start": input = params.input; throw Error("lost response");
      case "thread/turns/list": return input ? page({ id: "first", status: state.finished ? "completed" : "inProgress" }) : page();
      case "thread/list": return page();
      case "thread/backgroundTerminals/list": return { ok: false as const, reason: "thread not found" };
      case "thread/items/list": return page(...(state.finished && params.sortDirection !== "asc" ? finalItems(lane, state.report) : []), { turnId: "first", item: { type: "userMessage", id: "item",
        content: state.wrong ? JSON.parse(JSON.stringify(input).replace("alpha", "beta")) : input } });
      default: throw Error(method);
    }
  }};
  const workers = () => (readReservations(join(cwd, ".git")) ?? []).flatMap(row => "handle" in row ? [row.handle] : []);
  const host = () => nativeCrew({ own, cwd, root: "/plugin", revision: "sha256:" + "a".repeat(64), rpc, workers });
  return { state, calls, host };
}

test.each([true, false])("native dispatch retains the original root through lost replies and takeover (transfer %s)", async transfer => {
  const tree = crewTree();
  try {
    const cwd = realpathSync(tree.root);
    const common = join(cwd, ".git");
    const lane = join(cwd, "lane");
    const path = tree.run({ overseer: "codex-controller" });
    const f = lostTurn(cwd, lane);
    const branch = { stdout: "feat/alpha" };
    const deps = fastCrewDeps(cwd, { env: { CODEX_THREAD_ID: "controller" },
      machine: { automatic: true, host: "mac", directory: () => join(cwd, "machine") },
      gitAnswers: [
        [["git", "rev-parse", "--path-format=absolute", "--show-toplevel", "--git-common-dir"], { stdout: lane + "\n" + common + "\n" }],
        [["git", "rev-parse", "HEAD"], { stdout: "a".repeat(40) }],
        [["git", "branch", "--show-current"], branch],
      ],
      observeBoard: async () => ({ ok: true, value: boardInputs([specFixture("alpha", { phases: [phaseState()] })],
        { sessions: { ok: true, value: [] } }) }),
      place: async () => ({ ok: true, value: { kind: "found", branch: "feat/alpha", path: lane } }) });
    const rows = () => readReservations(common);
    const launches = () => parseRunFile(readFileSync(path, "utf8")).launched;
    const launch = () => withSessionHost(f.host(), () => crewLaunch(cwd, ["execute", "alpha", "1"], deps));
    const tick = () => withSessionHost(f.host(), () => crewTick(cwd, [], deps, tickPorts({}, []).fake));
    if (transfer) f.state.afterName = () => {
      const moved = transferOwner(readFileSync(path, "utf8"), "codex-new", "mac")!;
      writeFileSync(path, transferOwner(moved, "codex-controller", "mac")!);
    };
    expect(await launch()).toContain("unconfirmed");
    const held = rows();
    expect(held).toMatchObject([{ state: "outcome-unknown", session: { id: "worker" } }]);
    const row = held?.[0];
    if (row?.state !== "outcome-unknown") throw Error("missing original attempt");
    expect(existsSync(attemptFile(row.reservation) + ".unsent")).toBe(transfer);
    if (transfer) {
      expect(f.calls).toContain("thread/name/set");
      expect(f.calls).not.toContain("turn/start");
      expect(launches()).toEqual([]);
      return;
    }
    await tick();
    expect(rows()).toEqual(held);
    expect(launches()).toEqual([]);
    // Its first input proves the launch, wherever its folder stands by now.
    f.state.wrong = false;
    branch.stdout = "feat/other";
    await tick();
    await tick();
    expect(rows()).toMatchObject([{ state: "owned", handle: { session: { id: "worker" }, turn: "first" } }]);
    expect(launches()).toMatchObject([{ id: "codex-worker", title: "alpha execute 1" }]);
    expect(await launch()).not.toContain("Launched:");
    expect(f.calls.filter(method => method.endsWith("/start"))).toEqual(["thread/start", "turn/start"]);
  } finally { tree.cleanup(); }
});

test.each(["PR merged", ""])("a babysitter whose launch reply was lost is found by its first input, then closed with its claim (report %p)", async report => {
  const tree = crewTree();
  try {
    const cwd = realpathSync(tree.root);
    const common = join(cwd, ".git");
    const lane = join(cwd, "lane");
    mkdirSync(lane);
    const path = tree.run({ spec: "alpha", overseer: "codex-controller" });
    const f = lostTurn(cwd, lane);
    const head = { stdout: "a".repeat(40) };
    const deps = fastCrewDeps(cwd, { env: { CODEX_THREAD_ID: "controller" },
      machine: { automatic: true, host: "mac", directory: () => join(cwd, "machine") },
      gitAnswers: [
        [["git", "rev-parse", "--path-format=absolute", "--show-toplevel", "--git-common-dir"], { stdout: lane + "\n" + common + "\n" }],
        [["git", "rev-parse", "HEAD"], head], [["git", "branch", "--show-current"], { stdout: "feat/alpha" }],
        [["git", "remote", "get-url", "origin"], { code: 2 }],
        [["git", "rev-list", "--count", "--first-parent", "--no-merges", "a".repeat(40) + ".." + "b".repeat(40)], { stdout: "1" }],
      ],
      place: async () => ({ ok: true, value: { kind: "found", branch: "feat/alpha", path: lane } }) });
    deps.hosts.codex = { name: "codex", list: known => f.host().workers!(known) };
    const tick = async () => {
      const host = f.host();
      await host.refresh("roster");
      return withSessionHost(host, () => crewTick(cwd, ["--spec", "alpha"], deps, tickPorts({}, []).fake));
    };
    expect(await withSessionHost(f.host(), () => crewLaunch(cwd, ["babysit", "alpha", "A"], deps))).toContain("unconfirmed");
    // It worked anyway: it claimed its PR, committed, reported and was unloaded.
    const claim = tree.write(".git/spec-board/claims/alpha#pr-A.json", JSON.stringify({ spec: "alpha", phase: "pr-A",
      sessionId: "codex-worker", workspace: lane, branch: "feat/alpha", claimedAt: "2026-10-12T22:00:00-07:00" }));
    head.stdout = "b".repeat(40);
    Object.assign(f.state, { wrong: false, finished: true, report });
    expect(await tick()).toContain("Confirmed original launch: alpha babysit A");
    expect(existsSync(claim)).toBeTrue();
    expect(await tick()).toContain("Settled: alpha babysit A · worker not running (last turn finished)");
    expect(existsSync(claim)).toBeFalse();
    expect(readReservations(common)).toEqual([]);
    expect(parseRunFile(readFileSync(path, "utf8")).launched).toEqual([]);
  } finally { tree.cleanup(); }
});

test.each([true, false])("a sibling cannot spend a pending allowance (held after naming %s)", async park => {
  const tree = crewTree();
  try {
    const cwd = realpathSync(tree.root);
    const common = join(cwd, ".git");
    const lane = join(cwd, "lane");
    const path = tree.run({ spec: "alpha", overseer: "codex-controller", workers: 3 });
    const f = lostTurn(cwd, lane);
    const host = f.host();
    const read = () => readFileSync(path, "utf8");
    const store = { path, projectDir: cwd, read, write: (text: string) => writeFileSync(path, text) };
    const before = read();
    const bound = transferOwner(before, "codex-controller", "mac")!;
    const binding = { repository: common, checkout: cwd, machine: "mac", epoch: "machine",
      revision: host.revision, runtime: "codex" as const, generation: "a".repeat(64) };
    const initial = issueGrant(bound, binding, { phase: "0", job: "first", key: "original" });
    const successor = activeGrant(initial, binding);
    if (successor?.version !== 1) throw Error("Expected a one-shot grant");
    const grant = { ...successor, stage: "ready" as const };
    await withControl(store, before, undefined, () => store.write(writeGrant(initial, grant)));
    let held = false;
    f.state.afterName = () => { held = park; };
    const deps = fastCrewDeps(cwd, {
      pass: { grant, currentPackage: () => true, authorized: text => activeGrant(text, binding)?.id === grant.id },
      machine: { automatic: true, host: "mac", directory: () => join(cwd, "machine") },
      gitAnswers: [[["git", "rev-parse", "HEAD"], { stdout: "a".repeat(40) }]],
      observeBoard: async () => ({ ok: true, value: boardInputs([specFixture("alpha", { phases: [phaseState({ deployed: held })] })],
        { sessions: { ok: true, value: [] } }) }),
    });
    const launch = (target: string) => withSessionHost(host, () => launchCrewSession({
      subCommand: "execute", spec: "alpha", target, hold: false, notes: [], picked: { edges: phaseState().edges },
    }, store, deps, async () => ({ ok: true, value: { kind: "found", branch: "feat/alpha", path: lane } })));
    await launch("1");
    expect(f.calls).toContain("thread/name/set");
    expect(f.calls.includes("turn/start")).toBe(!park);
    const rows = readReservations(common);
    expect(rows).toHaveLength(1);
    await launch("2");
    expect(f.calls.filter(method => method.endsWith("/start"))).toEqual(park ? ["thread/start"] : ["thread/start", "turn/start"]);
    expect(readReservations(common)).toEqual(rows);
  } finally { tree.cleanup(); }
});
