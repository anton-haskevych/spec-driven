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
import { releaseRequest, sealedRelease } from "./record-factories";
import { gitRecordPort } from "../record/ref";
import { serializeDoc } from "../record/document";
import { specDocPath } from "../plan/kinds";
import type { ReleaseRequest } from "../plan/docs/release-doc";
import { commitsOnNoRemote } from "../workspaces/changes";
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

test("while a release holds the branch, the commits of its ticks are safe on the remote, and they land after it", async () => {
  const SHARED = "feat/alpha";
  const runners = { runner: isolatedRunner, asyncRunner: cannedGh(isolatedAsyncRunner, [[["gh"], { stdout: "[]" }]]) };
  const upkeep = valueOf(openUpkeep(first.dir, runners.runner, runners.asyncRunner));
  const ports = senderPorts(upkeep, first.dir, runners, Date.now)!, port = gitRecordPort(gitAt(first.dir, isolatedRunner))!;
  const release = (value: ReleaseRequest | undefined) => {
    const tip = port.fetchTip();
    if (tip.kind !== "at") throw Error("no record");
    const spec = JSON.parse(first.git("show", `${tip.sha}:${specDocPath("alpha")}`));
    port.push(valueOf(port.commit(tip, [{ path: specDocPath("alpha"), text: serializeDoc({ ...spec, release: value }) }], "release")), tip);
  };
  const remote = (pattern: string) => first.git("ls-remote", "origin", pattern).split("\n").filter(Boolean).map((line) => line.split("\t")[0]);

  first.git("checkout", "-q", "-b", SHARED);
  first.git("push", "-q", "origin", SHARED);
  release(releaseRequest({ pr: 7, sealed: sealedRelease({ branch: SHARED }) }));
  expect(await ports.refresh()).toBeUndefined();
  const place = { hub: upkeep.hub, project: upkeep.project, commonDir: valueOf(gitCommonDir(gitAt(first.dir, isolatedRunner))), planners: changePlanners, validate: validateRecordDoc };
  const commits = ["2.4", "2.5"].map((task) => {
    first.write(`src/${task}.ts`, task);
    first.commitAll(task);
    const commit = first.git("rev-parse", "HEAD");
    const tick = { spec: "alpha", phase: "2", task, evidence: `${commit} on origin/${SHARED}`, at: "2026-12-23T10:00:00Z", tree: "first", unpushed: true };
    expect(saveChange(place, { command: "tick", args: tick }, tickPlan(tick)).kind).toBe("saved");
    return commit;
  });
  await sendGroup(ports);
  expect(remote("refs/spec-held/alpha/*").sort()).toEqual([...commits].sort());
  expect(remote(`refs/heads/${SHARED}`)).not.toContain(commits[1]);
  expect(valueOf(unsentChanges(upkeep.hub, upkeep.project)).map(({ held }) => held)).toEqual([true, true]);
  expect(commitsOnNoRemote(gitAt(first.dir, isolatedRunner))).toEqual({ ok: true, value: { kind: "count", commits: 0 } });

  release(undefined);
  expect(await sendGroup(ports)).toEqual({ kind: "sent", count: 2 });
  expect(remote(`refs/heads/${SHARED}`)).toEqual([commits[1]]);
  expect(remote("refs/spec-held/alpha/*")).toEqual([]);
  expect(recordPhase(repo, "2").tasks.map(({ done }) => done)).toEqual([true, true, true]);
  upkeep.close();
}, REAL_GIT_MS);
