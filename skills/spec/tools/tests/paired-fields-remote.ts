import { expect } from "bun:test";
import { join } from "node:path";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { specDocPath, validateRecordDoc } from "../plan/kinds";
import { RECORD_LAYOUT, RECORD_REF } from "../record/layout";
import { listOutbox, outboxDir } from "../record/outbox";
import { gitRecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import { runPairedField, type FieldScope, type PairedField } from "../runtime/codex/paired-fields";
import { sessionDocPath } from "../sessions/session-doc";
import type { TestRepo } from "./git-repo";
import { pairedFixture } from "./paired-board-remote";

export async function pairedFields(repo: TestRepo, runner: Runner) {
  const { cwd, common, caller, claudeRoot, codexRoot, revision, generation, installations, activity, handoff, update } = pairedFixture(repo, runner);
  const port = gitRecordPort(gitAt(cwd, runner));
  if (!port) throw Error("missing record port");
  const spec = "alpha";
  const path = specDocPath(spec);
  const origin = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const tip = () => origin("rev-parse", RECORD_REF);
  const doc = (file = path): unknown => JSON.parse(origin("show", RECORD_REF + ":" + file));
  const main = origin("rev-parse", "main");
  const queue = () => listOutbox(outboxDir(common), installations.map(i => i.source));
  const claude = await caller("claude");
  const { originKey } = claude.base.expected;
  repo.write(".git/spec-board/writer-floor.json", JSON.stringify({ schemaVersion: 1, generation, installations, originKey }));
  expect((await claude.release()).ok).toBeTrue();
  const fromClaude: typeof runPairedField = (await import(join(claudeRoot, "skills/spec/tools/runtime/codex/paired-fields.ts"))).runPairedField;
  const approved: FieldScope[] = [];
  const authorize = async (scope: FieldScope) => {
    approved.push(scope);
    return { ok: true, value: true } as const;
  };
  const owner = { action: "field", generation, prior: null, intent: { spec, key: "owner", value: "Taras" } } as const;
  const initial = tip();
  const changeOwner = () => fromClaude(claude.selection, owner, authorize, claude.deps);
  expect((await changeOwner()).ok).toBeFalse();
  expect(tip()).toBe(initial);
  const upgrade = await writeRecord(port, () => ({ ops: [{ op: "update", path, patch: {
    layout: RECORD_LAYOUT, status: "active", future: { preserve: true },
  } }] }), { validate: validateRecordDoc });
  if (upgrade.kind !== "landed") throw Error(upgrade.kind);
  expect(await changeOwner()).toMatchObject({ ok: true, attemptedBy: claude.actor, value: { kind: "landed" } });
  expect(approved.at(-1)).toEqual({ cwd, common, runtime: "claude", own: claude.actor.ref,
    holder: { host: claude.actor.host, user: "spec-tests" }, executionPath: claudeRoot,
    claudeRoot, codexRoot, revision, selectionId: activity.claude, operation: owner });
  expect(doc()).toMatchObject({ owner: "Taras" });

  const codex = await caller("codex");
  expect((await codex.release()).ok).toBeTrue();
  const before = tip();
  const field = (op: PairedField, authorizeChange: Parameters<typeof runPairedField>[2] = authorize) =>
    runPairedField(codex.selection, op, authorizeChange, codex.deps);
  const ship = { action: "field", generation, prior: null, intent: { spec, key: "ship", value: "auto" } } as const;
  const focus = { action: "field", generation, prior: null, intent: { spec, key: "focus", focus: "add", value: "must" } } as const;
  const status = { action: "field", generation, prior: "active", intent: { spec, key: "status", value: "paused" } } as const;
  activity.selected = handoff;
  expect((await field(ship)).ok).toBeFalse();
  activity.selected = update;
  expect((await field(ship, async () => ({ ok: false, reason: "declined" }))).ok).toBeFalse();
  expect((await field(ship, async scope => {
    scope.operation.intent.value = "hold-for-review";
    return { ok: true, value: true };
  })).ok).toBeFalse();
  expect((await field(ship, async scope => {
    activity.codex = "resumed";
    return authorize(scope);
  })).ok).toBeFalse();
  expect((await field({ ...ship, generation: crypto.randomUUID() })).ok).toBeFalse();
  expect(await field(owner)).toMatchObject({ ok: false, attemptedBy: codex.actor, reason: expect.stringContaining("changed since") });
  expect(tip()).toBe(before);
  expect(queue()).toBeEmpty();
  for (const change of [ship, focus, status]) {
    expect(await field(change)).toMatchObject({ ok: true, attemptedBy: codex.actor, value: { kind: "landed" } });
    expect(approved.at(-1)).toMatchObject({ operation: change, executionPath: update.path, selectionId: "resumed" });
  }
  expect(doc()).toMatchObject({ owner: "Taras", ship: "auto", focus: "must", status: "paused", future: { preserve: true } });
  for (const { actor } of [claude, codex]) expect(doc(sessionDocPath(actor.ref))).toMatchObject(actor);

  const clear = { ...owner, prior: "Taras", intent: { ...owner.intent, value: null } };
  const race = await field(clear, async scope => {
    const concurrent = await writeRecord(port, () => ({ ops: [{ op: "update", path, patch: { owner: "Anton" } }] }),
      { validate: validateRecordDoc });
    expect(concurrent.kind).toBe("landed");
    return authorize(scope);
  });
  expect(race).toMatchObject({ ok: false, attemptedBy: codex.actor, reason: expect.stringContaining("changed since") });
  expect(doc()).toMatchObject({ owner: "Anton" });
  const stable = tip();
  activity.offline = true;
  expect(await field({ ...clear, prior: "Anton" })).toMatchObject({
    ok: true, attemptedBy: codex.actor, value: { kind: "queued", pending: 1 },
  });
  const pending = queue();
  expect(pending).toMatchObject([{ command: "field", actor: codex.actor, session: codex.actor.ref.id,
    args: { ...clear.intent, expected: "Anton" }, attempt: { commit: expect.any(String) } }]);
  activity.offline = false;
  expect((await changeOwner()).ok).toBeFalse();
  expect(queue()).toEqual(pending);
  expect(tip()).toBe(stable);
  expect(origin("rev-parse", "main")).toBe(main);
  expect(repo.git("status", "--porcelain")).toBe("");
}
