import type { Published } from "./publish";
import type { Pushed } from "./push";

const SHORT_SHA = 7;

// The one next step a docs conflict with main names, in every refusal line that can hit one.
export const RESOLVE_DOCS_STEP = "run spec.ts resolve-docs";

export function remoteLine(pushed: Pushed, defaultBranch: string, docsSha?: string): string {
  const parts = [
    pushed.commits > 0 ? `pushed ${pushed.branch} (+${pushed.commits})` : `${pushed.branch} already on origin`,
    ...(docsSha ? [`docs → ${defaultBranch} ${docsSha.slice(0, SHORT_SHA)}`] : []),
    ...(pushed.behind > 0 ? [`behind ${defaultBranch} ${pushed.behind}`] : []),
  ];
  return `Remote: ${parts.join(" · ")}`;
}

export function publishLines(published: Published, defaultBranch: string): string[] {
  if (published.kind === "nothing") return ["no spec doc changes since the last publish"];
  const { files, deleted, sha, snapshotMerged } = published;
  const landed = files.length === 0 ? "published" : `published ${files.length} file${files.length === 1 ? "" : "s"}`;
  return [
    `${landed} to ${defaultBranch} (${sha.slice(0, SHORT_SHA)})${files.length === 0 ? "" : `: ${files.join(", ")}`}`,
    ...(deleted.length > 0 ? [`deleted on ${defaultBranch}: ${deleted.join(", ")}`] : []),
    ...(snapshotMerged.ok ? [] : [`snapshot merge failed: ${snapshotMerged.reason}`]),
  ];
}
