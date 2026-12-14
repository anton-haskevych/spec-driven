import { join, relative } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { createExclusive } from "../../claims/atomic-file";
import { verifyJoinRefs } from "../../commands/managed-join";
import { committedDocuments } from "../../commands/managed-pickup";
import { fullCommit } from "../../core/commit";
import type { Git } from "../../core/git";
import type { Runner } from "../../core/run";
import { isoDay } from "../../core/schedule";
import { resolveSpec } from "../../core/spec-folders";
import { loadSpecStateFromFiles } from "../../core/spec-state";
import { bannerLine, planBanner } from "../../plan/banner";
import { boardBase } from "../../plan/board-base";
import { specDocPath } from "../../plan/kinds";
import { readWritablePlan } from "../../plan/state-source";
import { SETTINGS_FILE } from "../../playbook/settings";
import { RECORD_REF } from "../../record/layout";
import type { RecordView } from "../../record/view";
import { readEntry } from "../codex/managed-entry-intent";
import type { PairedPlan } from "../codex/paired-plan";
import type { activePlanWriter } from "./active-plan-writer";

type Writer = NonNullable<Awaited<ReturnType<typeof activePlanWriter>>>;
type Join = Extract<PairedPlan, { action: "join" }>;
export interface Banner {
  path: string;
  line: string;
  text: string;
  existing: boolean;
}
export interface JoinStep { operation: Join; banner: Banner }

export function joinAttempt(writer: Writer, step: JoinStep, sha: string) {
  const { selectionId, ...actor } = writer.caller;
  const { path, text } = step.banner;
  const { action, spec, generation, originKey, defaultBranch, main } = step.operation;
  const operation = { action, spec, generation, originKey, defaultBranch, main };
  const proof = JSON.stringify([actor, writer.pin, operation, path, text, sha]);
  return { file: join(actor.common, "spec-driven-claude-join-" + sha + ".json"), digest: Bun.CryptoHasher.hash("sha256", proof, "hex") };
}

export async function joinTarget(writer: Writer, spec: string, view: RecordView, proposedAt: string): Promise<JoinStep | undefined> {
  const { git, generation, pin: { originKey } } = writer;
  const branch = git.out(["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]);
  if (!branch.ok || !branch.value.startsWith("origin/")) return;
  const defaultBranch = branch.value.slice(7);
  const base = await boardBase(git, defaultBranch, "a join");
  if (!base.ok) return;
  const { projectDir, tip: main } = base.value;
  const expectedTip = view.tip.kind === "at" ? view.tip.sha : null;
  const operation = { action: "join", spec, generation, originKey, defaultBranch, main, expectedTip } as const;
  if (!verifyJoinRefs(git, operation, main, expectedTip ?? undefined).ok) return;
  const folder = resolveSpec(projectDir, spec);
  if (typeof folder === "string") return;
  const state = loadSpecStateFromFiles(folder);
  if (!state.hasProgress || !state.phases.length || state.phases.some(p => !p.entry)) return;
  const local = (name: string) => relative(projectDir, join(folder.dir, name));
  const path = local("progress.md");
  const source = git.out(["--no-replace-objects", "--literal-pathspecs", "ls-tree", main, "--", path]);
  if (!source.ok || !source.value.startsWith("100644 blob ")) return;
  const files = [SETTINGS_FILE, path, local("CLAUDE.md"), ...state.phases.map(p => local(p.pointer)),
    ...(state.inFlight ?? []).map(row => local(row.file))];
  const progress = committedDocuments(git, projectDir, main, files)?.get(path);
  if (!progress) return;
  const prior = readWritablePlan(view, spec);
  if (prior ? prior.spec.joinedFrom !== main || prior.spec.planVersion !== 1
    : view.version(specDocPath(spec)) !== undefined) return;
  const day = prior ? prior.spec.joinedAt.slice(0, 10) : isoDay(new Date(proposedAt));
  const planned = planBanner(progress, day);
  if (planned.kind !== "write") return;
  const banner = { path, text: planned.text, line: bannerLine(day), existing: !!prior };
  if (prior) {
    if (!expectedTip) return;
    const saved = joinAttempt(writer, { operation, banner }, expectedTip);
    if (readEntry(saved.file) !== saved.digest) return;
  }
  return { operation, banner };
}

export function exactBanner(git: Git, step: JoinStep, commit: string) {
  if (!fullCommit(commit)) return false;
  const { operation: { main }, banner: { path, text } } = step;
  const parent = git.out(["--no-replace-objects", "show", "-s", "--format=%P", commit]);
  const diff = git.run(["--no-replace-objects", "diff", "--no-renames", "--name-only", "-z", main, commit, "--"]);
  const entry = git.out(["--no-replace-objects", "--literal-pathspecs", "ls-tree", commit, "--", path]);
  const blob = git.run(["--no-replace-objects", "cat-file", "blob", commit + ":" + path]);
  return parent.ok && parent.value === main && !diff.code && !diff.stderr && diff.stdout === path + "\0"
    && entry.ok && entry.value.startsWith("100644 blob ") && !blob.code && !blob.stderr && blob.stdout === text;
}

export function joinRunner(writer: Writer, step: JoinStep, bound: ReturnType<Writer["bind"]>["bound"]): Runner {
  const { runner, readClaudeInitiator } = bound;
  const { operation, banner } = step;
  const { main, expectedTip, defaultBranch } = operation;
  const branch = "refs/heads/" + defaultBranch;
  let record = banner.existing ? expectedTip : undefined;
  let finished = false;
  const refused = { code: 1, stdout: "", stderr: "unverified Claude join publication" };
  return { run(argv, options) {
    if (argv[0] !== "git" || argv[1] !== "push") return runner.run(argv, options);
    const [sha, ref] = argv.at(-1)?.split(":") ?? [];
    if (!sha || !fullCommit(sha) || finished || options?.cwd !== writer.caller.cwd) return refused;
    const lease = ref === RECORD_REF ? expectedTip ?? "" : main;
    if (!isDeepStrictEqual(argv, ["git", "push", "--porcelain", "--no-verify",
      "--force-with-lease=" + ref + ":" + lease, "origin", sha + ":" + ref])) return refused;
    if (ref === RECORD_REF && record === undefined) {
      const proof = joinAttempt(writer, step, sha);
      if (!createExclusive(proof.file, proof.digest, crypto.randomUUID())) return refused;
      record = sha;
    } else if (ref === branch && record && exactBanner(writer.git, step, sha)
      && verifyJoinRefs(writer.git, operation, main, record).ok) {
      finished = true;
    } else return refused;
    if (!readClaudeInitiator?.().ok) return refused;
    return runner.run([...argv.slice(0, 2), "--no-follow-tags", "--recurse-submodules=no", ...argv.slice(2)], options);
  } };
}
