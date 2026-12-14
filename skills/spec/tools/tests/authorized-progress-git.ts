import { expect } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { phaseDocPath, specDocPath } from "../plan/kinds";
import { RECORD_REF } from "../record/layout";
import { listOutbox, outboxDir } from "../record/outbox";
import { gitRecordPort } from "../record/ref";
import { runCoordinationRequest } from "../runtime/codex/coordination-request";
import { claimPath } from "./claims-managed-fixture";
import type { TestRepo } from "./git-repo";
import { phaseFixture, type PhaseRunners } from "./shared-phase-fixture";

export async function fileTicks(repo: TestRepo, runners: PhaseRunners, policy: "file-main" | "branch") {
  const f = await phaseFixture(repo, runners, policy);
  const direct = policy === "branch";
  const mode = direct ? "execute" : "resume";
  const request = [mode, "alpha", "1"];
  const start = await f.run(request, mode);
  if (!start.ok) throw Error(start.reason);
  if (start.value.kind === "orientation") {
    expect(await f.run(request, "confirm", start.value.finalAnswer)).toMatchObject({ ok: true, value: { kind: "working" } });
  } else expect(start.value.kind).toBe("working");
  const turn = direct ? "first" : "update";
  const port = f.observe(direct ? "execute alpha 1" : "update alpha 1", turn, turn);
  const args = ["update", "alpha", "1", "--task", "#1"];
  const evidence = "src/alpha.ts";
  const command = [...args, "--evidence", evidence];
  const read = (path: string) => readFileSync(join(f.cwd, path), "utf8");
  const claim = read(claimPath);
  const phase = "docs/specs/alpha/phases/phase-1.md";
  const progress = "docs/specs/alpha/progress.md";
  const before = read(phase);
  const overview = read(progress);
  f.sends.length = 0;
  expect((await runCoordinationRequest(args, undefined, port)).ok).toBeFalse();
  expect((await runCoordinationRequest(command, undefined, { ...port, matchesRequest: () => false })).ok).toBeFalse();
  expect(read(phase)).toBe(before);
  expect(await runCoordinationRequest(command, undefined, port)).toMatchObject({ ok: true,
    value: { kind: "updated", plan: "files", task: "#1", evidence } });
  const receipt = readFileSync(f.file + ".ticks", "utf8");
  expect(JSON.parse(receipt).ticks).toEqual([expect.objectContaining({ selector: "#1", item: "Work", turn, evidence })]);
  expect((await runCoordinationRequest(command, undefined, port)).ok).toBeFalse();
  expect(readFileSync(f.file + ".ticks", "utf8")).toBe(receipt);
  expect(read(phase)).toBe(before.replace("[ ] Work", "[x] Work — " + evidence));
  expect(read(progress)).toBe(overview.replace("[ ] Phase", "[x] Phase"));
  expect(read(claimPath)).toBe(claim);
  expect(f.sends).toEqual([]);
  expect(f.unexpected).toEqual([]);
}

export async function recoverCurrentTick(repo: TestRepo, runners: PhaseRunners) {
  let lose = false;
  const f = await phaseFixture(repo, { ...runners, runner: { run(argv, options) {
    const result = runners.runner.run(argv, options);
    if (lose && argv.includes("push") && argv.at(-1)?.endsWith(":" + RECORD_REF)) {
      lose = false;
      return { code: 1, stdout: "", stderr: "connection lost" };
    }
    return result;
  } } });
  const resume = ["resume", "alpha", "1"];
  const first = await f.run(resume, "resume");
  if (!first.ok || first.value.kind !== "orientation") throw Error(JSON.stringify(first));
  const question = first.value.finalAnswer;
  expect(await f.run(resume, "confirm", question)).toMatchObject({ ok: true, value: { kind: "working" } });
  const port = f.observe("resume alpha 1", "reply", "first", question);
  const tick = ["phase", "tick", "alpha", "1", "1.1"];
  const apply = () => runCoordinationRequest([...tick, "--evidence", "src/alpha.ts"], undefined, port);
  const recover = () => runCoordinationRequest([...tick, "--recover"], undefined, port);
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const tip = () => remote("rev-parse", RECORD_REF);
  const parent = tip();
  const claim = readFileSync(join(f.cwd, claimPath), "utf8");
  f.sends.length = 0;
  lose = true;
  expect(await apply()).toMatchObject({ ok: false, status: "pending-task", next: [...tick, "--recover"] });
  const landed = tip();
  expect(remote("rev-parse", landed + "^")).toBe(parent);
  const queue = () => listOutbox(outboxDir(f.native.common), [f.native.own.source]);
  const pending = queue();
  expect(pending).toMatchObject([{ attempt: { commit: landed }, actor: { ref: f.native.own } }]);
  expect((await apply()).ok).toBeFalse();
  f.capture.answer = "Stop";
  expect((await recover()).ok).toBeFalse();
  f.capture.answer = "That one";
  expect(queue()).toEqual(pending);
  expect(await recover()).toMatchObject({ ok: true, value: { kind: "recovered", board: landed, mode: "reconcile", checked: 1 } });
  expect((await recover()).ok).toBeFalse();
  expect(queue()).toEqual([]);
  expect(f.sends).toEqual([landed + ":" + RECORD_REF]);
  expect(tip()).toBe(landed);
  expect(readFileSync(join(f.cwd, claimPath), "utf8")).toBe(claim);
  expect(f.unexpected).toEqual([]);
}

export async function changedTask(repo: TestRepo, runners: PhaseRunners) {
  const f = await phaseFixture(repo, runners, "gate");
  expect(await f.run(["execute", "alpha", "1"], "execute")).toMatchObject({ ok: true, value: { kind: "working" } });
  const port = f.observe("execute alpha 1", "first", "first");
  const records = gitRecordPort(f.git)!;
  const origin = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const sha = origin("rev-parse", RECORD_REF);
  const phase = phaseDocPath("alpha", "1");
  const spec = specDocPath("alpha");
  const doc = (path: string) => JSON.parse(origin("show", sha + ":" + path));
  const row = doc(phase);
  f.sends.length = 0;
  for (const extra of [[], ["--evidence", "src/alpha.ts"]]) {
    const gate = ["phase", "tick", "alpha", "1", "1.2", ...extra];
    expect((await runCoordinationRequest(gate, undefined, port)).ok).toBeFalse();
  }
  expect(f.sends).toEqual([]);
  expect(origin("rev-parse", RECORD_REF)).toBe(sha);
  for (const [path, value] of [
    [phase, { ...row, tasks: [{ ...row.tasks[0], text: "A different task" }, row.tasks[1]] }],
    [spec, { ...doc(spec), planVersion: 2 }],
  ] as const) {
    const changed = records.commit({ kind: "at", sha }, [{ path, text: JSON.stringify(value) }], "independent change");
    if (!changed.ok) throw Error(changed.reason);
    expect(records.push(changed.value, { kind: "at", sha }).kind).toBe("pushed");
    f.sends.length = 0;
    const args = ["update", "alpha", "1", "--task", "1.1", "--evidence", "src/alpha.ts"];
    expect((await runCoordinationRequest(args, undefined, port)).ok).toBeFalse();
    expect(f.sends).toEqual([]);
    expect(origin("rev-parse", RECORD_REF)).toBe(changed.value);
    origin("update-ref", RECORD_REF, sha, changed.value);
  }
}
