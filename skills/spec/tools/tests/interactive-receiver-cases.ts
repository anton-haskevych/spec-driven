import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { pendingInteractiveLaunches } from "../launch/managed-terminal-state";
import { inspectCandidate, type CandidateAssets } from "../runtime/codex/candidate";
import { receiveInteractiveLaunch, reconcileInteractiveReceiver } from "../runtime/codex/interactive-receiver";
import type { ProbeRpc } from "../runtime/codex/probe-rpc";
import { sessionKey } from "../runtime/identity";
import type { ManagedTarget, ManagedTreeDeps } from "../trees/managed-state";
import { continuationFixture } from "./continuation-fixture";
import { explicitDelivery, interactiveDeliveryCases } from "./interactive-delivery-cases";
import { claudeSource, runtimeSession } from "./runtime-claim-factories";
import { terminalProofFixture } from "./terminal-proof-fixture";

type Fixture = () => { project: string; workspace: ManagedTreeDeps; target: ManagedTarget };
const denied = { ok: false, reason: "unexpected transport" } as const;

async function dispatched(prepare: Fixture, lose = "", standalone = false) {
  const { project, workspace, target } = prepare();
  const assets = inspectCandidate(join(import.meta.dir, "../../../.."));
  if (!assets.ok) throw Error(assets.reason);
  const candidate = assets.value;
  const control = continuationFixture({ project, targets: [target], workspace, candidate, source: standalone ? LOCAL_CODEX : claudeSource, host: "codex" });
  return continuationReceiver(project, target, control, candidate, "alpha execute 1", lose, standalone);
}

export async function continuationReceiver(
  project: string, target: ManagedTarget, control: ReturnType<typeof continuationFixture>, candidate: CandidateAssets,
  name: string, lose = "", standalone = false,
) {
  const { codex, deps } = control;
  codex.events.lose = lose;
  const { endpoint } = codex;
  const controller = { workspace: deps.workspace, endpoint, installation: { source: LOCAL_CODEX, candidate } };
  const state = join(project, ".git/spec-board");
  const pending = () => {
    const list = pendingInteractiveLaunches(state);
    if (!list.ok || list.value.length !== 1 || !list.value[0]) throw Error("expected a single protected attempt");
    return list.value[0];
  };
  if (standalone) {
    const { send } = explicitDelivery(project, target, control, candidate);
    const result = await send();
    const original = pending();
    expect(result).toMatchObject({ ok: false, kind: "pending", id: original.id, acknowledged: !lose });
    expect(original.observed).toBeUndefined();
    expect((await send()).ok).toBeFalse();
    expect(pending()).toEqual(original);
    expect(codex.calls.filter(call => call.method === "thread/start")).toEqual([{ method: "thread/start", params: { cwd: target.path } }]);
    const turns = codex.calls.filter(call => call.method === "turn/start");
    expect(turns).toHaveLength(1);
    checkInput(turns[0]?.params, target, candidate);
  } else {
    const result = await control.run();
    if (lose) expect(result).toMatchObject({ ok: false, kind: "outcome-unknown", id: pending().id });
    else expect(result).toMatchObject({ ok: true, acknowledged: [{ kind: "acknowledged", id: pending().id }] });
  }
  const attempt = pending();
  expect(attempt.observed).toBeUndefined();
  const first = codex.calls.find(call => call.method === "turn/start");
  const proof = terminalProofFixture(attempt.target, first?.params ?? {}, endpoint);
  proof.thread.name = name;
  const receiver = observeReceiver(deps.workspace, proof);
  const { native, requests, extra } = receiverTransport(codex, proof, target);
  const ticket = join(state, "launch-delivery-" + attempt.id + ".json");
  const witness = join(state, "launch-witness-" + attempt.id + ".json");
  const receive = () => receiveInteractiveLaunch({ ...native, cwd: target.path });
  const reconcile = () => reconcileInteractiveReceiver(project, attempt.id, { ...controller }, native);
  return { receive, reconcile, pending, witness, ticket, control, native, proof, receiver, requests, attempt, controller, extra };
}

function observeReceiver(workspace: ManagedTreeDeps, proof: ReturnType<typeof terminalProofFixture>) {
  const receiver = runtimeSession(proof.delivery.root.ref, { status: "busy", cwd: proof.thread.cwd, name: proof.thread.name });
  const active = workspace.refreshSessions;
  workspace.refreshSessions = async () => {
    const result = await active();
    if (!result.ok) return result;
    const { snapshot, startDirs } = result.value;
    return { ok: true, value: {
      snapshot: { ...snapshot, sessions: [...snapshot.sessions, receiver] },
      startDirs: new Map(startDirs).set(sessionKey(receiver.ref), receiver.cwd),
    } };
  };
  return receiver;
}

export function receiverTransport(codex: ReturnType<typeof continuationFixture>["codex"],
  proof: ReturnType<typeof terminalProofFixture>, target: ManagedTarget) {
  const { endpoint } = codex;
  const requests: string[] = [];
  const extra: unknown[] = [];
  const rpc: ProbeRpc = {
    close() {},
    async request(method, params) {
      requests.push(method);
      if (method === "thread/read") {
        const turns = params.includeTurns ? [{ ...proof.turn, items: [proof.message.item, ...extra] }] : [];
        return { ok: true, value: { thread: { ...proof.thread, threadSource: null, turns } } };
      }
      if (method === "thread/turns/list") return { ok: true, value: { data: [proof.turn], nextCursor: null } };
      if (method === "thread/items/list") return { ok: true, value: { data: [proof.message], nextCursor: null } };
      if (method === "plugin/installed") return { ok: true, value: {
        marketplaces: [{ name: "fixture", plugins: [proof.plugin] }], marketplaceLoadErrors: [],
      } };
      if (method === "skills/list") return { ok: true, value: { data: [{ cwd: target.path, skills: [proof.canonical], errors: [] }] } };
      return denied;
    },
  };
  const native = { env: { CODEX_THREAD_ID: "fresh" }, runner: codex.native.runner,
    async connect(path: string) { return path === endpoint ? { ok: true, value: rpc } as const : denied; } };
  return { native, requests, extra };
}

function checkInput(params: Record<string, unknown> | undefined, target: ManagedTarget, candidate: CandidateAssets) {
  const input = params?.input;
  if (!Array.isArray(input) || !isRecord(input[0]) || typeof input[0].text !== "string") throw Error("missing execute message");
  const { text } = input[0];
  const skill = join(candidate.root, "skills/spec/SKILL.md");
  expect(params).toEqual({ threadId: "fresh", input: [{ type: "text", text }, { type: "skill", name: "spec", path: skill }] });
  expect(parseJson(text.split("\n")[1] ?? "")).toEqual({ request: "execute alpha 1", cwd: target.path,
    branch: target.branch, group: "A", commit: target.head, skill, version: candidate.version, revision: candidate.revision });
}

export function interactiveReceiverCases(prepare: Fixture) {
  describe("interactive receiver", () => {
    interactiveDeliveryCases(prepare);
    deliveryOutcomes(prepare);
    witnessRefusals(prepare);
  });
}

function deliveryOutcomes(prepare: Fixture) {
  for (const outcome of ["acknowledged", "missing reply", "standalone", "standalone missing reply"]) {
    test(outcome + " records the exact delivered root without another send", async () => {
      const f = await dispatched(prepare, outcome.endsWith("missing reply") ? "turn/start" : "", outcome.startsWith("standalone"));
      const sent = readFileSync(f.ticket, "utf8");
      expect(sent).not.toContain("Fresh interactive");
      expect(JSON.parse(sent).turn).toBe(outcome.endsWith("missing reply") ? null : "first");
      expect((await f.reconcile()).ok).toBeFalse();
      expect(await f.receive()).toEqual({ ok: true, value: true });
      expect(f.pending().observed).toBeUndefined();
      expect(await f.reconcile()).toEqual({ ok: true, value: {
        kind: "observed", root: f.proof.delivery.root, status: "busy", id: f.attempt.id, target: f.attempt.target,
      } });
      expect(f.pending().observed).toEqual(f.proof.delivery.root);
      expect(existsSync(f.ticket)).toBeFalse();
      expect(existsSync(f.witness)).toBeFalse();
      expect((await f.control.run()).ok).toBeFalse();
      expect(f.control.codex.calls.filter(call => call.method.endsWith("/start"))).toHaveLength(2);
      expect(f.requests.some(method => method.endsWith("/start"))).toBeFalse();
    }, 30_000);
  }
}

function witnessRefusals(prepare: Fixture) {
  test("standalone receiver refuses a substituted phase or loaded package without writing a witness", async () => {
    const f = await dispatched(prepare, "", true);
    const content = f.proof.message.item.content;
    if (!Array.isArray(content) || !isRecord(content[0]) || typeof content[0].text !== "string") throw Error("missing execute message");
    const { text } = content[0];
    content[0].text = text.replace("execute alpha 1", "execute alpha 2");
    expect((await f.receive()).ok).toBeFalse();
    content[0].text = text;
    f.proof.plugin.localVersion = "0.0.0";
    expect((await f.receive()).ok).toBeFalse();
    expect(existsSync(f.witness)).toBeFalse();
    expect(f.pending()).toEqual(f.attempt);
  }, 20_000);
  for (const loss of ["thread/start", "thread/name/set"]) {
    test("lost " + loss + " has no delivery proof and cannot be relaunched", async () => {
      const f = await dispatched(prepare, loss);
      expect(existsSync(f.ticket)).toBeFalse();
      expect((await f.receive()).ok).toBeFalse();
      expect((await f.reconcile()).ok).toBeFalse();
      expect((await f.control.run()).ok).toBeFalse();
      expect(f.control.codex.calls.filter(call => call.method.endsWith("/start"))).toHaveLength(1);
      expect(f.pending()).toEqual(f.attempt);
    }, 15_000);
  }
  test("a matching prompt from another root or another turn cannot stand in for the original", async () => {
    const f = await dispatched(prepare);
    f.proof.thread.id = f.native.env.CODEX_THREAD_ID = "unrelated";
    expect((await f.receive()).ok).toBeFalse();
    f.proof.thread.id = f.native.env.CODEX_THREAD_ID = "fresh";
    f.proof.turn.id = "later";
    expect((await f.receive()).ok).toBeFalse();
    f.proof.turn.id = "first";
    expect(existsSync(f.witness)).toBeFalse();
    expect((await f.receive()).ok).toBeTrue();
    const before = readFileSync(f.ticket, "utf8");
    writeFileSync(f.ticket, before.replace("fresh", "other"));
    expect((await f.reconcile()).ok).toBeFalse();
    writeFileSync(f.ticket, before);
    f.controller.endpoint = "/different";
    expect((await f.reconcile()).ok).toBeFalse();
    expect(f.pending()).toEqual(f.attempt);
    expect(existsSync(f.witness)).toBeTrue();
  }, 20_000);
  test("a lost reply still requires live installation and checkout coverage through the final refresh", async () => {
    const f = await dispatched(prepare, "turn/start");
    expect((await f.receive()).ok).toBeTrue();
    f.proof.canonical.enabled = false;
    expect((await f.reconcile()).ok).toBeFalse();
    f.proof.canonical.enabled = true;
    f.extra.push({ type: "userMessage", id: "steering", content: [{ type: "text", text: "do something else" }] });
    expect((await f.reconcile()).ok).toBeFalse();
    f.extra.pop();
    const refresh = f.controller.workspace.refreshSessions;
    f.controller.workspace.refreshSessions = async () => {
      const observed = await refresh();
      writeFileSync(f.witness, "replacement");
      return observed;
    };
    expect((await f.reconcile()).ok).toBeFalse();
    expect(readFileSync(f.witness, "utf8")).toBe("replacement");
    expect(f.pending()).toEqual(f.attempt);
    expect(existsSync(f.ticket)).toBeTrue();
  }, 20_000);
}
