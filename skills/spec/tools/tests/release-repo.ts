import { mkdirSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import { attemptClaim, claimFile, claimsDir } from "../claims/store";
import { mergeBackReport } from "../commands/merge-back";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { checkRelease } from "../crew/read-release-contents";
import type { PhaseDoc } from "../plan/docs/phase-doc";
import type { SpecDoc } from "../plan/docs/spec-doc";
import { phaseDocPath, specDocPath, validateRecordDoc } from "../plan/kinds";
import type { PhaseDeps } from "../plan/phase-writer";
import type { RecordOp } from "../record/plan-writes";
import { gitRecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { joinedDocs, phaseDoc, task } from "./record-factories";
import { joinedFiles } from "./tree";

export const SESSION = "11111111-2222-3333-4444-555555555555";

// `lanes`: PR group to its phases, each with its number of tasks. { A: { 1: 1, 2: 2 }, B: { 3: 2 } }
export type Lanes = Record<string, Record<string, number>>;

// One spec with a shared branch on a real origin, driven as workers drive it: commits in a lane, closed tasks on the
// board, and the actual merge-back. Several specs can share one repo; settings must be on main before the first.
export async function releaseSpec(repo: TestRepo, runner: Runner, spec: string, lanes: Lanes, cut: Partial<SpecDoc["specBranch"]> = {}) {
  const port = gitRecordPort(gitAt(repo.dir, runner));
  if (!port) throw new Error("no origin");
  const deps: PhaseDeps = { runner, env: {}, now: () => new Date("2026-12-22T10:00:00Z") };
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
  const claims = claimsDir(gitAt(repo.dir, runner));
  if (!claims.ok) throw new Error(claims.reason);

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
      mkdirSync(claims.value, { recursive: true });
      attemptClaim(claims.value, { spec, phase, sessionId: SESSION, workspace: tree.git("rev-parse", "--show-toplevel"), claimedAt: "2026-12-22T09:00:00Z" }, () => false);
      try {
        return await act();
      } finally {
        rmSync(claimFile(claims.value, spec, phase), { force: true });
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
  mkdirSync(dirname(claims.value), { recursive: true });
  return api;
}

export type ReleaseSpec = Awaited<ReturnType<typeof releaseSpec>>;
