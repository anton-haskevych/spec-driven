import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import { sectionLines } from "../core/markdown-sections";
import type { Runner } from "../core/run";

const launchedFor = (review: number, pr: number) => "relaunched for review " + review + " · #" + pr;

export function reviewMarker(review: number, pr: number, target: string): string {
  return launchedFor(review, pr) + " · " + target;
}

// Whether a worker was started with this marker already.
export type SentFor = (marker: string) => boolean;

export const sentForIn = (runText: string): SentFor => (marker) =>
  ["Review launches", "Log"].some(section => sectionLines(runText, section).some(line => line.includes(marker)));

// The review that asks for changes at this head, unless a worker was already started for it. A push moves the head, so
// an answered review is no longer news on any machine.
export function newChangesRequest(root: string, runner: Runner, pr: ReviewedPr, sentFor: SentFor): number | undefined {
  const asked = changesAsked(readReviews(root, runner, pr.number), pr, sentFor);
  return asked?.launched ? undefined : asked?.id;
}

interface ReviewedPr {
  number: number;
  head: string;
}

// What reviewers say about exactly this commit. GitHub keeps its overall decision after a push, so that alone never
// says a fix was seen.
export type ReviewAt = { kind: "changes"; id: number; launched: boolean } | { kind: "approved" };

export function reviewAt(root: string, runner: Runner, pr: ReviewedPr & { decision: "approved" | "changes-requested" }, sentFor: SentFor): ReviewAt | undefined {
  const reviews = readReviews(root, runner, pr.number);
  if (pr.decision === "approved") return reviews.some((row) => row.state === "APPROVED" && row.commit_id === pr.head) ? { kind: "approved" } : undefined;
  const asked = changesAsked(reviews, pr, sentFor);
  return asked && { kind: "changes", ...asked };
}

function readReviews(root: string, runner: Runner, number: number) {
  const result = runner.run(["gh", "api", "repos/{owner}/{repo}/pulls/" + number + "/reviews", "--paginate", "--slurp"], { cwd: root });
  const pages = result.code === 0 && parseJson(result.stdout);
  const rows: unknown[] = Array.isArray(pages) ? pages.flat() : [];
  return rows.every(isRecord) ? rows : [];
}

// `launched`: a worker was already started for it.
function changesAsked(rows: ReturnType<typeof readReviews>, pr: ReviewedPr, sentFor: SentFor) {
  const latest = rows.findLast(row => row.state === "CHANGES_REQUESTED");
  if (!latest || typeof latest.id !== "number" || !Number.isSafeInteger(latest.id) || latest.commit_id !== pr.head) return;
  return { id: latest.id, launched: sentFor(launchedFor(latest.id, pr.number)) };
}
