import { recordPortsOf } from "../sync/write-ports";
import { cardDocPath } from "../cards/paths";
import { cardDoc } from "./record-factories";
import { cloudSteps } from "../commands/crew/cloud-steps";
import { crewDepsOn } from "./crew-fake-deps";
import type { Worker } from "../crew/rules/crews";
import { valueOf } from "./hub-fixture";
import { crewAtWork } from "./release-crew";
import { SESSION } from "./release-repo";
import { gitAt } from "../core/git";
import type { GitSeams } from "../core/git-seams";
import { changesHere } from "../record/changes-here";
import { planning } from "../plan/intents";
import { tickPlan } from "../plan/ops/tick";
import { noteWaiting } from "../record/unsent";
import { lookHere, sendHere } from "./send-here";
import { expect, test } from "bun:test";
import { prMerge } from "../commands/pr/merge";
import type { Runner } from "../core/run";
import type { ProjectCrews } from "../crew/project-crews";
import { bringLaneBack } from "../plan/lane-delivery";
import { deliverPhase } from "../crew/deliver-lane";
import { claimRef } from "../claims/remote-payload";
import { readPlansAt } from "../plan/read-plans";
import { phaseDocPath, specDocPath, prDocPath } from "../plan/kinds";
import { isolatedRunner, type TestRepo } from "./git-repo";
import type { ReleaseSpec, Lanes } from "./release-repo";

interface Releases {
  merge(number: number, branch: string, how: string[]): Runner;
  crews: ProjectCrews;
  proceed(runner: Runner, seams?: Partial<GitSeams>, codex?: boolean): Promise<string>;
  finish(group: string, id: string): Promise<void>;
}

interface Replay {
  getRepo(): TestRepo;
  start: (spec: string, lanes: Lanes, cut?: { shipAlone: string[] }) => Promise<ReleaseSpec>;
  releasesOf: (work: ReleaseSpec, groups: string[]) => Promise<Releases>;
  nextBranch(reply: string): string;
}

export function resumeAfterMerge(replay: Replay) {
  test("a merge after the cloud claim blocks publication from a reused checkout", () => mergedDuringPlacement(replay), 90_000);
  test("the last task closes after a legacy merge and the same claim completes one handoff", () => lastTask(replay), 90_000);
  test("a delayed handoff keeps the original lane through pause, takeover and publication", () => delayed(replay), 90_000);
}

async function checkFallback(work: ReleaseSpec) {
  const runner: Runner = { run: (argv, options) => argv.includes("-S")
    ? { code: 128, stdout: "", stderr: "no history" } : isolatedRunner.run(argv, options) };
  expect(await bringLaneBack(work.lane("B").dir, work.spec, { ...work.deps, runner }))
    .toEqual({ ok: false, reason: expect.stringContaining("unverified") });
  expect(await bringLaneBack(work.lane("D").dir, work.spec, work.deps))
    .toMatchObject({ ok: false, shipsAlone: true });
}

async function mergedDuringPlacement({ getRepo, start, releasesOf }: Replay) {
  const repo = getRepo(), spec = "placed";
  const work = await start(spec, { A: { 1: 1 }, B: { 2: 1 } });
  const prs = await releasesOf(work, ["A", "B"]);
  const lane = work.lane("B");
  lane.git("push", "-q", "origin", "HEAD");
  await work.build("A", "1.1");
  await prs.finish("A", "1");
  await work.holding(lane, "2", async () => {
    const worker: Worker = { id: "assigned", project: prs.crews.project, host: "codex", kind: "execute", spec, target: "2",
      title: "placed execute 2", madeAt: 1, state: "starting", session: SESSION, cwd: lane.dir, branch: "feat/placed-pr-b", cloud: { branch: "cloud/placed" } };
    const deps = crewDepsOn(isolatedRunner, { now: work.deps.now });
    const steps = cloudSteps({ crews: prs.crews, root: repo.dir, deps, mainFolder: () => repo.dir, objection: async () => undefined, lacks: () => undefined,
      folder: async () => { throw Error("already placed"); }, toldTo: () => ({ hold: false, notes: [] }) });
    const base = valueOf(await steps.publish(worker));
    const gh = prs.merge(18, work.branch, ["--squash"]);
    await prMerge(repo.dir, ["18"], { runner: gh, now: work.deps.now, env: {} });
    await lookHere(repo.dir, isolatedRunner);
    expect(await steps.brief({ ...worker, cloud: { ...worker.cloud!, base } }, [])).toEqual({ ok: false, reason: expect.stringContaining("next shared branch") });
    expect(await steps.cut(worker, { branch: "cloud/placed", base })).toEqual({ ok: false, reason: expect.stringContaining("next shared branch") });
    expect(await steps.publish(worker)).toEqual({ ok: false, reason: expect.stringContaining("next shared branch") });
    expect(repo.git("ls-remote", "origin", "refs/heads/cloud/placed")).toBe("");
  });
}

async function lastTask({ getRepo, start, releasesOf, nextBranch }: Replay) {
  const repo = getRepo(), spec = "late";
  const work = await start(spec, { A: { 1: 1 }, B: { 2: 1 }, D: { 3: 1 } }, { shipAlone: ["D"] });
  const prs = await releasesOf(work, ["A", "B", "D"]);
  const lane = work.lane("B"), branch = "feat/late-pr-b";
  await work.write([
    { op: "create", path: cardDocPath("c96"), doc: cardDoc({ coveredBy: [spec] }) },
    { op: "update", path: specDocPath(spec), patch: { ship: "hold-for-review" } },
    { op: "update", path: phaseDocPath(spec, "2"), patch: { needs: ["1"] } },
    { op: "update", path: phaseDocPath(spec, "3"), patch: { deployed: "2026-12-01" } },
  ]);
  await work.build("A", "1.1");
  await prs.finish("A", "1");
  const gh = prs.merge(17, work.branch, ["--squash"]);
  await prMerge(repo.dir, ["17"], { runner: gh, now: work.deps.now, env: {} });
  const sha = await work.build("B", "2.1");
  lane.git("push", "-q", "origin", "HEAD");
  const tasks = work.phase("2").tasks.map(t => ({ ...t, doneAt: "2026-12-30T11:00:00Z" }));
  await work.write([{ op: "update", path: phaseDocPath(spec, "2"), patch: { tasks } }]);
  await lookHere(repo.dir, isolatedRunner);
  await checkFallback(work);
  const before = work.phase("2");
  const handoff = () => deliverPhase(lane.dir, spec, sha, { branch, main: "main", closed: () => undefined, gate: () => undefined }, work.deps);
  await work.holding(lane, "2", async () => {
    const claim = () => repo.git("ls-remote", "origin", claimRef(spec, "2"));
    const held = claim();
    expect(held).not.toBe("");
    expect(await handoff()).toMatchObject({ kind: "waits", reason: expect.stringContaining("crew continue") });
    expect(claim()).toBe(held);
    const next = nextBranch(await prs.proceed(gh));
    expect(next).toStartWith("crew/late-");
    const plan = readPlansAt(repo.dir, work.deps, work.deps.now()).joined(spec);
    expect(plan?.spec).toMatchObject({ ship: "hold-for-review", specBranch: { shipAlone: ["D"] } });
    expect(work.phase("2")).toEqual(before);
    expect(await handoff()).toMatchObject({ kind: "back", about: "moved" });
    await work.takeIn("B");
    expect(await handoff()).toEqual({ kind: "done" });
    expect(work.delivers(next)).toEqual(["src/late/2.1.ts"]);
    expect(work.pushes()?.filter(p => typeof p.by === "object" && p.by.phase === "2")).toHaveLength(1);
    expect(repo.git("ls-remote", "origin", "refs/heads/crew/late-*").split("\n")).toHaveLength(1);
  });
}

function loseContinuationReply(gh: Runner) {
  let attempts = 0;
  const lost: Runner = { run(argv, options) {
    if (argv[0] === "gh" && argv.includes("create")) throw Error("unexpected PR creation");
    const result = gh.run(argv, options);
    if (!argv.includes("--atomic") || !argv.includes("push")) return result;
    attempts++;
    return { code: 1, stdout: "", stderr: "lost reply" };
  } };
  return { runner: lost, attempts: () => attempts };
}

async function delayed({ getRepo, start, releasesOf, nextBranch }: Replay) {
  const repo = getRepo();
  const work = await start("delayed", { A: { 1: 1 }, B: { 2: 1 } });
  const prs = await releasesOf(work, ["A", "B"]);
  const lane = work.lane("B");
  const gh = await mergeFirstRelease(repo, work, prs);
  const sha = work.commit(lane, "src/delayed/2.1.ts");
  lane.git("push", "-q", "origin", "HEAD");
  const evidence = sha + " on origin/feat/delayed-pr-b";
  const args = { spec: work.spec, phase: "2", task: "2.1", evidence, at: "2026-12-30T11:00:00Z", tree: "B" };
  const changes = changesHere(gitAt(repo.dir, isolatedRunner), () => {})!;
  const saved = changes.save({ command: "tick", args }, tickPlan(args), planning);
  if (saved.kind !== "saved") throw Error(JSON.stringify(saved));
  const lost = loseContinuationReply(gh);
  const attempt = (during: () => Promise<void>, codex = false) => prs.proceed(lost.runner, { recordPorts(git) {
    const ports = recordPortsOf(git, {})!;
    return { ...ports, changes: { ...changes, async letLeave(these) {
      expect(valueOf(changes.waiting()).filter(these).map(row => row.id)).toEqual([saved.id]);
      await during();
      return valueOf(changes.waiting()).filter(these);
    } } };
  } }, codex);
  valueOf(noteWaiting(prs.crews.hub, [{ id: saved.id, reason: "remote offline" }]));
  const pending = await attempt(async () => {});
  expect(pending).toContain("board change #" + saved.id);
  expect(pending).toContain("remote offline");
  expect(pending).toContain("2.1");
  expect(work.phase("2").tasks[0]?.done).toBe(false);
  const stale = (reason: string | null) => work.write([{ op: "update", path: "specs/delayed/spec.json", patch: { stale: reason } }]);
  expect(await attempt(() => stale("new decision"))).toContain("new decision");
  await stale(null);
  const state = (paused: boolean) => valueOf(prs.crews.store.change(rows => ({ ok: true, value: { ...rows,
    runs: rows.runs.map(run => run.spec === work.spec ? { ...run, state: paused ? "paused" as const : "running" as const } : run) } })));
  expect(await attempt(async () => { state(true); })).toContain("paused");
  state(false);
  expect(await attempt(async () => { crewAtWork(prs.crews, work.spec, "codex-" + SESSION); })).toMatch(/finished|took this crew over/);
  expect(repo.git("ls-remote", "origin", "refs/heads/crew/delayed-*")).toBe("");
  const reply = await attempt(() => sendHere({ commonDir: prs.crews.commonDir }, isolatedRunner), true);
  expect(lost.attempts()).toBe(1);
  expect(repo.git("ls-remote", "origin", "refs/heads/crew/delayed-*").split("\n")).toHaveLength(1);
  expect(nextBranch(reply)).toStartWith("crew/delayed-");
  expect(work.phase("2")).toMatchObject({ pr: "B", tasks: [{ done: true, evidence }] });
  await work.mergeBack("B", "2");
  expect(work.delivers(nextBranch(reply))).toEqual(["src/delayed/2.1.ts"]);
}

async function mergeFirstRelease(repo: TestRepo, work: ReleaseSpec, prs: Releases) {
  const shipped = await work.build("A", "1.1");
  await prs.finish("A", "1");
  const gh = prs.merge(19, work.branch, ["--squash"]);
  const delivery = { number: 19, head: repo.git("rev-parse", "origin/" + work.branch), phases: [{ id: "1", tasks: ["1.1"], commits: [shipped] }] };
  await work.write([{ op: "update", path: prDocPath(work.spec, "default"), patch: { number: 19, state: "open", delivery } }]);
  await prMerge(repo.dir, ["19"], { runner: gh, now: work.deps.now, env: {} });
  await lookHere(repo.dir, isolatedRunner);
  return gh;
}
