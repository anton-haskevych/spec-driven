import { gitAt, type Git } from "../core/git";
import { landOnMain, type MainEditPlan } from "../core/land-on-main";
import { NO_DEFAULT_BRANCH } from "../mainline/default-branch";
import { defaultBranch } from "../sync/default-branch";
import { isoTimestamp } from "../core/schedule";
import type { SpecDocs } from "../core/spec-docs";
import { joinSnapshot, progressChanged, snapshotProblem } from "../plan/join-snapshot";
import type { JoinedPlan } from "../plan/state-source";
import { planWriteProblem, originPlans } from "../plan/read-plans";
import { planTidy, type TidiedFile } from "../plan/tidy";
import { tidyHolders, type TidyHolders } from "../plan/tidy-holders";
import type { JoinDeps } from "./join";

interface Tidying {
  spec: string;
  planned: TidiedFile[];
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
    const source = originPlans(git, deps, deps.now());
    const plans = source.published ?? source;
    const problem = planWriteProblem(docs, plans, spec);
    if (problem) return { kind: "refused", reason: problem };
    const plan = plans.joined(spec);
    if (!plan) return { kind: "refused", reason: spec + " is not on the board; only a joined spec is tidied." };
    if (plans.record.kind !== "read" || !plans.record.live) return { kind: "refused", reason: "Cannot confirm the board plan" };
    const planned = candidates(folder, plan, isoTimestamp(deps.now()).slice(0, 10));
    if (!planned.length) return { kind: "unchanged", reason: `${spec} is already tidy` };
    const pointers = planned.map(file => file.pointer);
    const holders = await tidyHolders(git, deps.asyncRunner, docs.commit, { spec, published: docs.prefix + folder.path, pointers });
    if (!holders.ok) return { kind: "refused", reason: holders.reason };
    return tidyEdit(git, folder, { spec, planned, plan, holders: holders.value });
  });
  if (landing.kind === "landed") return `join: tidied ${spec} on ${branch} (${landing.sha.slice(0, 7)}): ${countOf(landing.landed.files.length, "file")}${landing.landed.held}`;
  if (landing.kind === "unchanged" || landing.unconfirmed) return `join: ${landing.reason}`;
  return `join: refused, nothing written. ${landing.reason}`;
}

function candidates(folder: SpecDocs, plan: JoinedPlan, day: string) {
  const phases = plan.phases.filter(p => !p.retired).flatMap(({ file: pointer }) => {
    const text = folder.read(pointer);
    return text === undefined ? [] : [{ pointer, text }];
  });
  return planTidy(folder.name, day, { progress: folder.read("progress.md") ?? "", phases });
}

function tidyEdit(git: Git, folder: SpecDocs, tidying: Tidying): MainEditPlan<Tidied> {
  const { planned } = tidying;
  const free = planned.filter((file) => !tidying.holders.has(file.pointer));
  const held = planned.filter((file) => tidying.holders.has(file.pointer)).map((file) => file.pointer);
  if (free.length === 0) return { kind: "unchanged", reason: `nothing tidied${heldPart(held, tidying)}` };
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
