import { captureCommitment } from "../../cards/card-doc";
import { readPlansAt } from "../../plan/read-plans";
import { isCardWork, workRefusal, workTag } from "../../cards/work-tag";
import { originOf as cardOrigin, readCards } from "../../cards/read";
import { loadSpecsAround } from "../../mainline/load-specs";
import { parseRef } from "../../core/phase-ref";
import type { PhaseDeps } from "../../plan/phase-writer";
import type { RecordPlan } from "../../record/write";
import { missingSpecCards } from "../../cards/spec-card";
import { coverRefProblem, coveringCards } from "../../cards/cover";
import { resolveAssignee } from "../../cards/people";
import { addCardPlan, type AddCardIntent, type See } from "../../cards/plans";
import { cardFlags, choices, isSupportCase, originOf, type CardFlags } from "./flags";
import { landNow } from "./land";
import { refusedLine } from "./send";

// What a new card needs from the default branch: its people, and the time it is added.
export type NewCardIntent = (people: readonly string[], at: string) => AddCardIntent | { refused: string };

export async function addCard(projectDir: string, args: readonly string[], deps: PhaseDeps, usage: string): Promise<string> {
  const flags = cardFlags(args);
  const title = flags?.positionals[0];
  if (!flags || flags.positionals.length !== 1 || !title?.trim()) return `usage: ${usage}`;
  const origin = originOf(flags, deps);
  if (typeof origin === "string") return refusedLine("add", origin);
  const prep = flags.values["if-uncovered"] ? flags.values.cover?.[0] : undefined;
  if (flags.values["if-uncovered"] && (!prep || prep.includes("#") || flags.values.cover?.length !== 1))
    return refusedLine("add", "--if-uncovered needs one whole spec with --cover");
  const covers = coverProblems(projectDir, deps, flags.values.cover ?? []);
  if (covers) return refusedLine("add", covers);
  return landNewCard(projectDir, deps, "add", (people, at) => addIntent(title, flags, origin, people, at),
    (intent, see) => view => {
      if (prep && !missingSpecCards(view, new Map([[prep, {}]])).length) {
        see(`card: ${coveringCards(view, prep, intent.at.slice(0, 10))[0]!.card.id} already covers ${prep}`);
        return { unchanged: true };
      }
      const support = isSupportCase(origin.ref) && (origin.app === "codex" || origin.app === "claude-code");
      if (support || (origin.app === "codex" && origin.ref.startsWith("session codex-"))) {
        const existing = readCards(view).find(card => {
          if (prep && (card.status === "done" || card.status === "dropped")) return false;
          if (support) return cardOrigin(view, card.id)?.ref === origin.ref;
          if (card.title !== intent.title || captureCommitment(card.commitment) !== intent.commitment ||
            card.coveredBy.join() !== (intent.coveredBy ?? []).join()) return false;
          const source = cardOrigin(view, card.id);
          return source?.ref === origin.ref && source.app === origin.app && source.quote === origin.quote;
        });
        if (existing) return { refused: `This request already has card ${existing.id}. Check that card before changing it.` };
      }
      return addCardPlan(intent, see)(view);
    });
}

export async function landNewCard(projectDir: string, deps: PhaseDeps, action: string, intentFor: NewCardIntent, planOf: (intent: AddCardIntent, see: See) => RecordPlan): Promise<string> {
  const landed = await landNow(projectDir, deps, action, (people, at) => {
    const intent = intentFor(people, at);
    return "refused" in intent ? intent : (see) => planOf(intent, see);
  });
  return landed || "card: added";
}

// Checked against this checkout: prep covers a spec whose folder isn't on the default branch yet.
export function coverProblems(projectDir: string, deps: PhaseDeps, refs: readonly string[]): string | undefined {
  if (refs.length === 0) return undefined;
  const { nodes } = loadSpecsAround(projectDir, [], readPlansAt(projectDir, deps, deps.now()), deps.runner, refs.map(ref => parseRef(ref).target));
  const problems = refs.flatMap((ref) => coverRefProblem(ref, nodes) ?? []);
  return problems.length > 0 ? problems.join("; ") : undefined;
}

function addIntent(title: string, flags: CardFlags, origin: AddCardIntent["origin"], people: readonly string[], at: string): AddCardIntent | { refused: string } {
  const { values } = flags;
  if (values.work !== undefined && !isCardWork(values.work)) return { refused: workRefusal(values.work) };
  const chosen = choices(values);
  if (typeof chosen === "string") return { refused: chosen };
  const assignee = values.assignee === undefined ? undefined : resolveAssignee(values.assignee, people);
  if (assignee && "refused" in assignee) return assignee;
  return {
    title: title.trim(),
    commitment: chosen.commitment ?? "asked",
    ...(chosen.priority ? { priority: chosen.priority } : {}),
    ...(values.due ? { due: values.due } : {}),
    ...(assignee ? { assignee: assignee.name } : {}),
    tags: values.work ? [...(values.tag ?? []), workTag(values.work)] : values.tag ?? [],
    ...(values.cover?.length ? { coveredBy: values.cover } : {}),
    ...(values.note ? { note: values.note } : {}),
    at,
    origin,
  };
}
