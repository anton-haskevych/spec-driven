import { join } from "node:path";
import { accepted, presentation, type Revisions } from "./planning-presentation";
import { isRecord } from "../../core/frontmatter";
import { readEntry } from "./managed-entry-intent";
import { isDeepStrictEqual } from "node:util";
import { fullCommit } from "../../core/commit";
import type { Result } from "../../core/result";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { checkoutPath, terminalWord } from "../../launch/request";
import { SPEC_NAME } from "../../launch/title";
import { sameSource, sessionKey } from "../identity";
import type { PlanningEvidence, PlanningScope, PlanningStep } from "./planning-evidence";
import { boundedRead, checkReceipts, type PlanningReads } from "./planning-decisions-native";

// Deriving the expected proposal from the transcript would let the author choose its own approval scope.
export interface PlanningPrompt {
  step: PlanningStep;
  proposal: string;
  subject: string;
  questionTurn: string;
  turn: string;
  before?: Revisions["research"];
  after?: Revisions["create"];
}

const actions = {
  research: "approve the brief and start local research",
  create: "approve the design and phases for local creation",
  "invite-review": "invite an independent local review of the plan",
};

type Proposal = Omit<PlanningPrompt, "turn">;
const digest = (value: string) => Bun.CryptoHasher.hash("sha256", value, "hex");

function briefReceipt(scope: PlanningScope, prompt: Proposal) {
  return join(scope.cwd, ".git", "spec-driven-brief-" + digest(JSON.stringify([sessionKey(scope.author), prompt.questionTurn])));
}

function bindingFor(scope: PlanningScope, prompt: Proposal) {
  const { step, proposal, subject, questionTurn } = prompt;
  const { author, cwd, original, root, revision, spec } = scope;
  return digest(JSON.stringify([sessionKey(author), cwd, original, root, revision, spec, step, subject, questionTurn, proposal]));
}

// Only historical evidence uses exact approval text. New offers stay in planning-presentation.
export function planningApproval(scope: PlanningScope, prompt: Proposal) {
  const { step, proposal, subject } = prompt;
  const { spec } = scope;
  const binding = bindingFor(scope, prompt);
  if (step === "research" && readEntry(briefReceipt(scope, prompt)) === binding) {
    const shown = proposal.replace(/^(Brief saved locally at [a-f0-9]+) \(session [a-f0-9]+\)/, "$1");
    return { question: shown + "\n\nIs this brief right for " + spec + "? Reply “Start local research” or send corrections. No publication.",
      reply: "Start local research" };
  }
  const code = binding.slice(0, 16);
  const reply = `Approve ${step} ${code}`;
  const question = [
    proposal,
    `For ${spec} at ${subject}, do you ${actions[step]}? No publication.`,
    `To confirm, reply exactly with \`${reply}\`.`,
  ].join("\n\n");
  return { question, reply };
}

export function validPlanningPrompts(scope: PlanningScope, prompts: readonly PlanningPrompt[]): boolean {
  const { author, cwd, original, root, revision, spec } = scope;
  const steps = ["research", "create", "invite-review"];
  const token = (v: string) => typeof v === "string" && terminalWord(v) && v.trim() === v;
  return sameSource(author.source, LOCAL_CODEX) && token(author.id) && token(revision)
    && [cwd, original, root].every(checkoutPath) && token(spec) && SPEC_NAME.test(spec)
    && prompts.length > 0 && prompts.length <= steps.length
    && new Set([prompts[0]?.questionTurn, ...prompts.map((p) => p.turn)]).size === prompts.length + 1
    && prompts.every((p, i) => p.step === steps[i] && typeof p.subject === "string" && fullCommit(p.subject)
      && typeof p.proposal === "string" && !!p.proposal.trim() && token(p.turn) && token(p.questionTurn)
      && (!i || prompts[i - 1]?.turn === p.questionTurn));
}

const changed = { ok: false, reason: "Cannot verify the original planning decisions in the active author turn. Preserve local work." } as const;

export async function readPlanningDecisions(
  rpc: PlanningReads, scope: PlanningScope, prompts: readonly PlanningPrompt[],
): Promise<Result<PlanningEvidence>> {
  try {
    const expected = structuredClone({ scope, prompts });
    if (!validPlanningPrompts(expected.scope, expected.prompts)) return changed;
    const decisions: PlanningEvidence["decisions"][number][] = [];
    await boundedRead(rpc, async request => {
      for (const prompt of expected.prompts) {
        const userText = await answer({ request }, expected.scope, prompt.turn);
        if (!matchesAnswer(expected.scope, prompt, userText)) throw Error("Planning decision changed");
        decisions.push({ ...prompt, userText });
      }
    });
    await checkReceipts(rpc, expected.scope, decisionReceipts({ scope: expected.scope, decisions }));
    if (!isDeepStrictEqual(expected, { scope, prompts })) return changed;
    return { ok: true, value: { scope: expected.scope, decisions } };
  } catch {
    return changed;
  }
}

async function answer(rpc: PlanningReads, scope: PlanningScope, turnId: string) {
  const read = await rpc.request("thread/items/list", { threadId: scope.author.id, turnId, sortDirection: "asc", limit: 1 });
  if (!read.ok || !isRecord(read.value) || !Array.isArray(read.value.data)) throw Error("Missing decision");
  const row = read.value.data[0];
  if (row?.turnId !== turnId || row.item?.type !== "userMessage" || typeof row.item.content?.[0]?.text !== "string")
    throw Error("Missing native reply");
  return row.item.content[0].text as string;
}

export function decisionReceipts({ scope, decisions }: PlanningEvidence) {
  return decisions.flatMap(prompt => {
    const { turn, before = [], after = [], userText: reply } = prompt;
    const questionTurn = before.at(-1)?.turn ?? prompt.questionTurn;
    const proof = presentation(scope, prompt);
    const question = (proof ?? planningApproval(scope, prompt)).question;
    return [...before, { questionTurn, turn, question, reply }, ...after];
  });
}

export function matchesAnswer(scope: PlanningScope, prompt: PlanningPrompt, text: string) {
  try {
    return presentation(scope, prompt) ? !!accepted(scope, prompt, text) : planningApproval(scope, prompt).reply === text;
  } catch { return false; }
}
