import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { interactiveFile, pendingInteractiveLaunches } from "../launch/managed-terminal-state";
import { inspectCandidate } from "../runtime/codex/candidate";
import { deliverCodexTerminal } from "../runtime/codex/terminal-proof";
import { checkLaunchWitness } from "./launch-witness-fixture";
import { sessionKey } from "../runtime/identity";
import type { ManagedTarget, ManagedTreeDeps } from "../trees/managed-state";
import type { WorkingCopy } from "./git-repo";
import { interactivePortFixture } from "./interactive-port-fixture";
import { runtimeSession } from "./runtime-claim-factories";
import { terminalProofFixture } from "./terminal-proof-fixture";

type Fixture = () => { project: string; workspace: ManagedTreeDeps; target: ManagedTarget; linked: WorkingCopy; alias: string };

function setup(fixture: Fixture, socket?: string) {
  const { project, workspace, target, linked, alias } = fixture();
  const candidate = inspectCandidate(join(import.meta.dir, "../../../.."));
  if (!candidate.ok) throw Error(candidate.reason);
  const { root, revision } = candidate.value;
  const mock = interactivePortFixture(target.path);
  const { events, calls } = mock;
  const endpoint = socket ?? mock.endpoint;
  const native = socket ? {
    env: mock.native.env,
    runner: { async run() { return { code: 0, stderr: "", stdout: JSON.stringify({
      status: "running", socketPath: socket, cliVersion: "0.177.1", appServerVersion: "0.177.1",
    }) }; } },
    connect: () => mock.native.connect(mock.endpoint),
  } : mock.native;
  const installation = { source: { ...LOCAL_CODEX }, candidate: candidate.value };
  const deps = { endpoint, workspace, installation };
  const request = { source: LOCAL_CODEX, args: ["resume", "alpha", "phase-1"], cwd: alias, root, revision, commit: target.head };
  const successor = runtimeSession({ source: LOCAL_CODEX, id: "fresh" }, { cwd: target.path, status: "busy" });
  const { read, refreshSessions } = workspace;
  workspace.sources = [workspace.own.source, LOCAL_CODEX];
  const coverage = workspace.sources.map(source => ({ source, state: "complete" as const }));
  workspace.read = async () => {
    const result = await read();
    if (result.ok) result.value.snapshot = { ...result.value.snapshot, coverage };
    return result;
  };
  workspace.refreshSessions = async () => {
    const result = await refreshSessions();
    if (!result.ok) return result;
    const { snapshot, startDirs } = result.value;
    const sessions = calls.some(call => call.method === "turn/start") ? [...snapshot.sessions, successor] : snapshot.sessions;
    return { ok: true, value: { snapshot: { sessions, coverage },
      startDirs: new Map(startDirs).set(sessionKey(successor.ref), successor.cwd) } };
  };
  const state = join(project, ".git/spec-board");
  const file = interactiveFile(state, target.branch);
  const deliver = () => deliverCodexTerminal(project, request, target, deps, native);
  async function acknowledged() {
    const result = await deliver();
    if (!result.ok) throw Error(result.reason);
    const turn = calls.find(call => call.method === "turn/start");
    if (!turn) throw Error("missing turn");
    const proof = terminalProofFixture(result.value.target, turn.params, endpoint);
    return { ...proof, ack: result.value, confirm: () => result.value.confirm(proof.reads) };
  }
  return { deliver, acknowledged, events, calls, deps, linked, file, state, successor };
}

export function terminalProofCases(fixture: Fixture) {
  describe("Codex terminal proof", () => {
    test("a separate receiver must witness the live launch before reconciliation", () =>
      checkLaunchWitness(socket => setup(fixture, socket)), 30_000);

    test("only a verified native selection records the fresh root, without another launch", async () => {
      const f = setup(fixture);
      const { ack, session, receipt, confirm, delivery } = await f.acknowledged();
      const pending = { schemaVersion: 1 as const, id: ack.id, target: ack.target };
      expect(ack.kind).toBe("acknowledged");
      expect(ack.target.cwd).toBe(f.successor.cwd);
      expect(pendingInteractiveLaunches(f.state)).toEqual({ ok: true, value: [pending] });
      session.receipts = [];
      expect((await confirm()).ok).toBeFalse();
      expect(pendingInteractiveLaunches(f.state)).toEqual({ ok: true, value: [pending] });
      session.receipts = [receipt];
      const root = delivery.root;
      expect(await confirm()).toEqual({ ok: true, value: { kind: "observed", root, status: "busy" } });
      expect(pendingInteractiveLaunches(f.state)).toEqual({ ok: true, value: [{ ...pending, observed: root }] });
      expect((await f.deliver()).ok).toBeFalse();
      expect(f.calls.map(call => call.method)).toEqual([
        "thread/loaded/list", "thread/start", "thread/name/set", "thread/read", "turn/start",
      ]);
      expect(existsSync(join(f.state, "workspace.lock"))).toBeFalse();
    });

    test("two matching reads of a substituted request or turn cannot replace the original delivery", async () => {
      const f = setup(fixture);
      const { confirm, message, receipt, turn, session } = await f.acknowledged();
      const before = readFileSync(f.file, "utf8");
      const original = receipt.params.input;
      const replacement = [{ type: "text", text: "execute alpha 1" },
        { type: "skill", name: "spec", path: join(receipt.assetsAtLoad.root, "skills/spec/SKILL.md") }];
      receipt.params.input = message.item.content = replacement;
      expect((await confirm()).ok).toBeFalse();
      receipt.params.input = message.item.content = original;
      turn.id = message.turnId = receipt.result.turn.id = "replacement";
      session.active = { kind: "codex-skill", turn };
      expect((await confirm()).ok).toBeFalse();
      expect(readFileSync(f.file, "utf8")).toBe(before);
      expect(f.calls.filter(c => c.method === "turn/start")).toHaveLength(1);
    });

    for (const lose of ["thread/start", "thread/name/set", "turn/start"]) {
      test("a lost " + lose + " reply leaves the attempt pending and blocks replay", async () => {
        const f = setup(fixture);
        f.events.lose = lose;
        const partial = await f.deliver();
        expect(partial).toMatchObject({ ok: false, kind: "outcome-unknown" });
        expect(partial).not.toHaveProperty("confirm");
        const before = readFileSync(f.file, "utf8");
        expect(before).not.toContain('"observed"');
        expect((await f.deliver()).ok).toBeFalse();
        expect(readFileSync(f.file, "utf8")).toBe(before);
        expect(f.calls.filter(c => c.method === "thread/start")).toHaveLength(1);
        expect(f.calls.filter(c => c.method === "turn/start")).toHaveLength(lose === "turn/start" ? 1 : 0);
      });
    }

    for (const event of ["commit", "dirty", "writer", "counterpart", "selection", "reservation"]) {
      test("confirmation preserves the pending launch on drift (" + event + ")", async () => {
        const f = setup(fixture);
        const { confirm, receipt } = await f.acknowledged();
        const before = readFileSync(f.file, "utf8");
        const { workspace } = f.deps;
        const refresh = workspace.refreshSessions;
        workspace.refreshSessions = async () => {
          if (event === "commit" || event === "dirty") f.linked.write("tracked", "changed");
          if (event === "commit") f.linked.commitAll("new head on same branch");
          if (event === "writer") writeFileSync(join(f.state, "writer-floor.json"), "changed");
          if (event === "counterpart") f.successor.ref = { source: LOCAL_CODEX, id: "different" };
          if (event === "selection") receipt.assetsAtLoad.revision = "sha256:" + "0".repeat(64);
          if (event === "reservation") writeFileSync(f.file, "replacement");
          return refresh();
        };
        expect((await confirm()).ok).toBeFalse();
        expect(readFileSync(f.file, "utf8")).toBe(event === "reservation" ? "replacement" : before);
        expect(f.calls.filter(c => c.method === "turn/start")).toHaveLength(1);
        expect(existsSync(join(f.state, "workspace.lock"))).toBeFalse();
      });
    }
  });
}
