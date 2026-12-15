import type { Result } from "../core/result";
import { reserveWorker } from "../crew/reservations";
import type { LaunchEvidence } from "../launch/interactive";
import { startCodexWorker, type WorkerStartPorts } from "./support/runtime/codex/worker-start";
import { fixture, offer, unwrap, world } from "./crew-tick-fixture";
import type { Tree } from "./tree";

type Request = Parameters<WorkerStartPorts["request"]>[0];
type Turn = Extract<Request, { method: "turn/start" }>;
const source = { runtime: "codex", key: "home" } as const;

function native(cwd: string) {
  const calls: Request[] = [];
  let turn: Turn | undefined;
  let name: string | null = null;
  const root = { id: "fresh", cwd, parentThreadId: null, forkedFromId: null, threadSource: "user", source: "vscode", updatedAt: 45 };
  const ack = { id: "first", status: "inProgress" };
  const reply = (r: Request) => {
    const status = turn ? { type: "active", activeFlags: [] } : { type: "idle" };
    const thread = { ...root, name, status, turns: turn ? [ack] : [] };
    switch (r.method) {
      case "thread/start": return { cwd, thread, model: "fixture-model", reasoningEffort: "high",
        approvalPolicy: "on-request", sandbox: { type: "readOnly" } };
      case "thread/name/set": name = r.name; return {};
      case "thread/read": return { thread };
      case "turn/start": turn = r; return { turn: ack };
      case "thread/turns/list": return { data: thread.turns, nextCursor: null };
      case "thread/items/list": return {
        data: [{ turnId: r.turnId, item: { id: "msg", type: "userMessage", content: turn?.input } }], nextCursor: null,
      };
    }
  };
  return { calls, root, ack, reply };
}

export function scheduleFixture(tree: Tree, sitter = false, common = tree.root, path?: string) {
  const job = sitter ? offer("alpha", "default", "babysit") : offer("alpha");
  if (path) job.request.cwd = path;
  const sample = world(job);
  const { input, ctx, ports: tick, capacity, launched } = fixture(tree, sample, common);
  const { cwd, revision } = job.request;
  const { root, ack, calls, reply } = native(cwd);
  const session = { id: root.id, source };
  const layout = sample.layouts.get("alpha")!;
  const commit = "a".repeat(40);
  const branch = "feat/alpha";
  const evidence: LaunchEvidence = {
    published: layout, checkout: layout, clean: true, placement: { kind: "found", path: cwd, branch },
    installation: { source, root: "/plugin", skill: "/plugin/skills/spec/SKILL.md", version: "2.0.0", revision },
    snapshot: { coverage: [{ state: "complete", source }], sessions: [] },
    worktrees: [{ path: cwd, branch, head: commit, isMain: false, locked: false, detached: false, prunable: false }],
  };
  const launch = { evidence, commit, notes: ["Follow the project gates."] };
  const ports: WorkerStartPorts = {
    source: { ...source },
    read: async (nonce, verify, request) => {
      const value = unwrap(await tick.read(nonce, verify, request));
      return { ok: true, value: { ...value, launch } };
    },
    request: async (r, _signal, accepted): Promise<Result<unknown>> => {
      calls.push(r);
      const value = reply(r);
      const { method, ...params } = r;
      accepted?.(JSON.stringify({ id: calls.length, method, params }));
      return { ok: true, value };
    },
  };
  return { input, ctx, ports, sample, capacity, session, root, ack, calls, evidence, launch, job, tick, launched };
}

export async function startFixture(tree: Tree, sitter = false) {
  const f = scheduleFixture(tree, sitter);
  const { reservation } = unwrap(await reserveWorker(f.ctx, f.job.request));
  const start = () => startCodexWorker(f.input, reservation, f.job.hold, f.ports);
  return { ...f, reservation, start };
}
