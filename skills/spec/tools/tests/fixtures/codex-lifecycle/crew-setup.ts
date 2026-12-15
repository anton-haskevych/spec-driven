// Private QA only. Running this file creates one disposable Git fixture. It
// never opens a native connection, installs a plugin or starts a worker.
import { lstatSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { fullCommit } from "../../../core/commit";
import { authorName, gitAt, gitCommonDir, runnerName, stateDirIn } from "../../../core/git";
import { isOffered } from "../../../core/people";
import type { Result } from "../../../core/result";
import { systemRunner, type Runner } from "../../../core/run";
import { reservationDocument, type ReservedWorker } from "../../../crew/reservations-document";
import { launchLayout } from "../../../launch/published";
import { notOpenedPrDoc } from "../../../plan/docs/pr-doc";
import { prDocPath } from "../../../plan/kinds";
import { planSourceOf } from "../../../plan/read-plans";
import { loadSettings } from "../../../playbook/settings";
import { serializeDoc } from "../../../record/document";
import { META_PATH, RECORD_LAYOUT } from "../../../record/layout";
import { directRecordTip, gitRecordPort } from "../../../record/ref";
import { readRecordSnapshot } from "../../../record/view";
import { deliveryOrigin } from "../../support/runtime/codex/crew-delivery";
import type { CrewRequest } from "../../support/runtime/codex/crew-entry";
import { singleRun } from "../../support/runtime/codex/crew-worker-read";
import { readEntry } from "../../../runtime/codex/managed-entry-intent";
import { writerInstance } from "../../../runtime/codex/writer-instance";
import { hasUncommittedChanges, verifiedIndexForRemoval } from "../../../trees/uncommitted";
import { loadProtectedWorkspaces } from "../../../workspaces/list";
import { isolatedRunner, repoWithOrigin } from "../../git-repo";
import { joinedDocs, phaseDoc } from "../../record-factories";
import { joinedFiles, withSettings } from "../../tree";

const spec = "alpha";
const pr = notOpenedPrDoc(spec, "A");
// Leave another phase open so a handoff does not need to open a PR.
const phases = [phaseDoc({ pr: pr.group }), phaseDoc({ id: "2", pr: pr.group, needs: ["1"] })];
const marker = "spec-driven-worker-trial";
const prefix = "crew-trial-";
const run = "run-" + spec + ".md";

// The Git fixture isolates global config. Explicit environment overrides can
// still redirect creation, staging or publication outside the temporary root.
function requireLocalGit() {
  if (["GIT_DIR", "GIT_WORK_TREE", "GIT_COMMON_DIR", "GIT_INDEX_FILE", "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_TEMPLATE_DIR", "GIT_CONFIG_COUNT", "GIT_CONFIG_PARAMETERS",
    "GIT_NAMESPACE"].some(key => process.env[key])) throw Error("Run the trial outside a Git hook or redirected repository");
}

function value<T>(result: Result<T>): T {
  if (!result.ok) throw Error(result.reason);
  return result.value;
}

function documents(owner: string, joinedFrom: string) {
  return {
    [META_PATH]: { layout: RECORD_LAYOUT },
    ...joinedDocs(spec, phases, { layout: RECORD_LAYOUT, status: "active", owner, joinedFrom }),
    [prDocPath(spec, pr.group)]: pr,
  };
}

function crew(owner: string) {
  return ["---", "spec: " + spec, "runner: " + JSON.stringify(owner), "state: running", "workers: 1", "babysitters: 1",
    "---", "", "## Launched", "", "## Questions", "", "## Log", ""].join("\n");
}

function request(root: string, owner: string, main: string, head: string): CrewRequest & { spec: string } {
  return { action: "resume", spec, choices: [{
    target: { kind: "execute", spec, id: "1" }, owner, host: "codex", hold: false,
    assignment: { path: join(root, "worker"), branch: pr.branch, head,
      base: { branch: "main", head: main, url: join(root, "origin.git") } },
  }] };
}

export interface CrewSeed {
  root: string;
  cwd: string;
  generation: string;
  markerInstance: string[];
  plan: string;
  request: ReturnType<typeof request>;
}

// Keep the plan local until the selected native controller can supply its own
// session stamp. A seed has no registration, writer floor, approval or slots.
export function seedCrewTrial(): CrewSeed {
  requireLocalGit();
  const repo = repoWithOrigin(prefix);
  try {
    const root = realpathSync.native(repo.root);
    const cwd = realpathSync.native(repo.dir);
    const origin = realpathSync.native(repo.origin);
    const owner = value(runnerName(gitAt(cwd, systemRunner)));
    repo.git("remote", "set-url", "origin", origin);
    joinedFiles(repo, phases, spec);
    withSettings(repo);
    repo.write("docs/specs/alpha/reviews/trial.md", "# Trial review\n");
    repo.commitAll("Seed joined phase files");
    repo.git("push", "-q", "origin", "main");
    const main = repo.git("rev-parse", "HEAD");
    const worker = repo.addWorktree("worker", pr.branch);
    worker.write("fixture.txt", "worker branch\n");
    worker.commitAll("Keep the trial worker ahead of main");
    const head = worker.git("rev-parse", "HEAD");
    const port = gitRecordPort(gitAt(cwd, isolatedRunner));
    if (!port) throw Error("Missing trial origin");
    const files = Object.entries(documents(owner, main)).map(([path, doc]) => ({ path, text: serializeDoc(doc) }));
    const plan = value(port.commit({ kind: "absent" }, files, "Prepare the disposable crew plan"));
    repo.write(".git/spec-board/crew/" + run, crew(owner));
    const generation = crypto.randomUUID();
    const file = join(origin, marker);
    writeFileSync(file, generation, { flag: "wx", mode: 0o600 });
    const seed = { root, cwd, generation, markerInstance: writerInstance(file), plan, request: request(root, owner, main, head) };
    checkCrewSeed(seed);
    return seed;
  } catch (error) {
    repo.cleanup();
    throw error;
  }
}

export function checkCrewSeed(seed: CrewSeed, runner: Runner = systemRunner) {
  return checkWorkerSeed(seed, runner, undefined);
}

export function checkWorkerSeed(seed: CrewSeed, runner: Runner, expected: ReservedWorker | undefined) {
  requireLocalGit();
  const { root, cwd, generation, plan } = seed;
  if (!basename(root).startsWith(prefix) || cwd !== join(root, "work") || realpathSync.native(root) !== root
    || (lstatSync(root).mode & 0o077) || !fullCommit(plan)) throw Error("Invalid private trial root or plan");
  const git = gitAt(cwd, runner);
  const owner = value(runnerName(git));
  if (!isOffered(owner, owner) || owner !== authorName(git) || owner !== seed.request.choices[0]?.owner)
    throw Error("Cannot verify the trial owner");
  const common = join(cwd, ".git");
  const trees = value(loadProtectedWorkspaces(git));
  const [main, worker] = trees;
  if (trees.length !== 2 || !main?.isMain || main.path !== cwd || main.branch !== "main" || !worker
    || worker.path !== join(root, "worker") || worker.branch !== pr.branch || worker.isMain
    || trees.some(t => t.locked || t.detached || t.prunable)
    || value(git.out(["rev-parse", "origin/main"])) !== main.head
    || value(git.out(["show", "-s", "--format=%P", worker.head])) !== main.head
    || !isDeepStrictEqual(seed.request, request(root, owner, main.head, worker.head))) throw Error("Trial assignment changed");
  const project = deliveryOrigin(cwd, seed.request, generation, runner);
  const bare = gitAt(join(root, "origin.git"), runner);
  if (!project || !isDeepStrictEqual(project.instance, seed.markerInstance)
    || value(bare.out(["symbolic-ref", "HEAD"])) !== "refs/heads/main"
    || value(bare.out(["for-each-ref", "--format=%(refname)"])) !== "refs/heads/main"
    || value(bare.out(["remote"])) || directRecordTip(git)?.kind !== "absent") throw Error("Trial origin changed");
  const port = gitRecordPort(git);
  if (!port || value(git.out(["show", "-s", "--format=%P", plan]))) throw Error("Expected a fresh trial plan");
  const view = value(readRecordSnapshot(port, plan));
  const actual = Object.fromEntries(view.paths().map(path => [path, view.doc(path)]));
  if (!isDeepStrictEqual(actual, documents(owner, main.head))) throw Error("Trial board changed");
  const plans = planSourceOf({ kind: "read", live: false, view });
  for (const { path } of trees) {
    const checkout = gitAt(path, runner);
    const settings = loadSettings(path);
    if (value(gitCommonDir(checkout)) !== common || realpathSync.native(common) !== common
      || !verifiedIndexForRemoval(checkout) || hasUncommittedChanges(path, runner) || settings.docs !== "main"
      || !settings.board.record || value(launchLayout(path, plans, spec, "1")).layout.groups.get(pr.group)?.branch !== pr.branch)
      throw Error("Trial checkout or layout changed");
  }
  const dir = stateDirIn(common, "crew");
  const files = expected ? ["reservations.json", run] : [run];
  if (realpathSync.native(dir) !== dir || readdirSync(stateDirIn(common)).some(name => name !== "crew" && name !== "workspace.lock")
    || !isDeepStrictEqual(readdirSync(dir).sort(), files) || readEntry(join(dir, run)) !== crew(owner)
    || (expected && !isDeepStrictEqual(reservationDocument(readEntry(join(dir, "reservations.json")) ?? "", common), [expected]))
    || singleRun(cwd, runner, spec)?.run.runner !== owner) throw Error("Trial crew changed");
  return { project, common, owner, view };
}

if (import.meta.main) console.log(JSON.stringify(seedCrewTrial()));
