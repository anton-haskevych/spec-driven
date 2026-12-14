import { expect } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { claimRef } from "../claims/remote-payload";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { readPhaseDoc } from "../plan/docs/phase-doc";
import { phaseDocPath } from "../plan/kinds";
import { listOutbox, outboxDir } from "../record/outbox";
import { RECORD_REF } from "../record/layout";
import type { runCoordinationRequest } from "../runtime/codex/coordination-request";
import { sessionDocPath } from "../sessions/session-doc";
import { claimPath } from "./claims-managed-fixture";
import type { TestRepo } from "./git-repo";

interface Session {
  sessionId: string;
  start(mode: string, alias?: boolean): void;
  reply(question: string, answer: string): { text: string };
  invoke(...args: string[]): ReturnType<typeof runCoordinationRequest>;
}

export async function joinedTickChecks(repo: TestRepo, { sessionId, start, reply, invoke }: Session) {
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const actor = { source: LOCAL_CODEX, id: sessionId };
  const claim = claimRef("alpha", "1");
  const doc = (path: string) => JSON.parse(remote("show", RECORD_REF + ":" + path));
  const phase = () => readPhaseDoc(doc(phaseDocPath("alpha", "1"))).doc;
  const stable = () => [
    remote("rev-parse", "main"), remote("rev-parse", "feat/alpha"), remote("rev-parse", claim),
    readFileSync(join(repo.dir, claimPath), "utf8"), phase()?.handoff, repo.git("status", "--porcelain"),
  ];
  const prior = stable();
  expect(phase()?.tasks.map(t => t.done)).toEqual([false, false]);
  for (const [index, task] of ["1.1", "1.2"].entries()) {
    const complete = index === 1;
    const evidence = "tests/step-" + task + ".ts";
    const args = complete ? ["update", "alpha", "1", "--task", task, "--evidence", evidence]
      : ["phase", "tick", "alpha", "1", task, "--evidence", evidence];
    if (complete) start("update", true);
    const before = remote("show-ref");
    expect((await invoke("reply", ...args)).ok).toBeFalse();
    expect(remote("show-ref")).toBe(before);
    const updated = await invoke(...args);
    if (!updated.ok) throw Error(updated.reason);
    if (updated.value.kind !== "updated") throw Error("missing task result");
    expect(updated.value.message).toContain((index + 1) + " of 2 tasks complete");
    expect(updated.value.message).toContain(complete ? "Review phase closure separately" : "1.2");
    expect(updated.value).toMatchObject({
      kind: "updated", plan: "joined", task, complete,
      progress: { spec: "alpha", phase: "1", planVersion: 1, board: remote("rev-parse", RECORD_REF),
        checked: index + 1, total: 2, remaining: complete ? [] : ["1.2"] },
    });
    expect(phase()?.tasks[index]).toMatchObject({ id: task, done: true, doneBySession: { ref: actor } });
    expect(doc(sessionDocPath(actor))).toMatchObject({ ref: actor, spec: "alpha", mode: "execute", planVersion: 1 });
    expect(stable()).toEqual(prior);
    const after = remote("show-ref");
    expect((await invoke(...args)).ok).toBeFalse();
    expect(remote("show-ref")).toBe(after);
  }
  const before = remote("rev-parse", RECORD_REF);
  const head = repo.git("rev-parse", "HEAD");
  const note = "Check the next phase.\n";
  start("handoff");
  const closed = await invoke("handoff", "alpha", "1", "--note", note);
  expect(closed).toMatchObject({ ok: true, value: { kind: "closed" } });
  expect(closed).not.toHaveProperty("value.finalAnswer");
  expect(remote("rev-parse", "feat/alpha")).toBe(head);
  expect(remote("rev-parse", RECORD_REF + "^^")).toBe(before);
  expect(remote("diff", "--name-status", RECORD_REF + "^", RECORD_REF)).toBe("D\t" + sessionDocPath(actor));
  expect(phase()?.handoff).toMatchObject({ note, by: actor.id, actor: { ref: actor } });
  expect(repo.git("ls-remote", "origin", claim)).toBe("");
  expect(existsSync(join(repo.dir, claimPath))).toBeFalse();
  expect(listOutbox(outboxDir(join(repo.dir, ".git")))).toBeEmpty();
}
