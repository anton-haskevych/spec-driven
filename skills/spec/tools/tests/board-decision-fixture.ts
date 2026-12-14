import { hostname } from "node:os";
import { join } from "node:path";
import { META_PATH, RECORD_LAYOUT } from "../record/layout";
import { listOutbox, outboxDir } from "../record/outbox";
import type { RecordPort } from "../record/ref";
import type { BoardChangeDeps } from "../runtime/codex/board-decision";
import { fakeRecord, seedRecord } from "./fake-record";
import { ALPHA_PHASES, joinedDocs } from "./record-factories";
import { claimant } from "./runtime-claim-factories";
import { createTree } from "./tree";

export const approved = { ok: true, value: true } as const;
export const denied = { ok: false, reason: "declined" } as const;
export const owner = { action: "field", intent: { spec: "alpha", key: "owner", value: "Sam" }, prior: null } as const;

export function decisionDeps(cwd: string, port: RecordPort): BoardChangeDeps {
  return {
    cwd, common: join(cwd, ".git"), port, env: { CODEX_THREAD_ID: claimant.id },
    generation: crypto.randomUUID(),
    facts: { ref: structuredClone(claimant), who: "spec-tests", host: hostname(), tree: "work", branch: "main" },
    boardSession: { own: structuredClone(claimant), sources: [claimant.source], verifyLease: () => approved },
    now: () => new Date("2026-12-12T19:00:00Z"), verifySource: () => approved,
  };
}

export function decisionFixture() {
  const tree = createTree("board-change-");
  const record = fakeRecord();
  const deps = decisionDeps(tree.root, record);
  const dir = outboxDir(deps.common);
  const tip = seedRecord(record, {
    [META_PATH]: { layout: RECORD_LAYOUT }, ...joinedDocs("alpha", ALPHA_PHASES, { layout: RECORD_LAYOUT, status: "active" }),
  });
  const target = { expectedTip: tip, planVersion: 1, generation: deps.generation };
  const pending = () => listOutbox(dir, deps.boardSession.sources);
  record.includesAttempt = (head, sha, marker) => {
    if (!record.commits.get(sha)?.message.endsWith("\n\n" + marker)) return denied;
    for (let at: string | undefined = head; at; at = record.commits.get(at)?.parent) {
      if (at === sha) return approved;
    }
    return { ok: true, value: false };
  };
  return { record, deps, tree, dir, target, pending };
}
