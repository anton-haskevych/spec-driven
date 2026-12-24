import { readCards } from "../../cards/read";
import { compareSchedule } from "../../core/schedule";
import { validateRecordDoc } from "../../plan/kinds";
import { phaseDocDone, readWritablePlan, type JoinedPlan } from "../../plan/state-source";
import { BOARD_LAYOUT, currentSpecLayout } from "../../record/layout";
import { recordLayout, type RecordView } from "../../record/view";

function preview(value: string, limit: number): string {
  const text = Bun.stripANSI(value).replace(/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]+/gu, " ").trim();
  if (!text) return "…";
  if (text.length <= limit) return text;
  return text.slice(0, limit - 1).replace(/[\uD800-\uDBFF]$/, "") + "…";
}

function section<T>(label: string, rows: T[], line: (row: T) => string) {
  const shown = rows.slice(0, 5);
  return [label + " (" + rows.length + ")", ...shown.map(line),
    ...(shown.length < rows.length ? ["… " + (rows.length - shown.length) + " more"] : [])];
}

export function pageSummary(view: RecordView, pending: number | null) {
  if (view.tip.kind !== "at" || (recordLayout(view) ?? Infinity) > BOARD_LAYOUT) return;
  const tip = view.tip.sha;
  if (!tip || tip.length > 64 || preview(tip, 64) !== tip) return;
  if (pending !== null && (!Number.isSafeInteger(pending) || pending < 0)) return;
  const names = new Set<string>();
  for (const path of view.paths()) {
    if (!/^(cards|sources|specs)\//.test(path)) continue;
    if (validateRecordDoc(path, view.doc(path)).length) return;
    const name = /^specs\/([^/]+)\//.exec(path)?.[1];
    if (name) names.add(name);
  }
  const plans: JoinedPlan[] = [];
  for (const name of names) {
    const plan = readWritablePlan(view, name);
    if (!plan || !currentSpecLayout(plan.spec.layout)) return;
    plans.push(plan);
  }
  const questions = plans.flatMap(({ spec, questions }) => (questions ?? [])
    .filter(q => q.answer === undefined).map(q => ({ spec: spec.name, q })));
  const cards = readCards(view).filter(c => c.status === "open" || c.status === "doing").sort(compareSchedule);
  const lines = [
    "Local board at " + tip + ". Publication on origin was not checked. This snapshot may be stale.",
    "Session activity, claims and PR status were not checked. Changes that are not sent yet are not in this view.",
    pending === null ? "Unsent changes can't be read. Retry record status later."
      : pending === 0 ? "Everything is sent."
      : pending + (pending === 1 ? " change is" : " changes are") + " not sent yet. Check record status for details.",
    ...section("Open questions", questions, ({ spec, q }) => [
      preview(spec, 36), preview(q.id, 16), preview(q.about, 48), JSON.stringify(preview(q.question, 96)),
    ].join(" · ")),
    ...section("Unfinished cards", cards, c => [
      preview(c.id, 16), c.status, c.priority, c.due, JSON.stringify(preview(c.title, 96)),
    ].filter(Boolean).join(" · ")),
    ...section("Joined plans", plans, ({ spec, phases }) => preview(spec.name, 36) + " · "
      + phases.filter(phaseDocDone).length + "/" + phases.length + " phases complete" + (spec.focus ? " · " + spec.focus : "")),
  ];
  return { kind: "page-summary", live: false, tip, pending, lines } as const;
}
