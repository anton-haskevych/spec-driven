import { isDeepStrictEqual } from "node:util";
import type { publicationIntent } from "../../commands/handoff-intent";
import type { HandoffRequest, Publication } from "../../publish/managed-handoff";
import { fullCommit } from "../../core/commit";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import { turnToken } from "./entry-success";
import { readEntry } from "./managed-entry-intent";
import type { PhaseHandoff } from "./handoff-binding";
import { markerAt, noOtherPublication, rejectionDigest, rejectionFile, rememberRejection } from "./pre-send-recovery";
import type { FileHistory } from "./shared-handoff-scope";

type Intent = NonNullable<ReturnType<typeof publicationIntent>>;
type Pin = { binding: string; turnId: string; replyId: string; questionHash: string };
const hash = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");
const initialAnswer = "Yes, publish only";
const retryAnswer = "Yes, retry publication";

export function publicationDecision(s: PhaseHandoff, request: HandoffRequest, history: FileHistory, retry?: string) {
  const { spec, phase, head, docs, note, plan, approvedHeads } = request;
  const { port, target: { branch, defaultBranch } } = s;
  const answer = retry ? retryAnswer : initialAnswer;
  const docsPaths = history.commits.flatMap(c => c.files).filter(path =>
    path === s.path || path === history.progress?.phase || path === history.progress?.overview);
  const prompt = (binding: string, turn: string) => [
    (retry ? "Origin rejected the previous send. Retry " : "Publish ") + spec + " phase " + phase + " from " + JSON.stringify(s.cwd) + "?",
    "Advance origin/" + branch + " from " + approvedHeads?.branch + " to " + head + ".",
    ...history.commits.map(c => c.sha + " " + JSON.stringify(c.files)),
    docs === "main" && plan.kind === "files"
      ? "Publish only " + JSON.stringify([...new Set(docsPaths)]) + " to origin/" + defaultBranch + " from " + history.main + "."
      : "Keep origin/" + defaultBranch + " at " + history.main + ".",
    ...(plan.kind === "joined" ? ["Keep the saved note at " + plan.recordHead + " without resending it."] : []),
    "Handoff note " + JSON.stringify(note),
    "Keep the claim. Reply “" + answer + "” to approve one attempt.",
    "Publication check " + hash([s.binding, request, binding, turn, retry]),
  ].join("\n");
  const question = prompt(port.binding, port.originalTurn);
  const pin = { binding: port.binding, turnId: port.originalTurn, replyId: port.selectionId, questionHash: hash(question) };
  const approved = () => port.originalTurn === pin.turnId && port.selectionId === pin.replyId && port.binding === pin.binding
    && port.matchesRequest("handoff " + spec + " " + phase) && port.matchesQuestion(question) && port.matchesAnswer(answer);
  return { question, pin, approved, prompt, answer };
}

type Decision = ReturnType<typeof publicationDecision>;

function receipt(s: PhaseHandoff, request: HandoffRequest, destination: Publication, pin: Pin) {
  const seal = hash([s.binding, request, destination.publish, pin]);
  return JSON.stringify({ schema: 2, publish: destination.publish, pin, seal });
}

export function reserveDecision(s: PhaseHandoff, request: HandoffRequest, destination: Publication,
  decision: Decision, retry?: { current(): Promise<boolean> }) {
  const file = retry ? s.marker + ".retry" : s.marker;
  const text = receipt(s, request, destination, decision.pin);
  const current = async (intent: Intent) => await s.current() && (!retry || await retry.current())
    && noOtherPublication(s.common, intent.file) && !!markerAt(file) && readEntry(file) === text && decision.approved();
  const rejected = retry ? undefined : rememberRejection(s.common, s.file, decision.pin);
  return { file, text, current, rejected };
}

export async function previousDecision(s: PhaseHandoff, intent: Intent, decision: Decision, retry = false, release?: string) {
  const { port, marker, turn, executionPath, common } = s;
  const file = retry ? marker + ".retry" : marker;
  const text = readEntry(file);
  const identity = markerAt(file);
  const saved = parseJson(text ?? "");
  if (!text || !identity || !isRecord(saved) || !isRecord(saved.pin) || !intent.request.approvedHeads
    || (saved.publish !== undefined && (typeof saved.publish !== "string" || !fullCommit(saved.publish)))) return;
  const prior = () => port.priorApproval?.(turn, decision.answer, true);
  const evidence = await prior();
  if (!evidence?.messages?.question || !evidence.messages.answer || evidence.executionPath !== executionPath || !evidence.binding
    || !turnToken(evidence.turnId) || !turnToken(evidence.replyId) || evidence.turnId === evidence.replyId
    || evidence.requestHash !== hash("handoff " + intent.request.spec + " " + intent.request.phase)) return;
  const { binding, turnId, replyId, questionHash } = evidence;
  if ([turnId, replyId].some(id => [turn, port.originalTurn, port.selectionId].includes(id))
    || questionHash !== hash(decision.prompt(binding, turnId))) return;
  const pin = { binding, turnId, replyId, questionHash };
  const destination = { main: intent.request.approvedHeads.main, publish: saved.publish };
  if (receipt(s, intent.request, destination, pin) !== text) return;
  const current = async () => isDeepStrictEqual(await prior(), evidence) && isDeepStrictEqual(markerAt(file), identity)
    && readEntry(file) === text && readEntry(intent.file) === intent.text && noOtherPublication(common, intent.file, release);
  const rejection = () => {
    const path = rejectionFile(common, marker);
    const proof = rejectionDigest(marker, intent, pin);
    if (proof && markerAt(path, 64n) && readEntry(path) === proof) return proof;
  };
  return { destination, current, rejection, replyId };
}
