import { isDeepStrictEqual } from "node:util";
import { parseFrontmatter } from "../../core/frontmatter";
import { outlineMarkdown } from "../../core/markdown";
import { summarizePhaseEntry } from "../../core/phase-entry";
import { isCalendarDay } from "../../core/schedule";
import { REVIEWERS } from "./personas";
import { gitAt, type Git } from "../../core/git";
import type { Result } from "../../core/result";
import type { Runner } from "../../core/run";
import { pinCheckout, type Pickup } from "./pickup-state";

export function reviewCheckout(p: Pickup, runner: Runner, reviewedAt?: string): Result<true> {
  if (!p.orientation) {
    if (reviewedAt) return { ok: false, reason: "verify independent review entry before reporting a commit" };
    return pinCheckout(p, runner);
  }
  const git = gitAt(p.cwd, runner);
  if (!reviewedAt) {
    const current = git.out(["rev-parse", "--verify", "HEAD"]);
    if (!current.ok || current.value !== p.head) return { ok: false, reason: "review HEAD changed. Check the scoped commit with --reviewed-at" };
    for (const flags of [[], ["--cached"]]) {
      const history = git.out(["diff", ...flags, "--no-renames", "--quiet", "--diff-filter=a", p.head, "--", `docs/specs/${p.spec}/reviews`]);
      if (!history.ok) return { ok: false, reason: "unexpected review history change" };
    }
    return { ok: true, value: true };
  }
  const pinned = pinCheckout({ ...p, head: reviewedAt }, runner);
  if (!pinned.ok) return pinned;
  const parents = git.out(["rev-list", "--parents", "-1", reviewedAt]);
  const diff = git.run(["diff", "--no-renames", "--raw", "--no-abbrev", "-z", p.head, reviewedAt, "--"]);
  if (!parents.ok || parents.value !== `${reviewedAt} ${p.head}` || diff.code || diff.stderr || !scopedReview(git, diff.stdout, p.spec)) {
    return { ok: false, reason: "expected one local commit on the review base with only spec prose, ledger edits and one new dated review with §5 metadata and findings. Preserve earlier findings." };
  }
  return { ok: true, value: true };
}

function scopedReview(git: Git, stdout: string, spec: string): boolean {
  const fields = stdout.split("\0");
  if (fields.pop() !== "" || fields.length % 2) return false;
  const prefix = `docs/specs/${spec}/`;
  let snapshots = 0;
  for (let i = 0; i < fields.length; i += 2) {
    const path = fields[i + 1];
    const [before, after, oldId, id, status] = fields[i]?.split(" ") ?? [];
    if (!path?.startsWith(prefix) || !oldId || !id || after !== "100644") return false;
    if (status !== "A" && !(status === "M" && before === ":100644")) return false;
    const local = path.slice(prefix.length);
    if (local.startsWith("reviews/")) {
      if (status !== "A" || !reviewEvidence(local, readBlob(git, id))) return false;
      snapshots++;
    } else if (local.startsWith("phases/")) {
      if (status !== "M" || !local.endsWith(".md") || !phaseProseOnly(readBlob(git, oldId), readBlob(git, id))) return false;
    } else if (!/^(CLAUDE|design|technical|code-map|pr-opening|ledger\/[^/]+)\.md$/.test(local)) return false;
  }
  return snapshots === 1;
}

function readBlob(git: Git, id: string): string {
  const result = git.run(["cat-file", "blob", id], { env: { GIT_NO_LAZY_FETCH: "1" } });
  return result.code || result.stderr ? "" : result.stdout;
}

// This checks the shape of the local record only. Missing seats remain missing.
function reviewEvidence(path: string, text: string): boolean {
  const parsed = parseFrontmatter(text);
  if (parsed.kind !== "ok" || !parsed.body.trim()) return false;
  const { date, slug, agents } = parsed.data;
  return typeof date === "string" && isCalendarDay(date)
    && typeof slug === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) && path === `reviews/${date}-${slug}.md`
    && Array.isArray(agents) && agents.every((agent) => REVIEWERS.some((role) => role === agent))
    && new Set(agents).size === agents.length;
}

function phaseProseOnly(before: string, after: string): boolean {
  const a = parseFrontmatter(before);
  const b = parseFrontmatter(after);
  if (!before || !after || a.kind === "invalid" || b.kind === "invalid") return false;
  return isDeepStrictEqual(a.kind === "ok" ? a.data : undefined, b.kind === "ok" ? b.data : undefined)
    && isDeepStrictEqual(outlineMarkdown(a.body).tasks, outlineMarkdown(b.body).tasks)
    && summarizePhaseEntry(a.body).outcome === summarizePhaseEntry(b.body).outcome;
}
