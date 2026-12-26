import { phaseInFlightFile } from "../core/in-flight";
import type { Git } from "../core/git";
import { landOnMain, type MainLanding } from "../core/land-on-main";
import type { SpecDocs } from "../core/spec-docs";
import type { RecordPort } from "../record/ref";
import { openRecordView } from "../record/view";
import { hasBoardBanner, planBanner } from "./banner";
import { joinSnapshot, progressChanged, snapshotProblem } from "./join-snapshot";
import { readWritablePlan, type JoinedPlan } from "./state-source";

export function checkedBanner(folder: SpecDocs, plan: JoinedPlan, original: SpecDocs | undefined) {
  const progress = folder.read("progress.md");
  if (progress === undefined) return { reason: "Missing progress.md" };
  if (!original || progressChanged(original, folder)) return { reason: "progress.md changed since join" };
  const copied = ["CLAUDE.md", "pr-opening.md", ...plan.phases.flatMap(phase => [phase.file, phaseInFlightFile(phase.id)])];
  const changed = copied.find(path => original.read(path) !== folder.read(path));
  if (changed) return { reason: changed + " changed since join" };
  const reason = snapshotProblem(original, folder, plan);
  if (reason) return { reason };
  return planBanner(progress, plan.spec.joinedAt.slice(0, 10));
}

export function landBanner(git: Git, branch: string, spec: string, port: RecordPort, expectedTip?: string): Promise<MainLanding<true>> {
  return landOnMain(git, branch, (docs) => {
    const folders = docs.named(spec);
    const folder = folders[0];
    if (!folder || folders.length !== 1) return { kind: "refused", reason: "No unique folder for " + spec };
    const tip = port.fetchTip();
    if ("reason" in tip) return { kind: "refused", reason: tip.reason };
    const view = openRecordView(port, tip);
    const plan = view.ok && readWritablePlan(view.value, spec);
    if (!plan) return { kind: "refused", reason: "Cannot confirm the board plan for " + spec };
    if (hasBoardBanner(folder.read("progress.md") ?? "")) return { kind: "unchanged", reason: "the banner is already there" };
    if (expectedTip && expectedTip !== docs.commit)
      return { kind: "refused", reason: "Default branch moved during enrollment. Reconcile the board and file plan." };
    const planned = checkedBanner(folder, plan, joinSnapshot(git, plan));
    if ("reason" in planned) return { kind: "refused", reason: planned.reason };
    if (planned.kind === "unchanged") return { kind: "unchanged", reason: "the banner is already there" };
    return { kind: "write", file: folder.path + "/progress.md", text: planned.text, message: "[board] " + spec + " joined the board", landed: true };
  });
}
