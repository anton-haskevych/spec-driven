import { LOCAL_CODEX } from "../hooks/codex-scope";
import type { InteractiveTarget } from "../launch/interactive";
import type { TerminalProofReads } from "../runtime/codex/terminal-proof";
import type { WriterSelectionSession } from "../runtime/codex/writer-selection";
import { nativeThread } from "./codex-fixture";

export function terminalProofFixture(target: InteractiveTarget, params: Record<string, unknown>, endpoint: string) {
  const { cwd, installation: { root, revision, version, skill } } = target;
  const ref = { source: { ...LOCAL_CODEX }, id: "fresh" };
  const turn = { id: "first", status: "inProgress" };
  const thread = { ...nativeThread(ref.id, cwd).thread, ephemeral: false, name: "alpha resume 1",
    status: { type: "active", activeFlags: [] } };
  const message = { turnId: turn.id, item: { id: "user", type: "userMessage", content: structuredClone(params.input) } };
  const plugin = { id: "spec-driven@fixture", name: "spec-driven", enabled: true, installed: true,
    availability: "AVAILABLE", disabledReason: null, localVersion: version };
  const canonical = { name: "spec-driven:spec", pluginId: plugin.id, enabled: true, path: skill };
  const responses = {
    "thread/read": { thread },
    "thread/turns/list": { data: [turn], nextCursor: null },
    "thread/items/list": { data: [message], nextCursor: null },
    "plugin/installed": { marketplaces: [{ name: "fixture", plugins: [plugin] }], marketplaceLoadErrors: [] },
    "skills/list": { data: [{ cwd, skills: [canonical], errors: [] }] },
  };
  const receipt = { kind: "codex-skill" as const, ref, cwd, assetsAtLoad: { root, revision, version },
    params: structuredClone(params), result: { threadId: ref.id, turn: { ...turn } } };
  const session: WriterSelectionSession = {
    ref, cwd, active: { kind: "codex-skill", turn: { ...turn } }, receipts: [receipt],
  };
  const calls: { method: string; args: Record<string, unknown> }[] = [];
  const reads: TerminalProofReads = {
    source: { ...LOCAL_CODEX }, endpoint,
    async request({ method, ...args }) {
      calls.push({ method, args });
      return { ok: true, value: structuredClone(responses[method]) };
    },
    async read(dir, source) {
      calls.push({ method: "selection", args: { dir, source } });
      return { ok: true, value: { cwd, source, state: "complete", sessions: [session] } };
    },
  };
  const delivery = { target, params, endpoint, root: { ref: structuredClone(ref), firstTurn: turn.id } };
  return { delivery, reads, calls, receipt, session, thread, turn, message, canonical, plugin };
}
