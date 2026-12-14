import { expect } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { specDocPath, validateRecordDoc } from "../plan/kinds";
import { fieldPlan, type FieldIntent } from "../plan/ops/field";
import { readPlans } from "../plan/read-plans";
import { RECORD_LAYOUT, RECORD_REF } from "../record/layout";
import { listOutbox, outboxDir } from "../record/outbox";
import { gitRecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import { runPairedExport, type PairedExport } from "../runtime/codex/paired-export";
import { runPairedField, type PairedField } from "../runtime/codex/paired-fields";
import { runPairedSession, type SessionOperation } from "../runtime/codex/paired-session";
import type { RuntimeId } from "../runtime/sessions";
import { sessionDocPath } from "../sessions/session-doc";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { pairedFixture } from "./paired-board-remote";

const spec = "alpha";
const path = specDocPath(spec);
const granted = { ok: true, value: true } as const;
const denied = { ok: false, reason: "scope differs" } as const;

export async function offlineFixture(repo: TestRepo, peer: WorkingCopy, runner: Runner) {
  const pair = pairedFixture(repo, runner);
  const { activity, common, cwd, generation, installations, claudeRoot } = pair;
  const sources = installations.map(row => row.source);
  const directory = outboxDir(common);
  const queue = () => listOutbox(directory, sources);
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const tip = () => remote("rev-parse", RECORD_REF);
  const localPort = gitRecordPort(gitAt(repo.dir, runner));
  if (!localPort) throw Error("missing local origin");
  const peerPort = gitRecordPort(gitAt(peer.dir, runner));
  if (!peerPort) throw Error("missing peer origin");
  const activated = await writeRecord(peerPort, () => ({ ops: [{ op: "update", path, patch: {
    layout: RECORD_LAYOUT, status: "active", future: { preserve: true },
  } }] }), { validate: validateRecordDoc });
  if (activated.kind !== "landed") throw Error(activated.kind);
  const advance = async (intent: FieldIntent) => {
    const result = await writeRecord(peerPort, fieldPlan(intent), { validate: validateRecordDoc });
    if (result.kind !== "landed") throw Error(result.kind);
    expect(result.tip).toBe(tip());
    return result.tip;
  };
  const fresh = (copy: WorkingCopy = peer) => {
    const plans = readPlans(gitAt(copy.dir, runner), { sources, fetch: true, now: new Date() });
    if (plans.record.kind !== "read" || !plans.record.live) throw Error("missing live read");
    const { view } = plans.record;
    expect(view.tip).toEqual({ kind: "at", sha: tip() });
    expect(view.version(path)).toBe(remote("rev-parse", RECORD_REF + ":" + path));
    return { view, fields: plans.fields(spec), pending: plans.pending };
  };
  const floor = ".git/spec-board/writer-floor.json";
  const tools = join(claudeRoot, "skills/spec/tools/runtime/codex");
  async function participant(runtime: RuntimeId) {
    const { selection, deps, actor, release, base } = await pair.caller(runtime);
    expect((await release()).ok).toBeTrue();
    const text = JSON.stringify({ schemaVersion: 1, generation, installations, originKey: base.expected.originKey });
    if (runtime === "claude") repo.write(floor, text);
    else expect(readFileSync(join(cwd, floor), "utf8")).toBe(text);
    const session: typeof runPairedSession = runtime === "claude"
      ? (await import(join(tools, "paired-session.ts"))).runPairedSession : runPairedSession;
    const field: typeof runPairedField = runtime === "claude"
      ? (await import(join(tools, "paired-fields.ts"))).runPairedField : runPairedField;
    const record: typeof runPairedExport = runtime === "claude"
      ? (await import(join(tools, "paired-export.ts"))).runPairedExport : runPairedExport;
    const exact = (operation: SessionOperation | PairedField | PairedExport) => ({
      runtime, cwd, common, own: actor.ref, selectionId: activity[runtime], operation,
      holder: { host: actor.host, user: "spec-tests" }, executionPath: selection.executionPath,
      claudeRoot, codexRoot: pair.codexRoot, revision: pair.revision,
    });
    const sessionStep = (operation: SessionOperation) => session(selection, operation, async scope =>
      isDeepStrictEqual(scope, exact(operation)) ? granted : denied, { ...deps, memoryDir: repo.root });
    const notice = async () => {
      const current = await sessionStep({ spec, generation, action: "notice" });
      if (!current.ok || current.value.kind !== "notice") throw Error(current.ok ? "missing registration preview" : current.reason);
      expect(current.value.actor).toEqual(actor);
      expect(current.value.sha).toBe(tip());
      return current.value.receipt;
    };
    const result = await sessionStep({ spec, generation, action: "register", mode: "execute", receipt: await notice() });
    if (!result.ok) throw Error(result.reason);
    expect(result.value).toEqual({ actor, kind: "registered", sha: tip() });
    const enqueue = async (request: Omit<PairedField, "action" | "generation">) => {
      const op = { ...request, action: "field", generation } as const;
      const expected = exact(op);
      const before = tip();
      try {
        activity.offline = true;
        const result = await field(selection, op, async scope => isDeepStrictEqual(scope, expected) ? granted : denied, deps);
        if (!result.ok) throw Error(result.reason);
        expect(result).toMatchObject({ attemptedBy: actor, value: { kind: "queued", pending: 1 } });
      } finally { activity.offline = false; }
      const [pending] = queue();
      if (!pending?.attempt) throw Error("missing offline evidence");
      expect(pending).toMatchObject({ actor, session: actor.ref.id, command: "field", args: { ...op.intent, expected: op.prior } });
      expect(repo.git("rev-parse", pending.attempt.commit + "^")).toBe(before);
      expect(tip()).toBe(before);
      return { pending, attempt: pending.attempt, file: join(directory, pending.n + ".json") };
    };
    const maintain = (operation: PairedExport, during?: () => Promise<void>) => {
      const expected = { ...exact(operation), preview: { entries: queue() } };
      return record(selection, operation, async scope => {
        if (!isDeepStrictEqual(scope, expected)) return denied;
        await during?.();
        return granted;
      }, deps);
    };
    const sync = (sha: string, during?: () => Promise<void>) => maintain({ action: "sync", generation, tip: sha }, during);
    return { actor, notice, enqueue, sync, maintain, stamp: sessionDocPath(actor.ref) };
  }
  const claude = await participant("claude");
  const codex = await participant("codex");
  return { claude, codex, localPort, peerPort, activity, common, generation, advance, fresh, remote, tip, queue, spec, path };
}
