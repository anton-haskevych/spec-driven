import { parseFrontmatter, stringField } from "../core/frontmatter";
import { withoutUndefined } from "../core/read-fields";
import { compareDue, priorityRank, readSchedule, type Priority } from "../core/schedule";
import { parseRef } from "../core/phase-ref";
import { validateRecordDoc } from "../plan/kinds";
import { contactDetailsIn } from "./contact";
import type { RecordOp } from "../record/plan-writes";
import type { RecordView } from "../record/view";
import { hasFinishedStatus } from "../graph/nodes";
import { addCardEdit, nextCardId } from "./plans";
import type { CardDoc } from "./card-doc";
import { readCards } from "./read";

// What a spec's own files say about it, for the card that will carry it.
export interface SpecCardSeed {
  title: string;
  quote?: string;
  priority?: Priority;
  due?: string;
  createdAt?: string;
}

export interface CardSchedule {
  priority?: Priority;
  due?: string;
}

export const SPEC_APP = "spec";
const H1 = /^#[ \t]+(.+?)\s*$/m;

export function specCardSeed(claudeMd: string, spec: string, brief = ""): SpecCardSeed {
  const parsed = parseFrontmatter(claudeMd);
  const data = parsed.kind === "ok" ? parsed.data : {};
  const heading = H1.exec(parsed.kind === "ok" ? parsed.body : claudeMd)?.[1];
  const title = heading && !contactDetailsIn(heading).length ? heading : spec;
  const quote = /^> ([^\r\n]+)/m.exec(brief)?.[1]?.trim();
  const { priority, due } = readSchedule(data);
  return withoutUndefined({ title, quote: quote && !contactDetailsIn(quote).length ? quote : undefined,
    priority, due, createdAt: stringField(data, "created") });
}

export function missingSpecCards(view: RecordView, specs: ReadonlyMap<string, { status?: string }>): string[] {
  const covered = new Set(readCards(view).flatMap(openTargets));
  return [...specs].flatMap(([name, spec]) => !hasFinishedStatus(spec) && !covered.has(name) ? [name] : []);
}

export function openTargets(card: CardDoc): string[] {
  if (card.status !== "open" && card.status !== "doing") return [];
  return [...new Set(card.coveredBy.map(ref => parseRef(ref).target))];
}

type Generated = { id: string; ops: RecordOp[] } | { refused: string };

export function specCard(view: RecordView, spec: string, seed: SpecCardSeed, at: string, fields: { status?: string } = {}): Generated | undefined {
  if (!missingSpecCards(view, new Map([[spec, fields]])).length) return undefined;
  return generateCard(view, spec, seed, at);
}

function generateCard(view: RecordView, spec: string, seed: SpecCardSeed, at: string): Generated {
  const edit = addCardEdit(view, {
    ...withoutUndefined({ priority: seed.priority, due: seed.due }),
    title: seed.title,
    commitment: "asked",
    tags: [],
    coveredBy: [spec],
    at,
    origin: { app: SPEC_APP, occurredAt: seed.createdAt ?? at, quote: seed.quote ?? seed.title, ref: `${SPEC_APP}:${spec}` },
  });
  const refused = `Cannot make a valid card and origin for ${spec}. Check its title, schedule and creation date.`;
  if (!("ops" in edit)) return { refused };
  const readable = edit.ops.every((op) => op.op !== "create" || validateRecordDoc(op.path, op.doc).length === 0);
  return readable ? { id: nextCardId(view), ops: edit.ops } : { refused };
}

// A spec's priority and due date as its open covering cards give them: the best priority, the earliest day.
export function cardSchedules(view: RecordView): Map<string, CardSchedule> {
  const schedules = new Map<string, CardSchedule>();
  for (const card of readCards(view)) {
    for (const spec of openTargets(card)) {
      const current = schedules.get(spec) ?? {};
      const priority = priorityRank(card.priority) < priorityRank(current.priority) ? card.priority : current.priority;
      const due = compareDue(card.due, current.due) < 0 ? card.due : current.due;
      schedules.set(spec, withoutUndefined({ priority, due }));
    }
  }
  return schedules;
}
