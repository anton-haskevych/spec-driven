import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { readClaimDocuments } from "../../claims/read-documents";
import { claimsDir } from "../../claims/store";
import { doctorCommand } from "../../commands/doctor";
import { markdownFilesIn } from "../../core/files";
import { gitAt, type Git } from "../../core/git";
import type { Result } from "../../core/result";
import type { Runner } from "../../core/run";
import { creationPhase } from "../../plan/file-creation";
import { verifiedIndexForRemoval } from "../../trees/uncommitted";
import { planningRefusal, prepLenses } from "../planning";
import type { Pickup } from "./pickup-state";
import { committedReview } from "./review-commit";
import type { PlanningEvidence } from "./planning-evidence";

const local = { env: { GIT_NO_LAZY_FETCH: "1", GIT_NO_REPLACE_OBJECTS: "1" } };

function cleanAt(git: Git, head: string, spec: string): boolean {
  const revision = git.run(["rev-parse", "--verify", "HEAD"], local);
  if (revision.code || revision.stderr || revision.stdout.trim() !== head || !verifiedIndexForRemoval(git)) return false;
  const status = git.run(["--no-optional-locks", "status", "--porcelain", "-z", "--untracked-files=all"], local);
  const hidden = git.run(["ls-files", "--others", "--ignored", "--exclude-standard", "-z", "--", spec], local);
  return [status, hidden].every((result) => !result.code && !result.stderr && !result.stdout);
}

function scopedCreation(git: Git, spec: string, prep: string, plan: string): boolean {
  const parents = git.run(["rev-list", "--parents", "-1", plan], local);
  if (parents.code || parents.stderr || parents.stdout.trim() !== `${plan} ${prep}`) return false;
  const changes = git.run(["diff", "--no-renames", "--raw", "--no-abbrev", "-z", prep, plan, "--"], local);
  const rows = changes.stdout.split("\0");
  if (changes.code || changes.stderr || rows.pop() !== "" || rows.length % 2) return false;
  const required = new Set(["CLAUDE.md", "progress.md", "ledger/INDEX.md", "phases"]);
  for (let i = 0; i < rows.length; i += 2) {
    const [before, after, , , status] = rows[i]!.split(" ");
    const path = rows[i + 1]!;
    if (!path.startsWith(spec + "/") || after !== "100644") return false;
    const file = path.slice(spec.length + 1);
    const phase = creationPhase(file);
    if (!phase && !/^(CLAUDE|design|technical|code-map|pr-opening|progress|ledger\/[^/]+)\.md$/.test(file)) return false;
    if (status !== "A" && !(file === "CLAUDE.md" && before === ":100644" && status === "M")) return false;
    required.delete(phase ? "phases" : file);
  }
  return required.size === 0;
}

function committedBrief(git: Git, cwd: string, path: string, approvedBlob: string): boolean {
  const brief = git.run(["rev-parse", "--verify", "HEAD:" + path], local);
  if (brief.code || brief.stderr || brief.stdout.trim() !== approvedBlob) return false;
  const blob = git.run(["cat-file", "blob", approvedBlob], local);
  return !blob.code && !blob.stderr && !!blob.stdout.trim() && blob.stdout === readFileSync(join(cwd, path), "utf8");
}

type CommitChecks = { policy?: typeof planningRefusal } & ({ pickup: Pickup; sha: string } | { pickup?: never; sha?: never });

export function checkPlanningCommit(evidence: PlanningEvidence, head: string, runner: Runner, checks?: CommitChecks): Result<string> {
  const { author, cwd, original, spec } = evidence.scope;
  const [brief, create, review] = evidence.decisions;
  const git = gitAt(cwd, runner);
  const dir = join("docs/specs", spec);
  const blocked = { ok: false, reason: "Planning evidence or checkout changed. Keep existing work and recheck the approved scope." } as const;
  const mode = review ? "review" : create ? "create" : "prep";
  const recovery = checks?.pickup ? checks : undefined;
  const reason = (checks?.policy ?? planningRefusal)({ cwd, legacyProjectDir: original, fromPrep: create && author.id }, { kind: "local-pilot", mode, spec }, runner);
  if (reason) return { ok: false, reason };
  if (recovery) {
    const { pickup, sha } = recovery;
    if (!review || pickup.spec !== spec || pickup.cwd !== cwd || pickup.head !== head
      || !committedReview(pickup, runner, sha, "applied").ok) return blocked;
  }
  const claims = claimsDir(git);
  if (!claims.ok) return claims;
  const stored = readClaimDocuments(claims.value);
  if (!stored.ok || stored.value.length || !brief || !cleanAt(git, recovery?.sha ?? head, dir)
    || !committedBrief(git, cwd, join(dir, "product-brief.md"), brief.subject)) return blocked;
  if (!create) return { ok: true, value: "Brief confirmed for research only. Stop before writing the plan." };
  if (!review) return head === create.subject
    ? { ok: true, value: "Design and phases confirmed for local creation only. Independent review and publication pending." }
    : blocked;
  const research = join(cwd, dir, "research");
  if (head !== review.subject || !scopedCreation(git, dir, create.subject, head)
    || ["progress.md", "phases"].some((name) => existsSync(join(original, dir, name)))
    || prepLenses(research, markdownFilesIn(research)).size !== 2) return blocked;
  const report = doctorCommand(cwd, [spec], runner, true);
  if (!/^doctor: (clean \(1 spec\)|0 errors, )/.test(report)) return { ok: false, reason: report };
  return { ok: true, value: `${report}\nLocal plan at ${head} checked. Independent review requested but not launched. No publication.` };
}
