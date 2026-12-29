import { rmSync } from "node:fs";
import { join } from "node:path";
import { ghPrViewJson } from "./pr-factories";
import { hostname } from "node:os";
import { claimRef } from "../claims/remote-payload";
import { forgetClaims, holdInHub, pushClaim } from "./claims-in-hub";
import { mergeBackReport } from "../commands/merge-back";
import { gitAt } from "../core/git";
import type { Runner, RunOptions } from "../core/run";
import { checkRelease } from "../crew/read-release-contents";
import type { PhaseDoc } from "../plan/docs/phase-doc";
import type { SpecDoc } from "../plan/docs/spec-doc";
import { phaseDocPath, specDocPath, validateRecordDoc } from "../plan/kinds";
import type { PhaseDeps } from "../plan/phase-writer";
import type { RecordOp } from "../record/plan-writes";
import { gitRecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import { isolatedRunner, type TestRepo, type WorkingCopy } from "./git-repo";
import { joinedDocs, phaseDoc, task } from "./record-factories";
import { lookHere, sendsHere } from "./send-here";
import { joinedFiles } from "./tree";

export const SESSION = "11111111-2222-3333-4444-555555555555";

// `lanes`: PR group to its phases, each with its number of tasks. { A: { 1: 1, 2: 2 }, B: { 3: 2 } }
export type Lanes = Record<string, Record<string, number>>;

// One spec with a shared branch on a real origin, driven as workers drive it: commits in a lane, closed tasks on the
// board, and the actual merge-back. Several specs can share one repo; settings must be on main before the first.
export async function releaseSpec(repo: TestRepo, runner: Runner, spec: string, lanes: Lanes, cut: Partial<SpecDoc["specBranch"]> = {}) {
  const port = gitRecordPort(gitAt(repo.dir, runner));
  if (!port) throw new Error("no origin");
  const deps: PhaseDeps = { runner, env: {}, now: () => new Date(), seams: sendsHere(runner) };
  const phases = Object.entries(lanes).flatMap(([pr, group]) => Object.entries(group).map(([id, count]) =>
    phaseDoc({ id, pr, tasks: Array.from({ length: count }, (_, at) => task({ id: `${id}.${at + 1}`, text: `Task ${id}.${at + 1}` })) })));
  const write = async (ops: RecordOp[]) => {
    const written = await writeRecord(port, () => ({ ops }), { validate: validateRecordDoc });
    if (written.kind !== "landed") throw new Error(JSON.stringify(written));
  };

  joinedFiles(repo, phases, spec);
  repo.commitAll(`${spec} spec`);
  repo.git("pull", "-q", "--no-rebase", "--no-edit", "origin", "main");
  repo.git("push", "-q", "origin", "main");
  const cutFrom = repo.git("rev-parse", "HEAD");
  const branch = cut.isolated ? `crew/${spec}-${cutFrom.slice(0, 12)}` : `feat/${spec}`;
  repo.git("push", "-q", "origin", `HEAD:refs/heads/${branch}`);
  await write(Object.entries(joinedDocs(spec, phases, { layout: 4, specBranch: { cutFrom, shipAlone: [], ...cut } })).map(([path, doc]) => ({ op: "create", path, doc: { ...doc } })));

  // Every session starts with a look at the board.
  await lookHere(repo.dir, runner);

  const trees = new Map<string, WorkingCopy>();
  const treeOn = (name: string, start: string): WorkingCopy => {
    const open = trees.get(name);
    if (open) return open;
    repo.git("fetch", "-q", "origin");
    const tree = repo.addWorktree(name.replaceAll("/", "-"), name);
    tree.git("reset", "-q", "--hard", start);
    trees.set(name, tree);
    return tree;
  };
  const lane = (group: string) => treeOn(`feat/${spec}-pr-${group.toLowerCase()}`, `origin/${branch}`);

  const api = {
    spec, branch, cutFrom, deps, lane, write,
    // From here on this lane is built in another folder.
    moveLane: (group: string, to: WorkingCopy) => void trees.set(`feat/${spec}-pr-${group.toLowerCase()}`, to),
    shared: () => treeOn(branch, `origin/${branch}`),
    commit(tree: WorkingCopy, path: string, text = `${path}\n`): string {
      tree.write(path, text);
      tree.commitAll(path);
      return tree.git("rev-parse", "HEAD");
    },
    phase(id: string): PhaseDoc {
      repo.git("fetch", "-q", "origin", "+refs/spec-board/record:refs/test-record");
      return JSON.parse(repo.git("show", `refs/test-record:${phaseDocPath(spec, id)}`)) as PhaseDoc;
    },
    pushes(): NonNullable<SpecDoc["specBranch"]>["pushes"] {
      repo.git("fetch", "-q", "origin", "+refs/spec-board/record:refs/test-record");
      return (JSON.parse(repo.git("show", `refs/test-record:${specDocPath(spec)}`)) as SpecDoc).specBranch?.pushes;
    },
    async close(taskId: string, commit: string): Promise<void> {
      const id = taskId.split(".")[0] ?? "";
      const tasks = api.phase(id).tasks.map((each) => (each.id === taskId ? { ...each, done: true, evidence: `${commit} on origin/lane` } : each));
      await write([{ op: "update", path: phaseDocPath(spec, id), patch: { tasks } }]);
    },
    // One finished task: a file of its own, committed in the lane and closed on the board.
    async build(group: string, taskId: string): Promise<string> {
      const commit = api.commit(lane(group), `src/${spec}/${taskId}.ts`);
      await api.close(taskId, commit);
      return commit;
    },
    async holding<T>(tree: WorkingCopy, phase: string, act: () => Promise<T>): Promise<T> {
      const git = gitAt(repo.dir, runner), claim = { spec, phase, sessionId: SESSION, workspace: tree.git("rev-parse", "--show-toplevel"), claimedAt: "2026-12-22T09:00:00Z" };
      // On origin as well, or the next look would take it for released.
      const [there = ""] = repo.git("ls-remote", "origin", claimRef(spec, phase)).split("\t");
      const pushed = pushClaim(git, { claim, holder: { user: "spec-tests", host: hostname() } }, there ? { kind: "at", sha: there } : { kind: "absent" });
      if (pushed.kind !== "pushed") throw new Error(JSON.stringify(pushed));
      holdInHub(git, claim, { sha: pushed.sha });
      try {
        return await act();
      } finally {
        repo.git("--git-dir", repo.origin, "update-ref", "-d", claimRef(spec, phase));
        forgetClaims(git);
      }
    },
    // The worker of `phase` hands off: merge-back, then merge-back --push.
    mergeBack: (group: string, phase: string) => api.holding(lane(group), phase, async () => {
      const merged = await mergeBackReport(lane(group).dir, [spec], deps);
      if (/refused|conflicts/.test(merged)) throw new Error(merged);
      return mergeBackReport(lane(group).dir, [spec, "--push"], deps);
    }),
    // A worker's first step: the shared branch and main come into the lane.
    takeIn: (group: string) => mergeBackReport(lane(group).dir, [spec], deps),
    check: () => checkRelease(repo.dir, spec, deps)?.contents,
    // What a merge into main would change, read without the code under test.
    delivers(from = branch): string[] {
      repo.git("fetch", "-q", "origin");
      const tree = repo.git("merge-tree", "--write-tree", "origin/main", `origin/${from}`);
      return repo.git("diff", "--name-only", "--no-renames", "origin/main", tree).split("\n").filter(Boolean);
    },
  };
  return api;
}

export type ReleaseSpec = Awaited<ReturnType<typeof releaseSpec>>;

// Acts right before, or loses the answer right after, the first push of the claim.
export const aroundClaim = (runner: Runner, spec: string, { before, lost }: { before?: () => void; lost?: true }): Runner => {
  let first = true;
  return { run(argv: readonly string[], options?: RunOptions) {
    const claims = first && argv.includes("push") && argv.some((arg) => arg.includes(`:refs/spec-claims/${spec}/`));
    if (claims) {
      first = false;
      before?.();
    }
    const result = runner.run(argv, options);
    return claims && lost ? { code: 128, stdout: "", stderr: "fatal: the remote end hung up" } : result;
  } };
};

// A document written synchronously, from the other clone, as the overseer's machine does it.
export function writeRequest(second: WorkingCopy, work: ReleaseSpec, release: unknown) {
  second.git("fetch", "-q", "origin", "+refs/spec-board/record:refs/other-machine");
  const doc = { ...JSON.parse(second.git("show", `refs/other-machine:${specDocPath(work.spec)}`)), release };
  second.write("request.json", JSON.stringify(doc));
  const blob = second.git("hash-object", "-w", "request.json");
  rmSync(join(second.dir, "request.json"));
  const index = { env: { GIT_INDEX_FILE: join(second.dir, ".git/request-index") }, cwd: second.dir };
  const git = (...args: string[]) => isolatedRunner.run(["git", ...args], index).stdout.trim();
  git("read-tree", "refs/other-machine");
  git("update-index", "--add", "--cacheinfo", `100644,${blob},${specDocPath(work.spec)}`);
  const commit = git("commit-tree", git("write-tree"), "-p", "refs/other-machine", "-m", "release");
  second.git("push", "-q", "origin", `${commit}:refs/spec-board/record`);
}

export function mergeRelease(repo: TestRepo, work: ReleaseSpec, number: number) {
  repo.git("fetch", "-q", "origin");
  const headRefOid = repo.git("rev-parse", `origin/${work.branch}`);
  repo.git("merge", "-q", "--squash", `origin/${work.branch}`);
  repo.commitAll(`release ${number}`);
  repo.git("push", "-q", "origin", "main", `:refs/heads/${work.branch}`);
  return ghPrViewJson({ number, state: "MERGED", headRefName: work.branch, headRefOid, mergeCommit: repo.git("rev-parse", "HEAD"), closedAt: "2026-12-30T10:00:00Z" });
}
