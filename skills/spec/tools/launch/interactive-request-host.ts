import { homedir } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { boardMe, type RuntimeBoardInputs } from "../board/load";
import { buildRuntimeBoard } from "../board/runtime-board";
import { gitAt, stateDirIn } from "../core/git";
import type { Result } from "../core/result";
import { systemAsyncRunner, systemRunner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { inspectCandidate } from "../runtime/codex/candidate";
import type { HeldReconciliation, SelectedReconciliation } from "../runtime/codex/held-receiver";
import { readRestartHost } from "../runtime/codex/host-restart";
import type { RestartCatalogs } from "../runtime/codex/installed-restart";
import { installedSelection, pinnedWriterHost } from "../runtime/codex/installed-selection";
import { managedReaders } from "../runtime/codex/managed";
import { installedPair } from "../runtime/codex/ownership-entry";
import { localDaemon } from "../runtime/codex/probe";
import { pinThreadDirectories } from "../runtime/codex/workspace-entry";
import { socketInstance, writerInstance } from "../runtime/codex/writer-instance";
import { sameSession } from "../runtime/identity";
import { readWriterGeneration, verifyWriter } from "../runtime/writer-contract";
import { freshWorkspaceProof } from "../sessions/fresh-workspace";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import type { ManagedTarget } from "../trees/managed-state";
import { withWorkspaceLease } from "../workspaces/coordination";
import { loadWorkspaceViews } from "../workspaces/views";
import type { ContinuationDeps } from "./continuation-entry";
import { selectedPeers, selectionKey } from "./selected-attempt";
import type { NumberedTurn } from "./numbered-choice";
import type { RoutingEvidence } from "./routing";

type Host = Extract<Awaited<ReturnType<typeof readRestartHost>>, { ok: true }>;
type Workspace = ContinuationDeps["workspace"];
const changed = { ok: false, reason: "Verify the original active spec request, checkout and both installed writers." } as const;

function withSelectedPeers(host: Host, endpoint: string) {
  const { input, capture, common } = host;
  const key = selectionKey(input.expectedOwn, capture.selectionId);
  const launcher = capture.peerBinding;
  const read: typeof input.read = async (dir, source, signal) => {
    const self = await input.read(dir, source, signal);
    if (!self.ok || source.runtime !== "codex" || !launcher) return self;
    const peers = await selectedPeers({ common, endpoint, key, launcher }, signal, host.catalogs?.codex);
    if (!peers) return changed;
    return { ok: true, value: { ...self.value, sessions: [...self.value.sessions, ...peers] } };
  };
  return { ...input, read };
}

async function installations(host: Host, reconcile: boolean, endpoint?: string) {
  const { input, capture, catalogs } = host;
  if (!reconcile) {
    const selected = await installedSelection(endpoint ? withSelectedPeers(host, endpoint) : input, undefined, catalogs);
    if (!selected.ok || selected.value.selectionId !== capture.selectionId) return;
    return installedPair(selected.value);
  }
  // A pending receiver blocks general writer discovery. Only its existing ticket can be reconciled.
  const pinned = pinnedWriterHost(input, catalogs);
  const signal = AbortSignal.timeout(15_000);
  const [claude, codex] = await Promise.all([CLAUDE_CODE_SOURCE, LOCAL_CODEX].map(source =>
    pinned.readHost(input.cwd, source, signal)));
  if (!claude?.ok || !codex?.ok || signal.aborted || pinned.selectionId !== capture.selectionId) return;
  const claudeRoot = claude.value.installations[0]?.root;
  const codexRoot = codex.value.installations[0]?.root;
  if (!claudeRoot || !codexRoot) return;
  return installedPair({ runtime: "codex", cwd: input.cwd, revision: input.revision, claudeRoot, codexRoot });
}

type HeldRead = { history(thread: Record<string, unknown>): boolean };

type Inspect = { inspect: import("../runtime/codex/held-receiver").Inspection };
type HostStage = Inspect | "question" | "reply" | "reconcile" | HeldRead | HeldReconciliation | SelectedReconciliation | { activeSelection: "question" | "reply" };

async function selectHost(stage: HostStage, text: string, readers?: RestartCatalogs,
  numbered?: NumberedTurn) {
  const history = typeof stage === "object" && "history" in stage ? stage.history : undefined;
  const recovery = typeof stage === "object" && ("held" in stage || "selection" in stage) ? stage : undefined;
  const inspection = typeof stage === "object" && "inspect" in stage ? stage.inspect : undefined;
  const readOnly = stage === "reconcile" || !!history || !!recovery || !!inspection;
  const activeStage = typeof stage === "object" && "activeSelection" in stage ? stage.activeSelection : undefined;
  const host = await readRestartHost(recovery ?? activeStage ?? (stage === "question" || history ? "question" : "reply"), readers, numbered, history, inspection);
  if (!host.ok || !host.capture.matchesRequest(text)
    || host.input.executionPath !== join(import.meta.dir, "../../../..", "skills/spec/SKILL.md")) return changed;
  const { input, capture, common, holder, originKey } = host;
  const { cwd, expectedOwn: own } = input;
  const daemon = await localDaemon(systemAsyncRunner);
  if (!daemon.ok) return daemon;
  const endpoint = daemon.value.socketPath;
  const instances = () => [socketInstance(endpoint), writerInstance(stateDirIn(common, "writer-floor.json"))];
  const identity = instances();
  const peers = activeStage ? endpoint : undefined;
  const pair = await installations(host, readOnly, peers);
  if (!pair?.ok) return changed;
  const native = await managedReaders(cwd, "codex");
  if (!native.ok || !sameSession(native.value.own, own) || native.value.common !== common
    || !isDeepStrictEqual(native.value.holder, holder)) return changed;
  const current = () => host.unchanged() && isDeepStrictEqual(instances(), identity);
  const writer = { projectDir: cwd, runner: systemRunner, own, installations: pair.value, inspectCandidate };
  const floor = await withWorkspaceLease(cwd, systemRunner, async verifyLease => readWriterGeneration({ ...writer, verifyLease }));
  if (!floor.ok || !current()) return changed;
  const generation = floor.value;
  const selected = pair.value.map(({ source, candidate }) => ({
    source, ...candidate, skill: join(candidate.root, "skills/spec/SKILL.md"),
  }));
  const snapshot = { binding: capture.binding, own, cwd, common, holder, originKey, endpoint, identity, generation, selected,
    ...(numbered && { numbered, choiceBinding: capture.choiceBinding }) };
  const active = async () => current() && (await capture.refresh()).ok && current();
  const valid = async () => {
    const again = await installations(host, readOnly, peers);
    return again?.ok && isDeepStrictEqual(again.value, pair.value) && await active();
  };
  return { ok: true, recovery: host.recovery, snapshot, valid, capture, pair: pair.value, native: native.value, current, active, writer, readOnly } as const;
}

export async function interactiveHost(stage: HostStage, text: string, readers?: RestartCatalogs, numbered?: NumberedTurn) {
  const selectedHost = await selectHost(stage, text, readers, numbered);
  if (!selectedHost.ok) return selectedHost;
  const { snapshot, valid, capture, pair, native, current, active, writer, readOnly } = selectedHost;
  const { cwd, own, common, generation, selected } = snapshot;
  const pin = pinThreadDirectories(native.initial);
  const { initialClaudeProcesses, read, refreshWorkspace } = native;
  function workspace(target?: Pick<ManagedTarget, "path" | "branch">) {
    const proof = target && process.platform === "darwin" ? freshWorkspaceProof({ ...target, generation, common }) : undefined;
    async function observe<T extends Extract<Awaited<ReturnType<typeof refreshWorkspace>>, { ok: true }>["value"]>(result: Result<T>) {
      const observed = pin(result);
      if (!observed.ok || !current() || !isDeepStrictEqual(initialClaudeProcesses, observed.value.claudeProcesses)) return changed;
      const startDirs = proof?.directories(observed.value) ?? observed.value.startDirs;
      return { ok: true, value: { ...observed.value, startDirs } } as const;
    }
    const workspace: Workspace = {
      runner: systemRunner, home: homedir(), own, sources: selected.map(row => row.source), legacySource: CLAUDE_CODE_SOURCE,
      verifyWriter(verifyLease) {
        if (!current()) return changed;
        const checked = verifyWriter({ ...writer, verifyLease }, generation);
        return checked.ok && proof ? proof.verify() : checked;
      },
      async refreshSessions() {
        if (!await active()) return changed;
        return observe(await refreshWorkspace());
      },
      async read() { return readOnly ? changed : readBoard(); },
    };
    async function readBoard() {
      if (!await active()) return changed;
      const observed = await observe(await read());
      if (!observed.ok) return observed;
      return observedRouting(observed.value, cwd, own, selected);
    }
    return { ...workspace, readBoard };
  }
  const claudeProcess = (key: string) => initialClaudeProcesses.get(key);
  return { ok: true, recovery: selectedHost.recovery, snapshot, workspace, valid, capture, pair, claudeProcess } as const;
}

export function observedRouting<T extends RuntimeBoardInputs>(inputs: T, cwd: string,
  own: RoutingEvidence["session"], selected: RoutingEvidence["installations"]) {
  return routeWorkspace(inputs, { cwd, own, selected, runner: systemRunner });
}

export function routeWorkspace<T extends RuntimeBoardInputs>(inputs: T, { cwd, own, selected, runner }: {
  cwd: string; own: RoutingEvidence["session"]; selected: RoutingEvidence["installations"]; runner: typeof systemRunner;
}) {
  const atBase = inputs.worktrees.filter(tree => tree.head === inputs.base.sha && tree.branch && !tree.isMain
    && !tree.prunable && !tree.locked && !tree.detached && !inputs.workspaces.some(view => view.path === tree.path));
  const assigned = loadWorkspaceViews(atBase.map(workspace => ({ workspace, specs: [] })), inputs.nodes, inputs.plans.isJoined);
  const board = buildRuntimeBoard({ ...inputs, workspaces: [...inputs.workspaces, ...assigned] },
    new Date(), boardMe(cwd, runner), own);
  const origin = gitAt(cwd, runner).out(["remote", "get-url", "--all", "origin"]);
  if (!origin.ok || !origin.value || origin.value.includes("\n")) return changed;
  const base = { branch: board.base.branch, head: board.base.sha, url: origin.value };
  const targets = inputs.worktrees.flatMap(({ path, head, branch }) => branch ? [{ path, head, branch, base }] : []);
  const routing: RoutingEvidence = { board, session: own, targets, installations: selected };
  return { ok: true, value: { ...inputs, routing } } as const;
}
