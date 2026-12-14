import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { readCodexInstallation, type CodexInstallationReader } from "./installation";
import type { Pickup } from "./pickup-state";
import type { ProbeRpc } from "./probe-rpc";

const catalog = "Check the isolated installer connection, enabled plugin, skill and pinned revision.";
const guidance = {
  request: "Check the review step fields and spec.",
  package: "Check the exact installed candidate.",
  reservation: "Check the pending review, project, successor, package and turn.",
  checkout: "Check clean status and the reserved HEAD.",
  "reviewer-identity": "Only the independent reserved reviewer can continue. Check the native thread environment.",
  discovery: "Check configured daemon coverage, native ancestry and reviewer cwd.",
  connection: "Check the configured session connection.",
  "author-turns": "Check the completed planning and invitation turns.",
  "author-message": "Check the first message of the original prep turn.",
  "author-skill": "Check the author's original skill selection.",
  "author-catalog": catalog,
  "plan-reconstruction": "Check the committed brief, research base and plan diff.",
  "assignment-selection": "Check orientation, personas and replayed council context.",
  "assignment-replay": "Check attempted against every prior task_name and outcome. Never resend a seat.",
  "assignment-count": "Check for extra direct reviewer children.",
  "assignment-turn": "Check availability of each direct child's first turn.",
  "assignment-message": "Check each child's first user message for a single text assignment.",
  "assignment-delivery": "Check the direct child, parent activity, exact helper command, full output and final answer.",
  "assignment-prompt": "Check exact child prompts against the original tasks and replayed context.",
  "assignment-duplicate": "Reconcile multiple children for the same task. Never replace a seat.",
  "reviewer-catalog": catalog,
  approvals: "Check the idle author's exact questions and native replies against the plan.",
  orientation: "Check the original reserved reviewer turn.",
  "reviewer-history": "Check the active reviewer root and consecutive decision turns.",
  panel: "Reconcile the panel evidence before continuing.",
  decisions: "Check the exact reviewer questions and native replies.",
  "catalog-recheck": catalog,
  "delegate-recheck": "Reconcile changed delegate history with the original assignment.",
};

export class ReviewCheck {
  private current: keyof typeof guidance = "request";
  private method?: Parameters<CodexInstallationReader["request"]>[0];

  set stage(value: keyof typeof guidance) {
    this.current = value;
    this.method = undefined;
  }

  installed(stage: "author-catalog" | "reviewer-catalog" | "catalog-recheck", rpc: ProbeRpc, p: Pickup, skillPath: string) {
    this.stage = stage;
    return readCodexInstallation({ cwd: p.cwd, revision: p.revision, skillPath, source: LOCAL_CODEX }, {
      source: LOCAL_CODEX, request: (method, params) => {
        this.method = method;
        return rpc.request(method, params);
      },
    });
  }

  refusal() {
    const stage = this.current + (this.method ? "/" + this.method : "");
    const reason = `Private review blocked [${stage}]. ${guidance[this.current]} Preserve the checkout and reservation.`;
    return { ok: false, reason } as const;
  }
}

export function describeGaps(result: Awaited<ReturnType<typeof import("./review-entry").runReviewEntry>>) {
  if (result.kind !== "blocked" || !result.seats.length) return result;
  const gaps = result.seats.filter(s => s.status !== "reported").map(s => s.role + " (" + s.status + ")");
  return gaps.length ? { ...result, reason: result.reason + "\nIncomplete review — " + gaps.join(", ") + "." } : result;
}
