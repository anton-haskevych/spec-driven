import { expect, test } from "bun:test";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { runContinuationEntry, type ContinuationPort } from "../launch/continuation-entry";
import type { InteractiveRequest, InteractiveTarget } from "../launch/interactive";
import { nextSessions, singleDelivery, type ContinuationResult } from "../launch/routing";
import type { SourceRef } from "../runtime/sessions";
import { isolatedContinuation } from "./continuation-fixture";
import { claudeSource, runtimeSession } from "./runtime-claim-factories";

function retryable(result: ContinuationResult) {
  if (!("unsent" in result) || result.ok || !result.retry) throw Error("missing retry");
  return { ...result, retry: result.retry };
}

function recording(reply = "2 1 3", host?: string, source?: SourceRef) {
  const f = isolatedContinuation(reply, host, ["a", "b", "c"], source);
  const calls: InteractiveRequest[] = [];
  const checks: number[][] = [];
  const { workspace, readApprovedChoice } = f.deps;
  const port: ContinuationPort = {
    async preflight(routes) {
      checks.push(routes.map(r => r.number));
      return { ok: true, value: true };
    },
    async deliver({ number, request, assignment }) {
      calls.push(structuredClone(request));
      const target: InteractiveTarget = {
        mode: "execute", spec: "alpha", phase: request.args[2]!, group: f.choice.latest.rows[number - 1]!.prGroup!,
        cwd: request.cwd, commit: request.commit, branch: assignment.branch,
        installation: f.routing.installations.find(i => i.source.runtime === request.source.runtime)!,
      };
      return { ok: true, value: { kind: "acknowledged", id: "receipt-" + number, target } };
    },
  };
  const run = () => runContinuationEntry("/repo", f.choice, { workspace, readApprovedChoice, portFor: () => port });
  return { ...f, calls, checks, port, run };
}

test("a lost second reply leaves only the third row eligible for one retry after reranking", async () => {
  const f = recording();
  const record = f.port.deliver;
  f.port.deliver = async (route, workspace) => {
    const result = await record(route, workspace);
    if (route.number === 2) f.current.lanes.ready.splice(1, 1);
    if (route.number === 1) throw Error("lost reply");
    return result;
  };
  const first = retryable(await f.run());
  expect(f.calls.map(r => r.args[2])).toEqual(["2", "1"]);
  expect(first).toMatchObject({ ok: false, acknowledged: [{ number: 2, id: "receipt-2" }],
    uncertain: [{ number: 1, request: f.calls[1] }], unsent: [3] });
  first.acknowledged.length = 0;
  first.unsent.push(1);
  f.current.lanes.ready.reverse();
  const [next, refused] = await Promise.all([first.retry(), first.retry()]);
  expect(refused).toMatchObject({ ok: false, reason: "retry already used", acknowledged: [{ number: 2 }], unsent: [3] });
  expect(next).toMatchObject({ ok: false, acknowledged: [{ number: 2 }, { number: 3 }],
    uncertain: [{ number: 1, request: f.calls[1] }], unsent: [] });
  expect(singleDelivery(next)).toEqual({ kind: "pending" });
  expect(f.checks).toEqual([[2, 1, 3], [3]]);
  expect(f.calls).toEqual(["2", "1", "3"].map(phase => ({
    args: ["execute", "alpha", phase], source: LOCAL_CODEX, cwd: f.routing.targets[Number(phase) - 1]!.path,
    commit: "b".repeat(40), root: "/plugin", revision: "sha256:" + "f".repeat(64),
  })));
  expect(f.git.calls).toBeEmpty();
  expect(f.codex.calls).toBeEmpty();
  expect(f.terminal.calls).toBeEmpty();
});

test("explicit unsent retries inherit the selected source and never promote a deferred checkout", async () => {
  for (const source of [LOCAL_CODEX, claudeSource]) for (const host of [undefined, "claude", "codex"]) {
    const f = recording("2 1 3", host, source);
    const rows = f.current.lanes.ready;
    rows[2] = { ...rows[1]!, phase: "3" };
    f.approval.latest = f.choice.latest = nextSessions(f.routing.session, f.current, rows);
    const record = f.port.deliver;
    f.port.deliver = async (route, workspace) => {
      const result = await record(route, workspace);
      return f.calls.length === 2 ? { ok: false, kind: "unsent", reason: "refused before opening" } : result;
    };
    const first = retryable(await f.run());
    expect(first).toMatchObject({ ok: false, deferred: [3], unsent: [1], uncertain: [] });
    expect(await first.retry()).toMatchObject({ ok: true, acknowledged: [{ number: 2 }, { number: 1 }], deferred: [3] });
    expect(f.calls.map(r => r.args[2])).toEqual(["2", "1", "1"]);
    const selected = (host ?? source.runtime) === "codex" ? LOCAL_CODEX : claudeSource;
    expect(f.calls.map(r => r.source)).toEqual([selected, selected, selected]);
  }
});

test("a retry checks original authority and outstanding work before sending even with a passive recorder", async () => {
  for (const change of ["approval", "caller", "head", "version", "skill", "coverage", "busy", "occupant", "preflight"]) {
    const f = recording();
    const record = f.port.deliver;
    f.port.deliver = async (route, workspace) => {
      const result = await record(route, workspace);
      return route.number === 1 ? { ok: false, kind: "outcome-unknown", id: "pending", reason: "lost" } : result;
    };
    const first = retryable(await f.run());
    expect(first).toMatchObject({ id: "pending", number: 1, skipped: [3] });
    if (change === "approval") f.approval.host = "claude";
    if (change === "caller") f.deps.workspace.own = { ...f.routing.session, id: "other" };
    if (change === "head") f.routing.targets[2]!.head = "c".repeat(40);
    if (change === "version") f.routing.installations[0]!.version = "2";
    if (change === "skill") f.routing.installations[0]!.skill += ".old";
    if (change === "coverage") f.snapshot.coverage = [{ source: LOCAL_CODEX, state: "complete" }];
    if (change === "occupant") f.snapshot.sessions = [f.caller, runtimeSession({ source: LOCAL_CODEX, id: "other" },
      { cwd: "/trees/c/src", status: "busy" })];
    if (change === "busy") f.current.lanes.ready[2]!.treeBusy = "claimed";
    if (change === "preflight") f.port.preflight = async () => {
      f.current.lanes.ready[2]!.safe = false;
      return { ok: true, value: true };
    };
    expect(await first.retry(), change).toMatchObject({ ok: false, unsent: [3],
      acknowledged: [{ number: 2 }], uncertain: [{ number: 1, id: "pending" }] });
    expect(f.calls).toHaveLength(2);
  }
});

test("a bare refusal or mismatched acknowledgement after entry is never proof of non-delivery", async () => {
  for (const bare of [true, false]) {
    const f = recording("1");
    const record = f.port.deliver;
    f.port.deliver = async (route, workspace) => {
      const result = await record(route, workspace);
      if (bare || !result.ok) return { ok: false, reason: "no reply" };
      result.value.target.phase = "2";
      return result;
    };
    const result = await f.run();
    expect(result).toMatchObject({ ok: false, uncertain: [{ number: 1 }], unsent: [] });
    expect(result).not.toHaveProperty("retry");
    expect(result).not.toHaveProperty("id");
    expect(singleDelivery(result)).toEqual({ kind: "pending" });
  }
});

test("changed readiness between launches preserves the acknowledgement and retries the untouched suffix", async () => {
  const f = recording();
  const record = f.port.deliver;
  f.port.deliver = async (route, workspace) => {
    const result = await record(route, workspace);
    if (route.number === 2) f.current.lanes.ready[0]!.treeBusy = "held";
    return result;
  };
  const first = retryable(await f.run());
  expect(first).toMatchObject({ acknowledged: [{ number: 2 }], uncertain: [], unsent: [1, 3], skipped: [3] });
  expect(f.calls).toHaveLength(1);
  delete f.current.lanes.ready[0]!.treeBusy;
  f.port.preflight = async () => ({ ok: false, reason: "reservation pending" });
  const blocked = retryable(await first.retry());
  expect(blocked).toMatchObject({ reason: "reservation pending", unsent: [1, 3] });
  expect(f.calls).toHaveLength(1);
  f.port.preflight = async () => ({ ok: true, value: true });
  expect(await blocked.retry()).toMatchObject({ ok: true, acknowledged: [{ number: 2 }, { number: 1 }, { number: 3 }] });
  expect(f.calls.map(r => r.args[2])).toEqual(["2", "1", "3"]);
});

test("a denial before delivery remains blocked without starting a receiver", async () => {
  const f = recording("1");
  f.port.preflight = async () => ({ ok: false, reason: "stale" });
  expect(singleDelivery(await f.run())).toEqual({ kind: "blocked", reason: "stale" });
  expect(f.calls).toBeEmpty();
});
