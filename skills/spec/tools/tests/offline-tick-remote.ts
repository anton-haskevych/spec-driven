import { expect } from "bun:test";
import { readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claimRef } from "../claims/remote-payload";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { readPhaseDoc } from "../plan/docs/phase-doc";
import { phaseDocPath } from "../plan/kinds";
import { RECORD_REF } from "../record/layout";
import { listOutbox, outboxDir } from "../record/outbox";
import { sessionDocPath } from "../sessions/session-doc";
import { claimPath } from "./claims-managed-fixture";
import type { TestRepo } from "./git-repo";
import type { joinedTickChecks } from "./joined-tick-remote";

export type Outage = "offline" | "lost" | "published";
type Pilot = Parameters<typeof joinedTickChecks>[1] & {
  home: string;
  bin: string;
  mode: Outage;
  select(id: string): void;
};

function interrupt({ home, bin, mode }: Pilot) {
  const git = Bun.which("git");
  if (!git) throw Error("missing git");
  const control = join(home, "interrupt");
  writeFileSync(control, mode);
  const real = Bun.$.escape(git);
  writeFileSync(join(bin, "git"), `#!/bin/sh
if [ "$1" = push ]; then
  case "$*" in
    *:${RECORD_REF})
      echo attempt >> "$HOME/attempts"
      if [ -f "$HOME/interrupt" ]; then
        if [ "$(cat "$HOME/interrupt")" = lost ]; then
          ${real} "$@" >/dev/null || exit 99
        fi
        exit 1
      fi
      ;;
  esac
fi
exec ${real} "$@"
`, { mode: 0o755 });
  return {
    reconnect: () => unlinkSync(control),
    attempts: () => readFileSync(join(home, "attempts"), "utf8").trim().split("\n").length,
  };
}

export async function offlineTickChecks(repo: TestRepo, pilot: Pilot) {
  const { sessionId, invoke, start, reply, select, mode } = pilot;
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const tip = () => remote("rev-parse", RECORD_REF);
  const actor = { source: LOCAL_CODEX, id: sessionId };
  const doc = (path: string) => JSON.parse(remote("show", RECORD_REF + ":" + path));
  const phase = () => readPhaseDoc(doc(phaseDocPath("alpha", "1"))).doc;
  const common = join(repo.dir, ".git");
  const queued = () => listOutbox(outboxDir(common), [LOCAL_CODEX]);
  const stable = () => [
    remote("rev-parse", "main"), remote("rev-parse", "feat/alpha"), remote("rev-parse", claimRef("alpha", "1")),
    readFileSync(join(repo.dir, claimPath), "utf8"), phase()?.handoff, repo.git("status", "--porcelain"),
  ];
  const pickup = repo.git("rev-parse", "HEAD");
  if (mode === "published") {
    repo.write("src/checkout.ts", "export const checked = true;\n");
    repo.commitAll("implement the claimed checkout task");
    repo.git("push", "-q", "origin", "feat/alpha");
    expect(remote("rev-parse", "feat/alpha")).not.toBe(pickup);
  }
  const head = repo.git("rev-parse", "HEAD");
  const evidence = head + " on origin/feat/alpha · tests/checkout.ts";
  const prior = stable();
  const before = tip();
  const task = ["phase", "tick", "alpha", "1", "1.1"];
  const args = [...task, "--evidence", "tests/checkout.ts"];
  const recovery = [...task, "--recover"];
  start("update");
  const fault = interrupt(pilot);
  const failed = await invoke(...args);
  expect(failed).toMatchObject({ ok: false, status: "pending-task", n: 1, next: recovery, reason: expect.stringContaining("unconfirmed") });
  const entries = queued();
  expect(entries).toMatchObject([{ command: "paired-progress", actor: { ref: actor },
    args: { base: before, head, operation: { action: "tick", task: "1.1", evidence: "tests/checkout.ts" } } }]);
  const attempted = entries[0]?.attempt;
  if (!attempted) throw Error("missing attempt");
  const lost = mode === "lost";
  const saved = tip();
  expect(saved).toBe(lost ? attempted.commit : before);
  expect(phase()?.tasks.map(t => t.done)).toEqual([lost, false]);
  expect(stable()).toEqual(prior);
  fault.reconnect();
  expect((await invoke("reply", ...args)).ok).toBeFalse();
  const retry = "Please retry it.";
  async function inspect() {
    start("update");
    const question = await invoke(...recovery);
    if (!question.ok || question.value.kind !== "question") throw Error(JSON.stringify(question));
    const { finalAnswer } = question.value;
    expect(finalAnswer).not.toMatch(/Check [a-f0-9]{64}/);
    for (const expected of ["Retry only this task update once?", evidence, "1.1", saved, "receipt #1"]) expect(finalAnswer).toContain(expected);
    return finalAnswer;
  }
  if (lost) {
    select("other-" + sessionId);
    expect((await invoke(...recovery)).ok).toBeFalse();
    select(sessionId);
    expect((await invoke(...task.slice(0, -1), "1.2", "--recover")).ok).toBeFalse();
    expect((await invoke(...args)).ok).toBeFalse();
  } else if (mode === "published") {
    reply(await inspect(), retry);
    repo.write("unpublished.ts", "unrelated local work\n");
    expect((await invoke("reply", ...recovery)).ok).toBeFalse();
    expect(readFileSync(join(repo.dir, "unpublished.ts"), "utf8")).toBe("unrelated local work\n");
    unlinkSync(join(repo.dir, "unpublished.ts"));
    remote("update-ref", "refs/heads/feat/alpha", pickup, head);
    expect((await invoke("reply", ...recovery)).ok).toBeFalse();
    expect(remote("rev-parse", "feat/alpha")).toBe(pickup);
    expect(tip()).toBe(saved);
    remote("update-ref", "refs/heads/feat/alpha", head, pickup);
    reply(await inspect(), retry);
  } else {
    reply(await inspect(), "Keep it pending");
    expect((await invoke("reply", ...recovery)).ok).toBeFalse();
    const question = await inspect();
    const final = reply(question, retry);
    final.text = question.replace("tests/checkout.ts", "unreviewed.ts");
    expect((await invoke("reply", ...recovery)).ok).toBeFalse();
    final.text = question;
    select("other-" + sessionId);
    expect((await invoke("reply", ...recovery)).ok).toBeFalse();
    select(sessionId);
  }
  if (mode === "offline") {
    const advanced = remote("commit-tree", saved + "^{tree}", "-p", saved, "-m", "independent board change");
    remote("update-ref", RECORD_REF, advanced, saved);
    expect((await invoke("reply", ...recovery)).ok).toBeFalse();
    expect(tip()).toBe(advanced);
    remote("update-ref", RECORD_REF, saved, advanced);
    reply(await inspect(), retry);
  }
  expect(queued()).toEqual(entries);
  expect(fault.attempts()).toBe(1);
  const result = await invoke(...(lost ? [] : ["reply"]), ...recovery);
  expect(result).toMatchObject({ ok: true, value: { kind: "recovered", board: tip(), checked: 1, total: 2, complete: false,
    mode: lost ? "reconcile" : "retry", evidence } });
  expect(queued()).toHaveLength(0);
  expect(phase()?.tasks.map(t => t.done)).toEqual([true, false]);
  expect(phase()?.tasks[0]).toMatchObject({ doneBySession: { ref: actor }, evidence });
  expect(doc(sessionDocPath(actor))).toMatchObject({ ref: actor, spec: "alpha", mode: "execute", planVersion: 1 });
  expect(remote("rev-list", "--count", before + ".." + tip())).toBe("1");
  if (lost) expect(tip()).toBe(saved);
  const after = tip();
  expect((await invoke("reply", ...recovery)).ok).toBeFalse();
  expect((await invoke(...recovery)).ok).toBeFalse();
  expect(fault.attempts()).toBe(lost ? 1 : 2);
  expect(tip()).toBe(after);
  expect(stable()).toEqual(prior);
}
