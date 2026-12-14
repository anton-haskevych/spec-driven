import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { instructionText } from "../../plan/instruction";
import { QUOTE_FLAGS } from "../../commands/card/flags";
import type { ManagedBoardResult } from "../../commands/managed-board";
import type { SessionActor } from "../../sessions/session-doc";
import { parseFlags } from "../../commands/phase/args";
import { isoTimestamp } from "../../core/schedule";
import { bindBoardInvocation, boardWriterSelection, type BoardBinding } from "./board-invocation";
import { parseCardSource, parseCardUpdate, sourceProposal, updateProposal } from "./card-source-preview";
import { parseIdeaCardRequest, requestIdeaCard } from "./idea-card-request";
import { clearQueue } from "./field-request-guard";
import type { RestartCatalogs } from "./installed-restart";
import { runPairedCard } from "./paired-cards";

export { parseCardSource };

const blocked = { ok: false, reason: "Verify your execution registration, card assignment, exact quote and current board before continuing." } as const;

function sourceArgs(argv: readonly string[], session: string) {
  if (!Array.isArray(argv) || argv[0] !== "card" || argv[1] !== "source" || argv.length > 17) return;
  const flags = parseFlags(argv.slice(3), { ...QUOTE_FLAGS, role: { type: "string" } });
  if (!flags || flags.positionals.length) return;
  const args = [...argv];
  if (flags.values.at === undefined) args.push("--at", isoTimestamp(new Date()));
  if (flags.values.ref === undefined) args.push("--ref", "session " + session);
  if (parseCardSource(args)) return args;
}

export function cardRoute(argv: readonly string[]) {
  if (parseIdeaCardRequest(argv)) return "card-idea";
  if (sourceArgs(argv, "preview")) return "card-source";
  if (parseCardUpdate(argv)) return "card-update";
}

async function preview(bound: BoardBinding, args: readonly string[]) {
  const source = parseCardSource(args);
  const update = parseCardUpdate(args);
  const { active, common, git, cwd, input, pin, holder } = bound;
  if ((!source && !update) || active.selectionId !== pin.originalTurn || !bound.current() || !clearQueue(common)) return;
  const writer = await boardWriterSelection(bound);
  if (!writer || input.executionPath !== join(writer.selection.codexRoot, "skills/spec/SKILL.md")) return;
  const base = { ...writer.selection, executionPath: input.executionPath, common, holder };
  const context = { base, generation: writer.generation, git, pin };
  const draft = source ? sourceProposal(context, source) : update && updateProposal(context, update);
  if (draft) return { ...draft, saved: JSON.stringify({ args, fingerprint: draft.receipt }) };
}

export async function runCardSourceRequest(argv: readonly string[], readers?: RestartCatalogs) {
  if (!Array.isArray(argv) || argv[1] !== "source") return blocked;
  return runCardRequest(argv, readers);
}

export async function runCardRequest(argv: readonly string[], readers?: RestartCatalogs) {
  try {
    const command = [...argv];
    const idea = parseIdeaCardRequest(command);
    if (idea) return await requestIdeaCard(idea, readers);
    const route = cardRoute(command);
    if (!route) return blocked;
    const bound = await bindBoardInvocation("question", readers);
    if (!bound || !bound.active.matchesRequest(instructionText(command))) return blocked;
    const args = route === "card-source" ? sourceArgs(command, bound.input.expectedOwn.id) : command;
    if (!args) return blocked;
    const draft = await preview(bound, args);
    if (!draft || !(await bound.active.refresh()).ok || !bound.current()) return blocked;
    let spent = false;
    const result = await runPairedCard(bound.input, draft.operation, async scope => {
      if (!isDeepStrictEqual(scope, draft.scope) || scope.selectionId !== bound.active.selectionId
        || !(await bound.active.refresh()).ok || !clearQueue(bound.common) || !bound.consume(draft.saved)) return blocked;
      spent = true;
      return { ok: true, value: true };
    }, { ...bound.deps, current: bound.current });
    if (spent && (!result.ok || !bound.current())) return { ...blocked, uncertain: true,
      reason: "Verify the card and pending work before continuing. Do not repeat this request." } as const;
    if (route === "card-update" && result.ok && result.value.kind !== "landed") return blocked;
    return cardSourceReceipt(result, { ref: draft.scope.own, host: draft.scope.holder.host });
  } catch { return blocked; }
}

export function cardSourceReceipt(result: ManagedBoardResult, expected: SessionActor) {
  if (!result.ok) return { ok: false, reason: result.reason } as const;
  if (!isDeepStrictEqual(result.attemptedBy, expected)) {
    return { ok: false, reason: "Cannot confirm the card editor. Check the board and local queue before retrying." } as const;
  }
  if (result.value.kind === "queued") return { ok: true, value: { ...result.value,
    message: "Source saved locally. Publication is unconfirmed. Review record sync in this session before sending anything again.",
  } } as const;
  return result.value.kind === "landed" || result.value.kind === "unchanged" ? { ok: true, value: result.value } as const : blocked;
}

if (import.meta.main) {
  const result = await runCardSourceRequest(Bun.argv.slice(2));
  console.log(JSON.stringify(result));
  if (!result.ok) process.exitCode = 1;
}
