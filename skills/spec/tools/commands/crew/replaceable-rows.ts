import { basename } from "node:path";
import { gitAt, gitCommonDir } from "../../core/git";
import type { CrewDeps, RunFileStore } from "../../crew/deps";
import { askCodex, heldWork, readRecords } from "../../crew/held-work";
import { describeHold, endedRows } from "../../crew/holds";
import { parseRunFile, type LaunchedEntry } from "../../crew/run-state";

// Chosen before the send: afterwards the receipt could only refuse a worker that already runs.
export async function replaceableRows(store: RunFileStore, deps: CrewDeps, root: string, title: string): Promise<LaunchedEntry[] | string> {
  const same = parseRunFile(store.read() ?? "").launched.filter(entry => entry.title === title);
  if (!same.length) return [];
  const common = gitCommonDir(gitAt(root, deps.runner));
  if (!common.ok) return common.reason;
  const records = readRecords(common.value);
  if (typeof records === "string") return records;
  const run = basename(store.path);
  const { holds } = heldWork(deps, common.value, records, await askCodex(deps, common.value, records));
  const ended = endedRows(title, run, records, holds);
  if (same.every(entry => ended.some(old => old.id === entry.id))) return ended;
  const hold = holds.find(({ workerId }) => same.some(entry => entry.id === workerId));
  return hold ? describeHold(hold) : title + " is already listed in " + run;
}
