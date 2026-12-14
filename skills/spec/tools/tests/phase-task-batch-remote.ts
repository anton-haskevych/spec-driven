import { expect } from "bun:test";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { readPhaseDoc } from "../plan/docs/phase-doc";
import { phaseDocPath, specDocPath, validateRecordDoc } from "../plan/kinds";
import { PLAN_INTENTS } from "../plan/plan-intents";
import { RECORD_REF } from "../record/layout";
import { gitRecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import type { TestRepo } from "./git-repo";
import { SPEC } from "./join-fixtures";
import type { phaseSplitChecks } from "./phase-structure-remote";

type Session = Parameters<typeof phaseSplitChecks>[1];

export async function taskBatchChecks(repo: TestRepo, runner: Runner, { request, question, invoke, publish }: Session) {
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const tip = () => remote("rev-parse", RECORD_REF);
  const doc = (path: string) => JSON.parse(remote("show", RECORD_REF + ":" + path));
  const phase = (id: string) => {
    const row = readPhaseDoc(doc(phaseDocPath(SPEC, id))).doc;
    if (!row) throw Error("missing batch phase");
    return row;
  };
  const version = (planVersion: number) => expect(doc(specDocPath(SPEC))).toMatchObject({ planVersion });
  const yes = "Yes, update this plan";
  const reply = () => invoke("reply", "board");
  const main = remote("rev-parse", "main");
  const initial = tip();
  const [one, two, three] = [phase("1"), phase("2"), phase("3")] as const;
  const add = ["phase", "task", SPEC, "1", "--add", "Build", "--add", "Review the work"];
  request();
  const proposal = await question(add, yes);
  expect(proposal).toContain("from plan v1 to v2");
  expect(proposal).toContain('Add these tasks to phase 1 "P1" in one plan change.');
  expect(proposal).toContain('"1.2" "Build"');
  expect(proposal).toContain('"1.3" "Review the work"');
  await publish("landed");
  expect(remote("rev-parse", RECORD_REF + "~2")).toBe(initial);
  const added = tip();
  version(2);
  const build = { id: "1.2", text: "Build", done: false };
  const review = { id: "1.3", text: "Review the work", done: false };
  expect(phase("1")).toEqual({ ...one, tasks: [...one.tasks, build, review] });
  expect((await reply()).ok).toBeFalse();
  request();
  const move = ["phase", "move", SPEC, "1.3", "3.1", "--to", "2"];
  for (const args of [add, add.with(-1, "Only partly new"), move.with(4, "missing"), move.with(4, "2.2"),
    [...move, "--from", "1"], move.with(4, "2.1").with(-1, "3")]) {
    expect((await invoke(...args)).ok).toBeFalse();
  }
  expect(tip()).toBe(added);
  const old = await question(move, yes);
  expect(old).toContain('"1.3" "Review the work" from phase 1');
  expect(old).toContain('"3.1" "Gamma" from phase 3');
  const port = gitRecordPort(gitAt(repo.dir, runner));
  if (!port) throw Error("missing batch origin");
  const change = PLAN_INTENTS.task.plan({ spec: SPEC, phase: "3", action: "edit", task: "3.1", text: "Revised" });
  const peer = await writeRecord(port, change, { validate: validateRecordDoc });
  if (peer.kind !== "landed") throw Error(peer.kind);
  expect((await reply()).ok).toBeFalse();
  expect(tip()).toBe(peer.tip);
  version(3);
  expect(phase("1").tasks.at(-1)).toEqual(review);
  expect(phase("2")).toEqual(two);
  const revised = { id: "3.1", text: "Revised", done: false };
  expect(phase("3").tasks).toEqual([revised]);
  request();
  const fresh = await question(move, yes);
  expect(fresh).toContain("from plan v3 to v4");
  expect(fresh).toContain('Move these tasks to phase 2 "P2" in one plan change.');
  expect(fresh).toContain('"3.1" "Revised" from phase 3');
  await publish("landed");
  expect(remote("rev-parse", RECORD_REF + "~2")).toBe(peer.tip);
  version(4);
  expect(phase("1")).toEqual({ ...one, tasks: [...one.tasks, build] });
  expect(phase("2")).toEqual({ ...two, tasks: [...two.tasks, review, revised] });
  expect(phase("3")).toEqual({ ...three, tasks: [] });
  const moved = tip();
  expect((await reply()).ok).toBeFalse();
  request();
  expect((await invoke(...move)).ok).toBeFalse();
  expect(tip()).toBe(moved);
  expect(remote("rev-parse", "main")).toBe(main);
  expect(repo.git("status", "--porcelain")).toBe("");
}
