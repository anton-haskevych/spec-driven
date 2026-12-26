import { relative } from "node:path";
import { gitAt, type Git } from "../core/git";
import { landOnMain, type MainEditPlan } from "../core/land-on-main";
import { NO_DEFAULT_BRANCH, defaultBranch } from "../core/run";
import { isoTimestamp } from "../core/schedule";
import type { CommittedDocs } from "../core/spec-docs";
import { joinSnapshot, progressChanged, snapshotProblem } from "../plan/join-snapshot";
import type { JoinedPlan } from "../plan/state-source";
import { planWriteProblem, readPlansWith } from "../plan/read-plans";
import { planTidy, type TidiedFile } from "../plan/tidy";
import { tidyHolders, type TidyHolders } from "../plan/tidy-holders";
import type { JoinDeps } from "./join";

interface Tidying {
  spec: string;
  branch: string;
  day: string;
  plan: JoinedPlan;
  holders: TidyHolders;
}

interface Tidied {
  files: string[];
  held: string;
}

export async function joinTidy(projectDir: string, spec: string, deps: JoinDeps): Promise<string> {
  const branch = defaultBranch(projectDir, deps.runner);
  if (!branch) return `join: ${NO_DEFAULT_BRANCH.replace("nothing pushed", "nothing written")}`;
  const git = gitAt(projectDir, deps.runner);
  const landing = await landOnMain<Tidied>(git, branch, async docs => {
    const folders = docs.named(spec);
    const folder = folders[0];
    if (!folder || folders.length !== 1) return { kind: "refused", reason: "Cannot locate a unique folder for " + spec };
    const path = docs.prefix + folder.path;
    const holders = await tidyHolders(git, deps.asyncRunner, docs.commit, spec, path);
    if (!holders.ok) return { kind: "refused", reason: holders.reason };
    const source = readPlansWith(git, deps, { from: "origin", now: deps.now() });
    const plans = source.published ?? source;
    const problem = planWriteProblem(docs, plans, spec);
    if (problem) return { kind: "refused", reason: problem };
    const plan = plans.joined(spec);
    if (!plan) return { kind: "refused", reason: spec + " is not on the board; only a joined spec is tidied." };
    if (plans.record.kind !== "read" || !plans.record.live) return { kind: "refused", reason: "Cannot confirm the board plan" };
    return tidyEdit(git, docs, { spec, branch, day: isoTimestamp(deps.now()).slice(0, 10), plan, holders: inSpec(holders.value, path) });
  });
  if (landing.kind === "landed") return `join: tidied ${spec} on ${branch} (${landing.sha.slice(0, 7)}): ${countOf(landing.landed.files.length, "file")}${landing.landed.held}`;
  if (landing.kind === "unchanged") return `join: ${landing.reason}`;
  return `join: refused, nothing written. ${landing.reason}`;
}

function inSpec(holders: TidyHolders, specDir: string): TidyHolders {
  return new Map([...holders].map(([path, names]) => [relative(specDir, path), names]));
}

function tidyEdit(git: Git, docs: CommittedDocs, tidying: Tidying): MainEditPlan<Tidied> {
  const [folder] = docs.named(tidying.spec);
  if (!folder) return { kind: "refused", reason: `${tidying.spec} is not on ${tidying.branch}.` };
  const phases = tidying.plan.phases.filter(p => !p.retired).flatMap(({ file: pointer }) => {
    const text = folder.read(pointer);
    return text === undefined ? [] : [{ pointer, text }];
  });
  const planned = planTidy(tidying.spec, tidying.day, { progress: folder.read("progress.md") ?? "", phases });
  const free = planned.filter((file) => !tidying.holders.has(file.pointer));
  const held = planned.filter((file) => tidying.holders.has(file.pointer)).map((file) => file.pointer);
  if (free.length === 0) return { kind: "unchanged", reason: planned.length === 0 ? `${tidying.spec} is already tidy` : `nothing tidied${heldPart(held, tidying)}` };
  const original = joinSnapshot(git, tidying.plan);
  const problem = snapshotProblem(original, folder, tidying.plan, free);
  if (problem) return { kind: "refused", reason: problem };
  if (original && planned.some(file => file.pointer === "progress.md") && progressChanged(original, folder))
    return { kind: "refused", reason: "progress.md changed since join" };
  return { kind: "write", files: free.map((file: TidiedFile) => ({ file: `${folder.path}/${file.pointer}`, text: file.text })), message: `[board] ${tidying.spec}: the plan lives on the board`, landed: { files: free.map((file) => file.pointer), held: heldPart(held, tidying) } };
}

function heldPart(held: readonly string[], tidying: Tidying): string {
  if (held.length === 0) return "";
  return ` · left ${held.map((pointer) => `${pointer} (${tidying.holders.get(pointer)?.join(", ")})`).join(", ")}: run join ${tidying.spec} --tidy again once that work has merged`;
}

function countOf(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? "" : "s"}`;
}
