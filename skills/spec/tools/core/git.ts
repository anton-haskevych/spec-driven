import { isAbsolute, join } from "node:path";
import { hasMatchKey } from "./people";
import type { LocalWords } from "./local-verbs";
import type { Result } from "./result";
import type { RunOptions, RunResult, Runner } from "./run";

// Git in this clone. What goes to the remote asks for RemoteGit (core/remote-git.ts).
export interface Git {
  run(args: LocalWords, options?: Omit<RunOptions, "cwd">): RunResult;
  out(args: LocalWords, options?: Omit<RunOptions, "cwd">): Result<string>;
}

export function gitAt(cwd: string, runner: Runner): Git {
  const run = (args: readonly string[], options: Omit<RunOptions, "cwd"> = {}) => runner.run(["git", ...args], { ...options, cwd });
  return {
    run,
    out(args: readonly string[], options) {
      const result = run(args, options);
      if (result.code === 0) return { ok: true, value: result.stdout.trim() };
      return { ok: false, reason: `git ${args[0]} failed: ${gitFailureReason(result.stderr) || `exit ${result.code}`}` };
    },
  };
}

export const activeBranch = (git: Git) => git.out(["symbolic-ref", "--short", "-q", "HEAD"]);
export const branchOrEmpty = (git: Git) => git.out(["branch", "--show-current"]);
export const headCommit = (git: Git) => git.out(["rev-parse", "HEAD"]);
export const originUrl = (git: Git) => git.out(["remote", "get-url", "origin"]);
export const committedText = (git: Git, base: string, file: string) => git.out(["show", `${base}:./${file}`]);

export function firstLine(text: string): string {
  return text.trim().split("\n")[0] ?? "";
}

const REJECTED_REF = /^!\s/;
const ERROR_LINE = /^(fatal|error):/;

// Git often leads with context ("To <remote>", "remote: …") and puts the reason further down.
export function gitFailureReason(stderr: string): string {
  const lines = stderr.split("\n").map((line) => line.trim()).filter(Boolean);
  return lines.find((line) => REJECTED_REF.test(line)) ?? lines.find((line) => ERROR_LINE.test(line)) ?? lines[0] ?? "";
}

// Who claims are written as. git may invent it from the OS account, so it never decides who "me" is.
export function authorName(git: Git): string | undefined {
  const ident = git.out(["var", "GIT_AUTHOR_IDENT"]);
  return (ident.ok && identName(ident.value)) || undefined;
}

// useConfigOnly refuses a missing email as well as a missing name; the placeholder email keeps a name-only config working.
const CONFIGURED_IDENT = ["-c", "user.useConfigOnly=true", "-c", "user.email=spec-driven@invalid", "var", "GIT_AUTHOR_IDENT"] as const;

// Who runs the tools: the configured git name, or a refusal, never a guess.
export function runnerName(git: Git): Result<string> {
  const ident = git.out(CONFIGURED_IDENT);
  const name = ident.ok ? identName(ident.value) : "";
  if (!name) return { ok: false, reason: "can't tell who you are; set git user.name" };
  if (!hasMatchKey(name)) return { ok: false, reason: `git user.name ${name} is too short to match anyone; use at least 3 letters` };
  return { ok: true, value: name };
}

function identName(ident: string): string {
  return ident.split(" <")[0]?.trim() ?? "";
}

// Shared by the main checkout and every linked worktree: state kept here is per clone, never committed.
export function gitCommonDir(git: Git): Result<string> {
  return git.out(["rev-parse", "--path-format=absolute", "--git-common-dir"]);
}

export function checkoutPaths(git: Git): { top: string; common: string } | undefined {
  const { code, stdout } = git.run(["rev-parse", "--path-format=absolute", "--show-toplevel", "--git-common-dir"]);
  const [top, common, end, ...extra] = stdout.split("\n");
  if (code !== 0 || !top || !common || end !== "" || extra.length || /[\0\r]/.test(stdout)
    || !isAbsolute(top) || !isAbsolute(common)) return;
  return { top, common };
}

const STATE_FOLDER = "spec-board";

// Tool state (claims, the base cache, babysit logs) under the common dir.
export function stateDir(git: Git, ...segments: string[]): Result<string> {
  const commonDir = gitCommonDir(git);
  return commonDir.ok ? { ok: true, value: stateDirIn(commonDir.value, ...segments) } : commonDir;
}

export function stateDirIn(commonDir: string, ...segments: string[]): string {
  return join(commonDir, STATE_FOLDER, ...segments);
}
