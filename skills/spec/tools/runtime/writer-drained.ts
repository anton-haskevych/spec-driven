import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { changeIfUnchanged, removeIfUnchanged } from "../claims/atomic-file";
import { claimOriginKey } from "../claims/managed-store";
import type { Holder } from "../claims/remote-payload";
import { fullCommit } from "../core/commit";
import { isRecord } from "../core/frontmatter";
import { gitAt, gitCommonDir, stateDirIn, type Git } from "../core/git";
import { parseJson } from "../core/json";
import { NETWORK } from "../core/remote-push";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";
import { checkoutPath } from "../launch/request";
import { stableCheckout } from "../trees/managed-effects";
import { verifiedIndexForRemoval } from "../trees/uncommitted";
import { OWNER_FILE } from "../workspaces/abandoned-lock";
import { withWorkspaceLease } from "../workspaces/coordination";
import { loadProtectedWorkspaces } from "../workspaces/list";
import { handoffHistory, type HandoffHistory } from "./handoff-history";
import { sameSession, sessionKey } from "./identity";
import { archivedRelease, historyDirectory, readReceipt, type ReleaseScope } from "./native-claim-archive";
import type { SessionRef, SessionSnapshot } from "./sessions";
import { GENERATION, participants, type WriterContext, type WriterInstallation } from "./writer-contract";
import { unchangedWriterOrigin, writerClaimRefusal, writerJobRefusal, writerOriginEvidence, writerSessionRefusal } from "./writer-state";

export interface DrainedRequest {
  action: "rollback" | "rebind";
  generation: string;
  originKey: string;
}

interface Actor {
  cwd: string;
  common: string;
  own: SessionRef;
  holder: Holder;
  executionPath: string;
  selectionId: string;
  installations: WriterInstallation[];
}

interface CompletedRelease {
  name: string;
  receipt: string;
}

export interface DrainedApproval extends Actor {
  release?: CompletedRelease;
  handoff?: { digest: string; board: string | null };
  operation: DrainedRequest;
  previous: WriterInstallation[];
}

interface Observation {
  actor: Actor;
  snapshot: SessionSnapshot;
  startDirs: ReadonlyMap<string, string>;
}

interface Dependencies {
  runner: Runner;
  handoff?(scope: ReleaseScope, previous: WriterInstallation[], history: HandoffHistory): string | null | undefined;
  inspectCandidate: WriterContext["inspectCandidate"];
  observe(): Promise<Result<Observation>>;
  authorize(scope: DrainedApproval): Promise<Result<true>>;
}

const hold = { ok: false, reason: "Cannot verify a drained project and the original writer generation. Keep the writer contract." } as const;

export function previousFloor(file: string, request: Pick<DrainedRequest, "generation" | "originKey">, current: WriterInstallation[]) {
  const info = lstatSync(file);
  if (!info.isFile() || info.nlink !== 1 || info.size > 64_000) return;
  const text = readFileSync(file, "utf8");
  const floor = parseJson(text);
  if (!isRecord(floor) || !Array.isArray(floor.installations) || floor.installations.length !== 2) return;
  const previous: WriterInstallation[] = [];
  for (const [index, { source }] of current.entries()) {
    const row = floor.installations[index];
    if (!isRecord(row) || !isRecord(row.candidate)) return;
    const { root, version, revision } = row.candidate;
    if (typeof root !== "string" || !checkoutPath(root) || typeof version !== "string" || !/^\d+\.\d+\.\d+$/.test(version)
      || typeof revision !== "string" || !/^sha256:[a-f0-9]{64}$/.test(revision)) return;
    previous.push({ source, candidate: { root, version, revision } });
  }
  const [a, b] = previous.map(i => i.candidate);
  if (!a || !b || a.root === b.root || a.version !== b.version || a.revision !== b.revision) return;
  const { generation, originKey } = request;
  if (text === JSON.stringify({ schemaVersion: 1, generation, installations: previous, originKey })) return { text, previous };
}

function sentBranches(git: Git) {
  const remote = git.run(["ls-remote", "--refs", "origin", "refs/heads/*"], NETWORK);
  const lines = remote.stdout.split("\n");
  if (remote.code || remote.stderr || lines.pop() !== "" || !lines.length) return false;
  const heads: string[] = [];
  for (const line of lines) {
    const [head, branch, extra] = line.split("\t");
    if (!head || !fullCommit(head) || !branch?.startsWith("refs/heads/") || extra !== undefined) return false;
    heads.push(head);
  }
  const env = { GIT_NO_LAZY_FETCH: "1" };
  const known = git.run(["--no-replace-objects", "cat-file", "--batch-check=%(objectname) %(objecttype)"],
    { stdin: heads.join("\n") + "\n", env });
  const objects = known.stdout.split("\n");
  if (known.code || known.stderr || objects.pop() !== "" || objects.length !== heads.length) return false;
  const published = heads.filter((head, i) => objects[i] === head + " commit");
  if (!published.length) return false;
  const unpushed = git.run(["--no-replace-objects", "rev-list", "--max-count=1", "--branches", "--stdin"],
    { stdin: published.map(head => "^" + head).join("\n") + "\n", env });
  return !unpushed.code && !unpushed.stdout && !unpushed.stderr;
}

function cleanTrees(git: Git, common: string, runner: Runner) {
  const stashes = git.run(["for-each-ref", "--format=%(refname)", "refs/stash"]);
  if (stashes.code || stashes.stderr || stashes.stdout) return false;
  const trees = loadProtectedWorkspaces(git);
  if (!trees.ok) return false;
  for (const tree of trees.value) {
    if (tree.locked || !stableCheckout(tree, common, runner) || !verifiedIndexForRemoval(git, tree.path)) return false;
    const lock = git.out(["-C", tree.path, "rev-parse", "--path-format=absolute", "--git-path", "index.lock"]);
    if (!lock.ok || lstatSync(lock.value, { throwIfNoEntry: false })) return false;
    const status = git.run(["-C", tree.path, "--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "core.untrackedCache=false",
      "status", "--porcelain", "-z", "--untracked-files=normal", "--ignore-submodules=none"]);
    if (status.code || status.stdout || status.stderr) return false;
  }
  return true;
}

function completedRelease(scope: ReleaseScope): CompletedRelease | undefined {
  const dir = stateDirIn(scope.common);
  const names = readdirSync(dir).filter(name => name.startsWith("native-claim-"));
  if (!names.length) return;
  const [name] = names;
  if (!name || names.length !== 1 || !/^native-claim-[a-f0-9]{64}\.json$/.test(name)) throw Error("pending claims");
  const receipt = readReceipt(join(dir, name));
  const history = readReceipt(join(historyDirectory(scope.common), name));
  if (!receipt || !history || archivedRelease(scope, name, history) !== receipt) throw Error("unresolved claim");
  return { name, receipt };
}

function quietState(common: string, release?: CompletedRelease, handoff?: HandoffHistory) {
  if (lstatSync(join(common, "spec-driven-pickup.json"), { throwIfNoEntry: false })) return false;
  const dir = stateDirIn(common);
  if (!lstatSync(dir).isDirectory() || writerJobRefusal(dir, "rollback")) return false;
  const folders = ["base", "record", "prune", "page", "crew", "claims", "interactive", "outbox", "babysit"];
  const files = ["workspace.lock", "writer-floor.json", "record-fetched"];
  if (release) files.push(release.name);
  if (handoff) {
    if (!handoff.intact()) return false;
    files.push(...handoff.active);
  }
  const intents = handoff?.intents ?? [];
  return readdirSync(dir, { withFileTypes: true }).every(entry => entry.isDirectory()
    ? folders.includes(entry.name) || (entry.name === "handoff-intents" && isDeepStrictEqual(readdirSync(join(dir, entry.name)).sort(), intents))
    : entry.isFile() && (files.includes(entry.name) || OWNER_FILE.test(entry.name)));
}

export function quietWriterState(common: string) {
  return quietState(common);
}

export async function transitionDrained(request: DrainedRequest, deps: Dependencies): Promise<Result<string | true>> {
  try {
    const operation = structuredClone(request);
    const { action, generation, originKey } = operation;
    if ((action !== "rollback" && action !== "rebind") || typeof generation !== "string" || typeof originKey !== "string"
      || !GENERATION.test(generation) || !/^[a-f0-9]{64}$/.test(originKey)
      || !isDeepStrictEqual(operation, { action, generation, originKey })) return hold;
    const first = await deps.observe();
    if (!first.ok) return hold;
    const actor = structuredClone(first.value.actor);
    const { cwd, common, own, installations } = actor;
    const { runner, inspectCandidate } = deps;
    const git = gitAt(cwd, runner);
    const dir = stateDirIn(common);
    const file = join(dir, "writer-floor.json");
    const sources = installations.map(i => i.source);
    const bound = () => {
      const repo = gitCommonDir(git);
      const origin = claimOriginKey(git);
      return repo.ok && repo.value === common && origin.ok && origin.value === originKey;
    };
    if (!bound() || !lstatSync(dir).isDirectory()) return hold;
    const prior = previousFloor(file, operation, installations);
    if (!prior || (action === "rebind" && isDeepStrictEqual(prior.previous, installations))) return hold;
    const scope = { cwd, common, holder: actor.holder, revision: prior.previous[0]!.candidate.revision, operation, originKey };
    const release = completedRelease(scope);
    const history = handoffHistory(common);
    const drained = (observation: Observation) => {
      if (!isDeepStrictEqual(actor, observation.actor)) return false;
      const { snapshot, startDirs } = observation;
      const self = snapshot.sessions.find(row => sameSession(row.ref, own));
      if (!self || self.cwd !== cwd || self.status !== "busy" || self.attention || self.parent || self.continuation) return false;
      const evidence = { projectDir: cwd, own, sources, snapshot, rollback: true, drained: true } as const;
      const started = snapshot.sessions.map(row => ({ ...row, cwd: startDirs.get(sessionKey(row.ref)) ?? row.cwd }));
      return !writerSessionRefusal(git, evidence) && !writerSessionRefusal(git, { ...evidence, snapshot: { ...snapshot, sessions: started } })
        && !writerClaimRefusal(dir, evidence, originKey) && quietState(common, release, history)
        && isDeepStrictEqual(release, completedRelease(scope));
    };
    if (!drained(first.value) || (history && release)) return hold;
    const completed = () => history && deps.handoff?.(scope, prior.previous, history);
    const board = completed();
    if (history && (board === undefined || (board !== null && !fullCommit(board)))) return hold;
    const intended = { ...actor, operation, previous: prior.previous, ...(release && { release }),
      ...(history && board !== undefined && { handoff: { digest: history.key, board } }) };
    const approval = structuredClone(intended);
    const approved = await deps.authorize(approval);
    if (!approved.ok || approved.value !== true || !isDeepStrictEqual(approval, intended)) return hold;

    return await withWorkspaceLease<string | true>(cwd, runner, async verifyLease => {
      if (!verifyLease().ok || !bound() || previousFloor(file, operation, installations)?.text !== prior.text) return hold;
      const evidence = { projectDir: cwd, own, sources, snapshot: first.value.snapshot, rollback: true, drained: true } as const;
      const remote = writerOriginEvidence(git, evidence);
      if (!remote.ok || !sentBranches(git) || !verifyLease().ok) return hold;
      const fresh = await deps.observe();
      if (!fresh.ok || !drained(fresh.value) || !unchangedWriterOrigin(git, remote.value)) return hold;
      const last = await deps.observe();
      if (!last.ok || !drained(last.value) || !sentBranches(git) || !unchangedWriterOrigin(git, remote.value)) return hold;
      const current = participants({ projectDir: cwd, runner, own, installations, inspectCandidate, verifyLease });
      if (!current.ok || !cleanTrees(git, common, runner) || !bound() || !drained(last.value)) return hold;
      const next = crypto.randomUUID();
      const replacement = action === "rebind"
        ? JSON.stringify({ schemaVersion: 1, generation: next, installations: current.value, originKey }) : undefined;
      const unchanged = () => verifyLease().ok && previousFloor(file, operation, installations)?.text === prior.text;
      if (release) {
        if (!unchangedWriterOrigin(git, remote.value) || !bound() || !drained(last.value) || !unchanged()) return hold;
        if (!removeIfUnchanged(join(dir, release.name), release.receipt) || !quietState(common)) return hold;
      }
      const change = () => unchanged() && changeIfUnchanged(file, prior.text, replacement);
      if (history) {
        if (completed() !== board || !unchangedWriterOrigin(git, remote.value) || !bound() || !drained(last.value)) return hold;
        if (!history.retire(unchanged, () => unchangedWriterOrigin(git, remote.value) && bound()
          && !writerClaimRefusal(dir, evidence, originKey) && quietState(common) && change())) return hold;
      } else if (!change()) return hold;
      return { ok: true, value: action === "rebind" ? next : true };
    });
  } catch { return hold; }
}
