import type { RefPort, RefPush, Tip } from "../core/land-on-ref";

// An offline result retains the attempted child for reconciliation before the queue can retire it.
export function pushVerifiedRecord(port: RefPort, commit: string, lease: Tip): RefPush {
  const result = port.push(commit, lease);
  if (result.kind === "refused") return { kind: "failed", reason: "Board lease refused. Review the current record." };
  if (result.kind !== "pushed") return result;
  const tip = port.fetchTip();
  return tip.kind === "at" && tip.sha === commit ? result
    : { kind: "offline", reason: "The attempted board commit could not be verified." };
}
