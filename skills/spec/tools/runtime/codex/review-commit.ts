import { lstatSync, mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { committedDocuments } from "../../commands/managed-pickup";
import { changeIfUnchanged, createExclusive } from "../../claims/atomic-file";
import { fullCommit } from "../../core/commit";
import { isRecord, parseFrontmatter } from "../../core/frontmatter";
import { outlineMarkdown } from "../../core/markdown";
import { summarizePhaseEntry } from "../../core/phase-entry";
import { reviewEvidence, reviewerKey } from "./review-evidence";
import { matchesPersonaPath } from "./personas";
import { gitAt, type Git } from "../../core/git";
import type { Result } from "../../core/result";
import type { Runner } from "../../core/run";
import { verifiedIndexForRemoval } from "../../trees/uncommitted";
import { pinCheckout, type Pickup } from "./pickup-state";

export interface ReviewEdit { path: string; text: string }
export interface ReviewRecord extends ReviewEdit { edits?: ReviewEdit[] }
type Host = "codex" | "claude";
type ReviewScope = "spec" | "findings-only" | "applied";
const hiddenEdits = () => ({ ok: false, reason: "cannot verify review history while Git index flags may hide tracked edits" } as const);

function selectedReviewer(pickup: Pickup, host: Host) {
  const excluded = new Set([pickup.outgoing, ...(pickup.idleChildren ?? [])].map(reviewerKey));
  if (pickup.successor) excluded.add(reviewerKey(pickup.successor));
  return (role: string, path: string, id: string) =>
    !excluded.has(reviewerKey(id)) && matchesPersonaPath(pickup.cwd, pickup.root, role, path, host);
}

export function saveReview(p: Pickup, runner: Runner, draft: ReviewRecord, host: Host = "codex", current?: () => boolean): Result<string> {
  const stopped = { ok: false, reason: "Cannot write the scoped review. Preserve the checkout." } as const;
  const folder = join(p.cwd, "docs/specs", p.spec);
  const reviews = join(folder, "reviews");
  const path = join("docs/specs", p.spec, draft.path);
  if (p.mode !== "review" || !p.orientation || !reviewEvidence(draft.path, draft.text, selectedReviewer(p, host))
    || realpathSync(folder) !== folder || !pinCheckout(p, runner).ok || (current && !current())) return stopped;
  const git = gitAt(p.cwd, runner);
  if (draft.edits !== undefined && !validReviewEdits(draft.edits)) return stopped;
  const edits = prepareEdits(git, p, draft.edits ?? []);
  if (!edits || !pinCheckout(p, runner).ok || (current && !current())) return stopped;
  mkdirSync(reviews, { recursive: true });
  if (realpathSync(reviews) !== reviews || !createExclusive(join(p.cwd, path), draft.text, crypto.randomUUID())) return stopped;
  const incomplete = { ok: false, reason: "Local review write incomplete. Inspect the files and index before retrying." } as const;
  for (const edit of edits) {
    if (!changeIfUnchanged(join(p.cwd, edit.file), edit.before, edit.text)) return incomplete;
  }
  const files = [...edits.map(edit => edit.file), path];
  if (!git.out(["add", "--", ...files]).ok || !git.out(["commit", "--only", "-m", "[review] " + p.spec, "--", ...files]).ok)
    return incomplete;
  const sha = git.out(["rev-parse", "--verify", "HEAD"]);
  if (!sha.ok) return incomplete;
  const record = committedReview(p, runner, sha.value, "applied", host);
  return record.ok && isDeepStrictEqual(record.value, draft) ? sha : incomplete;
}

export function reviewCheckout(p: Pickup, runner: Runner, reviewedAt?: string): Result<true> {
  if (reviewedAt) {
    const record = committedReview(p, runner, reviewedAt);
    return record.ok ? { ok: true, value: true } : record;
  }
  const git = gitAt(p.cwd, runner);
  if (!verifiedIndexForRemoval(git)) return hiddenEdits();
  if (!p.orientation) return pinCheckout(p, runner);
  const current = git.out(["rev-parse", "--verify", "HEAD"]);
  if (!current.ok || current.value !== p.head) return { ok: false, reason: "review HEAD changed. Check the scoped commit with --reviewed-at" };
  for (const flags of [[], ["--cached"]]) {
    const history = git.out(["diff", ...flags, "--no-renames", "--quiet", "--diff-filter=a", p.head, "--", `docs/specs/${p.spec}/reviews`]);
    if (!history.ok) return { ok: false, reason: "unexpected review history change" };
  }
  return { ok: true, value: true };
}

export function committedReview(p: Pickup, runner: Runner, reviewedAt: string, scope: ReviewScope = "spec", host: Host = "codex"): Result<ReviewRecord> {
  if (p.mode !== "review" || !p.orientation || !fullCommit(p.head) || !fullCommit(reviewedAt)) {
    return { ok: false, reason: "verify independent review entry before reporting a commit" };
  }
  const git = gitAt(p.cwd, runner);
  if (!verifiedIndexForRemoval(git)) return hiddenEdits();
  const pinned = pinCheckout({ ...p, head: reviewedAt }, runner);
  if (!pinned.ok) return pinned;
  const parents = git.out(["rev-list", "--parents", "-1", reviewedAt]);
  const diff = git.run(["diff", "--no-renames", "--raw", "--no-abbrev", "-z", p.head, reviewedAt, "--"]);
  const record = parents.ok && parents.value === `${reviewedAt} ${p.head}` && !diff.code && !diff.stderr
    && scopedReview(git, diff.stdout, p, scope, host, reviewedAt);
  if (!record) {
    return { ok: false, reason: "expected one local commit on the review base with only spec prose, ledger edits and one new dated review with §5 metadata and findings. Check specialist credit and fork records in native-review.md. Preserve earlier findings." };
  }
  return { ok: true, value: record };
}

function scopedReview(git: Git, stdout: string, pickup: Pickup, scope: ReviewScope, host: Host, reviewedAt: string): ReviewRecord | undefined {
  const fields = stdout.split("\0");
  if (fields.pop() !== "" || fields.length % 2) return;
  if (scope === "findings-only" && fields.length !== 2) return;
  const prefix = `docs/specs/${pickup.spec}/`;
  const selected = selectedReviewer(pickup, host);
  const edits: ReviewEdit[] = [];
  let record: ReviewRecord | undefined;
  for (let i = 0; i < fields.length; i += 2) {
    const path = fields[i + 1];
    const [before, after, oldId, id, status] = fields[i]?.split(" ") ?? [];
    if (!path?.startsWith(prefix) || !oldId || !id || after !== "100644") return;
    if (status !== "A" && !(status === "M" && before === ":100644")) return;
    const local = path.slice(prefix.length);
    if (local.startsWith("reviews/")) {
      if (status !== "A" || record) return;
      const text = readBlob(git, id);
      if (!reviewEvidence(local, text, selected)) return;
      record = { path: local, text };
    } else if (scope === "applied") {
      const text = readBlob(git, id);
      if (!allowedEdit(local, status === "M" ? readBlob(git, oldId) : undefined, text)) return;
      edits.push({ path: local, text });
    } else if (local.startsWith("phases/")) {
      if (status !== "M" || !local.endsWith(".md") || !phaseProseOnly(readBlob(git, oldId), readBlob(git, id))) return;
    } else if (!/^(CLAUDE|design|technical|code-map|pr-opening|ledger\/[^/]+)\.md$/.test(local)) return;
  }
  if (record && edits.length) record.edits = edits;
  if (record && scope === "applied") {
    const files = [record, ...edits];
    const docs = committedDocuments(git, pickup.cwd, reviewedAt, files.map(f => prefix + f.path));
    if (!files.every(f => docs?.get(prefix + f.path) === f.text) || !indexed(edits)) return;
  }
  return record;
}

function readBlob(git: Git, id: string): string {
  const result = git.run(["cat-file", "blob", id], { env: { GIT_NO_LAZY_FETCH: "1" } });
  return result.code || result.stderr ? "" : result.stdout;
}

function phaseProseOnly(before: string, after: string): boolean {
  const a = parseFrontmatter(before);
  const b = parseFrontmatter(after);
  if (!before || !after || a.kind === "invalid" || b.kind === "invalid") return false;
  return isDeepStrictEqual(a.kind === "ok" ? a.data : undefined, b.kind === "ok" ? b.data : undefined)
    && isDeepStrictEqual(outlineMarkdown(a.body).tasks, outlineMarkdown(b.body).tasks)
    && summarizePhaseEntry(a.body).outcome === summarizePhaseEntry(b.body).outcome;
}

function indexed(edits: ReviewEdit[]) {
  const index = edits.find(e => e.path === "ledger/INDEX.md");
  const entries = edits.filter(e => e.path.startsWith("ledger/") && e !== index);
  return entries.length ? entries.every(e => index?.text.includes("`" + e.path.slice(7) + "`")) : !index;
}

function allowedEdit(path: string, before: string | undefined, text: string) {
  if (!text.trim() || text === before || text.includes("\0")) return false;
  if (path === "ledger/INDEX.md") return !!before && text.startsWith(before);
  if (path.startsWith("ledger/")) {
    const parsed = parseFrontmatter(text);
    const kind = path.slice(7).split("-")[0];
    return before === undefined && /^ledger\/(decision|principle|gotcha)-[a-z0-9-]+\.md$/.test(path)
      && parsed.kind === "ok" && parsed.data.kind === kind && !!parsed.body.trim();
  }
  return !!before && /^(design|technical|code-map|pr-opening|phases\/phase-[a-z0-9-]+)\.md$/.test(path)
    && phaseProseOnly(before, text);
}

function prepareEdits(git: Git, p: Pickup, edits: ReviewEdit[]) {
  const result = [];
  let prior = "";
  for (const { path, text } of edits) {
    if (path <= prior || !/^(?:ledger\/|phases\/)?[A-Za-z0-9-]+\.md$/.test(path)) return;
    prior = path;
    const file = "docs/specs/" + p.spec + "/" + path;
    const absolute = join(p.cwd, file);
    if (realpathSync(join(absolute, "..")) !== join(absolute, "..")) return;
    const stat = lstatSync(absolute, { throwIfNoEntry: false });
    if (stat && (!stat.isFile() || stat.nlink !== 1)) return;
    const before = stat && committedDocuments(git, p.cwd, p.head, [file])?.get(file);
    if ((stat && !before) || !allowedEdit(path, before, text)) return;
    result.push({ file, text, before });
  }
  return indexed(edits) ? result : undefined;
}

export function validReviewEdits(value: unknown): value is ReviewEdit[] {
  return Array.isArray(value) && value.length > 0 && value.every(e => isRecord(e) && Object.keys(e).length === 2
    && typeof e.path === "string" && typeof e.text === "string");
}
