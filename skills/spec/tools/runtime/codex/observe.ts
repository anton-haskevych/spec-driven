import { realpathSync } from "node:fs";
import { hostname } from "node:os";
import { isAbsolute } from "node:path";
import { readHolder } from "../../claims/remote";
import { readOriginClaims } from "../../claims/remote-read";
import { runManagedStatus } from "../../commands/managed-status";
import { observationRequest, observeProject, type ObservationDeps, type RuntimeBoardBuilder } from "../../commands/observe";
import { checkoutPaths, gitAt } from "../../core/git";
import type { Result } from "../../core/result";
import type { AsyncRunner, Runner } from "../../core/run";
import { defaultClaudeHome, loadLiveSessions } from "../../sessions/live";
import { psProcStarts } from "../../sessions/proc-starts";
import { procStartDirs } from "../../sessions/procfs";
import { CLAUDE_CODE_SOURCE } from "../../sessions/session-doc";
import { canonicalPath } from "../../workspaces/list";
import { claudeSessionReader } from "../claude/sessions";
import type { SessionRef, SessionSnapshot } from "../sessions";
import { codexIdentity, type CodexEntryDeps } from "./entry";
import { verifyCodexSession } from "./verify-session";
import type { ManagedReaderDeps } from "./managed";
import { connectReadOnly } from "./transport";

interface ObservationRequest {
  cwd: string;
  revision: string;
  command: readonly string[];
}

export interface CodexObservationDeps extends CodexEntryDeps {
  asyncRunner: AsyncRunner;
  buildRuntimeBoard?: RuntimeBoardBuilder;
  publishedHosts?: Pick<ManagedReaderDeps, "connect" | "claudeHome" | "startDirs">;
}

export async function runCodexObservation(request: ObservationRequest, deps: CodexObservationDeps): Promise<Result<string>> {
  const parsed = observationRequest(request.command);
  if (!parsed.ok) return parsed;
  const own = codexIdentity(request.revision, deps);
  if (!own.ok) return own;
  const project = observedCheckout(request.cwd, deps.runner);
  if (!project.ok) return project;
  const target = parsed.value;
  const local = target.kind !== "published-status" && (target.kind === "board" ? target.args.local : target.local);
  if (local || target.kind === "status" || target.kind === "table") {
    const result = await observeProject(request.cwd, target, { ...deps, now: new Date(deps.now()), own: own.value,
      legacySource: CLAUDE_CODE_SOURCE, readers: [] });
    return !result.ok || request.command.includes("--json") ? result :
      { ok: true, value: "Workflow: project-observation\nRead only. Live sessions not checked.\n\n" + result.value };
  }
  const native = await verifyCodexSession(request.cwd, own.value, deps, request.cwd, target.kind === "published-status" ? "caller" : "all");
  if (!native.ok) return native;
  const current = observedCheckout(request.cwd, deps.runner);
  if (!current.ok || current.value !== project.value) return { ok: false, reason: "checkout changed during discovery" };
  const result = parsed.value.kind === "published-status"
    ? await runManagedStatus(request.cwd, "codex", parsed.value, {
      own: own.value, common: project.value, deps: publishedReaders(deps, native.value.endpoint),
    })
    : await observeProject(request.cwd, parsed.value, projectReaders(request.cwd, deps, own.value, native.value.snapshot));
  if (!result.ok || request.command.includes("--json")) return result;
  return { ok: true, value: [
    "Workflow: project-observation",
    `Candidate: ${deps.assets.root} · version ${deps.assets.version} · ${deps.assets.revision}`,
    `Discovery: ${native.value.discovery.reason}`,
    `Initiating: ${own.value.source.runtime}/${own.value.source.key}/${own.value.id} · cwd ${request.cwd}`,
    "Read only. No ownership, edits, launches or publication. Treat suggestions as information and stop after reporting.",
    result.value,
  ].join("\n\n") };
}

function publishedReaders(deps: CodexObservationDeps, endpoint?: string): ManagedReaderDeps {
  const { env, runner, asyncRunner } = deps;
  const { connect, claudeHome, startDirs } = deps.publishedHosts ?? {
    connect: connectReadOnly, claudeHome: defaultClaudeHome({}), startDirs: procStartDirs(),
  };
  return { env, runner, asyncRunner, claudeHome, startDirs, async connect(options) {
    if (!endpoint || options.url !== "ws+unix://" + endpoint) return { ok: false, reason: "configured Codex endpoint changed" };
    return connect(options);
  } };
}

function observedCheckout(cwd: string, runner: Runner): Result<string> {
  const invalid = { ok: false, reason: "project observation requires the canonical Git checkout root" } as const;
  if (!isAbsolute(cwd)) return invalid;
  try {
    const paths = checkoutPaths(gitAt(cwd, runner));
    if (!paths || realpathSync(paths.top) !== cwd || realpathSync(cwd) !== cwd) return invalid;
    return { ok: true, value: realpathSync(paths.common) };
  } catch {
    return invalid;
  }
}

function projectReaders(cwd: string, deps: CodexObservationDeps, own: SessionRef, snapshot: SessionSnapshot): ObservationDeps {
  const { runner, asyncRunner, buildRuntimeBoard } = deps;
  const git = gitAt(cwd, runner);
  const claude = claudeSessionReader(CLAUDE_CODE_SOURCE, () => {
    const home = defaultClaudeHome(deps.env);
    if (deps.env.CLAUDE_CONFIG_DIR !== undefined && canonicalPath(home) !== canonicalPath(defaultClaudeHome({}))) {
      return { ok: false, reason: "alternate Claude home has no verified source binding" };
    }
    return loadLiveSessions(home, psProcStarts(runner));
  });
  const remote = git.out(["remote", "get-url", "origin"]).ok ? {
    holder: readHolder(git, hostname()), legacySource: () => CLAUDE_CODE_SOURCE, read: readOriginClaims(runner),
  } : undefined;
  return {
    runner, asyncRunner, buildRuntimeBoard, own, now: new Date(deps.now()),
    legacySource: CLAUDE_CODE_SOURCE, remote, readers: [{ source: own.source, read: async () => snapshot }, claude],
  };
}
