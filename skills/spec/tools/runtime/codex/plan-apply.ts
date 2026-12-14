import { isDeepStrictEqual } from "node:util";
import { createExclusive } from "../../claims/atomic-file";
import { newSpecPlan } from "../../commands/join";
import { sessionBinding } from "../../commands/managed-board";
import { verifyJoinRefs } from "../../commands/managed-join";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import type { Result } from "../../core/result";
import { isoTimestamp } from "../../core/schedule";
import { planningIntent } from "../../plan/planning-intent";
import { instructionText } from "../../plan/instruction";
import { boardBase } from "../../plan/board-base";
import { validateRecordDoc } from "../../plan/kinds";
import { serializeDoc } from "../../record/document";
import { META_PATH, RECORD_LAYOUT } from "../../record/layout";
import { planWrites } from "../../record/plan-writes";
import { gitRecordPort } from "../../record/ref";
import { openRecordView } from "../../record/view";
import { approvedRecordPort } from "../../record/replay";
import { approvedCreation, readAttempt, recordAttempt, verifyAttempt, type PlanAttempt } from "./plan-attempt";
import { writeRecord } from "../../record/write";
import { sessionFactsOf, treeFolder } from "../../sessions/facts";
import { readSessionDoc, sessionDocPath, SESSIONS_FOLDER, type SessionActor } from "../../sessions/session-doc";
import { withStamp } from "../../sessions/stamp";
import { withWorkspaceLease, type VerifyLease } from "../../workspaces/coordination";
import { readWriterGeneration } from "../writer-contract";
import { writerSessionRefusal } from "../writer-state";
import { applyBoardDecision } from "./board-decision";
import { bindBoardInvocation, type BoardBinding } from "./board-invocation";
import { clearQueue } from "./field-request-guard";
import type { RestartCatalogs } from "./installed-restart";
import { bindBoardWriter } from "./paired-board-writer";
import { unclaimed } from "./phase-structure-source";
import { draftSource, parseApply, planRoute } from "./plan-draft";

type Writer = Extract<Awaited<ReturnType<typeof bindBoardWriter>>, { ok: true }>;
type Request = { spec: string; file: string; proposedAt: string };
type Operation = { request: Request; attempt?: PlanAttempt };
const instruction = ({ spec, file }: Request) => instructionText(["plan", "apply", spec, "--file", file]);
type Outcome = { kind: "question"; finalAnswer: string }
  | { kind: "applied"; sha: string; author: SessionActor; planVersion: number; ended?: string; progress: "created" | "pending"; line: string };
const blocked = { ok: false, reason: "Verify the new spec, draft, active writer and published board. Repeat the preview." } as const;
const existing = { ok: false, reason: "This spec already has a board plan. Use a reviewed phase edit instead." } as const;
const invalid = { ok: false, reason: "Check draft fields, phase files and dependencies. A new plan requires progress.md to be absent." } as const;
const answer = "Yes, create this board plan";
const digest = (input: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(input), "hex");

async function creationTarget(writer: Writer, spec: string, attempt?: PlanAttempt) {
  const { git, scope: { own } } = writer;
  const branch = git.out(["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]);
  if (!branch.ok || !branch.value.startsWith("origin/")) return blocked;
  const defaultBranch = branch.value.slice(7);
  const base = await boardBase(git, defaultBranch, "a new plan");
  if (!base.ok) return base;
  const main = base.value.tip;
  const port = gitRecordPort(git);
  const live = port?.fetchTip();
  if (!port || !live || "reason" in live || (attempt && (live.kind !== "at" || live.sha !== (attempt.ended ?? attempt.sha)))) return blocked;
  const tip = attempt?.base ?? live;
  const view = openRecordView(port, tip);
  if (!view.ok || (tip.kind === "at" && !isDeepStrictEqual(view.value.doc(META_PATH), { layout: RECORD_LAYOUT }))) return blocked;
  const paths = view.value.paths();
  if (paths.some(path => path.startsWith("specs/" + spec + "/"))) return existing;
  const actor = sessionDocPath(own);
  if (view.value.version(actor) || paths.some(path => path.startsWith(SESSIONS_FOLDER)
    && (readSessionDoc(view.value.doc(path)).doc?.spec ?? spec) === spec)) return blocked;
  return { ok: true, defaultBranch, main, base, port, tip, view, actor } as const;
}

async function prepareSource(bound: BoardBinding, writer: Writer, operation: Operation, verifyLease: VerifyLease) {
  const { request, attempt } = operation;
  const { git, scope, bound: deps } = writer;
  const { cwd, common, holder, own } = scope;
  const { active, pin } = bound;
  const { spec, proposedAt } = request;
  const at = new Date(proposedAt);
  if (at > deps.now() || at.toISOString() !== proposedAt || !bound.current()) return blocked;
  const context = { projectDir: cwd, own, runner: deps.runner, installations: deps.installations, inspectCandidate: deps.inspectCandidate, verifyLease };
  const generation = readWriterGeneration(context);
  if (!generation.ok) return generation;
  const session = sessionBinding(context, generation.value, deps);
  const target = await creationTarget(writer, spec, attempt);
  if (!target.ok) return target;
  const { defaultBranch, main, base, port, tip, view, actor } = target;
  const stamp = { joinedAt: isoTimestamp(at), joinedFrom: pin.head };
  const input = { cwd, git, main, projectDir: base.value.projectDir, who: holder.user };
  const source = draftSource(input, request, stamp);
  if (!source) return invalid;
  const facts = sessionFactsOf(git, own, treeFolder(git, cwd), holder.host);
  if (!facts?.branch || facts.who !== holder.user || "refs/heads/" + facts.branch !== pin.branch) return blocked;
  const intent = withStamp(newSpecPlan(source.prepared, "plan", () => {}), () => facts, at)(view.value);
  if (!("ops" in intent)) return blocked;
  const preview = planWrites(view.value, intent.ops, validateRecordDoc, intent.alongside);
  if (source.prepared.spec.planVersion !== 1 || preview.kind !== "planned" || !preview.versions[actor]) return blocked;
  const verify = () => {
    if (!bound.current() || !clearQueue(common) || !unclaimed(git, spec) || !session.verifyLease().ok
      || !verifyJoinRefs(git, { originKey: pin.originKey, defaultBranch }, main).ok
      || !isDeepStrictEqual(source.pin, draftSource(input, request, stamp)?.pin)
      || !isDeepStrictEqual(facts, sessionFactsOf(git, own, treeFolder(git, cwd), holder.host))) return blocked;
    return verifyLease();
  };
  const current = async () => {
    const snapshot = await deps.refreshSessions();
    return snapshot.ok && !writerSessionRefusal(git, { projectDir: cwd, own, sources: session.sources, snapshot: snapshot.value, rollback: false })
      && (await active.refresh()).ok && verify().ok;
  };
  const changes = tip.kind === "absent"
    ? [{ path: META_PATH, text: serializeDoc({ layout: RECORD_LAYOUT }) }, ...preview.changes] : preview.changes;
  const options = { validate: validateRecordDoc, boardSession: { ...session, verifyLease: verify } };
  return { ok: true, current, verify, source, actor, options, port, tip, changes, preview, facts, at,
    generation: generation.value, defaultBranch, main } as const;
}

async function prepare(bound: BoardBinding, writer: Writer, operation: Operation, verifyLease: VerifyLease) {
  const { request, attempt } = operation;
  const prepared = await prepareSource(bound, writer, operation, verifyLease);
  if (!prepared.ok) return prepared;
  const { generation, source, tip, main, changes, defaultBranch, port, current } = prepared;
  const { holder, cwd } = bound;
  const pin = attempt ? { ...bound.pin, originalTurn: attempt.originalTurn, binding: attempt.binding } : bound.pin;
  const { scope } = writer;
  const { spec, file } = request;
  const key = digest([pin, { ...scope, selectionId: pin.originalTurn }, generation, request, source.pin, tip, main, changes]);
  const render = (legacy: boolean, exact = true) => [
    "Create the board plan for " + spec + " as " + JSON.stringify(holder.user) + " in " + JSON.stringify(cwd) + "?",
    "Draft " + JSON.stringify(file) + (exact ? " at " + source.pin.digest : "") + ". Checkout " + pin.branch + " at " + pin.head + ".",
    "Board " + (tip.kind === "at" ? tip.sha : "new") + " · origin/" + defaultBranch + " " + main + (legacy ? " · Proposal " + key.slice(0, 16) : ""),
    "After an interruption, use reconcile plan in this reply or reconcile plan " + pin.originalTurn + " in a fresh create turn.",
    "Publish the records below in one batch and end only the new temporary registration. All tasks and gates remain open.",
    "Create only " + JSON.stringify(source.pin.path) + " locally. Leave the branch and index untouched. The stub will contain\n" + source.stub,
    ...changes.map(change => change.path + "\n" + change.text),
    exact ? 'Reply exactly "' + answer + '" to confirm.' : "Does this plan look right? Create it or suggest changes.",
  ].join("\n\n");
  const receiptFor = (text: string) => JSON.stringify({ request, fingerprint: digest([key, text]) });
  const saved = attempt?.receipt ?? bound.saved;
  const question = [render(true), render(false)].find(text => saved === receiptFor(text)) ?? render(false, false);
  const receipt = receiptFor(question);
  const live = attempt ? { kind: "at", sha: attempt.ended ?? attempt.sha } : tip;
  if (Buffer.byteLength(question) > 65536 || !isDeepStrictEqual(port.fetchTip(), live) || !await current()) return blocked;
  return { ...prepared, question, receipt };
}

type Prepared = Extract<Awaited<ReturnType<typeof prepare>>, { ok: true }>;
const uncertain = { ok: false, reason: "Plan publication unconfirmed. Preserve the receipt. Reconcile the original approval without sending again." } as const;

function witnessed(bound: BoardBinding, prepared: Prepared, attempt: PlanAttempt) {
  const { port, changes, actor, facts, receipt } = prepared;
  return receipt === attempt.receipt && isDeepStrictEqual(readAttempt(bound, attempt.originalTurn), attempt)
    && verifyAttempt(bound.git, port, attempt, { changes, actor, who: facts.who })
    && isDeepStrictEqual(port.fetchTip(), { kind: "at", sha: attempt.ended ?? attempt.sha })
    && prepared.verify().ok && isDeepStrictEqual(readAttempt(bound, attempt.originalTurn), attempt);
}

async function finish(bound: BoardBinding, prepared: Prepared, attempt: PlanAttempt): Promise<Result<Outcome>> {
  const { current, verify, source, actor, options, port, receipt, preview } = prepared;
  const { sha } = attempt;
  const { ref, host } = prepared.facts;
  const publication = { sha, author: { ref, host }, planVersion: source.prepared.spec.planVersion };
  let ended = attempt.ended;
  const pending = () => ({ ok: true, value: { kind: "applied", ...publication, ended, progress: "pending",
    line: "Plan published at " + sha + ". Do not repeat plan apply. Verify " + source.pin.path
      + (ended ? " and the registration end at " + ended : " and the temporary registration " + actor) + "." } } as const);
  try {
    if (!ended) {
      const version = preview.versions[actor];
      if (!version || !await current() || !witnessed(bound, prepared, attempt)) return pending();
      const tip = { kind: "at", sha } as const;
      const once = approvedRecordPort(recordAttempt(port, bound, receipt, attempt), {
        tip, changes: [{ path: actor, text: undefined }], current: () => verify().ok,
        queueMatches: () => clearQueue(bound.common),
      });
      const closed = await writeRecord(once, fresh => fresh.version(actor) === version
        ? { ops: [{ op: "delete", path: actor, ifVersion: version }], message: "record: session ended after plan creation" }
        : { refused: blocked.reason }, options);
      if (closed.kind !== "landed") return pending();
      ended = closed.tip;
    }
    if (!await current() || !witnessed(bound, prepared, { ...attempt, ended })
      || !createExclusive(source.progress, source.stub, crypto.randomUUID())) return pending();
    return { ok: true, value: { kind: "applied", ...publication, ended, progress: "created",
      line: "Plan published. Commit and publish the phase files and " + source.pin.path + " separately." } };
  } catch { return pending(); }
}

async function apply(bound: BoardBinding, writer: Writer, operation: Operation, verifyLease: VerifyLease): Promise<Result<Outcome>> {
  const prepared = await prepare(bound, writer, operation, verifyLease);
  if (!prepared.ok) return prepared;
  const { request, attempt } = operation;
  const { question, receipt, source, options, port, tip, changes, facts, at, generation } = prepared;
  if (attempt) {
    const approval = { spec: request.spec, instruction: instruction(request), question, reply: answer };
    if (!await approvedCreation(bound, attempt, approval) || !witnessed(bound, prepared, attempt)) return uncertain;
    return finish(bound, prepared, attempt);
  }
  const direct = !bound.saved && bound.active.selectionId === bound.pin.originalTurn && bound.active.matchesRequest(instruction(request));
  if (!bound.saved && !direct) return createExclusive(bound.file, receipt, crypto.randomUUID())
    ? { ok: true, value: { kind: "question", finalAnswer: question } } : blocked;
  const reply = direct ? undefined : await bound.active.readReply?.();
  const approved = () => !!reply && !!planningIntent("create", reply, request.spec)
    && receipt === bound.saved && bound.active.matchesAnswer(reply)
    && bound.active.matchesQuestion(question);
  const decision = { action: "apply", spec: request.spec, draft: source.draft, guide: source.guide, head: bound.pin.head } as const;
  const target = { generation, planVersion: null, expectedTip: tip.kind === "at" ? tip.sha : null };
  const sent = await applyBoardDecision(target, decision, async scope => {
    if (!isDeepStrictEqual(scope.changes, changes) || (!direct && !approved())
      || !(await bound.active.refresh()).ok || !bound.consume(direct ? receipt : undefined)) return blocked;
    return { ok: true, value: true };
  }, { cwd: bound.cwd, common: bound.common, env: writer.bound.env, generation, port: recordAttempt(port, bound, receipt, undefined, reply), facts,
    boardSession: options.boardSession, now: () => at, verifySource: verifyLease });
  if (sent.kind !== "landed") return uncertain;
  const saved = readAttempt(bound);
  return saved && saved.sha === sent.tip ? finish(bound, prepared, saved) : uncertain;
}

export async function runPlanApply(argv: readonly string[], readers?: RestartCatalogs): Promise<Result<Outcome>> {
  try {
    const route = planRoute(argv);
    if (!route) return blocked;
    const { start, confirm, reconcile, prior } = route;
    const restoring = reconcile && !prior;
    const opening = restoring && await bindBoardInvocation("question", readers, true);
    const bound = opening && readAttempt(opening) ? opening : await bindBoardInvocation(confirm && !prior ? "reply" : "question", readers);
    if (!bound || (confirm && !prior && !bound.saved)) return blocked;
    const attempt = reconcile ? readAttempt(bound, prior) : undefined;
    if (reconcile && !attempt) return uncertain;
    const saved = parseJson(attempt?.receipt ?? bound.saved ?? "");
    const request = confirm && isRecord(saved) ? saved.request : { ...start, proposedAt: new Date().toISOString() };
    if (!isRecord(request) || typeof request.spec !== "string" || typeof request.file !== "string" || typeof request.proposedAt !== "string") return blocked;
    const { spec, file, proposedAt } = request;
    if (!parseApply(["plan", "apply", spec, "--file", file])) return blocked;
    const selected = prior ? "reconcile plan " + spec : instruction({ spec, file, proposedAt });
    const scoped = bound.active.matchesRequest(selected);
    const creating = bound.active.matchesRequest("create " + spec);
    if (attempt) {
      if (attempt.originalTurn === attempt.replyTurn ? !scoped : !creating) return blocked;
    } else if (!creating && !(start && scoped)) return blocked;
    const writer = await bindBoardWriter(bound.input, ["spec"], bound.deps);
    if (!writer.ok || writer.scope.selectionId !== bound.active.selectionId || bound.common !== writer.scope.common
      || !isDeepStrictEqual(bound.holder, writer.scope.holder)) return blocked;
    return await withWorkspaceLease(bound.cwd, bound.deps.runner, lease => apply(bound, writer, { request: { spec, file, proposedAt }, attempt }, lease));
  } catch { return blocked; }
}

if (import.meta.main) {
  const result = await runPlanApply(Bun.argv.slice(2));
  console.log(JSON.stringify(result));
  if (!result.ok) process.exitCode = 1;
}
