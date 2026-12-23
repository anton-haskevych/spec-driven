import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import { sectionLines } from "../core/markdown-sections";
import type { Runner } from "../core/run";

const launchedFor = (review: number, pr: number) => "relaunched for review " + review + " · #" + pr;

export function reviewMarker(review: number, pr: number, target: string): string {
  return launchedFor(review, pr) + " · " + target;
}

// The review that asks for changes at this head, unless a worker was already started for it. A push moves the head, so
// an answered review is no longer news on any machine.
export function newChangesRequest(root: string, runner: Runner, pr: { number: number; head: string }, runText: string): number | undefined {
  const result = runner.run(["gh", "api", "repos/{owner}/{repo}/pulls/" + pr.number + "/reviews", "--paginate", "--slurp"], { cwd: root });
  const pages = result.code === 0 && parseJson(result.stdout);
  if (!Array.isArray(pages)) return;
  const rows: unknown[] = pages.flat();
  if (!rows.every(isRecord)) return;
  const latest = rows.findLast(row => row.state === "CHANGES_REQUESTED");
  if (!latest || typeof latest.id !== "number" || !Number.isSafeInteger(latest.id) || latest.commit_id !== pr.head) return;
  const marker = launchedFor(latest.id, pr.number);
  return ["Review launches", "Log"].some(section => sectionLines(runText, section).some(line => line.includes(marker))) ? undefined : latest.id;
}
