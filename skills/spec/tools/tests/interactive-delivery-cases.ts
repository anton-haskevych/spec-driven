import { expect, test } from "bun:test";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { executeApproval, originalAttempt } from "../launch/interactive-request";
import { singleDelivery } from "../launch/routing";
import { pendingInteractiveLaunches } from "../launch/managed-terminal-state";
import { inspectCandidate, type CandidateAssets } from "../runtime/codex/candidate";
import { launchInteractiveReceiver } from "../runtime/codex/interactive-receiver";
import { sessionKey } from "../runtime/identity";
import type { ManagedTarget, ManagedTreeDeps } from "../trees/managed-state";
import { continuationFixture } from "./continuation-fixture";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { claudeSource, runtimeSession } from "./runtime-claim-factories";

type Fixture = () => { project: string; workspace: ManagedTreeDeps; target: ManagedTarget };

export function explicitDelivery(project: string, target: ManagedTarget, control: ReturnType<typeof continuationFixture>,
  candidate: CandidateAssets) {
  const { codex, deps } = control;
  const controller = { workspace: deps.workspace, endpoint: codex.endpoint, installation: { source: LOCAL_CODEX, candidate } };
  const request = { source: LOCAL_CODEX, args: ["execute", "alpha", "1"], cwd: target.path, root: candidate.root,
    revision: candidate.revision, commit: target.head };
  const send = () => launchInteractiveReceiver(project, request, target, controller, codex.native);
  return { send, request, controller };
}

function setup(prepare: Fixture, copy = false) {
  const { project, target, workspace } = prepare();
  const root = copy ? join(project, "../candidate") : join(import.meta.dir, "../../../..");
  if (copy) copyCandidateFiles(root);
  const assets = inspectCandidate(root);
  if (!assets.ok) throw Error(assets.reason);
  const candidate = assets.value;
  const control = continuationFixture({ project, targets: [target], workspace, candidate });
  const state = join(project, ".git/spec-board");
  return { project, target, state, control, ...explicitDelivery(project, target, control, candidate) };
}

function duringOpen(f: ReturnType<typeof setup>, event: string) {
  const { project, target, control: { codex }, controller: { workspace } } = f;
  const refresh = workspace.refreshSessions;
  codex.events.after = method => {
    if (method !== "thread/read") return;
    if (event === "changed assets") writeFileSync(join(f.request.root, "skills/spec/SKILL.md"), "replacement");
    const peer = event === "peer start";
    const ref = { source: peer ? claudeSource : LOCAL_CODEX, id: "fresh" };
    const session = runtimeSession(ref, { cwd: peer ? project : target.path, status: event === "busy" ? "busy" : "idle" });
    workspace.refreshSessions = async () => {
      const live = await refresh();
      if (!live.ok) return live;
      const { snapshot, startDirs } = live.value;
      const dirs = new Map(startDirs);
      if (event !== "missing start") dirs.set(sessionKey(ref), peer ? join(project, "../alias/docs") : session.cwd);
      const sessions = [...snapshot.sessions];
      if (event !== "reserved") sessions.push(session);
      if (event === "same id" || event === "competitor" || event === "alias") {
        const other = { source: event === "same id" ? claudeSource : LOCAL_CODEX, id: event === "same id" ? ref.id : "other" };
        const cwd = event === "alias" ? project : target.path;
        sessions.push(runtimeSession(other, { status: "idle", cwd }));
        dirs.set(sessionKey(other), event === "alias" ? join(project, "../alias/docs") : cwd);
      }
      if (event === "stale") f.control.approval.reply = "2";
      return { ok: true, value: { snapshot: { ...snapshot, sessions }, startDirs: dirs } };
    };
  };
}

export function interactiveDeliveryCases(prepare: Fixture) {
  numberedDeliveryCases(prepare);
  test("an exception after a standalone send without an id leaves the original attempt pending", async () => {
    const f = setup(prepare);
    const { codex } = numberedHost(f, "no id");
    const result = await f.send();
    expect(result).toMatchObject({ ok: false, kind: "pending", acknowledged: false });
    expect(result).not.toHaveProperty("id");
    expect((await f.send()).ok).toBeFalse();
    expect(codex.calls.filter(c => c.method === "thread/start")).toHaveLength(1);
    expect(codex.calls.filter(c => c.method === "turn/start")).toHaveLength(1);
  }, 20_000);
  for (const event of ["peer start", "busy", "missing start", "changed assets", "idle"]) {
    test("explicit delivery rechecks the opened checkout on " + event, async () => {
      const f = setup(prepare, event === "changed assets");
      duringOpen(f, event);
      const result = await f.send();
      const pending = pendingInteractiveLaunches(f.state);
      if (!pending.ok || pending.value.length !== 1 || !pending.value[0]) throw Error("expected one reservation");
      const [{ id }] = pending.value;
      const sent = event === "idle";
      const { calls } = f.control.codex;
      expect(calls.filter(c => c.method === "turn/start")).toHaveLength(sent ? 1 : 0);
      expect(result).toMatchObject({ ok: false, kind: "pending", id, acknowledged: sent });
      expect(existsSync(join(f.state, "launch-delivery-" + id + ".json"))).toBe(sent);
      expect(existsSync(join(f.state, "crew/briefs"))).toBeFalse();
      expect((await f.send()).ok).toBeFalse();
      expect(pendingInteractiveLaunches(f.state)).toEqual(pending);
      expect(calls.filter(c => c.method === "thread/start")).toHaveLength(1);
      expect(calls.filter(c => c.method === "turn/start")).toHaveLength(sent ? 1 : 0);
    }, 20_000);
  }

  test("explicit delivery refuses unavailable terminal, phase, revision, destination, placement and occupation before writing", async () => {
    const f = setup(prepare);
    const { request, control, controller, project, state } = f;
    controller.endpoint = "/unavailable";
    expect(await f.send()).toMatchObject({ ok: false, reason: expect.stringContaining("endpoint") });
    controller.endpoint = control.codex.endpoint;
    const initial = structuredClone(request);
    for (const invalid of [{ args: ["execute", "alpha", "2"] }, { revision: "sha256:" + "0".repeat(64) },
      { cwd: project }, { commit: "1".repeat(40) }]) {
      Object.assign(request, initial, invalid);
      expect((await f.send()).ok).toBeFalse();
    }
    Object.assign(request, initial);
    const peer = runtimeSession({ source: claudeSource, id: "occupied" }, { cwd: f.target.path, status: "busy" });
    control.snapshot.sessions = [...control.snapshot.sessions, peer];
    expect(await f.send()).toMatchObject({ ok: false, reason: expect.stringContaining("occupies") });
    expect(control.codex.calls).toEqual([]);
    expect(pendingInteractiveLaunches(state)).toEqual({ ok: true, value: [] });
    expect(existsSync(join(state, "crew/briefs"))).toBeFalse();
  }, 30_000);
}

function numberedHost(f: ReturnType<typeof setup>, event: string) {
  const { control, state } = f;
  const { codex, deps, approval } = control;
  duringOpen(f, event);
  const discovery: number[] = [];
  Object.assign(deps, executeApproval(control.choice, async () => {
    const pending = pendingInteractiveLaunches(state);
    if (!pending.ok) return false;
    discovery.push(pending.value.length);
    return pending.value.length === 0;
  }, () => approval.reply === control.choice.reply));
  if (event === "lost") codex.events.lose = "turn/start";
  if (event === "no id") {
    const connect = codex.native.connect;
    codex.native.connect = async path => {
      const rpc = await connect(path);
      rpc.value.close = () => { throw Error("lost result after send"); };
      return rpc;
    };
  }
  return { codex, discovery };
}

function numberedDeliveryCases(prepare: Fixture) {
  test("numbered delivery refuses an idle occupant before opening", async () => {
    const { control, target, state } = setup(prepare);
    const ref = { source: LOCAL_CODEX, id: "fresh" };
    control.snapshot.sessions = [control.caller, runtimeSession(ref, { cwd: target.path, status: "idle" })];
    expect((await control.run()).ok).toBeFalse();
    expect(control.codex.calls).toBeEmpty();
    expect(pendingInteractiveLaunches(state)).toEqual({ ok: true, value: [] });
  });
  for (const event of ["idle", "reserved", "stale", "competitor", "same id", "alias", "busy", "missing start", "lost", "no id"]) {
    test("numbered recorded execute on " + event, async () => {
      const f = setup(prepare);
      const { control, state } = f;
      const { codex, discovery } = numberedHost(f, event);
      const result = await control.run();
      const pending = pendingInteractiveLaunches(state);
      if (!pending.ok || pending.value.length !== 1 || !pending.value[0]) throw Error(JSON.stringify(result));
      const [{ id, observed }] = pending.value;
      expect(discovery.length).toBeGreaterThan(0);
      expect(discovery.every(count => count === 0)).toBeTrue();
      expect(observed).toBeUndefined();
      const sent = ["idle", "reserved", "lost", "no id"].includes(event);
      expect(codex.calls.filter(c => c.method === "turn/start")).toHaveLength(sent ? 1 : 0);
      expect(existsSync(join(state, "launch-delivery-" + id + ".json"))).toBe(sent);
      if (event === "idle" || event === "reserved") expect(result).toMatchObject({ ok: true, acknowledged: [{ number: 1, id }] });
      else expect(result).toMatchObject({ ok: false, uncertain: [{ number: 1 }], unsent: [] });
      expect(result).not.toHaveProperty("retry");
      const delivery = singleDelivery(result);
      if (event === "no id") {
        expect(result).not.toHaveProperty("id");
        expect(delivery).toEqual({ kind: "pending" });
      } else {
        if (delivery.kind !== "attempt") throw Error("expected pinned attempt");
        expect(delivery).toMatchObject({ id, acknowledged: result.ok });
        expect(originalAttempt([{ id: "replacement" }], delivery)).toBeUndefined();
        expect(originalAttempt(pending.value, delivery)).toEqual(pending.value[0]);
      }
      expect((await control.run()).ok).toBeFalse();
      expect(pendingInteractiveLaunches(state)).toEqual(pending);
      expect(codex.calls.filter(c => c.method === "thread/start")).toHaveLength(1);
      expect(codex.calls.filter(c => c.method === "turn/start")).toHaveLength(sent ? 1 : 0);
    }, 20_000);
  }
}

export function numberedBatchCases(prepare: () => ReturnType<typeof continuationFixture>) {
  test("recorded delivery retries only the untouched checkout after losing the second reply", async () => {
    const { codex, current, routing, run } = prepare();
    const order = [2, 1, 3];
    const connect = codex.native.connect;
    codex.native.connect = async path => {
      const number = order[codex.events.connections]!;
      const cwd = routing.targets[number - 1]!.path;
      const thread = { ...codex.thread, id: "thread-" + number, cwd };
      codex.replies.set("thread/start", { thread, cwd });
      codex.replies.set("thread/read", { thread: { ...thread, name: "alpha execute " + number } });
      codex.events.lose = number === 1 ? "turn/start" : "";
      return connect(path);
    };
    const first = await run();
    if (first.ok || !("retry" in first) || !first.retry) throw Error("expected a retry for row 3");
    expect(first).toMatchObject({ acknowledged: [{ number: 2 }], uncertain: [{ number: 1 }], unsent: [3] });
    current.lanes.ready.reverse();
    const last = await first.retry();
    expect(last).toMatchObject({ ok: false, acknowledged: [{ number: 2 }, { number: 3 }],
      uncertain: first.uncertain, unsent: [] });
    expect(last).not.toHaveProperty("retry");
    expect(singleDelivery(last)).toEqual({ kind: "pending" });
    expect((await first.retry()).ok).toBeFalse();
    const opened = codex.calls.filter(c => c.method === "thread/start");
    expect(opened.map(c => c.params.cwd)).toEqual(order.map(n => routing.targets[n - 1]!.path));
    const sent = codex.calls.filter(c => c.method === "turn/start");
    expect(sent.map(c => c.params.threadId)).toEqual(order.map(n => "thread-" + n));
  }, 30_000);
}
