import { homedir } from "node:os";
import { relative } from "node:path";
import type { SpecFolder } from "../core/spec-folders";
import { parseArgs } from "node:util";
import { gitAt } from "../core/git";
import { localGit } from "../core/local-git";
import { pushGate } from "../plan/push-gate";
import { systemRunner, type Runner } from "../core/run";
import { NO_DEFAULT_BRANCH } from "../mainline/default-branch";
import { defaultBranch } from "../sync/default-branch";
import { loadSettings } from "../playbook/settings";
import { laneRefusal } from "../pr/load-layout";
import { localSyncWork } from "../publish/managed-sync";
import { pushResolution, resolveDocs, type ResolveSetup } from "../publish/resolve-docs";
import { resolutionLines } from "../publish/resolve-docs-render";
import { branchSide, mainSide } from "../publish/resolve-docs-sides";
import { ownSessionId } from "../sessions/own";
import { placementRoot } from "../trees/prune";

export const RESOLVE_DOCS_USAGE = "resolve-docs [<spec-name>] [--push]";

export interface ResolveDocsDeps {
  runner: Runner;
  env: Readonly<Record<string, string | undefined>>;
  home: string;
  now: Date;
}

const SYSTEM_DEPS = (): ResolveDocsDeps => ({ runner: systemRunner, env: process.env, home: homedir(), now: new Date() });

export function resolveDocsReport(projectDir: string, args: readonly string[], deps: ResolveDocsDeps = SYSTEM_DEPS()): string {
  const request = parseRequest(args);
  if (typeof request === "string") return request;
  const setup = setupHere(projectDir, request.spec, deps);
  if (typeof setup === "string") return setup;
  return resolutionLines(request.push ? pushResolution(setup) : resolveDocs(setup), setup.spec).join("\n");
}

function setupHere(projectDir: string, spec: string | undefined, deps: ResolveDocsDeps): ResolveSetup | string {
  if (loadSettings(projectDir).docs !== "main") return "resolve-docs: docs: branch — spec docs ride the feature PR; nothing to land on main";
  const main = defaultBranch(projectDir, deps.runner);
  if (!main) return `resolve-docs: ${NO_DEFAULT_BRANCH}`;
  const lane = laneRefusal(projectDir, deps.runner, "resolve-docs");
  if (lane) return lane;
  const git = gitAt(projectDir, deps.runner);
  const head = git.out(["symbolic-ref", "--short", "-q", "HEAD"]);
  if (!head.ok || !head.value) return "resolve-docs: detached HEAD — check out a branch first";
  const treesRoot = placementRoot(git, deps.home);
  if (!treesRoot) return "resolve-docs: can't find git's common dir — nothing done";
  const side = head.value === main ? mainSide(git, main) : branchSide(git, head.value, main, spec);
  const session = (ownSessionId(deps.env) ?? "local").replace(/[^A-Za-z0-9-]/g, "-");
  return { clone: projectDir, runner: deps.runner, git, spec, gitIn: (dir) => gitAt(dir, deps.runner), defaultBranch: main, treesRoot, session, side, gate: pushGate(projectDir, deps), now: deps.now };
}

function parseRequest(args: readonly string[]): { spec?: string; push: boolean } | string {
  try {
    const { values, positionals } = parseArgs({ args: [...args], options: { push: { type: "boolean" } }, allowPositionals: true, strict: true });
    const [spec, ...extra] = positionals;
    if (extra.length > 0) return `usage: ${RESOLVE_DOCS_USAGE}`;
    return { ...(spec ? { spec } : {}), push: values.push === true };
  } catch {
    return `usage: ${RESOLVE_DOCS_USAGE}`;
  }
}

export function localDocsRecovery(cwd: string, location: Parameters<typeof localSyncWork>[1], runner: Runner) {
  const git = gitAt(cwd, runner);
  const local = localSyncWork(git, location);
  if (!local) return { ok: false, reason: "Cannot verify local work. Preserve the checkout and inspect resolution refs." } as const;
  const { resolution } = local;
  if (!resolution) return { ok: true, value: local } as const;
  const saved = git.out(["--no-replace-objects", "show", "-s", "--format=%B", resolution]);
  if (!saved.ok) return saved;
  return { ok: true, value: { ...local, summary: saved.value, message: "Local resolution only. Review before separate publication." } } as const;
}

export function localResolutionLines(cwd: string, spec: SpecFolder, phase: string, runner: Runner): string[] {
  const git = gitAt(cwd, localGit(runner));
  const current = git.out(["symbolic-ref", "--no-recurse", "-q", "HEAD"]);
  if (!current.ok || !current.value.startsWith("refs/heads/")) return ["Local resolution evidence unavailable on this checkout."];
  const branch = current.value.slice("refs/heads/".length);
  const main = git.out(["--no-replace-objects", "rev-parse", "--verify", "refs/remotes/origin/HEAD^{commit}"]);
  const read = localDocsRecovery(cwd, { spec: spec.name, phase, branch, main: main.ok ? main.value : "" }, runner);
  if (!read.ok) return ["Cannot verify local work. Preserve the checkout and inspect resolution refs."];
  const { resolution, ref, working, committed, deleted, comparisonUnavailable } = read.value;
  const prefix = relative(cwd, spec.dir) + "/";
  const lines: string[] = [];
  const show = (label: string, paths: string[]) => {
    const scoped = paths.filter(path => path.startsWith(prefix)).map(path => JSON.stringify(path));
    if (scoped.length) lines.push(label + " " + scoped.join(", "));
  };
  show("Working edits", working);
  if (comparisonUnavailable) lines.push("Cached default comparison unavailable. Preserve local commits.");
  else {
    show("Committed docs differing from the cached default", committed);
    show("Committed deletions since the cached base", deleted);
  }
  if (resolution) lines.push("Local resolution " + resolution + " at " + ref + ". Review separately before publication.");
  return lines;
}
