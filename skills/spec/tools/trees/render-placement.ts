import { counted } from "../core/counted";
import type { Result } from "../core/result";
import { freshnessLine } from "./freshness";
import type { Placement } from "./place";

export function renderPlacement(placed: Result<Placement>): string {
  if (!placed.ok) return `trees: ${placed.reason}`;
  const placement = placed.value;
  if (placement.kind === "busy") return `trees: ${placement.path} is busy, ${placement.holder}; not placed`;
  const lines = placement.rootNotice ? [placement.rootNotice] : [];
  const stale = freshnessLine(placement.freshness, placement.branch);
  if (placement.kind === "found") {
    const moved = placement.freshness?.kind === "moved" ? ` · brought up to date (+${counted(placement.freshness.commits, "commit")})` : "";
    return [...lines, `Tree: ${placement.path} · ${placement.branch} · existing${moved}`, ...(stale ? [stale] : [])].join("\n");
  }
  lines.push(`Tree: ${placement.path} · ${placement.branch} · ${HOW[placement.how]}${placement.offline ? ` (offline: ${placement.offline})` : ""}`);
  if (stale) lines.push(stale);
  if (placement.setup.copied.length > 0) lines.push(`Copied: ${placement.setup.copied.join(", ")}`);
  if (placement.setup.failed) lines.push(`Setup failed: ${placement.setup.failed}. The tree is kept; fix it there.`);
  if (placement.bootstrap) lines.push(`Fresh tree: work through gate ${placement.bootstrap} (spec.ts gates --name ${placement.bootstrap}) before coding.`);
  return lines.join("\n");
}

const HOW: Record<Extract<Placement, { kind: "added" }>["how"], string> = {
  created: "new branch from origin",
  "took-over": "took over the branch from origin",
  "reused-branch": "new tree on the existing local branch",
};
