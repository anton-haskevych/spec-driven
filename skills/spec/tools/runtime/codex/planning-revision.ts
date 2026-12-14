import { fullCommit } from "../../core/commit";
import { ideaPaths } from "./planning-entry-local";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Git } from "../../core/git";
import type { planningSelection } from "./planning-entry-native";
import { preceding, presentation } from "./planning-presentation";
import { researchProposal } from "./planning-spin-off";

type Selection = NonNullable<Awaited<ReturnType<typeof planningSelection>>>;

export function revisedBrief(git: Git, selected: Selection, head: string, path: string, text: string,
  seed?: { references?: string; material: string }) {
  const { scope, revisions, turns } = selected;
  const corrections = revisions.research;
  if (!corrections.length) return;
  // An inherited brief must remain identical in both checkouts.
  if (existsSync(join(scope.original, path)) || seed) return;
  const before = readFileSync(join(scope.cwd, path), "utf8");
  const blob = git.out(["rev-parse", "--verify", head + ":" + path]);
  const saved = git.out(["log", "-1", "--format=%H", head, "--", path]);
  if (!blob.ok || !saved.ok) return;
  const prior = corrections.slice(0, -1);
  const proof = presentation(scope, { step: "research", subject: blob.value, questionTurn: turns[0]!,
    proposal: researchProposal(selected, saved.value, before), ...(prior.length && { before: prior }) });
  if (!proof || proof.question !== corrections.at(-1)?.question) return;
  const offset = before.indexOf("\n\n## Original idea\n");
  const suffix = offset < 0 ? "" : before.slice(offset);
  if (suffix && !text.endsWith(suffix)) text += suffix;
  if (text !== before) return [{ path, before, text }];
}

export function readBrief({ git, selected }: { git: Git; selected: Selection },
  { head, brief, seed }: { head: string; brief: string; seed?: { references?: string; material: string } }) {
  const { scope: { cwd, spec }, turns } = selected;
  const dir = "docs/specs/" + spec;
  const subject = git.out(["rev-parse", "--verify", head + ":" + brief]);
  const saved = git.out(["log", "-1", "--format=%H", head, "--", brief]);
  if (!subject.ok || !fullCommit(subject.value) || !saved.ok || !fullCommit(saved.value) || existsSync(join(cwd, ideaPaths(spec).open))) return;
  const blob = git.run(["cat-file", "blob", subject.value]);
  if (blob.code || blob.stderr || !blob.stdout.trim() || blob.stdout !== readFileSync(join(cwd, brief), "utf8")) return;
  if (seed?.references && !blob.stdout.endsWith(seed.references)) return;
  if (!seed && git.out(["rev-parse", "--verify", saved.value + ":" + dir + "/seed.md"]).ok) return;
  const research = { step: "research", ...preceding(selected.revisions, "research"), subject: subject.value, questionTurn: turns[0]!,
    proposal: researchProposal(selected, saved.value, blob.stdout, seed?.material) } as const;
  return { research, saved };
}
