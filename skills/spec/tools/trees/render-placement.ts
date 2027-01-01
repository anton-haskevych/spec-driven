import { counted } from "../core/counted";
import type { Result } from "../core/result";
import { freshnessLine, type Freshness } from "./freshness";
import { restartedText } from "./restart-merged";
import type { Placement } from "./place";

export function renderPlacement(placed: Result<Placement>): string {
  if (!placed.ok) return `trees: ${placed.reason}`;
  const placement = placed.value;
  if (placement.kind === "busy") return `trees: ${placement.path} is busy, ${placement.holder}; not placed`;
  const lines = placement.rootNotice ? [placement.rootNotice] : [];
  const stale = freshnessLine(placement.freshness, placement.branch);
  if (placement.kind === "found") {
    return [...lines, `Tree: ${placement.path} · ${placement.branch} · existing${movedText(placement.freshness)}`, ...(stale ? [stale] : [])].join("\n");
  }
  lines.push(`Tree: ${placement.path} · ${placement.branch} · ${HOW[placement.how]}${placement.offline ? ` (offline: ${placement.offline})` : ""}${movedText(placement.freshness)}`);
  if (stale) lines.push(stale);
  if (placement.setup.copied.length > 0) lines.push(`Copied: ${placement.setup.copied.join(", ")}`);
  if (placement.setup.failed) lines.push(`Setup failed: ${placement.setup.failed}. The tree is kept; fix it there.`);
  if (placement.bootstrap) lines.push(`Fresh tree: work through gate ${placement.bootstrap} (spec.ts gates --name ${placement.bootstrap}) before coding.`);
  return lines.join("\n");
}

function movedText(freshness: Freshness | undefined): string {
  switch (freshness?.kind) {
    case "moved": return ` · brought up to date (+${counted(freshness.commits, "commit")})`;
    case "restarted": return ` · ${restartedText(freshness)}`;
    case undefined: case "current": case "behind": case "unknown": case "merge-missing": return "";
  }
}

const HOW: Record<Extract<Placement, { kind: "added" }>["how"], string> = {
  created: "new branch from origin",
  "took-over": "took over the branch from origin",
  "reused-branch": "new tree on the existing local branch",
};
