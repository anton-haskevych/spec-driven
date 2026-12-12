import { existsSync, lstatSync, readdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { BACKLOG_DIR, CLOSED_DIR } from "../backlog/items";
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
import type { FilePilot } from "./workflow-capabilities";
import { writerFloorRefusal } from "./writer-protection";

interface PlanningRequest {
  cwd: string;
  legacyProjectDir: string;
  command?: readonly string[];
  fromPrep?: string;
}

const UNKNOWN = "cannot verify a file-backed project for local planning. Stop before edits.";
const BOARD = "board state detected. Local planning cannot create competing files.";
const UNSAFE = "planning paths must be local files and directories without links";
const LOCAL_OBJECTS = { env: { GIT_NO_LAZY_FETCH: "1" } };

export function planningRefusal(request: PlanningRequest, target: FilePilot, runner: Runner): string | undefined {
  try {
    const projects = [request.cwd, realpathSync(request.legacyProjectDir)].map((root) => ({ root, git: gitAt(root, runner) }));
    const files = [SETTINGS_FILE, join("docs/specs", target.spec, "progress.md")];
    for (const { git } of projects) {
      const refusal = remoteRefusal(git, files);
      if (refusal) return refusal;
    }
    for (const { root, git } of projects) {
      const refusal = projectRefusal(root, git, files);
      if (refusal) return refusal;
    }
    return targetRefusal(request, target, gitAt(request.cwd, runner));
  } catch {
    return UNKNOWN;
  }
}

function projectRefusal(root: string, git: Git, files: readonly string[]): string | undefined {
  const top = git.out(["rev-parse", "--show-toplevel"]);
  const common = gitCommonDir(git);
  if (!top.ok || realpathSync(top.value) !== root || !common.ok) return UNKNOWN;
  const floor = writerFloorRefusal(stateDirIn(common.value));
  if (floor) return floor;
  const refs = git.run(["for-each-ref", "--format=%(refname)", RECORD_REF, RECORD_TRACKING_REF]);
  if (refs.code || refs.stderr) return UNKNOWN;
  if (refs.stdout || lstatSync(outboxDir(common.value), { throwIfNoEntry: false })) return BOARD;
  for (const file of files) {
    if (!safePath(root, file)) return UNSAFE;
    const current = readTextIfExists(join(root, file));
    const local = current === undefined ? undefined : fileRefusal(file, current);
    if (local) return local;
  }
  return committedRefusal(git, "HEAD", files);
}

function remoteRefusal(git: Git, files: readonly string[]): string | undefined {
  const remotes = git.out(["remote"]);
  if (!remotes.ok) return UNKNOWN;
  if (!remotes.value) return;
  if (!remotes.value.split("\n").includes("origin")) return UNKNOWN;
  const advertised = git.out(["ls-remote", "--exit-code", "origin", "HEAD", RECORD_REF], NETWORK);
  if (!advertised.ok) return UNKNOWN;
  if (advertised.value.includes(RECORD_REF)) return BOARD;
  const tip = /^([0-9a-f]{40}|[0-9a-f]{64})\tHEAD$/.exec(advertised.value)?.[1];
  if (!tip || !git.out(["merge-base", "--is-ancestor", tip, "HEAD"], LOCAL_OBJECTS).ok) return UNKNOWN;
  return committedRefusal(git, tip, files);
}

function committedRefusal(git: Git, tip: string, files: readonly string[]): string | undefined {
  const rows = git.out(["ls-tree", tip, "--", ...files], LOCAL_OBJECTS);
  if (!rows.ok) return UNKNOWN;
  if (!rows.value) return;
  for (const row of rows.value.split("\n")) {
    const file = row.split("\t")[1];
    if (!file || !files.includes(file) || !/^100(644|755) blob /.test(row)) return UNSAFE;
    const contents = git.run(["cat-file", "blob", `${tip}:${file}`], LOCAL_OBJECTS);
    if (contents.code !== 0) return UNKNOWN;
    const refusal = fileRefusal(file, contents.stdout);
    if (refusal) return refusal;
  }
}

function fileRefusal(file: string, text: string): string | undefined {
  if (file !== SETTINGS_FILE) return hasBoardBanner(text) ? BOARD : undefined;
  const { settings, problems } = parseSettings(text);
  if (problems.length) return UNKNOWN;
  if (settings.board.record) return BOARD;
}

function targetRefusal(request: PlanningRequest, target: FilePilot, git: Git): string | undefined {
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
  if (findSpecs(cwd, spec).some((folder) => folder.dir !== dir)) return "ambiguous or nested planning target";
  if (progress && parsePhaseLines(progress).some(({ pointer }) => pointer.split("/").includes(".."))) return UNSAFE;
  const complete = progress !== undefined || existsSync(join(dir, "phases"));
  const tracked = git.out(["ls-tree", "HEAD", "--", join(path, "progress.md"), join(path, "phases")], LOCAL_OBJECTS);
  if (!tracked.ok) return UNKNOWN;
  if (mode === "review") {
    if (!tracked.value || !progress || !existsSync(join(dir, "ledger/INDEX.md"))) return "review requires a committed file plan with a ledger";
    return;
  }
  if (tracked.value || (complete && (mode !== "create" || !command || command[0] === "context"))) {
    return `Spec '${spec}' already exists. Stop planning and preserve the current plan.`;
  }
  if (mode === "create") return createRefusal(dir, request.fromPrep);
}

function createRefusal(dir: string, fromPrep?: string): string | undefined {
  const brief = readTextIfExists(join(dir, "product-brief.md"));
  const research = join(dir, "research");
  const snapshots = markdownFilesIn(research);
  if (brief === undefined && !fromPrep && !existsSync(join(dir, "seed.md")) && !snapshots.length) return;
  if (!brief?.trim() || !fromPrep || !snapshots.some((name) => {
    const parsed = parseFrontmatter(readTextIfExists(join(research, name)) ?? "");
    return parsed.kind === "ok" && parsed.data.lens === "implementation" && parsed.body.trim().length > 0;
  })) return "finish prep first. Create needs the approved brief, locked recon and the same prep thread (--from-prep).";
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
