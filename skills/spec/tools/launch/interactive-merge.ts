import { isDeepStrictEqual } from "node:util";
import { fullCommit } from "../core/commit";
import { MERGE_METHODS, type MergeMethod } from "../playbook/settings";
import { HOLD_LABEL } from "../pr/actions/hold";
import { summarizeChecks } from "../pr/checks/checks";
import type { ManagedTarget } from "../trees/managed-state";
import type { InteractiveTarget } from "./interactive";
import type { ObservedPr } from "./interactive-pr";
import { validRoot, validTarget, type InteractiveRoot } from "./managed-terminal-state";

export interface InteractiveMergeApproval {
  target: Extract<InteractiveTarget, { mode: "babysit" }>;
  delivery: { id: string; root: InteractiveRoot };
  base: ManagedTarget["base"];
  method: MergeMethod;
  deployGate: string | null;
  external: readonly string[];
}

export interface InteractiveMergePort {
  read(): Promise<ObservedPr>;
  approval(): InteractiveMergeApproval | undefined;
  merge(expected: InteractiveMergeApproval): Promise<string>;
  close(): Promise<{
    pr: ObservedPr;
    method?: MergeMethod;
    receipt: Pick<InteractiveMergeApproval, "delivery" | "target"> & {
      mergeCommit: string; claimReleased: boolean; safeToClose: boolean;
    };
    deployment: { gate: string; mergeCommit: string; status: "pending" | "live" | "failed" | "unknown" } | null;
  }>;
}

interface ReviewedTarget extends Pick<InteractiveMergeApproval, "base" | "external"> {
  target: Pick<InteractiveMergeApproval["target"], "commit" | "branch" | "prNumber">;
}

export function openForMerge(pin: ReviewedTarget, pr: ObservedPr) {
  return pr.state === "OPEN" && pr.mergeCommit === undefined && pr.baseRefOid === pin.base.head
    && pr.mergeable === "MERGEABLE" && pr.mergeStateStatus === "CLEAN" && reviewedGreen(pin, pr);
}

export function reviewedGreen({ target, base, external }: ReviewedTarget, pr: ObservedPr) {
  const { commit, branch, prNumber } = target;
  return pr.origin === base.url && pr.baseRefName === base.branch && pr.headRefName === branch
    && pr.number === prNumber && pr.crossRepository === false && pr.isDraft === false && pr.headRefOid === commit
    && pr.review === "approved" && pr.reviewedHead === commit && pr.reviewThreads?.unresolved === 0
    && pr.reviewThreads.outdatedUnresolved === 0 && pr.deployment === "clear"
    && !pr.labels.some(label => label.toLowerCase() === HOLD_LABEL)
    && pr.checksHead === commit && isDeepStrictEqual(pr.external, external)
    && summarizeChecks(pr.checks, external).verdict.kind === "green";
}

export async function simulateInteractiveMerge(delivered: InteractiveMergeApproval, port: InteractiveMergePort) {
  const blocked = { kind: "blocked" } as const;
  const pending = { kind: "pending" } as const;
  let attempted = false;
  try {
    const pin = structuredClone(delivered);
    const { target, delivery, base, method, deployGate } = pin;
    if (!validTarget(target) || target.mode !== "babysit") return blocked;
    if (target.hold) return { kind: "held" } as const;
    const { commit: head, prNumber: number } = target;
    if (!delivery.id.trim() || !validRoot(delivery.root, target) || !base.url || !base.branch
      || base.branch === target.branch || !fullCommit(base.head) || base.head.length !== head.length || base.head === head
      || !MERGE_METHODS.includes(method) || !Array.isArray(pin.external) || (deployGate !== null && !deployGate.trim())) return blocked;
    const open = await port.read();
    if (!openForMerge(pin, open)
      || !isDeepStrictEqual(port.approval(), pin)) return blocked;
    attempted = true;
    const mergeCommit = await port.merge(structuredClone(pin));
    if (!fullCommit(mergeCommit) || mergeCommit.length !== head.length || /^0+$/.test(mergeCommit)
      || mergeCommit === head || mergeCommit === base.head) return pending;
    const { pr, receipt, deployment, method: observed } = await port.close();
    const required = deployGate === null ? null : { gate: deployGate, mergeCommit, status: "live" };
    if (pr.state !== "MERGED" || pr.url !== open.url || pr.mergeCommit !== mergeCommit || pr.baseRefOid !== mergeCommit || observed !== method
      || !reviewedGreen(pin, pr) || !isDeepStrictEqual(deployment, required)
      || !isDeepStrictEqual(receipt, { target, delivery, mergeCommit, claimReleased: true, safeToClose: true })
      || !isDeepStrictEqual(port.approval(), pin)) return pending;
    return { kind: "closed", number, head, method, mergeCommit, deployGate } as const;
  } catch { return attempted ? pending : blocked; }
}

export type InteractiveMergeOutcome = Awaited<ReturnType<typeof simulateInteractiveMerge>>;
