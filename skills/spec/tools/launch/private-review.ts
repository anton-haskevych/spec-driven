import type { Result } from "../core/result";
import type { SessionRef } from "../runtime/sessions";
import type { LaunchEvidence } from "./interactive";
import { launchRequest } from "./request";
import { selectInstallation } from "./routing";

type Installation = LaunchEvidence["installation"];
export type ReviewStage = "question" | "confirm" | "handoff" | "reconcile";

export interface PrivateReviewPorts {
  kind: "review";
  spec: string;
  session: SessionRef;
  installation: Installation;
  invite(stage: ReviewStage, selected: Installation): Promise<Result<string>>;
}

export type ReviewResponse = { ok: true; value: { kind: "review"; message: string } }
  | { ok: false; status: "blocked" | "pending"; reason: string };

export async function privateReviewRequest(argv: readonly string[], ports: PrivateReviewPorts): Promise<ReviewResponse> {
  const blocked = { ok: false, status: "blocked", reason: "Verify the private review request and selected installation." } as const;
  if (!Array.isArray(argv) || argv.some(word => typeof word !== "string")) return blocked;
  const stage = argv[0] === "reply" ? "handoff" : argv[0] === "confirm" || argv[0] === "reconcile" ? argv[0] : "question";
  const args = stage === "question" ? argv : argv.slice(1);
  const [command, mode, spec, flag, host] = args;
  if (command !== "launch" || mode !== "review" || !spec || spec !== ports.spec || spec.length > 255
    || !launchRequest([mode, spec], "interactive").ok
    || !(args.length === 3 || (args.length === 5 && flag === "--host" && host === "codex"))) return blocked;
  const selected = selectInstallation({ session: ports.session, installations: [ports.installation] }, host);
  if (!selected.ok || selected.value.source.runtime !== "codex") return blocked;
  const result = await ports.invite(stage, structuredClone(selected.value));
  if (!result.ok) return { ok: false, status: stage === "reconcile" || stage === "handoff" ? "pending" : "blocked", reason: result.reason };
  return { ok: true, value: { kind: "review", message: result.value } };
}
