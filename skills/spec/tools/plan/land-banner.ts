import type { Git } from "../core/git";
import { landOnMain, type MainLanding } from "../core/land-on-main";
import { planBanner } from "./banner";

// Lands the banner on progress.md at a freshly fetched default branch; the checkout is never touched.
export function landBanner(git: Git, branch: string, spec: string, options: string | { day: string; beforePush: () => string | undefined; expectedTip?: string }): Promise<MainLanding<true>> {
  const { day, beforePush } = typeof options === "string" ? { day: options, beforePush: undefined } : options;
  return landOnMain(git, branch, (docs) => {
    const [folder] = docs.named(spec);
    const progress = folder?.read("progress.md");
    if (!folder || progress === undefined) return { kind: "refused", reason: `${spec} has no progress.md on ${branch}` };
    const planned = planBanner(progress, day);
    if (planned.kind === "unchanged") return { kind: "unchanged", reason: "the banner is already there" };
    if (typeof options !== "string" && options.expectedTip && options.expectedTip !== docs.commit)
      return { kind: "refused", reason: "Default branch moved during enrollment. Reconcile the board and file plan." };
    return { kind: "write", file: `${folder.path}/progress.md`, text: planned.text, message: `[board] ${spec} joined the board`, landed: true };
  }, beforePush);
}
