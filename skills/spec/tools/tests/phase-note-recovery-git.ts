import { expect } from "bun:test";
import { readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { basename, join } from "node:path";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { phaseDocPath, questionDocPath, specDocPath } from "../plan/kinds";
import { closeTask } from "../plan/ops/tick";
import { blobVersion, serializeDoc } from "../record/document";
import { META_PATH, RECORD_LAYOUT } from "../record/layout";
import { listOutbox, outboxDir, queueIntent } from "../record/outbox";
import { gitRecordPort, type RecordPort } from "../record/ref";
import { trackPush, type Attempt } from "../record/replay";
import { openRecordView } from "../record/view";
import { originalProof } from "../runtime/codex/entry-recovery";
import { successEvidence } from "../runtime/codex/entry-success";
import { entryFile } from "../runtime/codex/managed-entry-intent";
import { pendingProgress } from "../runtime/codex/paired-board-recovery";
import { heldPhaseNote, recoverPhaseNote } from "../runtime/codex/phase-note";
import { retainPhaseNote } from "../runtime/codex/phase-note-receipt";
import { sessionDocPath } from "../sessions/session-doc";
import type { TestRepo } from "./git-repo";
import { checkPrivateSave } from "./phase-note-private-save";
import { joinedDocs, phaseDoc, questionDoc, sessionDoc, specDoc, task } from "./record-factories";
import { claimDocument, claimant as own, otherCodexSource } from "./runtime-claim-factories";
import { withSettings } from "./tree";

const spec = "checkout";
const phase = "1";
const holder = { host: hostname(), user: "spec-tests" };
const actor = { ref: own, host: holder.host };
const at = "2026-12-12T12:30:00Z";
const handoff = { at, by: own.id, actor, note: "Continue the approved work.\n" };
const previous = { at, by: "earlier", note: "First step.\n" };
const path = phaseDocPath(spec, phase);
const question = questionDocPath(spec, "q1");
const answer = questionDoc({ answer: { text: "Go ahead.", by: "owner", at } });
const stamp = sessionDocPath(own);
const branch = "feat/demo";
const gate = task({ id: "1.2", text: "Gate: review", gate: true });
const row = phaseDoc({ code: false, handoff: previous, tasks: [task(), gate] });

function commit(port: RecordPort, parent: string | undefined, docs: Record<string, unknown>) {
  const changes = Object.entries(docs).map(([path, doc]) => ({ path, text: serializeDoc(doc) }));
  const result = port.commit(parent ? { kind: "at", sha: parent } : { kind: "absent" }, changes, "fixture record");
  if (!result.ok) throw Error(result.reason);
  return result.value;
}

function readOnlyGit(cwd: string, runner: Runner) {
  const unexpected: string[] = [];
  const reads = ["merge-base", "show", "diff", "rev-list", "ls-tree", "cat-file"];
  const git = gitAt(cwd, { run(argv, options) {
    const command = argv[1] === "--no-replace-objects" ? argv[2] : argv[1];
    if (argv[0] !== "git" || !(reads.includes(command ?? "") || argv.slice(1).join(" ") === "remote get-url origin")) {
      unexpected.push(argv.join(" "));
      throw Error("Unexpected command");
    }
    return runner.run(argv, options);
  } });
  return { git, unexpected };
}

function reservation(cwd: string) {
  const claim = claimDocument({ spec, phase, workspace: cwd, branch });
  const document = { ...claim, record: { ...claim.record, holder, claimGeneration: crypto.randomUUID() } };
  const sha = "b".repeat(40);
  const originKey = "fixture-origin";
  const local = { ...claim, record: { ...document.record, originClaimSha: sha, originKey } };
  return { local, remote: { document, holder, sha }, originKey };
}

type Variant = "valid" | "stale" | "malformed" | "unpaired" | "replanned";

function save(repo: TestRepo, runner: Runner, variant: Variant = "valid") {
  const cwd = repo.dir;
  const port = gitRecordPort(gitAt(cwd, runner));
  if (!port) throw Error("Missing fixture origin");
  const head = repo.git("rev-parse", "HEAD");
  const target = { spec, phase, head, branch, defaultBranch: "main", docs: "main" } as const;
  const session = sessionDoc({ ...actor, who: holder.user, tree: basename(cwd), branch, spec, planVersion: variant === "replanned" ? 2 : 1 });
  const before = variant === "malformed" ? { ...row, handoff: {} } : row;
  const registered = commit(port, undefined, {
    ...joinedDocs(spec, [row], { layout: RECORD_LAYOUT }), [META_PATH]: { layout: RECORD_LAYOUT },
    [path]: before, [question]: answer, [stamp]: { ...session, planVersion: variant === "stale" ? 2 : 1 },
  });
  const base = variant === "replanned" ? commit(port, registered, {
    [specDocPath(spec)]: specDoc({ layout: RECORD_LAYOUT, planVersion: 2 }), [stamp]: session,
  }) : registered;
  const generation = crypto.randomUUID();
  const expected = variant === "unpaired" ? { local: claimDocument({ spec, phase, workspace: cwd, branch }) } : reservation(cwd);
  const op = { shared: true, action: "execute", generation, target } as const;
  const location = entryFile(gitAt(cwd, runner), own, target);
  if (!location.ok) throw Error(location.reason);
  const pickup = { file: location.value, text: JSON.stringify(op) };
  writeFileSync(pickup.file, pickup.text);
  const { local, receipt } = successEvidence(cwd, op, {
    intent: pickup, registration: { kind: "registered", sha: registered }, expected, pointer: spec, entry: phase, note: previous.note,
  }, { own, holder, runner });
  writeFileSync(local.file, local.text);
  const entry = originalProof(cwd, op, { own, holder, runner });
  if (!entry) throw Error("Missing pickup");
  const common = join(cwd, ".git");
  const scope = { cwd, common, target, own, holder, generation, entry, expected, head };
  const phaseVersion = blobVersion(serializeDoc(before));
  const operation = { action: "note", spec, phase, expected, phaseVersion, generation, note: handoff.note } as const;
  const intent = { command: "paired-progress", session: own.id, actor, args: { operation, head, base } };
  let attempt: Attempt | undefined;
  const tracked = trackPush(port, intent, value => {
    attempt = value;
    return { kind: "offline", reason: "lost acknowledgement" };
  });
  const saved = commit(tracked, base, { [path]: { ...row, handoff }, [stamp]: session });
  tracked.push(saved, { kind: "at", sha: base });
  if (!attempt) throw Error("Missing attempt");
  const key = Bun.CryptoHasher.hash("sha256", JSON.stringify([generation, receipt, handoff]), "hex");
  const file = join(common, "spec-driven-phase-note-" + key + ".json");
  const bytes = JSON.stringify({ head, attempt });
  writeFileSync(file, bytes);
  return { scope, saved, file, bytes, port, attempt, base, intent };
}

function tick(cwd: string, id = "1.1") {
  const tasks = row.tasks.map(item => item.id === id ? closeTask(item, {
    session: own.id, actor, at, tree: basename(cwd), evidence: "docs/approval.md",
  }) : item);
  return { ...row, handoff, tasks };
}

function viewAt(port: RecordPort, sha: string) {
  const view = openRecordView(port, { kind: "at", sha });
  if (!view.ok) throw Error(view.reason);
  return view.value;
}

function checkTickPin(fixture: ReturnType<typeof save>, git: ReturnType<typeof gitAt>) {
  const { scope, saved, port } = fixture;
  const view = viewAt(port, saved);
  const current = { ...scope, git };
  const operation = { action: "tick", spec, phase, expected: scope.expected, phaseVersion: view.version(path)!,
    generation: scope.generation, task: "1.1", evidence: "docs/approval.md" } as const;
  const intent = { command: "paired-progress", session: own.id, actor, args: { operation, head: scope.head, base: saved } };
  const tracked = trackPush(port, intent, attempt => {
    const queued = { ...intent, attempt };
    queueIntent(outboxDir(scope.common), queued, new Date(at));
    return { kind: "offline", reason: "pending tick" };
  });
  const tip = commit(tracked, saved, { [path]: tick(scope.cwd) });
  tracked.push(tip, { kind: "at", sha: saved });
  const pin = pendingProgress({
    ...scope, operation, executionPath: "fixture", revision: "test", selectionId: "turn",
    runtime: "codex", claudeRoot: "unused", codexRoot: "unused",
  }, "reconcile");
  if (!pin) throw Error("Missing tick pin");
  expect(heldPhaseNote(current, view, previous, pin)).toBeTrue();
  expect(heldPhaseNote(current, viewAt(port, tip), previous, pin)).toBeFalse();
  expect(recoverPhaseNote(current, view, handoff.note)).toBeUndefined();
  expect(recoverPhaseNote(current, view, handoff.note, pin)).toBeUndefined();
  writeFileSync(pin.file, "{}");
  expect(heldPhaseNote(current, view, previous, pin)).toBeFalse();
  unlinkSync(pin.file);
}

function checkRetained(repo: TestRepo, runner: Runner) {
  const fixture = save(repo, runner);
  const { scope, saved, file, bytes, port } = fixture;
  const progress = tick(repo.dir);
  const tip = commit(port, saved, { [path]: progress });
  const changed = commit(port, tip, { [question]: questionDoc({ answer: { by: "owner", at, text: "Changed" } }) });
  const restored = commit(port, changed, { [question]: answer });
  const { git, unexpected } = readOnlyGit(repo.dir, runner);
  const refs = repo.git("show-ref");
  const view = viewAt(port, tip);
  const current = { ...scope, git };
  const read = () => recoverPhaseNote(current, view, handoff.note);
  expect(retainPhaseNote(current, { ...fixture.attempt, nonce: crypto.randomUUID() }, handoff.note)).toBeUndefined();
  expect(readFileSync(file, "utf8")).toBe(bytes);
  checkTickPin(fixture, git);
  const result = { savedCommit: saved, boardTip: tip, handoff };
  expect(read()).toEqual(result);
  expect(read()).toEqual(result);
  expect(recoverPhaseNote(current, view, null)).toBeUndefined();
  expect(recoverPhaseNote(current, view, "Replacement\n")).toBeUndefined();
  expect(recoverPhaseNote({ ...current, own: { ...own, source: otherCodexSource } }, view, handoff.note)).toBeUndefined();
  expect(recoverPhaseNote({ ...current, holder: { ...holder, host: "other" } }, view, handoff.note)).toBeUndefined();
  expect(recoverPhaseNote({ ...current, generation: "old" }, view, handoff.note)).toBeUndefined();
  expect(recoverPhaseNote({ ...current, expected: {} }, view, handoff.note)).toBeUndefined();
  const gated = commit(port, saved, { [path]: tick(repo.dir, gate.id) });
  for (const sha of [restored, changed, gated]) {
    expect(recoverPhaseNote(current, viewAt(port, sha), handoff.note)).toBeUndefined();
  }
  expect(view.doc(path)).toEqual(progress);
  expect(view.doc(question)).toEqual(answer);
  expect(readFileSync(file, "utf8")).toBe(bytes);
  expect(repo.git("show-ref")).toBe(refs);
  expect(listOutbox(outboxDir(scope.common))).toEqual([]);
  writeFileSync(file, bytes.replace(fixture.attempt.nonce, crypto.randomUUID()));
  expect(read()).toBeUndefined();
  writeFileSync(file, "{}");
  expect(read()).toBeUndefined();
  unlinkSync(file);
  expect(read()).toBeUndefined();
  expect(unexpected).toEqual([]);
}

function checkPending(repo: TestRepo, runner: Runner) {
  const { scope, saved, attempt, port, intent } = save(repo, runner);
  const { git, unexpected } = readOnlyGit(repo.dir, runner);
  const queued = { ...intent, attempt };
  queueIntent(outboxDir(scope.common), queued, new Date(at));
  const pending = pendingProgress({
    ...scope, operation: intent.args.operation, executionPath: "fixture", revision: "test", selectionId: "turn",
    runtime: "codex", claudeRoot: "unused", codexRoot: "unused",
  }, "reconcile");
  if (!pending) throw Error("Expected the original queued attempt");
  const view = viewAt(port, saved);
  const current = { ...scope, git };
  expect(recoverPhaseNote(current, view, handoff.note)).toBeUndefined();
  expect(recoverPhaseNote(current, view, handoff.note, pending)).toEqual({ savedCommit: saved, boardTip: saved, handoff });
  expect(recoverPhaseNote(current, view, null, pending)).toBeUndefined();
  expect(recoverPhaseNote({ ...current, head: saved }, view, handoff.note, pending)).toBeUndefined();
  const tip = commit(port, saved, { [path]: tick(repo.dir) });
  expect(recoverPhaseNote(current, viewAt(port, tip), handoff.note, pending)).toBeUndefined();
  expect(readFileSync(pending.file, "utf8")).toBe(pending.text);
  writeFileSync(pending.file, "{}");
  expect(recoverPhaseNote(current, view, handoff.note, pending)).toBeUndefined();
  expect(readFileSync(pending.file, "utf8")).toBe("{}");
  expect(unexpected).toEqual([]);
}

export async function checkSavedNote(repo: TestRepo, runner: Runner) {
  await checkPrivateSave(repo, runner);
  withSettings(repo);
  checkRetained(repo, runner);
  for (const variant of ["malformed", "stale", "unpaired", "replanned"] as const) {
    const { scope, saved, port } = save(repo, runner, variant);
    const { git, unexpected } = readOnlyGit(repo.dir, runner);
    expect(recoverPhaseNote({ ...scope, git }, viewAt(port, saved), handoff.note), variant).toBeUndefined();
    expect(unexpected).toEqual([]);
  }
  checkPending(repo, runner);
}
