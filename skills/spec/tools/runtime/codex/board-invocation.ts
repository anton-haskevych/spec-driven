import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { changeIfUnchanged, createExclusive } from "../../claims/atomic-file";
import { claimOriginKey } from "../../claims/managed-store";
import { fullCommit } from "../../core/commit";
import { isRecord } from "../../core/frontmatter";
import { gitAt, stateDirIn } from "../../core/git";
import { parseJson } from "../../core/json";
import { NETWORK } from "../../core/remote-push";
import type { Result } from "../../core/result";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { planInstruction, needsPlanDecision } from "../../plan/instruction";
import { readWritablePlan } from "../../plan/state-source";
import { gitRecordPort } from "../../record/ref";
import { openRecordView } from "../../record/view";
import { CLAUDE_CODE_SOURCE } from "../../sessions/own";
import { withWorkspaceLease } from "../../workspaces/coordination";
import { sameSource } from "../identity";
import { readWriterGeneration } from "../writer-contract";
import { boardHost, type BoardReaders } from "./board-host";
import { noOutstandingWrites, finishBoardSession, rememberBoardSession } from "./board-end";
import { proposal } from "./board-invocation-question";
import { resolveEdit } from "./board-invocation-target";
import { inspectCandidate } from "./candidate";
import { nativeJoinSource, type JoinedPublication } from "./completed-join";
import type { RestartCatalogs } from "./installed-restart";
import { installedSelection, type InstalledSelection } from "./installed-selection";
import { readEntry } from "./managed-entry-intent";
import { installedPair } from "./ownership-entry";
import { previewPairedPlan, runPairedPlan, type PairedPlan } from "./paired-plan";
import { unclaimed } from "./phase-structure-source";
import { structureEdit, validNativeRequest, type NativeBoardRequest as BoardRequest } from "./phase-structure";
import { writerInstance } from "./writer-instance";

const stale = { ok: false, reason: "Verify the active board request, installed writers and current plan before continuing." } as const;
const declined = { ok: false, reason: "The immediate reply must confirm this exact board change." } as const;
const digest = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");

export function boardProposalFile(common: string, own: InstalledSelection["expectedOwn"], turn: string) {
  return join(common, "spec-driven-board-proposal-" + digest([own, turn]) + ".json");
}

export function spentBoardProposal(receipt: string, selectionId: string) {
  return JSON.stringify({ spent: digest([receipt, selectionId]) });
}

export async function bindBoardInvocation(stage: "question" | "reply", readers?: RestartCatalogs | BoardReaders, reconcile = false) {
  const assets = inspectCandidate(join(import.meta.dir, "../../../../.."));
  if (!assets.ok) return;
  const { root, revision } = assets.value;
  const observed = await boardHost(readers);
  if (!observed) return;
  const { host, deps, catalogs } = observed;
  const cwd = host.cwd();
  const socket = host.socket();
  const native = await deps.readers(cwd, "codex");
  if (!native.ok) return;
  const { own, common } = native.value;
  const capture = await host.capture({ cwd, expectedOwn: own, revision }, stage, catalogs?.codex);
  if (!capture.ok) return;
  const active = capture.value;
  const { executionPath, originalTurn, binding } = active;
  const canonical = executionPath === join(root, "skills/spec/SKILL.md");
  if (!canonical && executionPath !== join(root, "skills/spec-update/SKILL.md")) return;
  const git = gitAt(cwd, deps.runner);
  const origin = claimOriginKey(git);
  const head = git.out(["rev-parse", "--verify", "HEAD"]);
  const branch = git.out(["symbolic-ref", "-q", "HEAD"]);
  if (!origin.ok || !origin.value || !head.ok || !fullCommit(head.value) || !branch.ok) return;
  const floor = stateDirIn(common, "writer-floor.json");
  const pin = { binding, originalTurn, originKey: origin.value, head: head.value, branch: branch.value, socket, floor: writerInstance(floor) };
  const file = boardProposalFile(common, own, originalTurn);
  const saved = stage === "reply" || reconcile ? readEntry(file) : undefined;
  let expected = saved;
  const current = () => host.cwd() === cwd && isDeepStrictEqual(claimOriginKey(git), origin)
    && isDeepStrictEqual(git.out(["rev-parse", "--verify", "HEAD"]), head)
    && isDeepStrictEqual(git.out(["symbolic-ref", "-q", "HEAD"]), branch)
    && isDeepStrictEqual(host.socket(), pin.socket)
    && isDeepStrictEqual(writerInstance(floor), pin.floor) && readEntry(file) === expected;
  const input = boardSelection({ cwd, revision, expectedOwn: own, executionPath }, active.refresh.bind(active), current);
  const explicit = (request: BoardRequest) => {
    const text = planInstruction(request, !canonical);
    return text && active.matchesRequest(text) ? text : undefined;
  };
  const accepts = (request: BoardRequest) => !!explicit(request)
    || (request.action !== "join" && active.matchesRequest((canonical ? "update " : "") + request.spec));
  const consume = (opening?: string) => {
    const proposal = stage === "question" ? opening : saved;
    if (reconcile || !proposal || (stage === "reply" && opening !== undefined)) return false;
    const spent = spentBoardProposal(proposal, active.selectionId);
    if (!current() || !changeIfUnchanged(file, saved, spent)) return false;
    expected = spent;
    return current();
  };
  return { cwd, common, holder: native.value.holder, input, git, pin, file, saved, active, accepts, explicit, consume, current, deps, catalogs,
    history: () => host.history?.([...pin.socket]) };
}

function boardSelection(input: Omit<InstalledSelection, "read">,
  refresh: BoardBinding["active"]["refresh"], current: () => boolean): InstalledSelection {
  return {
    ...input,
    async read(dir, source, signal) {
      if (dir !== input.cwd || signal.aborted || !current()) return stale;
      const snapshot = { cwd: input.cwd, source, state: "complete" } as const;
      if (sameSource(source, CLAUDE_CODE_SOURCE)) return { ok: true, value: { ...snapshot, sessions: [] } };
      if (!sameSource(source, LOCAL_CODEX)) return stale;
      const row = await refresh(signal);
      return row.ok && current() ? { ok: true, value: { ...snapshot, sessions: [row.value] } } : stale;
    },
  };
}

type Bound = NonNullable<Awaited<ReturnType<typeof bindBoardInvocation>>>;
export type BoardBinding = Bound;

export async function boardWriterSelection(bound: Bound) {
  const { input, cwd } = bound;
  const selected = await installedSelection(input, undefined, bound.catalogs);
  if (!selected.ok || selected.value.selectionId !== bound.active.selectionId) return;
  const pair = installedPair(selected.value);
  if (!pair.ok) return;
  const floor = await withWorkspaceLease(cwd, bound.deps.runner, async verifyLease =>
    readWriterGeneration({ projectDir: cwd, runner: bound.deps.runner, own: input.expectedOwn, installations: pair.value, inspectCandidate, verifyLease }));
  if (!floor.ok || !bound.current()) return;
  return { generation: floor.value, selection: selected.value };
}

async function target(bound: Bound, request: BoardRequest): Promise<PairedPlan | undefined> {
  if (!bound.accepts(request) || !bound.current()) return;
  const writer = await boardWriterSelection(bound);
  if (!writer) return;
  const { generation } = writer;
  const { git, pin } = bound;
  const port = gitRecordPort(git);
  const tip = port?.fetchTip();
  if (!port || !tip || "reason" in tip) return;
  if (request.action === "join") {
    const branch = git.out(["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]);
    const head = git.out(["ls-remote", "origin", "HEAD"], NETWORK);
    if (!branch.ok || !branch.value.startsWith("origin/") || !head.ok) return;
    const main = head.value.split("\t")[0];
    if (!main || !fullCommit(main) || head.value !== main + "\tHEAD") return;
    return { action: "join", spec: request.spec, generation, originKey: pin.originKey,
      main, defaultBranch: branch.value.slice(7), expectedTip: tip.kind === "at" ? tip.sha : null };
  }
  if (tip.kind !== "at") return;
  if (request.action === "phase") {
    const edit = structureEdit(request.args);
    if (edit && edit.intent.spec === request.spec) return { action: "plan", generation, expectedTip: tip.sha, ...edit };
    return;
  }
  const view = openRecordView(port, tip);
  const plan = view.ok && readWritablePlan(view.value, request.spec);
  if (plan) return resolveEdit(request, plan, generation, tip.sha);
}

async function begin(input: BoardRequest, readers?: RestartCatalogs, completedJoin?: true) {
  const request = structuredClone(input);
  if (!validNativeRequest(request)) return;
  const bound = await bindBoardInvocation("question", readers);
  if (!bound) return;
  const operation = await target(bound, request);
  if (!operation) return;
  const proposedAt = new Date().toISOString();
  const deps = { ...bound.deps, proposedAt, completedJoin: completedJoin ?? nativeJoinSource(bound, operation),
    structure: request.action === "phase" ? { request, current: bound.current } : undefined };
  return { request, bound, operation, proposedAt, deps };
}

type Opening = NonNullable<Awaited<ReturnType<typeof begin>>>;

async function preview({ request, bound, operation, proposedAt, deps }: Opening): Promise<Result<string>> {
  const plan = await previewPairedPlan(bound.input, operation, deps);
  if (!plan.ok) return plan;
  const draft = proposal(bound, plan.value, request, proposedAt);
  if (!draft || !(await bound.active.refresh()).ok || !bound.current()
    || !createExclusive(bound.file, draft.receipt, crypto.randomUUID())) return stale;
  return { ok: true, value: draft.question };
}

export async function prepareBoardInvocation(input: BoardRequest, readers?: RestartCatalogs, completedJoin?: true) {
  try {
    const opening = await begin(input, readers, completedJoin);
    return opening ? await preview(opening) : stale;
  } catch { return stale; }
}

export async function startBoardInvocation(input: BoardRequest, readers?: RestartCatalogs) {
  const opening = await begin(input, readers);
  if (!opening) return stale;
  const { request, bound, operation, proposedAt, deps } = opening;
  const instruction = bound.explicit(request);
  if (!instruction || needsPlanDecision(request)) return preview(opening);
  if (bound.active.selectionId !== bound.pin.originalTurn || !noOutstandingWrites(bound).ok) return stale;
  const result = await publish(bound, operation, request, proposedAt, deps, instruction);
  const joined = result.ok && result.value.kind === "joined" ? { sha: result.value.sha, main: result.value.main } : undefined;
  const end = result.ok && result.mayEnd ? await finishBoardSession(bound, joined).catch(() => undefined) : undefined;
  return { result, end };
}

async function publish(bound: Bound, operation: PairedPlan, request: BoardRequest, proposedAt: string,
  deps: Opening["deps"], instruction?: string): Promise<Awaited<ReturnType<typeof runPairedPlan>> & { mayEnd?: boolean }> {
  let evidence: Parameters<typeof rememberBoardSession>[3] | undefined;
  const result = await runPairedPlan(bound.input, operation, async scope => {
    const draft = proposal(bound, scope, request, proposedAt);
    if (!draft || !(await bound.active.refresh()).ok) return declined;
    if (instruction) {
      if (!bound.active.matchesRequest(instruction) || !unclaimed(bound.git, request.spec) || !bound.consume(draft.receipt)) return stale;
      evidence = { instruction, completedJoin: !!scope.completedJoin };
    } else {
      if (draft.receipt !== bound.saved || !bound.active.matchesQuestion(draft.question)
        || !bound.active.matchesAnswer(draft.answer) || !bound.consume()) return declined;
      evidence = draft.question;
    }
    return { ok: true, value: true };
  }, deps);
  if (!result.ok || !evidence || (result.value.kind !== "joined" && result.value.kind !== "landed")) return result;
  const mayEnd = await rememberBoardSession(bound, operation, result.value.sha, evidence);
  return { ...result, mayEnd };
}

export async function confirmBoardInvocation(readers?: RestartCatalogs, completedJoin?: true): ReturnType<typeof publish> {
  try {
    const bound = await bindBoardInvocation("reply", readers);
    if (!bound?.saved) return stale;
    const saved = parseJson(bound.saved);
    if (!isRecord(saved) || !validNativeRequest(saved.request) || typeof saved.proposedAt !== "string") return stale;
    const { proposedAt, request } = saved;
    const operation = await target(bound, request);
    if (!operation) return stale;
    return await publish(bound, operation, request, proposedAt, { ...bound.deps, proposedAt,
      completedJoin: completedJoin ?? nativeJoinSource(bound, operation),
      structure: request.action === "phase" ? { request, current: bound.current } : undefined });
  } catch { return stale; }
}

export async function endBoardInvocation(readers?: RestartCatalogs, completedJoin?: true | JoinedPublication) {
  try {
    const bound = await bindBoardInvocation("reply", readers);
    if (!bound?.saved) return stale;
    return await finishBoardSession(bound, completedJoin);
  } catch { return stale; }
}
