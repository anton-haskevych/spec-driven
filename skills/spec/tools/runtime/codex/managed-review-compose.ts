import { isDeepStrictEqual } from "node:util";
import type { Result } from "../../core/result";
import { withWorkspaceLease } from "../../workspaces/coordination";
import { ManagedReviewBinding } from "./managed-review-binding";
import { currentRecipient, type ManagedReviewResultAuthority } from "./managed-review-result";
import { reviewBase } from "./managed-review-result-git";
import { managedDelegate, reportedReview, reviewRoot, type ManagedPanelReceipt } from "./managed-review-result-panel";
import { localRunner } from "./planning-publication-git";
import type { Delivery } from "./review-delivery";
import type { Assignment, Task } from "./review-entry-native";
import { runReviewPanel, type ReviewPanelPorts } from "./review-panel";
import type { ReviewPanel } from "./reviewer-receipts";

type Authority = Omit<ManagedReviewResultAuthority, "panel" | "publication">;
type Ports = Omit<ReviewPanelPorts, "reads" | "delegate"> & {
  assignment(task: Task): Promise<Assignment>;
};

const changed = { ok: false, reason: "Cannot verify the invited review. Preserve the reports and check the publication and reviewer." } as const;

// Replay completed, independent assignments from native evidence. Neither a
// draft nor the invitation authorizes a commit, upload or new delegation.
export async function composeManagedReview(spec: string, authority: Authority, ports: Ports): Promise<Result<ManagedPanelReceipt>> {
  try {
    const binding = await ManagedReviewBinding.read(spec, authority);
    if (!binding) return changed;
    const { confirmation } = binding;
    const { pickup } = binding.scope;
    const { publication } = confirmation.invitation.scope;
    const runner = localRunner(authority.runner);
    const projectCouncil = ports.projectCouncil && [...ports.projectCouncil];
    const current = async () => {
      const plans = await currentRecipient(authority, confirmation);
      return !!plans && isDeepStrictEqual(ports.projectCouncil, projectCouncil)
        && await reviewBase(publication, pickup, plans, runner);
    };
    return await withWorkspaceLease(pickup.cwd, runner, async verify => {
      if (!await current() || !await reviewRoot(pickup, confirmation, authority.reads)) return changed;
      let panel: ReviewPanel | undefined;
      let context: ManagedPanelReceipt["context"] | undefined;
      let draft: ManagedPanelReceipt["draft"] | undefined;
      let reports: ManagedPanelReceipt["reports"] = [];
      const deliveries = new Map<string, Delivery>();
      const result = await runReviewPanel(binding.scope, {
        reads: authority.reads, projectCouncil,
        capacity: stage => ports.capacity(stage),
        async delegate(task) {
          const assignment = structuredClone(await ports.assignment({ ...task }));
          const reply = await managedDelegate({ reads: authority.reads, binding, projectCouncil, context }, task, assignment);
          if (reply.status === "reported" && reply.delivery) deliveries.set(task.task_name, reply.delivery);
          return reply;
        },
        async verifyCouncilAndApply(snapshot) {
          if (snapshot.seats.some(s => s.status !== "reported")) return changed;
          const checked = structuredClone(await ports.verifyCouncilAndApply(snapshot));
          if (checked.ok) context = checked.value;
          return checked;
        },
        async synthesize(snapshot) {
          if (snapshot.seats.some(s => s.status !== "reported")) return changed;
          reports = snapshot.reports.map(({ role, text }) => {
            const delivery = deliveries.get(role.replaceAll("-", "_"));
            return { role, text, ...(delivery && { delivery }) };
          });
          const proposal = structuredClone(await ports.synthesize(snapshot));
          if (proposal.ok) draft = proposal.value;
          return proposal;
        },
      }, verified => { panel = verified; }, binding);
      if (!result.ok) return { ok: false, reason: result.reason };
      if (!panel || !context || !draft) return changed;
      const receipt = { confirmation, panel, result, projectCouncil, context, draft, reports };
      if (!await reportedReview(binding, receipt, draft, authority.reads)
        || !isDeepStrictEqual(confirmation, (await ManagedReviewBinding.read(spec, authority))?.confirmation)
        || !await current() || !verify().ok) return changed;
      return { ok: true, value: receipt };
    });
  } catch { return changed; }
}
