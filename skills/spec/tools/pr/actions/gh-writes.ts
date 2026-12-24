import { firstLine } from "../../core/git";
import { HANDS_OFF, isOffLimits } from "../../core/off-limits";
import { isRecord, stringField } from "../../core/frontmatter";
import type { Result } from "../../core/result";
import type { RunResult, Runner } from "../../core/run";
import type { MergeMethod } from "../../playbook/settings";
import { GH_TIMEOUT_MS } from "../gh-lists";
import { parseJson } from "../../core/json";

export interface NewPr {
  base: string;
  head: string;
  title: string;
  body: string;
  draft: boolean;
}

export interface CreatedPr {
  number: number;
  url: string;
}

export type MergeResult = { merged: true; sha: string } | { merged: false; status?: number; message: string };

// Writes need the exit code, which GhClient's reads ignore; a separate client keeps every read fake unchanged.
// `body` is a read that lives here for the same reason: its result is written back, so a failed read
// must never pass as an empty body.
export interface GhWrites {
  create(pr: NewPr): Result<CreatedPr>;
  ready(pr: number): Result<void>;
  body(pr: number): Result<string>;
  setBody(pr: number, text: string): Result<void>;
  label(pr: number, name: string, description?: string): Result<void>;
  merge(pr: number, method: MergeMethod, headSha: string): MergeResult;
  rerun(runId: number, jobIds: readonly number[]): Result<void>;
}

export const GH_WRITE_BUDGET = 10;
const PR_URL = /https:\/\/\S+\/pull\/(\d+)/;
const HTTP_STATUS = /\(HTTP (\d{3})\)/;

export function ghWrites(cwd: string, runner: Runner, budget = GH_WRITE_BUDGET): GhWrites {
  let callsLeft = budget;

  function run(argv: string[], stdin?: string): RunResult | string {
    if (callsLeft <= 0) return `gh write budget (${budget}) spent`;
    if (isOffLimits(cwd, runner)) return HANDS_OFF;
    callsLeft -= 1;
    return runner.run(["gh", ...argv], { cwd, timeoutMs: GH_TIMEOUT_MS, ...(stdin === undefined ? {} : { stdin }) });
  }

  function call(argv: string[], stdin?: string): Result<string> {
    const result = run(argv, stdin);
    if (typeof result === "string") return { ok: false, reason: result };
    return result.code === 0 ? { ok: true, value: result.stdout } : { ok: false, reason: failureReason(result, argv) };
  }

  return {
    create(pr) {
      const argv = ["pr", "create", "--base", pr.base, "--head", pr.head, "--title", pr.title, "--body", pr.body, ...(pr.draft ? ["--draft"] : [])];
      const created = call(argv);
      if (!created.ok) return created;
      const match = PR_URL.exec(created.value);
      return match?.[1] ? { ok: true, value: { number: Number(match[1]), url: match[0] } } : { ok: false, reason: "gh pr create printed no PR url" };
    },
    ready(pr) {
      return done(call(["pr", "ready", String(pr)]));
    },
    body(pr) {
      return call(["api", `repos/{owner}/{repo}/pulls/${pr}`, "--jq", ".body // \"\""]);
    },
    setBody(pr, text) {
      return done(call(["pr", "edit", String(pr), "--body-file", "-"], text));
    },
    // --force makes create an upsert, so the label exists whichever repo the PR is in.
    label(pr, name, description = "") {
      const created = call(["label", "create", name, "--force", "--description", description]);
      return created.ok ? done(call(["pr", "edit", String(pr), "--add-label", name])) : created;
    },
    // Once one job re-runs the run is in progress and GitHub refuses a second --job, so several go as --failed.
    rerun(runId, jobIds) {
      const which = jobIds.length === 1 ? ["--job", String(jobIds[0])] : ["--failed"];
      const rerun = call(["run", "rerun", String(runId), ...which]);
      return rerun.ok ? { ok: true, value: undefined } : rerun;
    },
    merge(pr, method, headSha) {
      const argv = ["api", "-X", "PUT", `repos/{owner}/{repo}/pulls/${pr}/merge`, "-f", `merge_method=${method}`, "-f", `sha=${headSha}`];
      const result = run(argv);
      if (typeof result === "string") return { merged: false, message: result };
      return result.code === 0 ? mergedSha(result.stdout) : refusedMerge(result, argv);
    },
  };
}

function done(result: Result<string>): Result<void> {
  return result.ok ? { ok: true, value: undefined } : result;
}

function mergedSha(stdout: string): MergeResult {
  const body = parseJson(stdout);
  const sha = isRecord(body) && body.merged === true ? stringField(body, "sha") : undefined;
  return sha ? { merged: true, sha } : { merged: false, message: "GitHub's merge reply had no merge commit" };
}

// A 405/409 arrives as exit 1 with GitHub's JSON error body on stdout; the status is in the body or gh's stderr.
function refusedMerge(result: RunResult, argv: readonly string[]): MergeResult {
  const body = parseJson(result.stdout);
  const status = Number((isRecord(body) ? stringField(body, "status") : undefined) ?? HTTP_STATUS.exec(result.stderr)?.[1]);
  const message = failureReason(result, argv);
  return Number.isInteger(status) ? { merged: false, status, message } : { merged: false, message };
}

// gh api errors arrive as a JSON body on stdout; everything else says why on stderr.
function failureReason(result: RunResult, argv: readonly string[]): string {
  const body = parseJson(result.stdout);
  const message = isRecord(body) ? stringField(body, "message") : undefined;
  return message || firstLine(result.stderr) || `gh ${argv[0]} ${argv[1]} exited ${result.code}`;
}
