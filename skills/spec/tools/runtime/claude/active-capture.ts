import { realpathSync, statSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { Env } from "../../core/env";
import { isRecord } from "../../core/frontmatter";
import { gitAt } from "../../core/git";
import type { Result } from "../../core/result";
import { systemAsyncRunner, systemRunner, type AsyncRunner, type Runner } from "../../core/run";
import { checkoutPath, terminalWord } from "../../launch/request";
import { defaultClaudeHome } from "../../sessions/live";
import { CLAUDE_CODE_SOURCE } from "../../sessions/own";
import { inspectCandidate, type CandidateAssets } from "../codex/candidate";
import { sameSession, sessionKey } from "../identity";
import { resolveIdentity } from "../resolve-identity";
import type { SessionRef } from "../sessions";
import { readClaudeInstallation } from "./installation";
import { managedClaude } from "./managed";

const root = join(import.meta.dir, "../../../../..");
const skill = join(root, "skills/spec");
const main = join(skill, "tools/spec.ts");
const UNKNOWN = { ok: false, reason: "cannot verify this active Claude entry, start a fresh invocation" } as const;

export interface ClaudeCaptureDeps {
  entry(): { cwd: string; main: string; argv: readonly string[]; env: Env };
  claudeHome: string;
  runner: Runner;
  marketplace: AsyncRunner;
}

export interface ClaudeEntryReceipt {
  kind: "claude-entry";
  selectionId: string;
  assetsAtEntry: CandidateAssets;
  scope: "user" | "project" | "local";
  ref: SessionRef;
  pid: number;
  procStart: string;
  cwd: string;
  common: string;
  gitDir: string;
}

export interface ActiveClaudeCapture {
  receipt: ClaudeEntryReceipt;
  refresh(signal: AbortSignal): Promise<Result<ClaudeEntryReceipt>>;
}

function physical(path: string, file = false) {
  if (!checkoutPath(path) || realpathSync.native(path) !== path) throw Error("noncanonical entry path");
  const stat = statSync(path, { bigint: true });
  if (file ? !stat.isFile() : !stat.isDirectory()) throw Error("unexpected entry path");
  return [stat.dev, stat.ino];
}

function nativeEntry(deps: ClaudeCaptureDeps, direct?: readonly string[]) {
  const { cwd, main: executable, argv, env } = deps.entry();
  const allowed = direct ? (direct[0] === "list" || direct[0] === "board") && isDeepStrictEqual(argv.slice(2), direct)
    : argv.length === 4 && argv[2] === "context" && argv[3] === "-";
  if (executable !== main || argv[1] !== main || !allowed
    || !checkoutPath(cwd) || env.CODEX_THREAD_ID || env.GIT_DIR || env.GIT_WORK_TREE || env.GIT_COMMON_DIR
    || (env.CLAUDE_PLUGIN_ROOT !== undefined && env.CLAUDE_PLUGIN_ROOT !== root)
    || (env.CLAUDE_SKILL_DIR !== undefined && env.CLAUDE_SKILL_DIR !== skill)
    || (env.CLAUDE_CONFIG_DIR !== undefined && env.CLAUDE_CONFIG_DIR !== deps.claudeHome)) return;
  return { cwd, env };
}

async function caller(deps: ClaudeCaptureDeps, entry = nativeEntry(deps)) {
  if (!entry) return;
  const { cwd, env } = entry;
  const { claudeHome, runner } = deps;
  const paths = gitAt(cwd, runner).run(["rev-parse", "--path-format=absolute", "--show-toplevel",
    "--git-common-dir", "--absolute-git-dir"], { timeoutMs: 2_000 });
  const [top, common, gitDir, end, ...extra] = paths.stdout.split("\n");
  if (paths.code !== 0 || paths.stderr || top !== cwd || !common || !gitDir || end !== "" || extra.length) return;
  const identities = [physical(cwd), physical(common), physical(gitDir), physical(claudeHome),
    physical(root), physical(main, true), physical(import.meta.path, true)];

  const observed = managedClaude({ claudeHome, runner, startDirs: () => new Map() }, true);
  if (!observed.ok || !observed.value.binding) return;
  const { binding, processes, reader } = observed.value;
  const own = resolveIdentity({ env, binding, sources: [CLAUDE_CODE_SOURCE] });
  const ancestor = processes.get(sessionKey(binding));
  if (!own.ok || !ancestor || binding.id.length > 512 || !terminalWord(binding.id)) return;
  const snapshot = await reader.read(new Date().toISOString());
  const session = snapshot.sessions.find(row => sameSession(row.ref, binding));
  if (session?.cwd !== cwd || session.status !== "busy" || session.continuation) return;
  return { cwd, common, gitDir, identities, ref: binding, ...ancestor };
}

async function marketplaceScope(cwd: string, assets: CandidateAssets, runner: AsyncRunner,
  signal: AbortSignal): Promise<ClaudeEntryReceipt["scope"] | undefined> {
  let listing = "";
  const found = await readClaudeInstallation(cwd, {
    async run(argv, options) {
      const result = await runner.run(argv, options);
      listing = result.stdout;
      return result;
    },
  }, signal);
  if (!found.ok || found.value.id !== "spec-driven@spec-driven-marketplace" || found.value.root !== assets.root
    || found.value.version !== assets.version || found.value.revision !== assets.revision) return;
  const rows: unknown[] = JSON.parse(listing);
  for (const row of rows) {
    if (!isRecord(row) || row.id !== found.value.id) continue;
    if (row.scope === "user") return row.scope;
    if (row.projectPath === cwd && (row.scope === "project" || row.scope === "local")) return row.scope;
  }
}

interface EntryPin {
  caller: NonNullable<Awaited<ReturnType<typeof caller>>>;
  scope: ClaudeEntryReceipt["scope"];
  assetsAtEntry: CandidateAssets;
}

async function observe(deps: ClaudeCaptureDeps, signal: AbortSignal, pin?: EntryPin, direct?: readonly string[]): Promise<EntryPin | undefined> {
  if (signal.aborted) return;
  const entry = nativeEntry(deps, direct);
  if (!entry || (pin && entry.cwd !== pin.caller.cwd)) return;
  const assets = inspectCandidate(root);
  if (!assets.ok || assets.value.root !== root || (pin && !isDeepStrictEqual(assets.value, pin.assetsAtEntry))) return;
  const before = await caller(deps, entry);
  if (!before || signal.aborted || (pin && !isDeepStrictEqual(before, pin.caller))) return;
  const scope = await marketplaceScope(before.cwd, assets.value, deps.marketplace, signal);
  if (!scope || signal.aborted || (pin && scope !== pin.scope)) return;
  const latest = nativeEntry(deps, direct);
  if (!latest || !isDeepStrictEqual(before, await caller(deps, latest)) || signal.aborted) return;
  return { caller: before, scope, assetsAtEntry: assets.value };
}

async function boundedObservation(deps: ClaudeCaptureDeps, cancel: AbortSignal, pin?: EntryPin, direct?: readonly string[]) {
  const signal = AbortSignal.any([cancel, AbortSignal.timeout(5_000)]);
  const expired = Promise.withResolvers<undefined>();
  const abort = () => expired.resolve(undefined);
  signal.addEventListener("abort", abort, { once: true });
  try {
    return await Promise.race([observe(deps, signal, pin, direct), expired.promise]);
  } catch {
    return;
  } finally {
    signal.removeEventListener("abort", abort);
  }
}

export async function captureActiveClaude(signal: AbortSignal, deps: ClaudeCaptureDeps = {
  entry: () => ({ cwd: process.cwd(), main: Bun.main, argv: Bun.argv, env: process.env }),
  claudeHome: defaultClaudeHome({}), runner: systemRunner, marketplace: systemAsyncRunner,
}, command?: readonly string[]): Promise<Result<ActiveClaudeCapture>> {
  const direct = command && [...command];
  const initial = await boundedObservation(deps, signal, undefined, direct);
  if (!initial || signal.aborted) return UNKNOWN;
  const { caller: { identities, ...evidence }, scope, assetsAtEntry } = initial;
  const receipt: ClaudeEntryReceipt = { kind: "claude-entry", selectionId: crypto.randomUUID(), ...evidence, scope, assetsAtEntry };
  let stale = false;
  return { ok: true, value: {
    receipt: structuredClone(receipt),
    async refresh(cancel) {
      if (stale) return UNKNOWN;
      const current = await boundedObservation(deps, cancel, initial, direct);
      if (stale || cancel.aborted || !current) {
        stale = true;
        return UNKNOWN;
      }
      return { ok: true, value: structuredClone(receipt) };
    },
  } };
}
