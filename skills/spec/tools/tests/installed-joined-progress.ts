import { isPhaseId, normalizePhaseHint, parseContextRequest } from "../context/request";
import { terminalWord } from "../launch/request";
import { SPEC_NAME } from "../launch/title";

export function progressRequest(request: string, task?: string, evidence?: string) {
  const field = (text: string, max: number) => text.isWellFormed() && text.trim() === text && terminalWord(text)
    && !text.startsWith("--") && Buffer.byteLength(text) <= max;
  if (!task || !evidence || !field(task, 1024) || !field(evidence, 4096)) return;
  const { mode, name: spec, hint: phase } = parseContextRequest([request], () => true);
  if (mode !== "update" || !spec || !SPEC_NAME.test(spec) || !phase || !isPhaseId(phase) || normalizePhaseHint(phase) !== phase
    || request !== "update " + spec + " " + phase) return;
  return { request, task, evidence, spec, phase };
}


