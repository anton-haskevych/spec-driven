import { expect } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { phaseDocPath, specDocPath, validateRecordDoc } from "../plan/kinds";
import { RECORD_LAYOUT, RECORD_REF } from "../record/layout";
import { flushOutbox, listOutbox, outboxDir, queueIntent } from "../record/outbox";
import { gitRecordPort } from "../record/ref";
import { openRecordView } from "../record/view";
import { writeRecord } from "../record/write";
import { target } from "./claims-managed-fixture";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { pairedFixture } from "./paired-board-remote";

export async function pairedRecoveryChecks(repo: TestRepo, peer: WorkingCopy, runner: Runner) {
  const { cwd, common, installations, generation, caller, activity } = pairedFixture(repo, runner);
  const port = gitRecordPort(gitAt(cwd, runner));
  const reader = gitRecordPort(gitAt(peer.dir, runner));
  if (!port || !reader) throw Error("missing origin");
  const upgraded = await writeRecord(port, () => ({
    ops: [{ op: "update", path: specDocPath(target.spec), patch: { layout: RECORD_LAYOUT } }],
  }), { validate: validateRecordDoc });
  if (upgraded.kind !== "landed") throw Error(upgraded.kind);
  const claude = await caller("claude");
  const floor = join(common, "spec-board/writer-floor.json");
  const install = (generation: string) => writeFileSync(floor, JSON.stringify({
    schemaVersion: 1, generation, installations, originKey: claude.base.expected.originKey,
  }));
  install(generation);
  const path = phaseDocPath(target.spec, target.phase);
  const phaseVersion = repo.git("rev-parse", upgraded.tip + ":" + path);
  const note = { ...claude.base, action: "note", note: "Recover here", phaseVersion } as const;
  activity.offline = true;
  expect(await claude.send(note)).toMatchObject({ ok: false, attemptedBy: claude.actor, reason: expect.stringContaining("unconfirmed") });
  activity.offline = false;
  const dir = outboxDir(common);
  const [pending] = listOutbox(dir);
  if (!pending?.attempt) throw Error("missing pending proof");
  const file = join(dir, pending.n + ".json");
  const original = readFileSync(file, "utf8");
  expect(pending).toMatchObject({ command: "paired-progress", actor: claude.actor, args: { operation: note } });
  queueIntent(dir, { command: "other", args: {}, session: "another" }, new Date());
  const flush = await flushOutbox(port, dir, { other: () => () => ({ unchanged: true }) }, { validate: validateRecordDoc });
  expect(flush).toMatchObject({ kind: "flushed", sent: 1, pending: 1 });
  expect((await claude.recover(note, "reconcile")).ok).toBeFalse();
  expect((await claude.recover(note, "retry", false)).ok).toBeFalse();
  expect((await claude.recover({ ...note, note: "substitute" }, "retry")).ok).toBeFalse();
  install(crypto.randomUUID());
  expect((await claude.recover(note, "retry")).ok).toBeFalse();
  install(generation);
  activity.user = "other-user";
  expect((await claude.recover(note, "retry")).ok).toBeFalse();
  activity.user = "spec-tests";
  expect(readFileSync(file, "utf8")).toBe(original);
  writeFileSync(file, JSON.stringify({ ...pending, attempt: { ...pending.attempt, commit: upgraded.tip } }));
  expect((await claude.recover(note, "retry")).ok).toBeFalse();
  writeFileSync(file, original);
  expect(activity.sends).toBe(1);
  expect(reader.fetchTip()).toEqual({ kind: "at", sha: upgraded.tip });
  activity.claude = "fresh-init";
  const retried = await claude.recover(note, "retry");
  if (!retried.ok) throw Error(retried.reason);
  expect(retried).toMatchObject({ attemptedBy: claude.actor, value: { kind: "landed" } });
  expect(claude.approved.at(-1)).toMatchObject({ selectionId: activity.claude, recovery: { mode: "retry", attempt: pending.attempt } });
  expect(listOutbox(dir)).toBeEmpty();
  expect((await claude.recover(note, "retry")).ok).toBeFalse();
  expect(activity.sends).toBe(2);
  const tip = reader.fetchTip();
  if (tip.kind !== "at") throw Error("peer cannot read board");
  expect(peer.git("rev-list", "--count", upgraded.tip + ".." + tip.sha)).toBe("1");
  const view = openRecordView(reader, tip);
  if (!view.ok) throw Error(view.reason);
  expect(view.value.doc(path)).toMatchObject({ handoff: { note: note.note, actor: claude.actor } });
}
