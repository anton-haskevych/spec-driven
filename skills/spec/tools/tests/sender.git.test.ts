import { afterAll, beforeAll, expect, test } from "bun:test";
import { gitAt, gitCommonDir } from "../core/git";
import { changePlanners } from "../plan/intents";
import { validateRecordDoc } from "../plan/kinds";
import { tickPlan } from "../plan/ops/tick";
import { saveChange } from "../record/save-change";
import { unsentChanges } from "../record/unsent";
import { sendGroup } from "../sync/send";
import { senderPorts } from "../sync/sender-ports";
import { openUpkeep } from "../sync/keep-current";
import { isolatedAsyncRunner, isolatedRunner, type TestRepo, type WorkingCopy } from "./git-repo";
import { joinedRepo, recordPhase } from "./joined-repo";
import { valueOf } from "./hub-fixture";
import { cannedGh } from "./stub-runner";

const REAL_GIT_MS = 30_000;
const BRANCH = "feat/alpha-pr-a";

let repo: TestRepo, first: WorkingCopy, second: WorkingCopy;
beforeAll(() => {
  repo = joinedRepo("spec-sender-");
  [first, second] = [repo.clone("first"), repo.clone("second")];
}, REAL_GIT_MS);
afterAll(() => repo.cleanup());

test("a tick made in one clone is sent from another: its commit goes first, and the board never says that it is missing", async () => {
  const runners = { runner: isolatedRunner, asyncRunner: cannedGh(isolatedAsyncRunner, [[["gh"], { stdout: "[]" }]]) };
  const upkeep = valueOf(openUpkeep(first.dir, runners.runner, runners.asyncRunner));
  const ports = senderPorts(upkeep, first.dir, runners, Date.now)!;
  expect(await ports.refresh()).toBeUndefined();

  second.git("checkout", "-q", "-b", BRANCH);
  second.write("src/one.ts", "one\n");
  second.commitAll("one");
  const commit = second.git("rev-parse", "HEAD");
  const tick = { spec: "alpha", phase: "2", task: "2.3", evidence: `${commit} on origin/${BRANCH}`, at: "2026-12-23T10:00:00Z", tree: "second", unpushed: true };
  const place = { hub: upkeep.hub, project: upkeep.project, commonDir: valueOf(gitCommonDir(gitAt(second.dir, isolatedRunner))), planners: changePlanners, validate: validateRecordDoc };
  expect(saveChange(place, { command: "tick", args: tick }, tickPlan(tick)).kind).toBe("saved");

  expect(await sendGroup(ports)).toEqual({ kind: "sent", count: 1 });
  expect(first.git("ls-remote", "origin", `refs/heads/${BRANCH}`)).toStartWith(commit);
  const done = recordPhase(repo, "2").tasks.find(({ id }) => id === "2.3");
  expect(done).toMatchObject({ done: true, evidence: tick.evidence });
  expect(done).not.toHaveProperty("unpushed");
  expect(valueOf(unsentChanges(upkeep.hub, upkeep.project))).toEqual([]);

  // Its branch was rewritten before the change could go.
  const lost = { ...tick, task: "2.4", evidence: `${second.git("commit-tree", "HEAD^{tree}", "-m", "elsewhere")} on origin/${BRANCH}` };
  saveChange(place, { command: "tick", args: lost }, tickPlan(lost));
  expect(await sendGroup(ports)).toEqual({ kind: "nothing" });
  expect(upkeep.hub.db.query("SELECT text FROM events WHERE kind = 'change-dropped'").all()).toEqual([{ text: expect.stringContaining("Tick it again") }]);
  upkeep.close();
}, REAL_GIT_MS);
