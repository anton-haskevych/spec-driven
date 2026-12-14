import { realpathSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { boardMe, loadRuntimeBoardInputs } from "../../board/load";
import { buildRuntimeBoard } from "../../board/runtime-board";
import { readHolder } from "../../claims/remote";
import { readOriginClaims } from "../../claims/remote-read";
import { planProblem } from "../../commands/observe";
import { snapshotArgs } from "../../commands/page";
import { gitAt, gitCommonDir } from "../../core/git";
import type { Result } from "../../core/result";
import { systemAsyncRunner, type AsyncRunner, type RunOptions } from "../../core/run";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { baseProject } from "../../mainline/load";
import { managedPageSessions } from "../../page/managed";
import { buildPageWithSessions } from "../../page/model";
import { loadSettings } from "../../playbook/settings";
import { defaultClaudeHome } from "../../sessions/live";
import { CLAUDE_CODE_SOURCE } from "../../sessions/own";
import { procStartDirs } from "../../sessions/procfs";
import { managedClaude } from "../claude/managed";
import { claudeSnapshot } from "../claude/sessions";
import { sameSession, sameSource } from "../identity";
import type { SessionReader } from "../read-sessions";
import { resolveIdentity } from "../resolve-identity";
import { pinnedWriterHost, type InstalledSelection } from "./installed-selection";
import type { PairedBoardDeps } from "./paired-board";
import { systemBoardWriter } from "./paired-board-writer";
import { renderPageSnapshot } from "./paired-page-render";
import { localDaemon } from "./probe";
import { codexSessionReader } from "./sessions";
import { connectReadOnly } from "./transport";

type PageDeps = Pick<PairedBoardDeps, "runner" | "env" | "catalogs" | "readClaudeInitiator"> & {
  asyncRunner: AsyncRunner;
  readers: readonly SessionReader[];
};

function nativeReaders(): PageDeps {
  const { runner, env, readClaudeInitiator } = systemBoardWriter;
  const codex = codexSessionReader(LOCAL_CODEX, async () => {
    const daemon = await localDaemon(systemAsyncRunner);
    if (!daemon.ok) return daemon;
    return connectReadOnly({ url: "ws+unix://" + daemon.value.socketPath, timeoutMs: 3000 });
  });
  const claude: SessionReader = { source: CLAUDE_CODE_SOURCE, async read(at) {
    const result = managedClaude({ runner, claudeHome: defaultClaudeHome({}), startDirs: procStartDirs() }, false);
    return result.ok ? result.value.reader.read(at) : claudeSnapshot(CLAUDE_CODE_SOURCE, result, at);
  } };
  return { runner, asyncRunner: systemAsyncRunner, env, readClaudeInitiator, readers: [claude, codex] };
}

const changed = { ok: false, reason: "Cannot verify the selected page reader or checkout. Refresh before retrying." } as const;

function pageReader(input: InstalledSelection, deps: PageDeps) {
  const { cwd, revision, executionPath } = input;
  const own = structuredClone(input.expectedOwn);
  const source = own.source;
  const selected = pinnedWriterHost({ cwd, revision, executionPath, expectedOwn: own, read: input.read.bind(input) }, deps.catalogs?.());
  const root = realpathSync(join(import.meta.dir, "../../../../.."));
  return async () => {
    const { env } = deps;
    if (env.CODEX_HOME || (env.CLAUDE_CONFIG_DIR !== undefined && realpathSync(defaultClaudeHome(env)) !== realpathSync(defaultClaudeHome({})))) return;
    const ancestry = source.runtime === "claude" ? deps.readClaudeInitiator?.() : undefined;
    if (source.runtime === "claude" && (!ancestry?.ok || !ancestry.value.binding)) return;
    const id = resolveIdentity({ env, sources: [LOCAL_CODEX, CLAUDE_CODE_SOURCE], binding: ancestry?.ok ? ancestry.value.binding : undefined });
    if (!id.ok || !sameSession(id.value, own)) return;
    const host = await selected.readHost(cwd, source, AbortSignal.timeout(5000));
    if (!host.ok || host.value.installations[0]?.root !== root || !selected.selectionId) return;
    if (source.runtime === "codex" && !["spec", "spec-list", "spec-status"].some(name =>
      executionPath === join(root, "skills", name, "SKILL.md"))) return;
    const git = gitAt(cwd, deps.runner);
    const top = git.out(["rev-parse", "--show-toplevel"]);
    const common = gitCommonDir(git);
    const origin = git.out(["remote", "get-url", "origin"]);
    const head = git.out(["rev-parse", "--verify", "HEAD"]);
    if (!top.ok || !common.ok || !head.ok || !origin.ok || realpathSync(cwd) !== cwd || realpathSync(top.value) !== cwd) return;
    return { cwd, own, generation: selected.selectionId, common: realpathSync(common.value), head: head.value, origin: origin.value };
  };
}

function cacheOnly({ runner, asyncRunner }: PageDeps): Pick<PageDeps, "runner" | "asyncRunner"> {
  const cached = (argv: readonly string[]) => argv[0] === "git" && !argv.includes("fetch") && !argv.includes("ls-remote");
  const unavailable = { code: 1, stdout: "", stderr: "local page requires cached data" };
  const local = (options?: RunOptions) => ({
    ...options, env: { ...options?.env, GIT_NO_LAZY_FETCH: "1", GIT_ALLOW_PROTOCOL: "" },
  });
  return {
    runner: { run: (argv, opts) => cached(argv) ? runner.run(argv, local(opts)) : unavailable },
    asyncRunner: { run: async (argv, opts) => cached(argv) ? asyncRunner.run(argv, local(opts)) : unavailable },
  };
}

export async function runPairedPage(input: InstalledSelection, args: readonly string[], deps = nativeReaders()): Promise<Result<string>> {
  try {
    const request = snapshotArgs(args);
    if (!request) return { ok: false, reason: "usage: page [<card-id>] [--json] [--local]" };
    const { local, card, json } = request;
    const { runner, asyncRunner } = local ? cacheOnly(deps) : deps;
    const current = pageReader(input, { ...deps, runner, asyncRunner });
    const initial = await current();
    if (!initial) return changed;
    const { cwd, own } = initial;
    const git = gitAt(cwd, runner);
    const now = new Date();
    const holder = readHolder(git, hostname());
    const loaded = await loadRuntimeBoardInputs(cwd, { local }, {
      runner, asyncRunner, readers: deps.readers, legacySource: CLAUDE_CODE_SOURCE,
      localSources: [LOCAL_CODEX, CLAUDE_CODE_SOURCE],
      remote: local ? undefined : { holder, read: readOriginClaims(runner), legacySource: () => CLAUDE_CODE_SOURCE },
    }, now);
    if (!loaded.ok) return loaded;
    const inputs = loaded.value;
    if (inputs.currentPath !== cwd || (!local && (!inputs.remoteDocuments ||
      !inputs.snapshot.coverage.some(c => sameSource(c.source, own.source) && c.state === "complete")
      || !inputs.snapshot.sessions.some(s => sameSession(s.ref, own) && s.cwd === cwd)))) return changed;
    const problem = planProblem(inputs.plans, [...inputs.states.values()].map(state => state.spec));
    if (problem) return { ok: false, reason: problem };
    const base = await baseProject(git, inputs.base.sha);
    if (!base.ok) return base;
    const board = buildRuntimeBoard(inputs, now, boardMe(cwd, runner), own);
    const context = { people: loadSettings(base.value.dir).board.people, now };
    const model = buildPageWithSessions(inputs, board, context, local ? [] : managedPageSessions(inputs, now));
    if (!isDeepStrictEqual(initial, await current())) return changed;
    const { record } = inputs.plans;
    const source = record.kind !== "read" ? "none" : record.live ? "published" : "cached";
    if (source === "none") model.notice = local ? "No cached board record available." : "No shared board record observed.";
    return renderPageSnapshot(model, source, json, card);
  } catch { return changed; }
}
