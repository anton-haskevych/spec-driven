import { lstatSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { changeIfUnchanged, createExclusive } from "../../claims/atomic-file";
import { instructionText } from "../../plan/instruction";
import { isRecord } from "../../core/frontmatter";
import type { Result } from "../../core/result";
import { parseCardSource, sourceAnswer, sourceProposal } from "../codex/card-source-preview";
import { readEntry } from "../codex/managed-entry-intent";
import { runPairedCard, type CardScope, type PairedCard } from "../codex/paired-cards";
import type { ClaudeEntryReceipt } from "./active-capture";
import { approval, type ActiveDecision } from "./active-plan";
import { activePlanWriter } from "./active-plan-writer";
import type { ClaudePairedDeps } from "./paired-entry";
import { readPickupTurns } from "./pickup-authority-transcript";

type Writer = NonNullable<Awaited<ReturnType<typeof activePlanWriter>>>;
type Turns = NonNullable<Awaited<ReturnType<typeof readPickupTurns>>>;
export type CardSourceRequest = { action: "card-source"; args: string[] };
type Scope = CardScope & {
  caller: ClaudeEntryReceipt; request: CardSourceRequest; requestTurn: string; question: string;
  originKey: string; branch: string; head: string;
};

export interface ClaudeCardAuthority {
  authorize(scope: Scope, signal: AbortSignal): Promise<Result<ActiveDecision<Scope>>>;
}

export type ActiveCardSelection = { kind: "active-claude-card-source" };
type Binding = { writer: ReturnType<Writer["bind"]>; operation: PairedCard };
const writers = new WeakMap<ActiveCardSelection, Binding>();
const stale = { ok: false, reason: "Verify the planning registration and request a fresh preview of the exact source." } as const;
const digest = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");

export function selectedActiveCard(input: ActiveCardSelection, operation: PairedCard) {
  const match = writers.get(input);
  writers.delete(input);
  return match && isDeepStrictEqual(match.operation, operation) ? match.writer : undefined;
}

export function validCardSourceRequest(input: unknown): input is CardSourceRequest {
  return isRecord(input) && input.action === "card-source" && Array.isArray(input.args) && !!parseCardSource(input.args)
    && isDeepStrictEqual(input, { action: input.action, args: input.args });
}

export function cardSourceText(input: CardSourceRequest) {
  const source = parseCardSource(input.args);
  if (source) return "card source " + source.card + " " + source.quote;
}

function proposal(writer: Writer, request: CardSourceRequest, turns: Turns, prompt: Turns["current"]) {
  const source = parseCardSource(request.args);
  if (!source || (prompt.text !== cardSourceText(request) && prompt.text !== instructionText(request.args))) return;
  const { selectionId, ...caller } = writer.caller;
  const { id, promptId, promptIndex, turnIndex } = prompt;
  const pin = { ...writer.pin, caller, file: turns.file, originalTurn: id, promptId, promptIndex, turnIndex };
  const base = writer.bind({ spent: () => false, granted: async () => false }).scope;
  const draft = sourceProposal({ base, pin, generation: writer.generation, git: writer.git }, source);
  if (!draft) return;
  const file = join(caller.common, "spec-driven-claude-source-" + digest([caller.ref, id]) + ".json");
  return { ...draft, file };
}

function transcript(writer: Writer, read: typeof readPickupTurns) {
  const { cwd, ref } = writer.caller;
  return read(writer.home, cwd, ref.id, AbortSignal.timeout(5000));
}

export async function prepareActiveClaudeCard(input: CardSourceRequest, deps?: ClaudePairedDeps,
  read: typeof readPickupTurns = readPickupTurns): Promise<Result<string>> {
  try {
    const request = structuredClone(input);
    if (!validCardSourceRequest(request)) return stale;
    const writer = await activePlanWriter(deps);
    if (!writer) return stale;
    const turns = await transcript(writer, read);
    if (!turns) return stale;
    const draft = proposal(writer, request, turns, turns.current);
    if (!draft || !await writer.current() || !isDeepStrictEqual(turns, await transcript(writer, read))
      || !createExclusive(draft.file, draft.receipt, crypto.randomUUID())) return stale;
    return { ok: true, value: draft.question() };
  } catch { return stale; }
}

export async function confirmActiveClaudeCard(input: CardSourceRequest, authority: ClaudeCardAuthority, deps?: ClaudePairedDeps,
  read: typeof readPickupTurns = readPickupTurns) {
  try {
    const request = structuredClone(input);
    if (!validCardSourceRequest(request) || typeof authority?.authorize !== "function") return stale;
    const writer = await activePlanWriter(deps);
    if (!writer) return stale;
    const turns = await transcript(writer, read);
    if (!turns) return stale;
    const direct = turns.current.text === instructionText(request.args);
    const prior = direct ? turns.current : turns.previous;
    if (!prior || (!direct && (!prior.final || turns.current.text !== sourceAnswer))) return stale;
    const draft = proposal(writer, request, turns, prior);
    if (!draft || (!direct && prior.final !== draft.question())) return stale;
    const { file, receipt, operation } = draft;
    const saved = direct ? undefined : receipt;
    if (readEntry(file) !== saved) return stale;
    const question = direct ? prior.text : draft.question();
    const { caller, pin: { head, branch, originKey } } = writer;
    const scope = { ...draft.scope, caller, request, question, head, branch, originKey, requestTurn: prior.id };
    const expected = { scope, turn: turns.current.id, approved: true, unanswered: false };
    const stamp = () => lstatSync(turns.file[0]!, { bigint: true }).ctimeNs;
    const original = stamp();
    const used = digest([receipt, turns.current.id, caller.selectionId]);
    const spent = () => stamp() === original && readEntry(file) === used;
    const verified = async () => await approval(authority, expected) && isDeepStrictEqual(turns, await transcript(writer, read));
    const granted = async () => spent() && await verified() && spent();
    const token: ActiveCardSelection = { kind: "active-claude-card-source" };
    writers.set(token, { writer: writer.bind({ spent, granted }), operation: structuredClone(operation) });
    try {
      return await runPairedCard(token, operation, async current => {
        if (!isDeepStrictEqual(current, draft.scope) || !await writer.current() || !await verified()
          || stamp() !== original || !changeIfUnchanged(file, saved, used)) return stale;
        return { ok: true, value: true };
      });
    } finally { writers.delete(token); }
  } catch { return stale; }
}
