import { isDeepStrictEqual } from "node:util";
import { fullCommit } from "../../core/commit";
import { isRecord } from "../../core/frontmatter";
import { noteBody } from "../../core/handoff-note";
import { phaseInFlightFile } from "../../core/in-flight";
import { phaseDocPath } from "../../plan/kinds";
import { attempt } from "./file-bindings";
import type { ClaudeHandoffAuthority } from "./paired-handoff";
import type { ClaudeDecision } from "./paired-progress-entry";
import { confirmedPickup, type PickupTranscript } from "./pickup-authority";

type Scope = Parameters<ClaudeHandoffAuthority["authorize"]>[0];
export type StageB = ClaudeDecision<Scope>["stageB"];

const answers = {
  "file-note": "Yes, write the local note",
  handoff: "Yes, publish and hand off",
  publish: "Yes, publish and hand off",
  reconcile: "Yes, reconcile and hand off",
};

function answer(scope: Scope) {
  return scope.action === "handoff" && scope.retry ? "Yes, retry and hand off" : answers[scope.action];
}

function matchesPlan(scope: Scope) {
  const { confirmation: pin, action, receipt: { registration }, path, head, note } = scope;
  const { spec, phase, branch, defaultBranch, docs, originKey } = pin;
  const joined = action === "publish" || action === "reconcile";
  const registered = registration.kind === "registered";
  if (!fullCommit(head) || !noteBody(note) || !originKey || pin.plan !== (joined ? "joined" : "files")) return false;
  if (!joined) {
    const suffix = "docs/specs/" + spec + "/" + phaseInFlightFile(phase);
    if (head === pin.head || (path !== suffix && !path.endsWith("/" + suffix))) return false;
    if (action === "file-note") return true;
  }
  const { history, destination } = scope;
  const { commits, main, board } = history;
  if (history.published !== undefined && (!joined || !fullCommit(history.published) || history.published === pin.head
    || head === pin.head || commits.some(commit => commit.sha === history.published || commit.sha === pin.head))) return false;
  if (!isDeepStrictEqual(destination, { originKey, branch, docs: docs === "main" ? defaultBranch : branch,
    release: true, endRegistration: registered })
    || !fullCommit(main) || (board !== null && !fullCommit(board)) || (registered && !board)
    || (commits.at(-1)?.sha ?? history.published ?? pin.head) !== head
    || commits.some(c => !fullCommit(c.sha) || !c.files.length)) return false;
  if (action === "handoff") return commits.length >= 2 && isDeepStrictEqual(commits.at(-1)?.files, [path]);
  const { operation, recovery, holder, own, selectionId } = scope.board;
  return registered && docs === "main" && path === phaseDocPath(spec, phase) && !history.progress && !scope.featureRetry
    && isDeepStrictEqual(holder, pin.holder) && isDeepStrictEqual(own, pin.own) && selectionId === scope.selectionId
    && operation.action === "note" && operation.spec === spec && operation.phase === phase && operation.note === note
    && operation.generation === scope.generation && operation.expected.originKey === originKey && fullCommit(operation.phaseVersion)
    && (action === "publish" ? !recovery : recovery?.mode === "reconcile" && recovery.head === head && recovery.attempt.commit === board);
}

function publication(scope: Exclude<Scope, { action: "file-note" }>) {
  const { destination, history, confirmation, action } = scope;
  const { main, board, commits, progress } = history;
  const lines = [
    history.published && commits.length ? "Advance origin " + destination.originKey + " on " + JSON.stringify(destination.branch)
      + " from " + history.published + " since pickup " + confirmation.head + ". Send only these new commits."
      : history.published ? "Verify origin " + destination.originKey + " on " + JSON.stringify(destination.branch)
      + " at " + history.published + ". No feature commits will be sent."
      : "Publish to origin " + destination.originKey + " on " + JSON.stringify(destination.branch) + " from pickup " + confirmation.head,
    ...commits.map(c => c.sha + " " + JSON.stringify(c.files)),
    "Docs branch " + JSON.stringify(destination.docs) + ", default branch " + JSON.stringify(confirmation.defaultBranch) + " at " + main + ", board " + (board ?? "absent"),
  ];
  if (action === "handoff") {
    if (scope.retry) lines.push("The previous attempt stopped before sending. Origin still has the original tips. This approves one new send.");
    lines.push("Publish the file note on origin/" + destination.docs + ".");
    if (progress) lines.push("Include task changes in " + JSON.stringify([progress.phase, progress.overview]));
  } else {
    const { operation, recovery } = scope.board;
    lines.push(recovery ? "Reconcile landed board note " + recovery.attempt.commit + " without resending it."
      : "Write the joined note against phase version " + operation.phaseVersion + ".");
  }
  lines.push("Release the claim" + (destination.endRegistration ? " and end registration." : "."));
  return lines;
}

function question(scope: Scope, stageB: StageB, transcript: PickupTranscript, index: number) {
  const { caller: { selectionId, ...caller }, ...proposal } = scope;
  const { request, confirmation: { spec, phase, plan, branch }, head, path, note, action } = proposal;
  const prompt = transcript.turns[index];
  const text = request.replace(/\r?\n$/, "");
  if (!prompt || prompt.text !== text || !selectionId || !scope.selectionId || !matchesPlan(scope)
    || (text !== "handoff " + spec + " " + phase && text !== "handoff " + spec + " phase " + phase)) return;
  const { id, promptId, promptIndex, turnIndex } = prompt;
  // Each invocation has a new capture UUID. The installed selection and all stable caller fields must survive.
  const binding = JSON.stringify([caller, proposal, stageB, transcript.file, id, promptId, promptIndex, turnIndex],
    (_, value: unknown) => isRecord(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : value);
  return [
    "Handoff for " + spec + " phase " + phase + " (" + plan + ") in " + JSON.stringify(caller.cwd),
    "Branch " + JSON.stringify(branch) + " at " + head,
    "Note at " + JSON.stringify(path) + " " + JSON.stringify(note),
    ...(scope.action === "file-note" ? ["Write only the local note. Keep the claim."] : publication(scope)),
    "Reply “" + answer(scope) + "” to approve this step. Other approvals still apply.",
    "Handoff check " + Bun.CryptoHasher.hash("sha256", binding, "hex"),
  ].join("\n");
}

export function handoffQuestion(scope: Scope, stageB: StageB, transcript: PickupTranscript, stage: "question" | "reply" | "handoff") {
  const { turns, file, current } = transcript;
  const { pickup } = stageB;
  const index = turns.length - (stage === "reply" ? 2 : 1);
  const resumed = turns.findIndex(t => t.id === pickup.turn);
  const reply = turns[resumed];
  if (!reply || resumed < 1 || resumed >= index || !reply.final || !isDeepStrictEqual(scope.receipt, stageB.receipt)
    || scope.orientation !== stageB.orientation || pickup.scope.generation !== scope.generation
    || !isDeepStrictEqual(pickup.scope.confirmation, scope.confirmation)
    || !isDeepStrictEqual({ ...pickup.scope.receipt, selectionId: scope.caller.selectionId }, scope.caller)
    || !isDeepStrictEqual(confirmedPickup(pickup.scope, { file, current: reply, previous: turns[resumed - 1] }), pickup)) return;
  if (stage === "handoff") {
    const { spec, phase } = scope.confirmation;
    const text = scope.request.replace(/\r?\n$/, "");
    if (current !== turns[index] || current.final || current.text !== text || !matchesPlan(scope)
      || (text !== "handoff " + spec + " " + phase && text !== "handoff " + spec + " phase " + phase)) return;
    if (scope.action === "handoff" && (scope.retry || scope.noteTurn !== current.id)) return;
    return JSON.stringify([scope, stageB, file, current]);
  }
  const expected = question(scope, stageB, transcript, index);
  if (!expected || (stage === "reply" && (turns[index]?.final !== expected || current.text !== answer(scope)))) return;
  if (scope.action === "handoff") {
    const { retry, ...original } = scope;
    const { noteTurn, history, destination, ...common } = original;
    const work = history.commits.at(-2)?.sha;
    const prior = turns.findIndex(t => t.id === noteTurn);
    if (!work || prior <= resumed + 1 || prior >= index || turns[prior]?.text !== answers["file-note"]) return;
    const local = question({ ...common, action: "file-note", head: work }, stageB, transcript, prior - 1);
    if (!local || turns[prior - 1]?.final !== local) return;
    if (retry) {
      const sent = turns.findIndex(t => t.id === retry.turn);
      if (scope.confirmation.docs !== "main" || sent <= prior + 1 || sent >= index
        || !turns[sent]?.final || turns[sent]?.text !== answers.handoff
        || !/^[a-f0-9]{64}$/.test(retry.fingerprint)
        || !isDeepStrictEqual(retry, { ...attempt(original, retry.turn), fingerprint: retry.fingerprint })) return;
      const approved = question(original, stageB, transcript, sent - 1);
      if (!approved || turns[sent - 1]?.final !== approved) return;
    }
  }
  return expected;
}
