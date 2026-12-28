import { parseArgs } from "node:util";
import { bringIntoLane, bringLaneBack } from "../plan/lane-delivery";
import type { PhaseDeps } from "../plan/phase-writer";
import { loadSettings } from "../playbook/settings";
import { laneMergeLines, lanePushLines } from "../publish/merge-back-render";
import { stopped, type SendResult } from "../publish/save";
import { systemPhaseDeps } from "./phase/context";

export const MERGE_BACK_USAGE = "merge-back <spec-name> [--push]";

export async function mergeBackReport(projectDir: string, args: readonly string[], deps: PhaseDeps = systemPhaseDeps()): Promise<string> {
  const request = parseRequest(args);
  if (typeof request === "string") return request;
  const { spec, push } = request;
  if (push) return (await sendLane(projectDir, spec, deps)).report;
  const taken = bringIntoLane(projectDir, spec, deps);
  return taken.ok ? laneMergeLines(taken.lane, taken.value, loadSettings(projectDir).gates).join("\n") : `merge-back: ${taken.reason}`;
}

export async function sendLane(projectDir: string, spec: string, deps: PhaseDeps): Promise<SendResult> {
  const back = await bringLaneBack(projectDir, spec, deps);
  if (!back.ok) return stopped("merge-back: " + back.reason);
  const { value, lane } = back;
  const report = lanePushLines(lane, value).join("\n");
  if (value.kind !== "pushed" || value.unsaved || value.docs?.ok === false) return stopped(report);
  return { kind: "sent", report };
}

function parseRequest(args: readonly string[]): { spec: string; push: boolean } | string {
  try {
    const { values, positionals } = parseArgs({ args: [...args], options: { push: { type: "boolean" } }, allowPositionals: true, strict: true });
    const [spec, ...extra] = positionals;
    return spec === undefined || extra.length > 0 ? `usage: ${MERGE_BACK_USAGE}` : { spec, push: values.push === true };
  } catch {
    return `usage: ${MERGE_BACK_USAGE}`;
  }
}
