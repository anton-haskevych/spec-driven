import { join } from "node:path";
import { changeIfUnchanged, createExclusive } from "../../claims/atomic-file";
import { fullCommit } from "../../core/commit";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import { createOffer, planningChange, planningIntent } from "../../plan/planning-intent";
import { sessionKey } from "../identity";
import { readEntry } from "./managed-entry-intent";
import type { PlanningPrompt } from "./planning-decisions";
import type { PlanningEvidence, PlanningScope, PlanningStep } from "./planning-evidence";
import type { PlanningAuthority } from "./planning-publication-git";

type Proposal = Omit<PlanningPrompt, "turn">;
type Receipt = { questionTurn: string; question: string; turn: string; reply: string };
export type Revisions = { research: Receipt[]; create: Receipt[] };
type Identity = Pick<PlanningScope, "author" | "cwd" | "spec">;
const hash = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");

function file(scope: Identity, turn: string) {
  return join(scope.cwd, ".git", "spec-driven-proposal-" + hash([sessionKey(scope.author), turn]));
}

function shown(scope: Identity, turn: string) {
  const text = readEntry(file(scope, turn));
  if (text === undefined) return;
  const record = parseJson(text);
  if (!isRecord(record) || typeof record.binding !== "string" || typeof record.question !== "string")
    throw Error("Invalid planning receipt");
  return record;
}

function visible(scope: PlanningScope, prompt: Proposal, project?: PlanningAuthority) {
  const { step, proposal } = prompt;
  if (step === "research") return proposal.replace(/^Brief saved locally at [a-f0-9]+ \(session [a-f0-9]+\)/,
    "Brief for " + scope.spec).replace(/\n\nSource check [a-f0-9]{64}$/, "")
    + "\n\nIs the brief right? I’ll start local research once you agree. Send corrections or pause here. No publication.";
  if (step === "create") return proposal.replace(/^Local plan [a-f0-9]+/, "Plan for " + scope.spec)
    + "\n\nDoes this design, flow and phase order look right? Create this plan locally, request changes or stop after research?";
  const route = proposal.startsWith("Private Codex review") ? "Private Codex review with inherited permissions. " : "";
  const review = route + "A fresh reviewer will run the whole-spec council and five specialist reviews. No implementation.";
  if (!project) return "The local plan for " + scope.spec + " is ready. " + review + "\nStart an independent local review? No publication.";
  return "Deliver the plan for " + scope.spec + " to " + JSON.stringify(project.origin) + " on " + project.defaultBranch
    + "? Choose publication only, publication and review, or keep it local.\n" + review
    + " Review also delivers agreed corrections and findings to that destination.";
}

function record(scope: PlanningScope, prompt: Proposal, project?: PlanningAuthority, publish?: string) {
  const { author, cwd, original, root, revision, spec } = scope;
  const { step, proposal, subject, questionTurn, before } = prompt;
  const binding = hash([sessionKey(author), cwd, original, root, revision, spec, step, proposal, subject, questionTurn, before, project, publish]);
  return { step, binding, question: visible(scope, prompt, project), ...(project && { project, publish }) };
}

export function present(scope: PlanningScope, prompt: Proposal, project?: PlanningAuthority, publish?: string) {
  if (!!project !== !!publish) return;
  const receipt = record(scope, prompt, project, publish);
  const path = file(scope, prompt.before?.at(-1)?.turn ?? prompt.questionTurn);
  const text = JSON.stringify(receipt);
  const previous = readEntry(path);
  if (previous === text || createExclusive(path, text, crypto.randomUUID())) return receipt.question;
  const prior = shown(scope, prompt.before?.at(-1)?.turn ?? prompt.questionTurn);
  if (prompt.step === "research" && previous && prior?.step === "research" && !prior.answer
    && changeIfUnchanged(path, previous, text)) return receipt.question;
}

export function presentation(scope: PlanningScope, prompt: Proposal) {
  const turn = prompt.before?.at(-1)?.turn ?? prompt.questionTurn;
  const saved = shown(scope, turn);
  if (!saved) return;
  const project = saved.project as PlanningAuthority | undefined;
  const publish = saved.publish;
  if (publish !== undefined && (typeof publish !== "string" || !fullCommit(publish))) throw Error("Invalid plan child");
  if (!!project !== !!publish) throw Error("Incomplete destination");
  const answer = saved.answer;
  if (answer !== undefined && (typeof answer !== "string" || !/^[a-f0-9]{64}$/.test(answer))) throw Error("Invalid planning answer");
  const expected = { ...record(scope, prompt, project, publish), answer };
  if (JSON.stringify(expected) !== JSON.stringify(saved)) throw Error("Planning proposal changed");
  return expected;
}

export function accepted(scope: PlanningScope, prompt: PlanningPrompt, text: string) {
  const proof = presentation(scope, prompt);
  if (!proof || (proof.answer && proof.answer !== hash([proof.binding, prompt.turn, text]))) return;
  return planningIntent(prompt.step, text, scope.spec, !!proof.project);
}

// Only a fully verified transition can seal the native reply. Reading an offer never accepts it.
export function retainDecisions({ scope, decisions }: PlanningEvidence) {
  return decisions.every(prompt => {
    const proof = presentation(scope, prompt);
    if (!proof) return true; // Historical receipts include their own exact answer.
    const answer = hash([proof.binding, prompt.turn, prompt.userText]);
    if (proof.answer) return proof.answer === answer;
    const path = file(scope, prompt.before?.at(-1)?.turn ?? prompt.questionTurn);
    const sealed = JSON.stringify({ ...proof, answer });
    return changeIfUnchanged(path, JSON.stringify(proof), sealed) || readEntry(path) === sealed;
  });
}

type Turn = { id: string; input: string; final?: string };
export function planningTimeline(scope: Identity, rows: Turn[]) {
  const turns = [rows[0]!.id];
  const revisions: Revisions = { research: [], create: [] };
  for (const [i, row] of rows.slice(1).entries()) {
    const previous = rows[i]!;
    const step = turns.length === 1 ? "research" : turns.length === 2 ? "create" : undefined;
    if (step === "create" && !revisions.create.length && previous.final === createOffer(scope.spec)
      && planningIntent("create", row.input, scope.spec)) {
      revisions.create.push({ questionTurn: previous.id, question: previous.final, turn: row.id, reply: row.input });
      continue;
    }
    const change = step && planningChange(row.input) && shown(scope, previous.id);
    if (step && change && change.step === step && typeof change.question === "string" && previous.final === change.question) {
      revisions[step].push({ questionTurn: previous.id, question: change.question, turn: row.id, reply: row.input });
    } else turns.push(row.id);
  }
  const brief = rows.find(row => row.id === turns[1]);
  const researchOnly = !!brief && planningIntent("research", brief.input, scope.spec) === "research-only";
  return { turns, revisions, researchOnly };
}

export function preceding(revisions: Revisions | undefined, step: Exclude<PlanningStep, "invite-review">) {
  const before = revisions?.[step];
  return before?.length ? { before } : {};
}
