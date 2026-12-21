import { buildRuntimeBoard } from "../../board/runtime-board";
import { readClaimDocuments } from "../../claims/read-documents";
import { readOriginClaims } from "../../claims/remote-read";
import { claimsDir } from "../../claims/store";
import { localListWithFallback, observationRequest, observeProject } from "../../commands/observe";
import { specsInPlay } from "../../context/infer-spec";
import { contextCommand } from "../../context/request";
import type { Git } from "../../core/git";
import type { Result } from "../../core/result";
import { systemAsyncRunner, systemRunner, type Runner } from "../../core/run";
import { gitRoot } from "../../core/spec-folders";
import { SPEC_NAME } from "../../launch/title";
import { CLAUDE_CODE_SOURCE, claudeSessionRef } from "../../sessions/session-doc";
import { withWorkspaceLease } from "../../workspaces/coordination";
import { sameSource } from "../identity";
import { legacyWriterRefusal } from "../legacy-writer";
import { bindClaudeRead } from "./paired-context";
import type { ClaudePairedDeps } from "./paired-entry";

const refused = { ok: false, reason: "cannot verify this Claude observation and the current writer contract" } as const;

function inferStatus(cwd: string, git: Git, runner: Runner) {
  const dir = claimsDir(git);
  if (!dir.ok) return;
  const docs = readClaimDocuments(dir.value, CLAUDE_CODE_SOURCE);
  if (!docs.ok) return;
  const names = new Set(docs.value.filter(row => row.claim.workspace === cwd).map(row => row.claim.spec));
  if (names.size === 1) return [...names][0];
  const active = specsInPlay(cwd, runner);
  if (active?.length === 1) return active[0];
}

function commandFor(argv: readonly string[]) {
  if (argv[0] === "board" || argv[0] === "list") return [...argv];
  if (argv[0] !== "context") return;
  const { mode, args } = contextCommand(argv.slice(1));
  if (mode === "list" && args[0] === "in" && args[1] === "flight") return ["list", "flight", ...args.slice(2)];
  if (mode === "list" && args[0] === "needs" && args[1] === "you") return ["list", "you", ...args.slice(2)];
  return mode === "status" || mode === "list" ? [mode, ...args] : undefined;
}

async function observe(cwd: string, argv: readonly string[], command: string[], deps?: ClaudePairedDeps): Promise<Result<string>> {
  const direct = argv[0] === "context" ? undefined : argv;
  if (!direct && argv.length !== 2) return refused;
  const bound = await bindClaudeRead(cwd, deps, direct);
  if (!bound.ok) return bound;
  const { runner, own, holder, initial, git } = bound;
  return withWorkspaceLease<string>(cwd, runner, async verifyLease => {
    const start = bound.verify(verifyLease);
    if (!start.ok) return start;
    if (command[0] === "status" && command.length === 1) {
      const name = inferStatus(cwd, git, runner);
      if (!name) return { ok: false, reason: "name the spec to check its status" };
      command.push(name);
    }
    const parsed = observationRequest(command);
    if (!parsed.ok) return parsed;
    const request = parsed.value;
    if (request.kind === "published-status" || request.kind === "context"
      || (request.kind === "status" && !SPEC_NAME.test(request.name))) return refused;
    const result = await observeProject(cwd, request, {
      runner, own, now: new Date(), buildRuntimeBoard, legacySource: CLAUDE_CODE_SOURCE,
      asyncRunner: deps?.managed.asyncRunner ?? systemAsyncRunner,
      remote: { holder, legacySource: () => CLAUDE_CODE_SOURCE, read: readOriginClaims(runner) },
      readers: initial.coverage.map(row => ({
        source: row.source, async read() {
          return { coverage: [row], sessions: initial.sessions.filter(s => sameSource(s.ref.source, row.source)) };
        },
      })),
    });
    if (!result.ok) return result;
    if (!await bound.current(initial) || !bound.verify(verifyLease).ok) return refused;
    if (direct && command.includes("--json")) return result;
    const local = request.kind === "board" ? request.args.local : request.local;
    const note = request.kind === "board" ? "Read only. No shared changes."
      : "Read only. Checkout files include local edits.";
    const cache = local ? " Cached board data only. Origin was not refreshed." : "";
    return { ok: true, value: ["Workflow: paired-observation", note + cache, result.value].join("\n\n") };
  });
}

async function localContext(cwd: string, command: string[], runner: Runner, deps?: ClaudePairedDeps) {
  const parsed = observationRequest(command);
  if (!parsed.ok) throw Error(parsed.reason);
  if (parsed.value.kind === "published-status") throw Error("Use published status");
  const readers = {
    runner, asyncRunner: deps?.managed.asyncRunner ?? systemAsyncRunner, now: new Date(),
    own: claudeSessionRef(deps?.managed.env ?? process.env), readers: [], legacySource: CLAUDE_CODE_SOURCE, buildRuntimeBoard,
  };
  const result = command[0] === "list" && command.length === 2
    ? await localListWithFallback(cwd, readers) : await observeProject(cwd, parsed.value, readers);
  if (!result.ok) throw Error("Local progress unavailable: " + result.reason);
  return result.value;
}

export async function routeClaudeObservation(cwd: string, args: readonly string[], ordinary: () => Promise<string>,
  deps?: ClaudePairedDeps): Promise<string> {
  const argv = [...args];
  const command = commandFor(argv);
  if (!command) return ordinary();
  const runner = deps?.managed.runner ?? systemRunner;
  const protectedBy = gitRoot(cwd) && legacyWriterRefusal(cwd, runner);
  if (!protectedBy) {
    if (argv[0] === "context" && command.includes("--local")) return localContext(cwd, command, runner, deps);
    return ordinary();
  }
  const result = await observe(cwd, argv, command, deps).catch(() => refused);
  if (!result.ok) throw Error("writer protection: " + protectedBy + ". " + result.reason);
  return result.value;
}
