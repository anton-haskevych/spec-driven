import { expect } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { phaseDocPath, specDocPath, validateRecordDoc } from "../plan/kinds";
import { PLAN_INTENTS } from "../plan/plan-intents";
import { RECORD_REF } from "../record/layout";
import { readRecordCopy } from "../record/mirror";
import { listOutbox, outboxDir, queueIntent } from "../record/outbox";
import { gitRecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import { runPairedExport, type PairedExport, type RecordScope } from "../runtime/codex/paired-export";
import { sessionDocPath } from "../sessions/session-doc";
import type { TestRepo } from "./git-repo";
import { SPEC as spec } from "./join-fixtures";
import { pairedFixture } from "./paired-board-remote";

async function setup(repo: TestRepo, runner: Runner) {
  const { caller, common, generation, installations, activity, claudeRoot } = pairedFixture(repo, runner);
  const claude = await caller("claude");
  expect((await claude.release()).ok).toBeTrue();
  const codex = await caller("codex");
  expect((await codex.release()).ok).toBeTrue();
  const { originKey } = claude.base.expected;
  repo.write(".git/spec-board/writer-floor.json", JSON.stringify({ schemaVersion: 1, generation, installations, originKey }));
  const fromClaude: typeof runPairedExport = (await import(join(claudeRoot, "skills/spec/tools/runtime/codex/paired-export.ts"))).runPairedExport;
  const approvals: RecordScope[] = [];
  const approve = async (scope: RecordScope) => {
    if (existsSync(join(common, "spec-board/workspace.lock"))) throw Error("approval requested under the writer lease");
    approvals.push(scope);
    return { ok: true, value: true } as const;
  };
  const run = (actor: typeof claude, op: PairedExport, auth: Parameters<typeof runPairedExport>[2] = approve) =>
    (actor === claude ? fromClaude : runPairedExport)(actor.selection, op, auth, actor.deps);
  const origin = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const tip = () => origin("rev-parse", RECORD_REF);
  const head = repo.git("rev-parse", "HEAD");
  const operation = { action: "unjoin", head, branch: "main", generation, spec, tip: tip() } as const;
  const progress = "docs/specs/" + spec + "/progress.md";
  const phase = "docs/specs/" + spec + "/phases/phase-2.md";
  const read = (path: string) => readFileSync(join(repo.dir, path), "utf8");
  const port = gitRecordPort(gitAt(repo.dir, runner));
  if (!port) throw Error("missing record port");
  return { activity, generation, approvals, approve, run, port, common, claude, codex, origin, tip, operation, read, progress, phase };
}

export async function pairedUnjoin(repo: TestRepo, runner: Runner) {
  const f = await setup(repo, runner);
  const { run, operation, claude, codex, origin, tip, read, progress, phase, port } = f;
  const original = read(phase);
  expect((await run(codex, operation, async scope => {
    if ("files" in scope.preview) scope.preview.remove.length = 0;
    return f.approve(scope);
  })).ok).toBeFalse();
  expect((await run(claude, operation, async scope => {
    repo.write(phase, original + "Local edit.\n");
    return f.approve(scope);
  })).ok).toBeFalse();
  expect(read(phase)).toEndWith("Local edit.\n");
  repo.write(phase, original);
  const exported = await run(claude, { ...operation, action: "export" });
  expect(exported).toMatchObject({ ok: true, attemptedBy: claude.actor, value: { kind: "exported", sha: tip() } });
  expect(f.approvals.at(-1)).toMatchObject({ own: claude.actor.ref, preview: { actor: claude.actor, remove: [] } });
  expect(read(progress)).toContain("On the board");
  expect(read(phase)).toContain("- [ ] Alpha");
  expect(tip()).toBe(operation.tip);
  const moved = await run(codex, operation, async scope => {
    const edit = PLAN_INTENTS.task.plan({ action: "edit", spec, phase: "2", task: "2.1", text: "Current task" });
    const sent = await writeRecord(port, edit, { validate: validateRecordDoc });
    if (sent.kind !== "landed") throw Error(sent.kind);
    return f.approve(scope);
  });
  expect(moved.ok).toBeFalse();
  expect(tip()).not.toBe(operation.tip);
  expect(read(phase)).toContain("- [ ] Alpha");
  const current = { ...operation, tip: tip() };
  f.activity.offline = true;
  expect((await run(codex, current)).ok).toBeFalse();
  f.activity.offline = false;
  expect(tip()).toBe(current.tip);
  expect(read(phase)).toContain("- [ ] Current task");
  expect(read(progress)).toContain("On the board");
  const unjoined = await run(codex, current);
  expect(unjoined).toMatchObject({ ok: true, attemptedBy: codex.actor, value: { kind: "unjoined", sha: tip() } });
  const preview = f.approvals.at(-1)?.preview;
  if (!preview || !("files" in preview)) throw Error("no file preview");
  expect(preview.files).toHaveLength(3);
  expect(preview.remove).toContain(phaseDocPath(spec, "2"));
  expect(read(progress)).not.toContain("On the board");
  expect(read(phase)).toContain("- [ ] Current task");
  expect(origin("ls-tree", RECORD_REF, "--", "specs/" + spec)).toBe("");
  expect(JSON.parse(origin("show", RECORD_REF + ":" + sessionDocPath(codex.actor.ref)))).toMatchObject(codex.actor);
  expect(origin("rev-parse", "main")).toBe(operation.head);
  expect(repo.git("rev-parse", "HEAD")).toBe(operation.head);
}

export async function pairedInterrupted(repo: TestRepo, runner: Runner) {
  const { claude, run, read, progress, phase, tip, port, activity, operation } = await setup(repo, runner);
  const original = read(phase);
  const change = (future: boolean | null) => writeRecord(port, () => ({
    ops: [{ op: "update", path: specDocPath(spec), patch: { future } }],
  }), { validate: validateRecordDoc });
  expect((await change(true)).kind).toBe("landed");
  const extended = tip();
  expect((await run(claude, { ...operation, tip: extended })).ok).toBeFalse();
  expect(read(phase)).toBe(original);
  expect(tip()).toBe(extended);
  expect((await change(null)).kind).toBe("landed");
  const before = tip();
  activity.loseReply = true;
  expect((await run(claude, { ...operation, tip: before })).ok).toBeFalse();
  expect(activity.loseReply).toBeFalse();
  const after = tip();
  expect(after).not.toBe(before);
  expect(read(phase)).toContain("- [ ] Alpha");
  expect(read(progress)).toContain("On the board");
  expect((await run(claude, { ...operation, tip: before })).ok).toBeFalse();
  expect(tip()).toBe(after);
  expect(read(progress)).toContain("On the board");
}

export async function pairedMaintenance(repo: TestRepo, runner: Runner) {
  const { run, approve, common, tip, generation, claude, codex, origin } = await setup(repo, runner);
  const dir = outboxDir(common);
  const entries = () => listOutbox(dir, [claude.actor.ref.source, codex.actor.ref.source]);
  const queue = (args: object) => queueIntent(dir, { command: "field", actor: codex.actor, session: codex.actor.ref.id, args }, new Date());
  const start = tip();
  const sync = { action: "sync", tip: start, generation } as const;
  queue({ spec, key: "ship", value: "hold-for-review", expected: null });
  queue({ spec, key: "owner", value: "Alex", expected: null });
  expect(await run(claude, { ...sync, action: "status" })).toMatchObject({ ok: true, value: { kind: "status", pending: 2 } });
  expect(tip()).toBe(start);
  expect(await run(claude, sync)).toMatchObject({ ok: true, value: { kind: "synced", pending: 0 } });
  expect(entries()).toBeEmpty();
  expect(readRecordCopy(common, new Date())?.tip).toBe(tip());
  expect(JSON.parse(origin("show", RECORD_REF + ":" + specDocPath(spec)))).toMatchObject({ ship: "hold-for-review", owner: "Alex" });
  expect((await run(codex, sync)).ok).toBeFalse();
  const n = queue({ spec, key: "owner", value: "Another", expected: null });
  const stable = tip();
  expect((await run(claude, { ...sync, tip: stable })).ok).toBeFalse();
  expect(entries()[0]?.refused).toContain("changed");
  const drop = { ...sync, action: "drop", n, tip: stable } as const;
  expect((await run(claude, drop)).ok).toBeFalse();
  const path = join(dir, n + ".json");
  const text = readFileSync(path, "utf8");
  expect((await run(codex, drop, async scope => {
    writeFileSync(path, text + "\n");
    return approve(scope);
  })).ok).toBeFalse();
  expect(readFileSync(path, "utf8")).toBe(text + "\n");
  expect(await run(codex, drop)).toMatchObject({ ok: true, value: { kind: "dropped", pending: 0 } });
  expect(entries()).toBeEmpty();
  const unknown = queueIntent(dir, { session: codex.actor.ref.id, actor: codex.actor, command: "future", args: {} }, new Date());
  expect((await run(codex, { ...drop, n: unknown })).ok).toBeFalse();
  expect(entries()).toHaveLength(1);
  expect(tip()).toBe(stable);
}
