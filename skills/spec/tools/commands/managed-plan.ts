import { existsSync, lstatSync, readdirSync, realpathSync } from "node:fs";
import { hostname } from "node:os";
import { join, resolve, sep } from "node:path";
import { readTextIfExists } from "../core/files";
import { authorName, gitAt, runnerName, stateDir } from "../core/git";
import { recordPortsOf } from "../core/git-seams";
import { UNKNOWN } from "../core/people";
import type { Result } from "../core/result";
import { resolveSpec } from "../core/spec-folders";
import { hasBoardBanner } from "../plan/banner";
import { validateRecordDoc } from "../plan/kinds";
import { loadSettings } from "../playbook/settings";
import { UNREADABLE } from "../record/outbox";
import { writeRecord } from "../record/write";
import { sameSession } from "../runtime/identity";
import { boardWriter, type BoardSession } from "../sessions/board-writer";
import { sessionFactsOf, treeFolder } from "../sessions/facts";
import { withStamp } from "../sessions/stamp";
import { pinnedPlan, type ManagedPlanRequest } from "./managed-plan-edit";
import type { FieldWriteDeps, FieldWritten } from "./spec-field-write";

export type { ManagedPlanRequest } from "./managed-plan-edit";
export interface JoinedProgress {
  readJoinedProgress?(localPath: string): string | undefined;
}
type Deps = FieldWriteDeps & JoinedProgress & { boardSession: BoardSession };
type Written = Extract<FieldWritten, { kind: "landed" | "unchanged" }>;

function prosePresent(dir: string, files: string[]): boolean {
  const root = realpathSync(dir);
  return new Set(files).size === files.length && files.every((file) => {
    const path = resolve(root, file);
    return file.startsWith("phases/") && path.startsWith(join(root, "phases") + sep)
      && lstatSync(path, { throwIfNoEntry: false })?.isFile() && realpathSync(path) === path;
  });
}

export async function writeManagedPlan(dir: string, request: ManagedPlanRequest, deps: Deps): Promise<Result<Written>> {
  if (!deps.boardSession) return { ok: false, reason: "managed board session required" };
  const { ref, problem } = boardWriter(deps);
  if (!ref) return { ok: false, reason: problem ?? "missing plan writer" };
  const git = gitAt(dir, deps.runner);
  const facts = sessionFactsOf(git, ref, treeFolder(git, dir), hostname());
  const head = git.out(["rev-parse", "HEAD"]);
  if (!facts?.branch || facts.who === UNKNOWN || !head.ok) return { ok: false, reason: "cannot verify plan checkout and writer" };

  const folder = resolveSpec(dir, request.intent?.spec);
  if (typeof folder === "string") return { ok: false, reason: folder };
  let files: string[] = [];
  const now = deps.now();
  const edit = pinnedPlan(request, facts, now, (plan) => {
    files = plan.phases.map((phase) => phase.file);
    return prosePresent(folder.dir, files) ? undefined : "write the phase files before editing the joined plan";
  });
  if (edit === UNREADABLE) return { ok: false, reason: "invalid plan request" };
  const verifyLease = (): Result<true> => {
    const writer = boardWriter(deps);
    if (!writer.ref || !sameSession(writer.ref, ref)) return { ok: false, reason: writer.problem ?? "plan writer unavailable" };
    const person = runnerName(git);
    const branch = git.out(["branch", "--show-current"]);
    const commit = git.out(["rev-parse", "HEAD"]);
    if (!person.ok || person.value !== facts.who || authorName(git) !== facts.who
      || !branch.ok || branch.value !== facts.branch || !commit.ok || commit.value !== head.value) {
      return { ok: false, reason: "plan checkout or author changed" };
    }
    const queue = stateDir(git, "outbox");
    if (!queue.ok || (existsSync(queue.value) && readdirSync(queue.value).length)) {
      return { ok: false, reason: "reconcile pending board changes before editing the plan" };
    }
    const settings = loadSettings(dir);
    const progress = join(folder.dir, "progress.md");
    const read = deps.readJoinedProgress ?? readTextIfExists;
    if (!settings.board.record || settings.docs !== "main"
      || !hasBoardBanner(read(progress) ?? "") || !prosePresent(folder.dir, files)) {
      return { ok: false, reason: "active joined spec with phase files required" };
    }
    return { ok: true, value: true };
  };

  const initial = verifyLease();
  if (!initial.ok) return initial;
  const ports = recordPortsOf(git, deps);
  if (!ports) return { ok: false, reason: "joined plan requires origin" };
  const plan = withStamp(edit, () => facts, now);
  const boardSession = { ...deps.boardSession, verifyLease };
  const written = await writeRecord(ports.port, plan, { validate: validateRecordDoc, boardSession });
  switch (written.kind) {
    case "landed": {
      const verified = verifyLease();
      if (!verified.ok) return { ok: false, reason: "plan landed at " + written.tip + ", reconcile ownership. " + verified.reason };
      return { ok: true, value: { kind: "landed", sha: written.tip, notes: [] } };
    }
    case "unchanged": {
      const verified = verifyLease();
      return verified.ok ? { ok: true, value: { kind: "unchanged", notes: [] } } : verified;
    }
    case "conflict": return { ok: false, reason: written.path + " changed" };
    case "invalid": return { ok: false, reason: written.problems.join(", ") };
    case "offline": return { ok: false, reason: "plan change unconfirmed and not queued, verify origin before retrying" };
    default: return { ok: false, reason: written.reason };
  }
}
