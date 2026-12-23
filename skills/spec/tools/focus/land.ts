import type { Git } from "../core/git";
import { landOnMain, type MainEditPlan, type MainLanding } from "../core/land-on-main";
import type { CommittedDocs } from "../core/spec-docs";
import { planFocus, type FocusAction, type FocusLanded } from "./plan";

export interface FocusRequest {
  defaultBranch: string;
  action: FocusAction;
}

export type LandOutcome = MainLanding<FocusLanded>;

export function landFocus(git: Git, { defaultBranch: branch, action }: FocusRequest): Promise<LandOutcome> {
  return landOnMain(git, branch, (docs) => focusEdit(docs, branch, action));
}

function focusEdit(docs: CommittedDocs, branch: string, action: FocusAction): MainEditPlan<FocusLanded> {
  const specs = docs.named(action.spec);
  const [spec] = specs;
  if (!spec) return { kind: "refused", reason: `no spec named ${action.spec} on origin/${branch}; land the spec first` };
  if (specs.length > 1) return { kind: "refused", reason: `${specs.length} specs are named ${action.spec} on origin/${branch}` };

  const file = `${spec.path}/CLAUDE.md`;
  const plan = planFocus(action, spec.read("CLAUDE.md") ?? "");
  return plan.kind === "refused" ? plan : { ...plan, file };
}
