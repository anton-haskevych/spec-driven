import { existsSync, lstatSync, readdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { BACKLOG_DIR, CLOSED_DIR } from "../backlog/items";
import { readClaimDocuments } from "../claims/read-documents";
import { CLAIM_REFS } from "../claims/remote-payload";
import { claimsDir } from "../claims/store";
import { markdownFilesIn, readTextIfExists } from "../core/files";
import { parseFrontmatter } from "../core/frontmatter";
import { gitAt, gitCommonDir, stateDirIn, type Git } from "../core/git";
import { NETWORK } from "../core/remote-push";
import type { Runner } from "../core/run";
import { findSpecs } from "../core/spec-folders";
import { parsePhaseLines } from "../core/progress";
import { hasBoardBanner } from "../plan/banner";
import { parseSettings, SETTINGS_FILE } from "../playbook/settings";
import { RECORD_REF, RECORD_TRACKING_REF } from "../record/layout";
import { outboxDir } from "../record/outbox";
import { prepRefusal, UNSAFE } from "./prep-evidence";
import type { FilePilot } from "./workflow-capabilities";
import { writerFloorRefusal } from "./writer-protection";

export { prepRefusal };

interface PlanningRequest {
  cwd: string;
  legacyProjectDir: string;
  command?: readonly string[];
  fromPrep?: string;
}

const UNKNOWN = "cannot verify a file-backed project for local planning. Stop before edits.";
const BOARD = "board state detected. Local planning cannot create competing files.";
const EXISTS = "Spec already exists. Stop planning and preserve the current plan.";
const CLAIM = "cannot verify an unclaimed planning target. Preserve the original checkout.";
const LOCAL_OBJECTS = { env: { GIT_NO_LAZY_FETCH: "1" } };

export function planningRefusal(request: PlanningRequest, target: FilePilot, runner: Runner): string | undefined {
  try {
    for (const path of [request.cwd, realpathSync(request.legacyProjectDir)]) {
      const refusal = remoteRefusal(gitAt(path, runner), target);
      if (refusal) return refusal;
    }
    return localPlanningRefusal(request, target, runner);
  } catch { return UNKNOWN; }
}

// The managed caller checks both origins against the separate docs snapshot.
// Keep all local claims, board, paths and worktree checks for that case.
export function localPlanningRefusal(request: PlanningRequest, target: FilePilot, runner: Runner) {
  try {
    const project = (root: string) => ({ root, git: gitAt(root, runner) });
    const pilot = project(request.cwd);
    const original = project(realpathSync(request.legacyProjectDir));
    const projects = [pilot, original];
    for (const { root, git } of projects) {
      const refusal = projectRefusal(root, git, target, root === request.cwd);
      if (refusal) return refusal;
    }
    return targetRefusal(request, target, pilot.git, original.git);
  } catch {
    return UNKNOWN;
  }
}

// The published snapshot is a separate docs commit. Only the receiver
// checks out that commit, so the author need not merge it into local work.
export function publishedFileReviewRefusal(cwd: string, spec: string, runner: Runner) {
  const git = gitAt(cwd, runner);
  const target = { kind: "local-pilot", mode: "review", spec } as const;
  return projectRefusal(cwd, git, target, false)
    ?? targetRefusal({ cwd, legacyProjectDir: cwd }, target, git, git);
}

function projectRefusal(root: string, git: Git, target: FilePilot, pilot: boolean): string | undefined {
  const top = git.out(["rev-parse", "--show-toplevel"]);
  const common = gitCommonDir(git);
  if (!top.ok || realpathSync(top.value) !== root || !common.ok) return UNKNOWN;
  const floor = writerFloorRefusal(stateDirIn(common.value));
  if (floor) return floor;
  const refs = git.run(["for-each-ref", "--format=%(refname)", RECORD_REF, RECORD_TRACKING_REF]);
  if (refs.code || refs.stderr) return UNKNOWN;
  if (refs.stdout || lstatSync(outboxDir(common.value), { throwIfNoEntry: false })) return BOARD;
  if (!pilot) {
    const dir = claimsDir(git);
    if (!dir.ok) return UNKNOWN;
    const claims = readClaimDocuments(dir.value);
    if (!claims.ok || claims.value.some(({ claim }) => claim.spec === target.spec)) return CLAIM;
  }
  const path = join("docs/specs", target.spec);
  if (target.mode !== "idea" && findSpecs(root, target.spec).some(({ dir }) => dir !== join(root, path))) {
    return "ambiguous or nested planning target";
  }
  for (const file of [SETTINGS_FILE, join(path, "progress.md")]) {
    if (!safePath(root, file)) return UNSAFE;
    const current = readTextIfExists(join(root, file));
    const local = current === undefined ? undefined : fileRefusal(file, current);
    if (local) return local;
  }
  if (!pilot && newPlan(target) && ["progress.md", "phases"].some((name) => existsSync(join(root, path, name)))) return EXISTS;
  return storedRefusal(git, target, "HEAD") ?? storedRefusal(git, target, undefined, pilot);
}

function newPlan(target: FilePilot): boolean {
  return target.mode === "prep" || target.mode === "create";
}

function remoteRefusal(git: Git, target: FilePilot): string | undefined {
  const remotes = git.out(["remote"]);
  if (!remotes.ok) return UNKNOWN;
  if (!remotes.value) return;
  if (!remotes.value.split("\n").includes("origin")) return UNKNOWN;
  const claim = `${CLAIM_REFS}/${target.spec}/`;
  const advertised = git.out(["ls-remote", "--exit-code", "origin", "HEAD", RECORD_REF, claim + "*"], NETWORK);
  if (!advertised.ok) return UNKNOWN;
  if (advertised.value.includes(RECORD_REF)) return BOARD;
  if (advertised.value.includes(claim)) return CLAIM;
  const tip = /^([0-9a-f]{40}|[0-9a-f]{64})\tHEAD$/.exec(advertised.value)?.[1];
  if (!tip || !git.out(["merge-base", "--is-ancestor", tip, "HEAD"], LOCAL_OBJECTS).ok) return UNKNOWN;
  return storedRefusal(git, target, tip);
}

// An unstaged edit can hide a staged board setting or joined stub. Read the indexed
// blob itself and refuse unresolved stages. The pilot can stage its new plan for checks.
function storedRefusal(git: Git, target: FilePilot, tip?: string, pilotIndex = false): string | undefined {
  const path = join("docs/specs", target.spec);
  const progress = join(path, "progress.md");
  const args = tip ? ["ls-tree", "-z", tip] : ["ls-files", "--stage", "-z"];
  const rows = git.run([...args, "--", SETTINGS_FILE, progress, join(path, "phases")], LOCAL_OBJECTS);
  if (rows.code || rows.stderr) return UNKNOWN;
  let exists = false;
  for (const row of rows.stdout.split("\0").filter(Boolean)) {
    const [meta, file] = row.split("\t");
    if (!file || !meta || (!tip && !meta.endsWith(" 0"))) return UNKNOWN;
    if (file !== SETTINGS_FILE) exists = true;
    if (file !== SETTINGS_FILE && file !== progress) continue;
    if (!/^100(644|755) /.test(meta)) return UNSAFE;
    const contents = git.run(["cat-file", "blob", `${tip ?? ""}:${file}`], LOCAL_OBJECTS);
    if (contents.code || contents.stderr) return UNKNOWN;
    const refusal = fileRefusal(file, contents.stdout);
    if (refusal) return refusal;
  }
  if (exists && newPlan(target) && !(pilotIndex && target.mode === "create")) return EXISTS;
}

function fileRefusal(file: string, text: string): string | undefined {
  if (file !== SETTINGS_FILE) return hasBoardBanner(text) ? BOARD : undefined;
  const { settings, problems } = parseSettings(text);
  if (problems.length) return UNKNOWN;
  if (settings.board.record) return BOARD;
}

function targetRefusal(request: PlanningRequest, target: FilePilot, git: Git, original: Git): string | undefined {
  const { cwd, command } = request;
  const { spec, mode } = target;
  const path = join("docs/specs", spec);
  const dir = join(cwd, path);
  const open = join(BACKLOG_DIR, spec + ".md");
  const closed = join(BACKLOG_DIR, CLOSED_DIR, spec + ".md");
  if (![open, closed, path, ".gitattributes"].every((file) => safePath(cwd, file))) return UNSAFE;
  if (existsSync(join(cwd, open)) && existsSync(join(cwd, closed))) return "open and closed idea files collide. Preserve both.";
  if (!safeTree(dir)) return UNSAFE;
  const progress = readTextIfExists(join(dir, "progress.md"));
  if (mode === "idea") return;
  if (progress && parsePhaseLines(progress).some(({ pointer }) => pointer.split("/").includes(".."))) return UNSAFE;
  const complete = progress !== undefined || existsSync(join(dir, "phases"));
  if (mode === "review") {
    const tracked = git.out(["ls-tree", "-z", "HEAD", "--", join(path, "progress.md"), join(path, "ledger/INDEX.md")], LOCAL_OBJECTS);
    if (!tracked.ok || tracked.value.split("\0").length !== 3 || !progress || !existsSync(join(dir, "ledger/INDEX.md"))) {
      return "review requires a committed file plan with a ledger";
    }
    return;
  }
  if (complete && (mode !== "create" || !command || command[0] === "context")) return EXISTS;
  const refusal = prepRefusal(original, git, path, mode);
  if (refusal) return refusal;
  if (mode === "create") return createRefusal(request, path);
}

function createRefusal(request: PlanningRequest, path: string): string | undefined {
  const dir = join(request.cwd, path);
  const brief = readTextIfExists(join(dir, "product-brief.md"));
  const research = join(dir, "research");
  const snapshots = markdownFilesIn(research);
  if (brief === undefined && !request.fromPrep && !existsSync(join(dir, "seed.md")) && !snapshots.length) return;
  if (!brief?.trim() || !request.fromPrep || prepLenses(research, snapshots).size !== 2) {
    return "finish prep first. Create needs the approved brief, committed implementation and craft research, and the same prep thread (--from-prep).";
  }
}

export function prepLenses(research: string, snapshots: string[]): ReadonlySet<"implementation" | "craft"> {
  const lenses = new Set<"implementation" | "craft">();
  for (const name of snapshots) {
    const parsed = parseFrontmatter(readTextIfExists(join(research, name)) ?? "");
    if (parsed.kind !== "ok" || !parsed.body.trim()) continue;
    const { lens, wave } = parsed.data;
    if (lens === "craft" || (lens === "implementation" && typeof wave === "number" && Number.isInteger(wave) && wave > 0)) lenses.add(lens);
  }
  return lenses;
}

function safePath(root: string, path: string): boolean {
  let current = root;
  for (const part of path.split("/")) {
    current = join(current, part);
    const info = lstatSync(current, { throwIfNoEntry: false });
    if (info && !info.isDirectory() && !(info.isFile() && info.nlink === 1)) return false;
  }
  return true;
}

function safeTree(dir: string): boolean {
  if (!existsSync(dir)) return true;
  return readdirSync(dir, { withFileTypes: true }).every((item) =>
    item.isDirectory() ? safeTree(join(dir, item.name)) : item.isFile() && safePath(dir, item.name));
}
