import type { LaunchedEntry } from "../../crew/run-state";
import { questionLine, type QuestionRow } from "../../questions/list";
import type { Report } from "./tick-world";

export type SchedulingResult = {
  kind: "unavailable" | "busy";
  message: string;
} | {
  kind: "scheduled";
  report: Report;
  started: LaunchedEntry[];
  reconciled: number;
  observation: "verified" | "unavailable";
  capacity: boolean;
  uncertain: string[];
  questions: QuestionRow[];
  pending: QuestionRow[];
  complete: boolean;
  prerequisite: boolean;
};

export const unavailable = (message: string) => ({ kind: "unavailable", message } as const);

function prompt(row: QuestionRow) {
  const command = "question answer " + row.spec + " " + row.id;
  const line = row.kind === "gate"
    ? `Question: ${questionLine(row)} · answer: ${command} "<their words>"`
    : `Decide: ${questionLine(row)} · yours (oversee-crew §5): ${command} "<decision> (overseer: <why>)"`;
  return line + " --if-version " + row.version;
}

export function renderTick(result: SchedulingResult) {
  if (result.kind !== "scheduled") return result.message;
  const { report, started, reconciled, questions, pending } = result;
  const gates = pending.filter(row => row.kind === "gate").length;
  const decisions = pending.length - gates;
  const open = (decisions ? " · " + decisions + " to decide" : "")
    + (gates ? " · " + gates + (gates === 1 ? " approval" : " approvals") + " open" : "");
  const summary = `Tick: ${reconciled} closed out · ${started.length} launched · ${report.forYou.length} for you${open}`;
  return [...report.done, ...report.forYou, ...questions.map(prompt), summary].join("\n");
}
