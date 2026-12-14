import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { join, relative } from "node:path";
import { verifyJoinRefs } from "../../commands/managed-join";
import { committedDocuments } from "../../commands/managed-pickup";
import { fullCommit } from "../../core/commit";
import { NETWORK } from "../../core/remote-push";
import { resolveSpec } from "../../core/spec-folders";
import { bannerLine, hasBoardBanner, planBanner } from "../../plan/banner";
import { specDocPath } from "../../plan/kinds";
import type { JoinedPlan } from "../../plan/state-source";
import { SETTINGS_FILE } from "../../playbook/settings";
import { readEntry } from "../codex/managed-entry-intent";
import { exactBanner, joinAttempt, type JoinStep } from "./active-plan-join";
import type { activePlanWriter } from "./active-plan-writer";

type Writer = NonNullable<Awaited<ReturnType<typeof activePlanWriter>>>;

export function publishedPlanRefresh(writer: Writer, plan: JoinedPlan, tip: string) {
  const { git, caller: { cwd }, generation, pin: { originKey } } = writer;
  return verifiedProgress({ git, cwd, generation, originKey, accepts(step, pin) {
    const proof = joinAttempt(writer, step, pin.joined);
    return readEntry(proof.file) === proof.digest;
  } }, plan, tip);
}

export interface PublishedPin { path: string; defaultBranch: string; commit: string; joined: string }
interface Reader {
  git: Writer["git"]; cwd: string; generation: string; originKey: string;
  accepts(step: JoinStep, pin: PublishedPin): boolean;
}

export function verifiedProgress(reader: Reader, plan: JoinedPlan, tip: string) {
  const { git, cwd, generation, originKey } = reader;
  const { name: spec, joinedFrom: main, joinedAt } = plan.spec;
  const folder = resolveSpec(cwd, spec);
  if (typeof folder === "string") return false;
  const file = join(folder.dir, "progress.md");
  if (!lstatSync(file).isFile() || realpathSync(file) !== file) return false;
  const progress = readFileSync(file, "utf8");
  if (hasBoardBanner(progress)) return;
  if (!fullCommit(main) || !fullCommit(tip)) return false;
  const path = relative(cwd, file);
  const day = joinedAt.slice(0, 10);
  const planned = planBanner(progress, day);
  if (planned.kind !== "write") return false;
  const branch = git.out(["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]);
  const published = git.out(["ls-remote", "origin", "HEAD"], NETWORK);
  const joined = git.out(["--no-replace-objects", "--literal-pathspecs", "log", "-1", "--format=%H", "--diff-filter=A", tip, "--", specDocPath(spec)]);
  if (!branch.ok || !branch.value.startsWith("origin/") || !published.ok || !joined.ok || !fullCommit(joined.value)) return false;
  const defaultBranch = branch.value.slice(7);
  const commit = published.value.split("\t")[0];
  if (!commit || !fullCommit(commit) || published.value !== commit + "\tHEAD") return false;
  const step: JoinStep = {
    operation: { action: "join", spec, originKey, main, defaultBranch, generation, expectedTip: null },
    banner: { path, text: planned.text, line: bannerLine(day), existing: true },
  };
  const pin = { path, defaultBranch, commit, joined: joined.value };
  const files = [SETTINGS_FILE, path, relative(cwd, join(folder.dir, "CLAUDE.md")),
    ...plan.phases.map(phase => relative(cwd, join(folder.dir, phase.file)))];
  const read = (local: string) => {
    if (local !== file || !reader.accepts(step, pin) || !verifyJoinRefs(git, step.operation, commit).ok
      || !git.out(["--no-replace-objects", "--literal-pathspecs", "diff", "--cached", "--quiet", main, "--", ...files]).ok
      || committedDocuments(git, cwd, main, files)?.get(path) !== progress) return;
    return planned.text;
  };
  if (!exactBanner(git, step, commit) || !read(file)) return false;
  return { pin, read };
}

export type PublishedPlanRefresh = Exclude<ReturnType<typeof publishedPlanRefresh>, false | undefined>;
