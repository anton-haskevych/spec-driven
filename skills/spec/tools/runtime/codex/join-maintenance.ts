import { isDeepStrictEqual } from "node:util";
import { verifyJoinRefs } from "../../commands/managed-join";
import { managedTidy, previewTidy, tidyRegistration, type ManagedTidyRequest } from "../../commands/managed-tidy";
import { fullCommit } from "../../core/commit";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import { isOffered } from "../../core/people";
import { NETWORK } from "../../core/remote-push";
import { systemAsyncRunner, type Runner } from "../../core/run";
import { SPEC_NAME } from "../../launch/title";
import { validateRecordDoc } from "../../plan/kinds";
import { readWritablePlan } from "../../plan/state-source";
import { pinDefault } from "../../publish/snapshot";
import { META_PATH, RECORD_LAYOUT } from "../../record/layout";
import { gitRecordPort } from "../../record/ref";
import { readRecordSnapshot } from "../../record/view";
import { sessionDocPath } from "../../sessions/session-doc";
import type { BoardBinding } from "./board-invocation";
import { completedTidyProof } from "./completed-join";
import { snapshotChange } from "./export-request";
import { clearQueue } from "./field-request-guard";
import type { RestartCatalogs } from "./installed-restart";
import { joinTree } from "./join-tree";
import { nativeJoinPorts, type JoinPorts } from "./join-ports";

const stale = { ok: false, reason: "Verify the joined plan, original session and exact published files before requesting a new preview." } as const;
const digest = (input: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(input), "hex");
const answer = "Yes, tidy the published files";

export function parseJoinMaintenance(argv: readonly string[]) {
  const [command, spec, option] = argv;
  if (command === "join" && argv.length === 3 && typeof spec === "string" && SPEC_NAME.test(spec)
    && (option === "--tidy" || option === "--from-tree")) return { spec, option } as const;
}

function guarded(raw: Runner): Runner {
  return { run(argv, opts) {
    const command = argv[0] === "git" && argv[1] === "push"
      ? ["git", "push", "--no-follow-tags", "--recurse-submodules=no", ...argv.slice(2)] : argv;
    return raw.run(command, { ...opts, env: { ...opts?.env, GIT_NO_REPLACE_OBJECTS: "1", GIT_NO_LAZY_FETCH: "1" } });
  } };
}

async function context(bound: BoardBinding, ports: JoinPorts) {
  if (!bound.current() || !clearQueue(bound.common)) return;
  const selected = await ports.boardWriterSelection(bound);
  if (!selected) return;
  const writer = await ports.bindBoardWriter(bound.input, ["spec"], { ...bound.deps, runner: guarded(bound.deps.runner) });
  if (!writer.ok || !isDeepStrictEqual(writer.scope, { ...selected.selection, common: bound.common,
    holder: bound.holder, executionPath: bound.input.executionPath })) return;
  const { git } = writer;
  const branch = git.out(["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]);
  if (!branch.ok || !branch.value.startsWith("origin/")) return;
  const defaultBranch = branch.value.slice(7);
  const head = pinDefault(git, defaultBranch, NETWORK);
  const port = gitRecordPort(git);
  const tip = port?.fetchTip();
  if (!head.ok || !port || tip?.kind !== "at") return;
  const read = readRecordSnapshot(port, tip.sha);
  if (!read.ok || !isDeepStrictEqual(read.value.doc(META_PATH), { layout: RECORD_LAYOUT })) return;
  const { generation } = selected;
  const base = { defaultBranch, main: head.value, recordSha: tip.sha, generation, originKey: bound.pin.originKey };
  if (!verifyJoinRefs(git, base, base.main, base.recordSha).ok || !bound.current()) return;
  return { writer, bound, base, port, view: read.value };
}

export type Maintenance = NonNullable<Awaited<ReturnType<typeof context>>>;

async function tidy(state: Maintenance, spec: string) {
  const { writer, bound, base, port, view } = state;
  const { git, scope } = writer;
  const { active, cwd, pin } = bound;
  const plan = readWritablePlan(view, spec);
  if (!plan || !fullCommit(plan.spec.joinedFrom) || plan.spec.planVersion !== 1) return stale;
  const range = git.out(["rev-list", "--reverse", "--first-parent", plan.spec.joinedFrom + ".." + base.main]);
  const banner = range.ok && range.value.split("\n")[0];
  if (!banner || !fullCommit(banner)) return stale;
  const request: ManagedTidyRequest = { action: "join-tidy", spec, ...base, banner };
  const path = sessionDocPath(scope.own);
  const completed = view.version(path) ? undefined : () => completedTidyProof(bound, plan, request);
  if (!tidyRegistration(git, view, { projectDir: cwd, own: scope.own }, { spec, now: new Date(), completed })) return stale;
  const preview = await previewTidy(git, request, { port, view }, systemAsyncRunner);
  if (!preview.ok) return preview;
  const { selection } = preview;
  const { changes, held } = selection;
  const current = () => bound.current() && clearQueue(bound.common) && (!completed || completed());
  if (!changes.length) return bound.saved || !(await active.refresh()).ok || !current() ? stale
    : { ok: true, value: { kind: held.length ? "held" : "already", held, main: base.main, files: [] } } as const;
  const diffs = changes.map(change => {
    const original = git.run(["cat-file", "blob", base.main + ":" + change.path]);
    if (original.code || original.stderr) throw Error("unverified file");
    return snapshotChange(change.path, original.stdout, change.text);
  });
  const evidence = digest([pin, { ...scope, selectionId: pin.originalTurn }, request, selection]);
  const question = [
    "Tidy " + spec + " on origin/" + base.defaultBranch + " at " + base.main + " as " + JSON.stringify(scope.holder.user) + "?",
    "Publish one commit with only these changes. Leave this checkout, other branches and the board untouched.",
    "Banner " + banner + " · Board " + base.recordSha + " · Proposal " + evidence.slice(0, 16),
    ...(held.length ? ["Leave these held files unchanged " + JSON.stringify(held)] : []),
    ...diffs,
    'Reply exactly "' + answer + '" to confirm.',
  ].join("\n\n");
  const saved = JSON.stringify({ spec, option: "--tidy", fingerprint: digest([evidence, question]) });
  if (Buffer.byteLength(question) > 65536 || !current() || !verifyJoinRefs(git, base, base.main, base.recordSha).ok
    || !(await active.refresh()).ok || !current()) return stale;
  if (bound.saved ? bound.saved !== saved || !active.matchesQuestion(question) || !active.matchesAnswer(answer)
    : active.selectionId !== pin.originalTurn) return stale;
  if (!bound.consume(bound.saved ? undefined : saved)) return stale;
  return managedTidy(cwd, request, {
    ...writer.bound, asyncRunner: systemAsyncRunner, reviewed: { selection, completed },
    authorize: asked => current() && isDeepStrictEqual(asked, { ...request, projectDir: cwd, own: scope.own })
      ? { ok: true, value: true } : stale,
  });
}

export async function runJoinMaintenance(argv: readonly string[], readers?: RestartCatalogs, ports = nativeJoinPorts) {
  try {
    const confirm = isDeepStrictEqual(argv, ["reply", "tidy"]) || isDeepStrictEqual(argv, ["reply", "from-tree"]);
    const start = parseJoinMaintenance(argv);
    if (!confirm && !start) return stale;
    const bound = await ports.bindBoardInvocation(confirm ? "reply" : "question", readers);
    if (!bound || (confirm && !bound.saved)) return stale;
    const saved = parseJson(bound.saved ?? "");
    const input = confirm && isRecord(saved) && typeof saved.spec === "string" && saved.option === "--" + argv[1]
      ? parseJoinMaintenance(["join", saved.spec, saved.option]) : start;
    if (!input || !bound.active.matchesRequest("join " + input.spec + " " + input.option)) return stale;
    const state = await context(bound, ports);
    if (!state || state.view.paths().some(path => path.startsWith("specs/" + input.spec + "/")
      && validateRecordDoc(path, state.view.doc(path)).length)) return stale;
    const plan = readWritablePlan(state.view, input.spec);
    if (!plan || plan.spec.layout !== RECORD_LAYOUT || !isOffered(plan.spec.owner, state.writer.scope.holder.user)) return stale;
    return input.option === "--tidy" ? await tidy(state, input.spec) : await joinTree(state, plan);
  } catch { return stale; }
}

if (import.meta.main) {
  const result = await runJoinMaintenance(Bun.argv.slice(2));
  console.log(JSON.stringify(result));
  if (!result.ok) process.exitCode = 1;
}
