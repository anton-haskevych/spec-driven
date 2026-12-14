import { expect } from "bun:test";
import { questionDocPath } from "../plan/kinds";
import { RECORD_REF } from "../record/layout";
import { runCoordinationRequest } from "../runtime/codex/coordination-request";
import type { TestRepo } from "./git-repo";
import type { phaseFixture } from "./shared-phase-fixture";
import { gitRecordPort } from "../record/ref";
import { serializeDoc } from "../record/document";
import { questionDoc } from "./record-factories";

type Fixture = Awaited<ReturnType<typeof phaseFixture>>;

export async function publishPrefix(repo: TestRepo, f: Fixture) {
  const head = repo.git("rev-parse", "HEAD");
  repo.git("push", "-q", "origin", f.target.branch);
  const args = ["update", "alpha", "1", "--task", "1.1", "--evidence", "src/work.ts"];
  const turn = { ...f.observe("update alpha 1", "tick", "tick"), completed: async (id: string) => id === "first", target: { ...f.target, head } };
  const result = await runCoordinationRequest(args, undefined, turn);
  if (!result.ok || result.value.kind !== "updated") throw Error(JSON.stringify(result));
  f.sends.length = 0;
  repo.write("src/followup.ts", "additional work");
  repo.commitAll("follow up");
  return head;
}

export async function movedTip(repo: TestRepo, f: Fixture, attempts: string[][], remote: (ref: string) => string,
  reply: () => Promise<{ ok: boolean }>, board?: string) {
  const ref = board ? RECORD_REF : "refs/heads/" + f.target.branch;
  const original = remote(ref);
  const update = (from: string, to: string) => repo.git("--git-dir=" + repo.origin, "update-ref", ref, to, from);
  const gate = questionDoc({ id: "q2", kind: "gate", about: "alpha#1:1.1" });
  const malformed = questionDoc({ id: "q2", about: "alpha#1", answer: { text: "", at: "2026-12-10T16:00:00Z", by: "owner" } });
  for (const doc of board ? [gate, malformed] : [undefined]) {
    let changed = remote("main");
    if (doc) {
      const port = gitRecordPort(f.git)!;
      const base = { kind: "at", sha: original } as const;
      const result = port.commit(base, [{ path: questionDocPath("alpha", doc.id), text: serializeDoc(doc) }], "changed board");
      if (!result.ok) throw Error(result.reason);
      changed = result.value;
      expect(port.push(changed, base).kind).toBe("pushed");
    } else update(original, changed);
    try {
      expect((await reply()).ok).toBeFalse();
      expect(attempts).toHaveLength(1);
      expect(remote(ref)).toBe(changed);
    } finally { update(changed, original); }
  }
}
