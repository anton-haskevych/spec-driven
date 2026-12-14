import { realpathSync } from "node:fs";
import { hostname } from "node:os";
import { isAbsolute, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { sameHolder } from "../../claims/remote-payload";
import { previewOwnership, type OwnershipDeps } from "../../commands/managed-ownership";
import { isPhaseId } from "../../context/request";
import { runnerName, stateDirIn } from "../../core/git";
import { isOffered } from "../../core/people";
import { resolveSpec } from "../../core/spec-folders";
import { SPEC_NAME } from "../../launch/title";
import { loadSettings } from "../../playbook/settings";
import { laneOf, specLayout } from "../../pr/groups";
import { prepareManagedLane, type LaneRequest, type LaneReview } from "../../publish/managed-lane";
import { treeFolder } from "../../sessions/facts";
import { readSessionDoc, sameActor, sessionDocPath } from "../../sessions/session-doc";
import { sameSession } from "../identity";
import { verifyWriter } from "../writer-contract";
import { writerSessionRefusal } from "../writer-state";
import { bindBoardInvocation, boardWriterSelection, type BoardBinding } from "./board-invocation";
import { inspectCandidate } from "./candidate";
import { clearQueue } from "./field-request-guard";
import { installedSelection } from "./installed-selection";
import type { BoardReaders } from "./board-host";
import type { LaneCommands } from "../../publish/managed-lane-checks";
import { laneAttemptFile } from "../../publish/managed-lane-attempt";
import { noOtherPublication } from "./pre-send-recovery";
import { readEntry } from "./managed-entry-intent";
import { installedPair } from "./ownership-entry";

export type LaneReaders = BoardReaders & { lane: { origin: string; entryTurn: string; commands: LaneCommands } };
export const hash = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");
export const answer = "Yes, prepare the local merge";
const blocked = { ok: false, reason: "Check the selected lane, current reservation, and installation before preparing merge-back." } as const;

export function laneRequest(argv: readonly string[], action: "merge-back" | "publish-lane" | "release" = "merge-back") {
  if (!Array.isArray(argv)) return;
  const reply = argv[0] === "reply";
  const [command, spec, ...extra] = reply ? argv.slice(1) : argv;
  if (command === action && typeof spec === "string" && spec.length <= 255 && SPEC_NAME.test(spec) && !extra.length) return { spec, reply };
}

async function laneOwner(bound: BoardBinding, origin: string, release?: string) {
  const { cwd, common, holder, input, git, deps } = bound;
  const selected = await boardWriterSelection(bound);
  if (!selected || input.executionPath !== join(selected.selection.codexRoot, "skills/spec/SKILL.md")) return;
  const { selection, generation } = selected;
  const installed = installedPair(selection);
  const live = await deps.readers(cwd, "codex");
  if (!installed.ok || !live.ok || live.value.common !== common || !sameHolder(holder, live.value.holder)
    || !sameSession(selection.own, live.value.own)) return;
  const installations = installed.value;
  const { own } = selection;
  const sources = installations.map(row => row.source);
  const current = () => {
    const actor = runnerName(git);
    const destination = git.out(["remote", "get-url", "--all", "origin"]);
    return process.env.GIT_ALLOW_PROTOCOL === "file" && destination.ok && isAbsolute(destination.value)
      && realpathSync(destination.value) === origin && noOtherPublication(common, undefined, release)
      && actor.ok && actor.value === holder.user && hostname() === holder.host && bound.current() && clearQueue(common);
  };
  if (!current()) return;
  const ownership: OwnershipDeps = {
    own, holder, runner: deps.runner, now: () => new Date().toISOString(),
    verifyWriter: verifyLease => current()
      ? verifyWriter({ projectDir: cwd, runner: deps.runner, own, installations, inspectCandidate, verifyLease }, generation) : blocked,
    async read() {
      const read = await live.value.read();
      if (!read.ok || !(await bound.active.refresh()).ok || !current()
        || writerSessionRefusal(git, { projectDir: cwd, own, sources, snapshot: read.value.snapshot, rollback: false })) return blocked;
      return read;
    },
  };
  const verified = async () => {
    const fresh = await installedSelection(input, undefined, bound.catalogs);
    return fresh.ok && isDeepStrictEqual(fresh.value, selection) && (await bound.active.refresh()).ok && current();
  };
  return { ownership, selection, generation, verified };
}

export async function laneTarget(bound: BoardBinding, spec: string, deps: OwnershipDeps): Promise<LaneRequest | undefined> {
  const { cwd, pin, git } = bound;
  const folder = resolveSpec(cwd, spec);
  if (typeof folder === "string") return;
  const state = await deps.read();
  if (!state.ok) return;
  const { plans, base, documents } = state.value;
  const { record } = plans;
  const plan = plans.joined(spec);
  if (!plan?.spec.specBranch || plans.pending || record.kind !== "read" || !record.live || record.view.tip.kind !== "at"
    || !isOffered(plan.spec.owner, deps.holder.user)) return;
  const stamp = readSessionDoc(record.view.doc(sessionDocPath(deps.own))).doc;
  if (!stamp?.branch || stamp.mode !== "execute" || stamp.spec !== spec || stamp.who !== deps.holder.user
    || stamp.planVersion !== plan.spec.planVersion || stamp.tree !== treeFolder(git, cwd)
    || !sameActor(stamp, { ref: deps.own, host: deps.holder.host }) || pin.branch !== "refs/heads/" + stamp.branch) return;
  const group = laneOf(specLayout(plans.state(folder), plan.spec.specBranch), stamp.branch);
  const held = documents.filter(({ claim }) => claim.spec === spec && claim.workspace === cwd
    && claim.branch === stamp.branch && sameSession(claim.ref, deps.own) && isPhaseId(claim.phase));
  if (!group || held.length !== 1) return;
  const phase = held[0]!.claim.phase;
  const expected = await previewOwnership(cwd, { action: "release", spec, phase }, deps);
  if (!expected.ok || expected.value.originKey !== pin.originKey || !expected.value.remote || !expected.value.local) return;
  return { spec, phase, group, head: pin.head, expected: expected.value, recordHead: record.view.tip.sha,
    defaultBranch: base.branch, docs: loadSettings(cwd).docs };
}

export function laneQuestion(request: LaneRequest, review: LaneReview, cwd: string, digest: string) {
  return [
    "Prepare " + request.spec + " phase " + request.phase + " on " + JSON.stringify(review.branch) + " in " + JSON.stringify(cwd) + "?",
    "Merge the spec branch " + JSON.stringify(review.specBranch) + " at " + review.tips.spec
      + " and " + JSON.stringify(request.defaultBranch) + " at " + review.tips.main + ".",
    "Author " + JSON.stringify(request.expected.remote?.holder.user) + ". Incoming lane " + (review.tips.lane ?? "absent") + ".",
    "Original HEAD " + review.head + ". Candidate " + review.candidate + ". Resulting tree " + review.tree + ".",
    "Changed paths " + JSON.stringify(review.changes),
    "Checks still required " + JSON.stringify(review.gates),
    "Keep the claim. No push, publication or check execution.",
    "Reply exactly “" + answer + "” to continue.",
    "Local merge review " + digest,
  ].join("\n");
}

export async function laneActor(stage: "question" | "reply", spec: string, command: string, readers: LaneReaders,
  release?: (common: string, attempt: string) => string | undefined) {
  if (!readers?.board || !readers.lane?.entryTurn || !readers.lane.origin || process.env.GIT_ALLOW_PROTOCOL !== "file"
    || typeof spec !== "string" || !SPEC_NAME.test(spec)) return;
  const bound = await bindBoardInvocation(stage, readers);
  if (!bound || !bound.active.matchesRequest(command) || !bound.current()) return;
  const { active, pin, common } = bound;
  if (!active.binding || !active.originalTurn || !active.selectionId
    || (active.originalTurn === active.selectionId) !== (stage === "question")) return;
  const attempt = laneAttemptFile(common, pin.branch.slice("refs/heads/".length));
  const writer = await laneOwner(bound, readers.lane.origin, release?.(common, attempt));
  if (!writer) return;
  const { selectionId, ...pair } = writer.selection;
  const { originKey, branch, floor, socket } = pin;
  const scope = { pair, generation: writer.generation, holder: bound.holder, originKey, branch, floor, socket };
  const fileFor = (head: string) => stateDirIn(common, "prepared-lane-" + hash([branch, head]) + ".json");
  return { bound, ...writer, scope, fileFor, attempt };
}

export async function bindLane(stage: "question" | "reply", spec: string, action: "merge-back" | "publish-lane",
  readers: LaneReaders) {
  const actor = await laneActor(stage, spec, action + " " + spec, readers);
  if (!actor) return;
  const request = await laneTarget(actor.bound, spec, actor.ownership);
  if (request) return { ...actor, request };
}

export type LaneWriter = NonNullable<Awaited<ReturnType<typeof bindLane>>>;

export function localDecision(writer: LaneWriter, review: LaneReview, date: string, turn: { binding: string; turnId: string }) {
  const request = { ...writer.request, head: review.head, mergeDate: date };
  const digest = hash([writer.scope, request, review, turn.binding, turn.turnId]);
  const question = laneQuestion(request, review, writer.bound.cwd, digest);
  return { question, text: JSON.stringify({ action: "merge-back", date, digest }) };
}

export async function runLaneRequest(argv: readonly string[], readers?: LaneReaders) {
  const command = laneRequest(argv);
  if (!command || command.reply || !readers) return blocked;
  const writer = await bindLane("question", command.spec, "merge-back", readers);
  if (!writer) return blocked;
  const free = () => [writer.attempt, writer.attempt + ".scope", writer.attempt + ".sending"]
    .every(path => readEntry(path) === undefined);
  if (!free()) return blocked;
  const prepared = await prepareManagedLane(writer.bound.cwd, writer.request, writer.ownership,
    async () => await writer.verified() && free());
  if (!prepared.ok) return prepared;
  const { request: { head }, gates: checks } = prepared.value;
  return { ok: true, value: { kind: "prepared", head, checks, claim: "retained", published: false } } as const;
}
