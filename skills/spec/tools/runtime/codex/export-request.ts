import { lstatSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { createExclusive } from "../../claims/atomic-file";
import { previewExport, type ExportRequest, type ExportScope } from "../../commands/managed-export";
import { verifyJoinRefs, type UnjoinRecovery } from "../../commands/managed-join";
import { specPaths } from "../../commands/record-export";
import { committedDocuments } from "../../commands/managed-pickup";
import type { Git } from "../../core/git";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import type { Runner } from "../../core/run";
import { SPEC_NAME } from "../../launch/title";
import { boardBase } from "../../plan/board-base";
import { readWritablePlan } from "../../plan/state-source";
import { originTip } from "../../publish/snapshot";
import { blobVersion } from "../../record/document";
import { META_PATH, RECORD_LAYOUT } from "../../record/layout";
import { gitRecordPort } from "../../record/ref";
import { openRecordView } from "../../record/view";
import { readSessionDoc, sessionDocPath } from "../../sessions/session-doc";
import type { BoardBinding } from "./board-invocation";
import { nativeJoinPorts, type JoinPorts } from "./join-ports";
import { clearQueue } from "./field-request-guard";
import type { RestartCatalogs } from "./installed-restart";
import { runPairedExport, type RecordScope } from "./paired-export";
import { confirmRecovery, recordRemoval, recoveryProof, removalSource } from "./unjoin-approval";
import { clearForUnjoin, publishedPlan } from "./unjoin-guard";

const blocked = { ok: false, reason: "Verify the original checkout and live board, resolve pending work and review a fresh snapshot." } as const;
const dirty = { ok: false, reason: "Export targets must be regular tracked files matching HEAD and the index. Preserve any local work first." } as const;
const unpublished = { ok: false, reason: "Keep the plan joined. Verify there are no registrations or claims. Publish the complete snapshot with its banner on the default branch first. Preserve any board-only data." } as const;
const digest = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");

export function exportSpec(argv: readonly string[]) {
  const [command, action, spec] = argv;
  if (argv.length === 3 && command === "record" && action === "export" && typeof spec === "string" && SPEC_NAME.test(spec)) return spec;
}

export function unjoinSpec(argv: readonly string[]) {
  if (argv.length === 4 && argv[3] === "--unjoin") return exportSpec(argv.slice(0, 3));
}

export function snapshotChange(path: string, before: string, after: string) {
  if (before === after) return;
  const a = before.split("\n");
  const b = after.split("\n");
  let start = 0;
  while (start < a.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < Math.min(a.length, b.length) - start && a.at(-1 - end) === b.at(-1 - end)) end++;
  return [
    JSON.stringify(path) + " from line " + (start + 1),
    "Current lines " + JSON.stringify(a.slice(start, a.length - end)),
    "New lines " + JSON.stringify(b.slice(start, b.length - end)),
  ].join("\n");
}

function cleanTargets(git: Git, scope: ExportScope) {
  if (scope.action === "export" && (scope.remove.length || scope.files.some(file => file.staged !== file.after))) return false;
  const paths = scope.files.map(file => file.path);
  if (!paths.length || new Set(paths).size !== paths.length) return false;
  const lock = git.out(["rev-parse", "--path-format=absolute", "--git-path", "index.lock"]);
  if (!lock.ok || lstatSync(lock.value, { throwIfNoEntry: false })) return false;
  const staged = git.run(["--no-replace-objects", "--literal-pathspecs", "diff", "--cached", "--quiet", "--no-ext-diff",
    "--no-textconv", scope.head, "--", ...paths]);
  if (staged.code || staged.stderr) return false;
  const verified = committedDocuments(git, scope.projectDir, scope.head, paths);
  return !!verified && scope.files.every(({ path, before }) => {
    const text = verified.get(path);
    return text !== undefined && blobVersion(text) === before;
  });
}

function snapshotRunner(runner: Runner): Runner {
  return { run(argv, options) {
    return runner.run(argv, argv[0] === "git" ? { ...options,
      env: { ...options?.env, GIT_NO_REPLACE_OBJECTS: "1", GIT_NO_LAZY_FETCH: "1" } } : options);
  } };
}

type SnapshotDetails = { defaultBranch: string; main: string; key: string; planVersion: number; recovery?: UnjoinRecovery };

function snapshotQuestion(scope: ExportScope, files: { before: string; after: string }[],
  { defaultBranch, main, key, planVersion, recovery }: SnapshotDetails) {
  const { projectDir: cwd, actor, spec, branch, head, who, tip } = scope;
  const unjoin = scope.action === "unjoin";
  const changes = files.flatMap(({ before, after }, i) => {
    const diff = snapshotChange(scope.files[i]!.path, before, after);
    return diff ? [diff] : [];
  });
  if (!changes.length) return;
  const answer = recovery ? "Yes, finish unjoin " + spec : unjoin ? "Yes, unjoin " + spec : "Yes, export this snapshot";
  const impact = recovery ? [
    "Finish the interrupted unjoin of " + spec + " as " + JSON.stringify(who) + "?",
    "Removal already landed at " + recovery.removed + ". No plan will be removed again.",
    recovery.ended ? "The temporary session ended at " + recovery.ended + ". No board write is needed."
      : "End only the temporary session " + JSON.stringify(sessionDocPath(actor.ref)) + ".",
    "Remove the banner locally in " + JSON.stringify(cwd) + " after verification. Commit and publish separately.",
  ] : unjoin ? [
    "Unjoin " + spec + " for every checkout as " + JSON.stringify(who) + "?",
    "The published files on " + JSON.stringify(branch) + " at " + head + " become the plan. Existing cards stay on the board.",
    "Remove these records from the board on origin " + JSON.stringify(scope.remove) + ".",
    "Create and end only this operation's temporary session stamp " + JSON.stringify(sessionDocPath(actor.ref)) + ".",
    "Remove the banner locally in " + JSON.stringify(cwd) + " after both changes are verified. Commit and publish that file separately.",
  ] : [
    "Export the published " + spec + " snapshot into " + JSON.stringify(cwd) + " on " + JSON.stringify(branch) + " at " + head + "?",
    "As " + JSON.stringify(who) + ". Update only the working files below. Keep the board banner and the shared record.",
    "Nothing will be staged, committed or published. The spec stays joined.",
  ];
  const question = [
    ...impact,
    "Plan version " + planVersion + " · Board " + tip + " · origin/" + defaultBranch + " " + main + " · Proposal " + key.slice(0, 16),
    ...changes, 'Reply exactly "' + answer + '" to confirm.',
  ].join("\n\n");
  return { question, answer };
}

async function snapshotOrigin(bound: BoardBinding, spec: string, unjoin: boolean) {
  const { git, pin } = bound;
  const remote = git.out(["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]);
  if (!remote.ok || !remote.value.startsWith("origin/")) return blocked;
  const defaultBranch = remote.value.slice("origin/".length);
  const base = await boardBase(git, defaultBranch, "a snapshot export");
  if (!base.ok) return base;
  const main = base.value.tip;
  if (unjoin && (pin.branch !== "refs/heads/" + defaultBranch || main !== pin.head)) return unpublished;
  const port = gitRecordPort(git);
  const tip = port?.fetchTip();
  if (!port || tip?.kind !== "at") return blocked;
  const view = openRecordView(port, tip);
  if (!view.ok || !isDeepStrictEqual(view.value.doc(META_PATH), { layout: RECORD_LAYOUT })) return blocked;
  const absent = !specPaths(view.value, spec).length;
  const source = unjoin && absent ? removalSource(bound, port, tip.sha) : undefined;
  if (unjoin && absent && !source) return blocked;
  return { ok: true, main, defaultBranch, port, tip, source, view: source?.view ?? view.value } as const;
}

async function preview(bound: BoardBinding, spec: string, action: ExportRequest["action"], ports: JoinPorts) {
  const { cwd, git, common, holder, active, pin, input } = bound;
  const unjoin = action === "unjoin";
  if (!active.matchesRequest("record export " + spec + (unjoin ? " --unjoin" : "")) || !bound.current() || !clearQueue(common)
    || !pin.branch.startsWith("refs/heads/")) return blocked;
  const writer = await ports.boardWriterSelection(bound);
  if (!writer || input.executionPath !== join(writer.selection.codexRoot, "skills/spec/SKILL.md")) return blocked;
  const branch = pin.branch.slice("refs/heads/".length);
  const origin = await snapshotOrigin(bound, spec, unjoin);
  if (!origin.ok) return origin;
  const { main, defaultBranch, port, tip, source, view } = origin;
  const operation: ExportRequest = { action, generation: writer.generation, spec, tip: source?.tip ?? tip.sha, head: pin.head, branch };
  const actor = { ref: writer.selection.own, host: holder.host };
  const runner = snapshotRunner(bound.deps.runner);
  const prepared = previewExport(operation, view, { projectDir: cwd, actor, who: holder.user }, runner, new Date());
  if (!prepared.ok) return prepared;
  const { scope, files } = prepared.value;
  const planVersion = readWritablePlan(view, spec)?.spec.planVersion;
  const path = sessionDocPath(actor.ref);
  const registration = readSessionDoc(view.doc(path)).doc;
  if (!planVersion || (view.version(path) && (registration?.spec !== spec || registration.planVersion !== planVersion))) return blocked;
  const guard = (current: ExportScope, expected = tip.sha) => {
    if (!bound.current() || !clearQueue(common) || !isDeepStrictEqual(current, scope)) return blocked;
    const tracking = originTip(git, defaultBranch);
    if (!tracking.ok || tracking.value !== main || !verifyJoinRefs(git, { defaultBranch, originKey: pin.originKey }, main, expected).ok) return blocked;
    if (!cleanTargets(git, scope)) return dirty;
    if (unjoin && !clearForUnjoin(git, common, expected)) return blocked;
    if (unjoin && !publishedPlan(git, scope, view)) return unpublished;
    return { ok: true, value: true } as const;
  };
  const current = guard(scope);
  if (!current.ok) return current;
  const intended: RecordScope = { ...writer.selection, executionPath: input.executionPath, common, holder, operation, preview: scope };
  const approval = { intended, scope, planVersion };
  const recovery = source && recoveryProof(bound, port, source, approval);
  if (source && !recovery) return blocked;
  const key = digest([pin, defaultBranch, main, planVersion, recovery?.request, { ...intended, selectionId: pin.originalTurn }]);
  const prompt = snapshotQuestion(scope, files, { defaultBranch, main, key, planVersion, recovery: recovery?.request });
  if (!prompt) return unjoin ? unpublished
    : { ok: true, value: { kind: "unchanged", line: "The files already match the published board." } } as const;
  const { question, answer } = prompt;
  if (Buffer.byteLength(question) > 65536) return { ok: false, reason: "The snapshot is too large for a complete review in one turn." } as const;
  const saved = JSON.stringify({ spec, fingerprint: digest([key, question]) });
  return { ok: true, proposed: { operation, intended, runner, recovery, approval, guard: unjoin ? { unjoin: guard } : guard, question, answer, saved } } as const;
}

async function review(argv: readonly string[], action: ExportRequest["action"], readers?: RestartCatalogs, ports = nativeJoinPorts) {
  try {
    const confirm = isDeepStrictEqual(argv, ["reply", action]);
    const requested = action === "export" ? exportSpec(argv) : unjoinSpec(argv);
    if (!confirm && !requested) return blocked;
    const bound = await ports.bindBoardInvocation(confirm ? "reply" : "question", readers);
    if (!bound) return blocked;
    const row = parseJson(bound.saved ?? "");
    const spec = confirm ? isRecord(row) && typeof row.spec === "string" && row.spec : requested;
    if (!spec || !SPEC_NAME.test(spec)) return blocked;
    const draft = await preview(bound, spec, action, ports);
    if (!draft.ok) return draft;
    if (!draft.proposed) return confirm ? blocked : draft;
    const { proposed } = draft;
    if (!(await bound.active.refresh()).ok || !bound.current()) return blocked;
    if (!confirm) return createExclusive(bound.file, proposed.saved, crypto.randomUUID())
      ? { ok: true, value: { kind: "question", finalAnswer: proposed.question } } as const : blocked;
    if (proposed.saved !== bound.saved || !bound.active.matchesQuestion(proposed.question) || !bound.active.matchesAnswer(proposed.answer)) return blocked;
    if (proposed.recovery) return await confirmRecovery(bound, ports, proposed.recovery, proposed);
    const bindWriter: JoinPorts["bindBoardWriter"] = async (...args) => {
      const writer = await ports.bindBoardWriter(...args);
      if (!writer.ok || action !== "unjoin") return writer;
      return { ...writer, bound: recordRemoval(bound, proposed.approval, writer.bound) };
    };
    const result = await runPairedExport(bound.input, proposed.operation, async scope => {
      if (!isDeepStrictEqual(scope, proposed.intended) || !(await bound.active.refresh()).ok || !bound.consume()) return blocked;
      return { ok: true, value: true };
    }, { ...bound.deps, runner: proposed.runner, bindWriter, snapshotGuard: proposed.guard });
    return result.ok && result.value.kind === (action === "export" ? "exported" : "unjoined")
      ? { ok: true, value: result.value } as const : result.ok ? blocked : result;
  } catch { return blocked; }
}

export function runExportRequest(argv: readonly string[], readers?: RestartCatalogs, ports = nativeJoinPorts) {
  return review(argv, "export", readers, ports);
}

export function runUnjoinRequest(argv: readonly string[], readers?: RestartCatalogs, ports = nativeJoinPorts) {
  return review(argv, "unjoin", readers, ports);
}

export function requestSnapshot(argv: readonly string[], readers?: RestartCatalogs, ports = nativeJoinPorts) {
  const execute = unjoinSpec(argv) || argv[1] === "unjoin" ? runUnjoinRequest : runExportRequest;
  return execute(argv, readers, ports);
}

if (import.meta.main) {
  const result = await requestSnapshot(Bun.argv.slice(2));
  console.log(JSON.stringify(result));
  if (!result.ok) process.exitCode = 1;
}
