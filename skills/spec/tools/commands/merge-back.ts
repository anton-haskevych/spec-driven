import { parseArgs } from "node:util";
import { bringIntoLane, bringLaneBack } from "../plan/lane-delivery";
import type { PhaseDeps } from "../plan/phase-writer";
import { loadSettings } from "../playbook/settings";
import { laneMergeLines, lanePushLines } from "../publish/merge-back-render";
import { systemPhaseDeps } from "./phase/context";

export const MERGE_BACK_USAGE = "merge-back <spec-name> [--push]";

export async function mergeBackReport(projectDir: string, args: readonly string[], deps: PhaseDeps = systemPhaseDeps()): Promise<string> {
  const request = parseRequest(args);
  if (typeof request === "string") return request;
  const { spec, push } = request;
  if (push) {
    const back = await bringLaneBack(projectDir, spec, deps);
    return back.ok ? lanePushLines(back.lane, back.value).join("\n") : `merge-back: ${back.reason}`;
  }
  const taken = bringIntoLane(projectDir, spec, deps);
  return taken.ok ? laneMergeLines(taken.lane, taken.value, loadSettings(projectDir).gates).join("\n") : `merge-back: ${taken.reason}`;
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
