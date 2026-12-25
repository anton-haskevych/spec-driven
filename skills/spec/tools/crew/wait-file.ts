import { changeIfUnchanged, readIfPresent, removeIfUnchanged } from "../claims/atomic-file";
import { digest } from "../core/digest";
import { stateDirIn } from "../core/git";
import { probeProcess } from "../core/pid-file";

// Which process waits for an overseer, if one does. An overseer has one wait at a time.

const fileOf = (commonDir: string, overseer: string) => stateDirIn(commonDir, "wait-" + digest(overseer));

export async function onlyOneWait(commonDir: string, overseer: string, wait: () => Promise<string>): Promise<string> {
  const path = fileOf(commonDir, overseer), prior = readIfPresent(path), own = String(process.pid);
  if ((prior && probeProcess(Number(prior)) !== "gone") || !changeIfUnchanged(path, prior, own)) return "crew wait: already waiting for this overseer";
  try { return await wait(); } finally { removeIfUnchanged(path, own); }
}

// It can outlive its overseer, so alone it proves nothing about that one.
export function waitRuns(commonDir: string, overseer: string): boolean {
  const pid = readIfPresent(fileOf(commonDir, overseer));
  return !!pid && probeProcess(Number(pid)) === "alive";
}
