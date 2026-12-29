import { cloudSteps } from "../commands/crew/cloud-steps";
import { crewDepsOn } from "./crew-fake-deps";
import type { Worker } from "../crew/rules/crews";
import { valueOf } from "./hub-fixture";
import { crewAtWork } from "./release-crew";
import { SESSION } from "./release-repo";
import { gitAt } from "../core/git";
import { systemGitSeams, type GitSeams } from "../core/git-seams";
import { changesHere } from "../record/changes-here";
import { planning } from "../plan/intents";
import { tickPlan } from "../plan/ops/tick";
import { noteWaiting } from "../record/unsent";
import { lookHere, sendHere } from "./send-here";
import { expect, test } from "bun:test";
import { prMerge } from "../commands/pr/merge";
import type { Runner } from "../core/run";
import type { ProjectCrews } from "../crew/project-crews";
import { prDocPath } from "../plan/kinds";
import { isolatedRunner, type TestRepo } from "./git-repo";
import type { ReleaseSpec, Lanes } from "./release-repo";

interface Releases {
  merge(number: number, branch: string, how: string[]): Runner;
  crews: ProjectCrews;
  proceed(runner: Runner, seams?: Partial<GitSeams>): Promise<string>;
  finish(group: string, id: string): Promise<void>;
}

export function resumeAfterMerge(getRepo: () => TestRepo,
  start: (spec: string, lanes: Lanes, cut?: { shipAlone: string[] }) => Promise<ReleaseSpec>,
  releasesOf: (work: ReleaseSpec, groups: string[]) => Promise<Releases>,
  nextBranch: (reply: string) => string) {
  test("a merge after the cloud claim blocks publication from a reused checkout", async () => {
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
      const steps = cloudSteps({ crews: prs.crews, root: repo.dir, deps, mainFolder: () => repo.dir, objection: async () => undefined,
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
  }, 90_000);

  test("a delayed handoff keeps the original lane through pause, takeover and publication", async () => {
    const repo = getRepo();
    const work = await start("delayed", { A: { 1: 1 }, B: { 2: 1 } });
    const prs = await releasesOf(work, ["A", "B"]);
    const lane = work.lane("B");
    const shipped = await work.build("A", "1.1");
    await prs.finish("A", "1");
    const gh = prs.merge(19, work.branch, ["--squash"]);
    const delivery = { number: 19, head: repo.git("rev-parse", "origin/" + work.branch), phases: [{ id: "1", tasks: ["1.1"], commits: [shipped] }] };
    await work.write([{ op: "update", path: prDocPath(work.spec, "default"), patch: { number: 19, state: "open", delivery } }]);
    await prMerge(repo.dir, ["19"], { runner: gh, now: work.deps.now, env: {} });
    await lookHere(repo.dir, isolatedRunner);
    const sha = work.commit(lane, "src/delayed/2.1.ts");
    lane.git("push", "-q", "origin", "HEAD");
    const evidence = sha + " on origin/feat/delayed-pr-b";
    const args = { spec: work.spec, phase: "2", task: "2.1", evidence, at: new Date().toISOString(), tree: "B" };
    const changes = changesHere(gitAt(repo.dir, isolatedRunner), () => {})!;
    const saved = changes.save({ command: "tick", args }, tickPlan(args), planning);
    if (saved.kind !== "saved") throw Error(JSON.stringify(saved));
    const attempt = (during: () => Promise<void>) => prs.proceed(gh, { recordPorts(git, startSender) {
      const ports = systemGitSeams.recordPorts(git, startSender)!;
      return { ...ports, changes: { ...changes, async letLeave(these) {
        expect(valueOf(changes.waiting()).filter(these).map(row => row.id)).toEqual([saved.id]);
        await during();
        return valueOf(changes.waiting()).filter(these);
      } } };
    } });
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
    expect(await attempt(async () => { crewAtWork(prs.crews, work.spec, SESSION); })).toMatch(/finished|took this crew over/);
    expect(repo.git("ls-remote", "origin", "refs/heads/crew/delayed-*")).toBe("");
    const reply = await attempt(() => sendHere({ commonDir: prs.crews.commonDir }, isolatedRunner));
    expect(nextBranch(reply)).toStartWith("crew/delayed-");
    expect(work.phase("2")).toMatchObject({ pr: "B", tasks: [{ done: true, evidence }] });
    await work.mergeBack("B", "2");
    expect(work.delivers(nextBranch(reply))).toEqual(["src/delayed/2.1.ts"]);
  }, 90_000);
}
