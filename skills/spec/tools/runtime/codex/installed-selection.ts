import { isDeepStrictEqual } from "node:util";
import type { Result } from "../../core/result";
import { systemAsyncRunner } from "../../core/run";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { sameSession, sameSource } from "../identity";
import { peerInstallation } from "./peer-selection";
import { configuredCodexCatalog } from "./installation-rpc";
import { afterInstallation, preparedReader, writerHostReader, type WriterHostDeps } from "./writer-host";
import { discoverProjectWriterPair, type WriterPair, type WriterPairPort } from "./writer-pair";
import { managedWriterPort } from "./writer-project";
import { writerSelectionReader, type WriterSelectionPort } from "./writer-selection";

export type InstalledSelection = WriterSelectionPort & Pick<WriterHostDeps, "expectedOwn" | "executionPath"> & { cwd: string };
export type InstalledSelectionDeps = Pick<WriterHostDeps, "claude" | "codex"> & Pick<WriterPairPort, "sessions" | "readProject">;

const UNKNOWN = { ok: false, reason: "cannot verify installed writers and initiating session" } as const;

export function installedWriterHost(input: InstalledSelection, deps?: InstalledSelectionDeps) {
  const { cwd, executionPath, revision } = input;
  const expectedOwn = structuredClone(input.expectedOwn);
  const observe = input.read.bind(input);
  const claude = deps ? deps.claude : systemAsyncRunner;
  const catalog = configuredCodexCatalog();
  const injected = deps?.codex;
  return preparedReader(async (dir, source, signal) => {
    if (dir !== cwd || signal.aborted || (deps && (!claude || !injected))) return UNKNOWN;
    const peers: Array<(signal: AbortSignal) => Promise<boolean>> = [];
    const versions = new Map<string, string>();
    const readSelections = writerSelectionReader({ revision, async read(...args) {
      const snapshot = await observe(...args);
      if (snapshot.ok && snapshot.value.sessions.length <= 400) {
        for (const row of snapshot.value.sessions) {
          const { ref, receipts } = row;
          const peer = peerInstallation(row);
          if (peer) peers.push(peer);
          const version = receipts?.[0]?.assetsAtLoad?.version;
          if (version) versions.set(ref.id, version);
        }
      }
      return snapshot;
    } });
    const reader = writerHostReader({ expectedOwn, executionPath, revision, readSelections, claude,
      codex: injected ?? (read => catalog({ cwd, source: LOCAL_CODEX, revision }, read)),
    });
    return afterInstallation(reader, async (host, cancel) => {
      const [installation] = host.installations;
      if (!installation) return UNKNOWN;
      for (const row of host.sessions) {
        if (versions.get(row.ref.id) === installation.version) continue;
        if (sameSession(row.ref, expectedOwn)) return UNKNOWN;
        row.loaded = [];
      }
      for (const check of peers) if (cancel.aborted || !await check(cancel)) return UNKNOWN;
      return { ok: true, value: host };
    }).prepareHost(dir, source, signal);
  });
}

export function pinnedWriterHost(input: InstalledSelection, deps?: InstalledSelectionDeps) {
  const expected = structuredClone(input.expectedOwn);
  const read = installedWriterHost(input, deps);
  let selectionId: string | undefined;
  const readHost = preparedReader(async (cwd, source, signal) => {
    const ready = await read.prepareHost(cwd, source, signal);
    if (!ready.ok || !sameSource(source, expected.source)) return ready;
    const { selections, readInstallation } = ready.value;
    const loaded = selections.sessions.find(row => sameSession(row.ref, expected))?.loaded;
    const entry = loaded && loaded !== "not-participating" ? loaded[0] : undefined;
    if (!entry || !("selectionId" in entry) || typeof entry.selectionId !== "string") return UNKNOWN;
    const id = entry.selectionId;
    if (selectionId !== undefined && selectionId !== id) return UNKNOWN;
    return { ok: true, value: {
      ...ready.value,
      async readInstallation() {
        if (signal.aborted || (selectionId !== undefined && selectionId !== id)) return UNKNOWN;
        const host = await readInstallation();
        if (!host.ok || signal.aborted) return UNKNOWN;
        selectionId ??= id;
        return selectionId === id ? host : UNKNOWN;
      },
    } };
  });
  return { readHost, get selectionId() { return selectionId; } };
}

export async function installedSelection(input: InstalledSelection, signal?: AbortSignal,
  deps?: InstalledSelectionDeps): Promise<Result<WriterPair & { selectionId: string }>> {
  try {
    const { cwd, revision } = input;
    const expected = structuredClone(input.expectedOwn);
    const pinned = pinnedWriterHost(input, deps);
    const { readHost } = pinned;
    if (deps && (!!deps.sessions !== !!deps.readProject)) return UNKNOWN;
    const port = deps?.sessions && deps.readProject ? { readHost, sessions: deps.sessions, readProject: deps.readProject } : managedWriterPort(readHost);
    const result = await discoverProjectWriterPair(cwd, expected.source.runtime, {
      prepareHost: readHost.prepareHost, readProject: port.readProject,
      async sessions(dir, runtime) {
        const observed = await port.sessions(dir, runtime);
        return observed.ok && sameSession(observed.value.own, expected) ? observed : UNKNOWN;
      },
    }, signal);
    if (!result.ok) return result;
    const { selectionId } = pinned;
    if (signal?.aborted || !selectionId || !sameSession(result.value.own, expected) || result.value.revision !== revision) return UNKNOWN;
    return { ok: true, value: { ...result.value, selectionId } };
  } catch {
    return UNKNOWN;
  }
}

// Recovery and signed-off board decisions must both keep the exact observed input
// across discovery, including the message identity when the turn survives steering.
export async function observedWriter(input: InstalledSelection, deps?: InstalledSelectionDeps) {
  const { executionPath } = input;
  const expectedOwn = structuredClone(input.expectedOwn);
  let pin: {
    messageId: string; skill: unknown;
    restart?: { questionTurn: string; turnId: string; messageId: string; questionId: string };
  } | null | undefined;
  const result = await installedSelection({ ...input, expectedOwn, executionPath, async read(cwd, source, signal) {
    const snapshot = await input.read(cwd, source, signal);
    if (!snapshot.ok || source.runtime !== "codex") return snapshot;
    const own = snapshot.value.sessions.find(row => sameSession(row.ref, expectedOwn));
    const receipt = own?.receipts[0];
    const event = receipt && "observed" in receipt ? receipt.observed : undefined;
    const reply = event?.restartReply;
    if (reply && !isDeepStrictEqual(reply, { turnId: reply.turnId, messageId: reply.messageId, questionId: reply.questionId })) return UNKNOWN;
    const current = event ? { messageId: event.messageId, skill: event.skill,
      ...(reply && { restart: { ...reply, questionTurn: event.turnId } }) } : null;
    if (pin !== undefined && !isDeepStrictEqual(pin, current)) return UNKNOWN;
    pin = structuredClone(current);
    return snapshot;
  } }, undefined, deps);
  if (!result.ok) return result;
  return { ...result, observed: pin } as const;
}
