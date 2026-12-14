import { join, relative } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { previewClaim } from "../../claims/managed";
import { withNativePublication } from "../../commands/managed-handoff";
import { noteBody } from "../../core/handoff-note";
import { phaseInFlightFile } from "../../core/in-flight";
import type { Result } from "../../core/result";
import { systemRunner } from "../../core/run";
import { resolveSpec } from "../../core/spec-folders";
import { recordViewOf } from "../../record/read";
import { hasUncommittedChanges } from "../../trees/uncommitted";
import { withWorkspaceLease } from "../../workspaces/coordination";
import { fileHandoffNote, withManagedEdit } from "../managed-edit";
import { verifyWriter } from "../writer-contract";
import { inspectCandidate } from "./candidate";
import { cycleReaders } from "./cycle-readers";
import { originalProof } from "./entry-recovery";
import { fileProgress } from "./file-progress";
import { codexTurn, previousTurn, runInstalledFileHandoff } from "./installed-cycle";
import { installedWriterHost } from "./installed-selection";
import type { RestartCatalogs } from "./installed-restart";
import { managedReaders } from "./managed";
import { readEntry } from "./managed-entry-intent";
import { nativeEntry } from "./native-execute-entry";
import { bindNativeStep } from "./native-pickup";
import { preSendEntry, preSendProof, recordRejection, type RetryPermit } from "./pre-send-recovery";
import { currentScope, fileCommits, type FileHistory } from "./shared-handoff-scope";

const stale = { ok: false, reason: "Verify the original pickup, current claim, clean linear history and separate note commit." } as const;
const uncertain = { ok: false, reason: "Preserve the checkout and reconcile publication and ownership before continuing." } as const;
const answer = "Yes, publish and hand off";

async function heldFile(spec: string, phase: string, stage: "question" | "reply", localNote?: string,
  catalogs?: RestartCatalogs, retry = false) {
  const bound = await bindNativeStep(spec, phase, stage, "handoff", catalogs);
  if (!bound.ok) return;
  const { base, git, file, selection, holder, common, input, unchanged, native, installations, captured } = bound.value;
  const { cwd, generation, target: live } = base;
  const { own } = selection;
  const entry = retry ? preSendEntry(bound.value) : nativeEntry(bound.value);
  if (!entry || entry.plan.kind !== "files") return;
  const { target, plan, op: operation } = entry;
  const deps = { ...native, runner: systemRunner, installations, inspectCandidate, now: () => new Date().toISOString() };
  const proof = originalProof(cwd, operation, deps);
  if (!proof?.current()) return;
  const progress = fileProgress(git, cwd, target, file, proof.receipt);
  if (!progress) return;
  const folder = resolveSpec(cwd, spec);
  if (typeof folder === "string") return;
  const path = relative(cwd, join(folder.dir, phaseInFlightFile(phase)));
  const head = live.head;
  if (bound.value.unloaded && localNote !== undefined && head !== target.head) return;
  const firstNote = target.fresh && localNote !== undefined;
  const committed = firstNote ? undefined : git.run(["--no-replace-objects", "show", head + ":" + path]);
  const note = localNote ?? committed?.stdout;
  if (committed?.code || !note || !noteBody(note) || localNote === committed?.stdout) return;
  const request = { ...base, target, plan, head, note, receipt: proof.receipt, action: "handoff" } as const;
  const scope = { selection, holder, common, request };
  const entryTurn = previousTurn(scope, file, readEntry(file + ".installed"));
  if (!entryTurn || entryTurn === captured.originalTurn || entryTurn === captured.selectionId) return;
  const prior = retry ? await preSendProof(bound.value, entryTurn, proof.receipt, answer) : undefined;
  if (retry && !prior) return;
  const current = async () => unchanged() && proof.current() && progress.valid()
    && (prior ? await prior.current() : readEntry(file + ".handoff") === undefined)
    && previousTurn(scope, file, readEntry(file + ".installed")) === entryTurn && await codexTurn(selection, entryTurn);
  if (!await current()) return;
  const readers = cycleReaders(scope, {
    native: managedReaders, runner: systemRunner, readHost: installedWriterHost(input, bound.value.catalogs), current,
  });
  return { request, selection, entryTurn, current, readers, operation, proof, captured, deps, input, holder, common, git, path,
    catalogs: bound.value.catalogs, file, progress, prior, unloaded: bound.value.unloaded };
}

export async function writeNativeHandoffNote(spec: string, phase: string, note: string, catalogs?: RestartCatalogs): Promise<Result<true>> {
  try {
    if (!note || !noteBody(note)) return stale;
    const held = await heldFile(spec, phase, "question", note, catalogs);
    if (!held) return stale;
    const { selection, request, readers, operation, progress, proof, deps } = held;
    const native = await readers(request.cwd, selection.runtime);
    if (!native.ok) return stale;
    const current = () => {
      if (!proof.current() || !progress.valid()) return false;
      if (!held.unloaded) return true;
      const head = held.git.out(["rev-parse", "--verify", "HEAD"]);
      return head.ok && head.value === request.target.head && !hasUncommittedChanges(request.cwd, systemRunner);
    };
    return await withManagedEdit(request.cwd, operation, progress.authorize(proof.proof),
      { ...deps, read: native.value.read }, current, fileHandoffNote(note),
      phase => progress.complete && phase.pointer === progress.pointer && progress.valid());
  } catch { return uncertain; }
}

type Held = NonNullable<Awaited<ReturnType<typeof heldFile>>>;

export function publicationQuestion(
  { request, selection, entryTurn, holder, common, path }: Pick<Held, "request" | "selection" | "entryTurn" | "holder" | "common" | "path">,
  history: FileHistory, { binding, executionPath }: { binding: string; executionPath: string },
) {
  const { cwd, target, note } = request;
  const { spec, phase, branch, defaultBranch, docs } = target;
  const { own, claudeRoot, codexRoot } = selection;
  const { commits, progress } = history;
  const key = JSON.stringify([binding, own, holder, common, claudeRoot, codexRoot, entryTurn, { ...request, executionPath }, history]);
  return [
    "Publish " + spec + " phase " + phase + " from " + JSON.stringify(cwd) + " and release its claim?",
    "Advance origin/" + branch + " from " + target.head + " through these commits and files",
    ...commits.map(commit => commit.sha + " " + JSON.stringify(commit.files)),
    ...(docs === "main" ? ["Publish only " + JSON.stringify([path, ...commits.flatMap(c => c.files)
      .filter(file => file === progress?.phase || file === progress?.overview)]) + " to origin/" + defaultBranch + " from " + history.main + "."] : []),
    "Handoff note " + JSON.stringify(note),
    "Reply “" + answer + "” to approve this publication and end the registered session after verified release.",
    "Handoff check " + Bun.CryptoHasher.hash("sha256", key, "hex"),
  ].join("\n");
}

async function proposal(held: Held) {
  const { request, selection, readers, proof, captured, deps, git, path } = held;
  const { cwd, target, head, note, generation, plan } = request;
  const { spec, phase, defaultBranch, docs } = target;
  const { own } = selection;
  const native = await readers(cwd, "codex");
  if (!native.ok) return stale;
  return withWorkspaceLease<{ question: string; history: FileHistory; permit?: RetryPermit }>(cwd, systemRunner, async verifyLease => {
    const verify = () => proof.current() ? verifyWriter({
      projectDir: cwd, own, runner: systemRunner, inspectCandidate, installations: deps.installations, verifyLease,
    }, generation) : stale;
    if (!verify().ok) return stale;
    const fresh = await native.value.read();
    if (!fresh.ok) return stale;
    const preview = await previewClaim(cwd, { action: "release", spec, phase }, {
      ...deps, read: async () => fresh, verifyLease: verify,
    });
    if (!preview.ok || !proof.proof.matchesClaim(preview.value)) return stale;
    const progress = held.progress.history;
    const commits = fileCommits(git, target.head, head, path, progress);
    if (!commits) return stale;
    const tip = recordViewOf(fresh.value.plans.record)?.tip;
    const history = { commits, main: fresh.value.base.sha, board: tip?.kind === "at" ? tip.sha : null, progress };
    const operation = { spec, phase, head, defaultBranch, docs, plan, note, expected: preview.value };
    if (!currentScope(git, cwd, target, proof.proof, operation, fresh.value, deps, history, request.receipt) || !verify().ok) return stale;
    const render = (pin: { binding: string; executionPath: string }) => publicationQuestion(held, history, pin);
    const question = render(captured);
    if (!held.prior) return { ok: true, value: { question, history } };
    const renewed = held.prior.proposal(operation, history, target.head, render, question);
    return renewed && verify().ok ? { ok: true, value: { ...renewed, history } } : stale;
  });
}

export async function prepareNativeHandoff(spec: string, phase: string, catalogs?: RestartCatalogs, retry = false): Promise<Result<string>> {
  try {
    const held = await heldFile(spec, phase, "question", undefined, catalogs, retry);
    if (!held) return stale;
    const ready = await proposal(held);
    if (!ready.ok || !(await held.captured.refresh()).ok || !await held.current()) return stale;
    return { ok: true, value: ready.value.question };
  } catch { return stale; }
}

export async function confirmNativeHandoff(spec: string, phase: string, catalogs?: RestartCatalogs, retry = false) {
  try {
    const held = await heldFile(spec, phase, "reply", undefined, catalogs, retry);
    if (!held) return stale;
    const { request, selection, holder, common, entryTurn, captured, input } = held;
    if (!captured.matchesAnswer(answer)) return stale;
    const ready = await proposal(held);
    if (!ready.ok || !captured.matchesQuestion(ready.value.question)) return stale;
    const deliver = () => runInstalledFileHandoff(request, {
      read: input.read, catalogs: held.catalogs,
      async authorize(scope, signal) {
        if (!isDeepStrictEqual(scope, { request, selection, holder, common, priorTurn: entryTurn })
          || !(await captured.refresh(signal)).ok || !await held.current()) return stale;
        return { ok: true, value: { scope, turn: captured.selectionId, approved: true, restarted: true, completed: entryTurn } };
      },
    }, ready.value.history, ready.value.permit);
    if (request.target.docs === "branch" && !captured.peerBinding && !retry) return await deliver();
    if (!captured.peerBinding) return stale;
    return await withNativePublication(captured.peerBinding, deliver, retry ? undefined : recordRejection(held, ready.value.question));
  } catch { return uncertain; }
}
