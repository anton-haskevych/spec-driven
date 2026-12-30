import { questionLine, type QuestionRow } from "../../questions/list";
import { directCommand } from "../../crew/scope";
import type { Report } from "./tick-world";

export type SchedulingResult = {
  kind: "unavailable";
  message: string;
} | {
  kind: "scheduled";
  report: Report;
  started: { id: string; title: string }[];
  reconciled: number;
  capacity: boolean;
  uncertain: string[];
  questions: QuestionRow[];
  pending: QuestionRow[];
  complete: boolean;
};

export const unavailable = (message: string) => ({ kind: "unavailable", message } as const);

function prompt(row: QuestionRow, crew: string | undefined) {
  const command = `${directCommand(crew)}question answer ${row.spec} ${row.id}`;
  const line = row.kind === "gate"
    ? `Question: ${questionLine(row)} · answer: ${command} "<their words>" --their-words`
    : `Decide: ${questionLine(row)} · yours (oversee-crew §5): ${command} "<decision>, because <why>"`;
  return line + " --if-version " + row.version;
}

// `crew`: the spec of a crew that has one.
export function renderTick(result: SchedulingResult, crew?: string) {
  if (result.kind !== "scheduled") return result.message;
  const { report, started, reconciled, questions, pending } = result;
  const gates = pending.filter(row => row.kind === "gate").length;
  const decisions = pending.length - gates;
  const open = (decisions ? " · " + decisions + " to decide" : "")
    + (gates ? " · " + gates + (gates === 1 ? " approval" : " approvals") + " open" : "");
  const summary = `Tick: ${reconciled} closed out · ${started.length} launched · ${report.forYou.length} for you${open}`;
  return [...report.done, ...report.forYou, ...questions.map((row) => prompt(row, crew)), summary].join("\n");
}
