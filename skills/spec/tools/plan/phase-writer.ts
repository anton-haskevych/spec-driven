import { lstatSync, readFileSync } from "node:fs";
import { hostname } from "node:os";
import { isDeepStrictEqual } from "node:util";
import { changeIfUnchanged } from "../claims/atomic-file";
import { validClaimSha } from "../claims/remote-documents";
import type { Env } from "../core/env";
import type { Git } from "../core/git";
import type { Seamed } from "../core/git-seams";
import type { Runner } from "../core/run";
import type { SpecFolder } from "../core/spec-folders";
import type { AddRequest } from "../phases/add";
import type { DeployedRequest } from "../phases/deployed";
import type { MoveRequest } from "../phases/move";
import type { NoteRequest } from "../phases/note";
import type { ParkRequest, UnparkRequest } from "../phases/park";
import type { SetRequest } from "../phases/set";
import type { SplitRequest } from "../phases/split";
import type { TaskRequest } from "../phases/task";
import type { TickRequest } from "../phases/tick";
import { blobVersion, serializeDoc } from "../record/document";
import { META_PATH, RECORD_LAYOUT } from "../record/layout";
import { recordViewOf } from "../record/read";
import type { RecordPort } from "../record/ref";
import { openRecordView, type RecordView } from "../record/view";
import { writeRecord } from "../record/write";
import { pilotJoinedRefusal, type LocalPilot } from "../runtime/workflow-capabilities";
import { boardWriter, type BoardBinding, type BoardSession } from "../sessions/board-writer";
import { sessionFactsOf, treeFolder } from "../sessions/facts";
import { readSessionDoc, sessionDocPath, SESSIONS_FOLDER } from "../sessions/session-doc";
import { stampSession, type SessionFacts } from "../sessions/stamp";
import { hasBoardBanner, withoutBoardLines } from "./banner";
import { fileWriter } from "./file-writer";
import { validateRecordDoc } from "./kinds";
import type { PlanMemory } from "./plan-version";
import { planWriteProblem, type PlanSource } from "./read-plans";
import { recordWriter } from "./record-writer";
import { readWritablePlan } from "./state-source";

// `invalid`: the request can't be written anywhere (bad phase, missing evidence); `refused`: the record said
// no, or the save before it failed. Neither wrote anything.
// `notice`: the plan changed under this session since it last saw it; printed before the result.
export type PhaseOutcome = (
  | { kind: "landed"; line: string }
  | { kind: "unchanged"; line: string }
  | { kind: "invalid"; reason: string }
  | { kind: "refused"; reason: string }
  | { kind: "queued"; pending: number }
) & { notice?: string };

// A spec in files answers at once; a joined spec waits on its record write.
export type Written = PhaseOutcome | Promise<PhaseOutcome>;

export interface PhaseWriter {
  tick(request: TickRequest): Written;
  park(request: ParkRequest): Written;
  unpark(request: UnparkRequest): Written;
  deployed(request: DeployedRequest): Written;
  add(request: AddRequest): Written;
  split(request: SplitRequest): Written;
  move(request: MoveRequest): Written;
  set(request: SetRequest): Written;
  task(request: TaskRequest): Written;
  note(request: NoteRequest): Written;
}

export interface PhaseDeps extends Seamed, BoardBinding {
  runner: Runner;
  env: Env;
  now: () => Date;
  memory?: PlanMemory;
  memoryDir?: string;
}

// Chosen once per command: a joined spec writes the record, every other spec its files.
export function phaseWriterFor(projectDir: string, spec: SpecFolder, plans: PlanSource, deps: PhaseDeps, workflow?: LocalPilot): PhaseWriter {
  const problem = (deps.boardSession && boardWriter(deps).problem) ?? planWriteProblem(projectDir, plans, spec.name);
  if (problem) return refusingWriter(problem);
  const files = fileWriter(projectDir, spec, deps, workflow);
  const joined = plans.joined(spec.name);
  if (!joined) return files;
  if (workflow) return refusingWriter(pilotJoinedRefusal(spec.name));
  return recordWriter(projectDir, spec, { joined, files, view: recordViewOf(plans.record) }, deps);
}

export function refusingWriter(reason: string): PhaseWriter {
  const refuse = (): PhaseOutcome => ({ kind: "invalid", reason });
  return { tick: refuse, park: refuse, unpark: refuse, deployed: refuse, add: refuse, split: refuse, move: refuse, set: refuse, task: refuse, note: refuse };
}

// Notices stack: an upgrade line, the plan-changed line and the overseer's all reach the session.
export function appendNotice(outcome: PhaseOutcome, line: string): PhaseOutcome {
  return { ...outcome, notice: outcome.notice ? `${outcome.notice}\n${line}` : line };
}

// Keeps a file spec's answer synchronous; only a record write is awaited.
export function renderWritten(action: string, written: Written): string | Promise<string> {
  return written instanceof Promise ? written.then((outcome) => renderPhaseOutcome(action, outcome)) : renderPhaseOutcome(action, written);
}

export function renderPhaseOutcome(action: string, outcome: PhaseOutcome): string {
  const result = resultLine(action, outcome);
  return outcome.notice ? `${outcome.notice}\n${result}` : result;
}

function resultLine(action: string, outcome: PhaseOutcome): string {
  switch (outcome.kind) {
    case "landed":
    case "unchanged":
      return outcome.line;
    case "invalid":
      return `phase ${action}: ${outcome.reason}`;
    case "refused":
      return `${action}: refused, nothing written. ${outcome.reason}`;
    case "queued":
      return `${action}: kept on this machine (origin unreachable); ${outcome.pending} ${outcome.pending === 1 ? "change" : "changes"} not shared yet`;
  }
}

type StampPin = { spec: string; planVersion: number; facts: SessionFacts; now: Date };

export function unjoinStamp(before: RecordView, removed: RecordView, pin: StampPin) {
  const { spec, facts, planVersion, now } = pin;
  const plan = readWritablePlan(before, spec);
  if (!plan || plan.spec.layout !== RECORD_LAYOUT || plan.spec.planVersion !== planVersion
    || !isDeepStrictEqual(before.doc(META_PATH), { layout: RECORD_LAYOUT })
    || before.paths().some(path => path.startsWith(SESSIONS_FOLDER))) return;
  const path = sessionDocPath(facts.ref);
  const stamp = readSessionDoc(removed.doc(path)).doc;
  if (!stamp || Date.parse(stamp.lastWriteAt) > now.getTime()) return;
  const [expected] = stampSession(before, facts, new Date(stamp.lastWriteAt), { spec });
  if (expected?.op !== "replace") return;
  const version = blobVersion(serializeDoc(expected.doc));
  if (removed.version(path) === version) return { path, version };
}

type Delta = { path: string; version: string; added?: true };

function exactTransition(git: Git, parent: string, child: string, changes: Delta[]) {
  const parents = git.run(["--no-replace-objects", "show", "-s", "--format=%P", child, "--"]);
  if (parents.code || parents.stderr || parents.stdout !== parent + "\n") return false;
  const diff = git.run(["--no-replace-objects", "diff-tree", "-r", "--no-renames", "--no-abbrev", "--raw", "-z", parent, child, "--"]);
  const zero = "0".repeat(parent.length);
  const expected = changes.toSorted((a, b) => a.path < b.path ? -1 : 1).map(({ path, version, added }) => {
    const meta = added ? `000000 100644 ${zero} ${version} A` : `100644 000000 ${version} ${zero} D`;
    return ":" + meta + "\0" + path + "\0";
  });
  return !diff.code && !diff.stderr && diff.stdout === expected.join("");
}

interface UnjoinSnapshot {
  projectDir: string;
  spec: string;
  branch: string;
  head: string;
  who: string;
  tip: string;
  remove: string[];
  files: { path: string; before: string; staged: string }[];
}

export function unchangedSnapshot(git: Git, scope: Pick<UnjoinSnapshot, "head" | "branch" | "files">) {
  const { head, branch, files } = scope;
  if (!files.length || files.some(file => file.before !== file.staged)) return false;
  const lock = git.out(["rev-parse", "--path-format=absolute", "--git-path", "index.lock"]);
  if (!lock.ok || lstatSync(lock.value, { throwIfNoEntry: false })) return false;
  const current = git.out(["branch", "--show-current"]);
  const checkout = git.out(["rev-parse", "HEAD"]);
  if (!current.ok || current.value !== branch || !checkout.ok || checkout.value !== head) return false;
  const staged = git.run(["--no-replace-objects", "--literal-pathspecs", "diff", "--cached", "--quiet",
    "--no-ext-diff", "--no-textconv", head, "--", ...files.map(file => file.path)]);
  return !staged.code && !staged.stderr;
}

type Removal = { scope: UnjoinSnapshot; removed: string; ended?: string; planVersion: number };
type RecoveryWriter = { git: Git; port: RecordPort; boardSession: BoardSession; now: Date };

type EvidenceReader = Pick<RecoveryWriter, "git" | "port" | "now"> & Pick<BoardSession, "own">;

export function unjoinEvidence({ git, port, own, now }: EvidenceReader, receipt: Removal, before: RecordView) {
  const { scope, removed, ended, planVersion } = receipt;
  const { projectDir, spec, branch, who, tip, remove } = scope;
  if (![removed, ended ?? removed, tip].every(sha => typeof sha === "string" && validClaimSha(sha))
    || !isDeepStrictEqual(remove, before.paths().filter(path => path.startsWith("specs/" + spec + "/")))) return;
  const facts = sessionFactsOf(git, own, treeFolder(git, projectDir), hostname());
  if (!facts || facts.branch !== branch || facts.who !== who || before.tip.kind !== "at" || before.tip.sha !== tip) return;
  const landing = openRecordView(port, { kind: "at", sha: removed });
  if (!landing.ok) return;
  const stamp = unjoinStamp(before, landing.value, { facts, spec, planVersion, now });
  const deleted = remove.map(path => ({ path, version: before.version(path) ?? "" }));
  if (!stamp || !exactTransition(git, tip, removed, [...deleted, { ...stamp, added: true }])) return;
  if (ended === undefined || exactTransition(git, removed, ended, [stamp])) return stamp;
}

export async function finishUnjoin(writer: RecoveryWriter, receipt: Removal, before: RecordView) {
  const { git, port, boardSession, now } = writer;
  const { removed, ended } = receipt;
  const stamp = unjoinEvidence({ git, port, own: boardSession.own, now }, receipt, before);
  if (!stamp) return;
  const { path, version } = stamp;
  let sha = ended;
  if (sha === undefined) {
    const result = await writeRecord(port, view => view.tip.kind === "at" && view.tip.sha === removed && view.version(path) === version
      ? { ops: [{ op: "delete", path, ifVersion: version }], message: "record: session ended after unjoin" }
      : { refused: "unjoin stamp changed" }, { validate: validateRecordDoc, boardSession });
    if (result.kind !== "landed") return;
    sha = result.tip;
  }
  const live = port.fetchTip();
  if (live.kind === "at" && live.sha === sha && exactTransition(git, removed, sha, [stamp])) return sha;
}

export function restoreProgress({ file, before, after }: { file: string; before: string; after: string }) {
  if (!hasBoardBanner(before) || hasBoardBanner(after) || after !== withoutBoardLines(before)
    || lstatSync(file + "." + process.pid, { throwIfNoEntry: false })) return false;
  return changeIfUnchanged(file, before, after) && readFileSync(file, "utf8") === after;
}
