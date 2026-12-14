import { isDeepStrictEqual } from "node:util";
import { gitRecordPort } from "../../record/ref";
import { openRecordView, type RecordView } from "../../record/view";
import { readSessionDoc, sameActor, sessionDocPath } from "../../sessions/session-doc";
import { noOutstandingWrites } from "../codex/board-end";
import { systemBoardWriter } from "../codex/paired-board-writer";
import { runPairedSession, type SessionOperation } from "../codex/paired-session";
import type { ActiveFieldSelection } from "./active-field";
import { activePlanWriter } from "./active-plan-writer";
import type { ClaudePairedDeps } from "./paired-entry";

type Writer = NonNullable<Awaited<ReturnType<typeof activePlanWriter>>>;
export interface Binding {
  writer: Writer;
  spent(): boolean;
  granted(): Promise<boolean>;
  select<T>(bound: ReturnType<Writer["bind"]>, operation: SessionOperation, run: (token: ActiveFieldSelection) => Promise<T>): Promise<T>;
}
interface Target { spec: string; before: string; published: string }
const stale = { ok: false, reason: "Verify the standalone Claude field registration." } as const;

export async function endActiveField(binding: Binding, target: Target, deps?: ClaudePairedDeps) {
  try {
    const { writer } = binding;
    const { spec, before, published } = target;
    const { caller, generation, git } = writer;
    const { ref: own } = caller;
    const port = gitRecordPort(git);
    const parent = git.out(["--no-replace-objects", "show", "-s", "--format=%P", published]);
    if (!port || !parent.ok || parent.value !== before) return;
    const path = sessionDocPath(own);
    const prior = openRecordView(port, { kind: "at", sha: before });
    const after = openRecordView(port, { kind: "at", sha: published });
    if (!prior.ok || !after.ok || prior.value.version(path) !== undefined) return;
    const version = after.value.version(path);
    const doc = readSessionDoc(after.value.doc(path)).doc;
    if (!version || !doc || doc.mode !== "execute" || doc.spec !== spec || doc.title || !await binding.granted()) return;
    const fresh = await activePlanWriter(deps);
    if (!fresh || !isDeepStrictEqual(writer.pin, fresh.pin) || generation !== fresh.generation
      || !isDeepStrictEqual({ ...fresh.caller, selectionId: caller.selectionId }, caller)) return;
    const bound = fresh.bind(binding);
    const actor = { ref: own, host: bound.scope.holder.host };
    if (!sameActor(doc, actor) || doc.who !== bound.scope.holder.user) return;
    return await endRegistration({ ...binding, writer: fresh }, { spec, published, version }, after.value);
  } catch { return; }
}

interface Registration { spec: string; published: string; version: string; planVersion?: number }

export async function endRegistration(binding: Binding, target: Registration, initial: RecordView) {
  const { writer, select } = binding;
  const { spec, published, version, planVersion } = target;
  const { generation, git, caller: { ref: own, common } } = writer;
  const bound = writer.bind(binding);
  const actor = { ref: own, host: bound.scope.holder.host };
  const path = sessionDocPath(own);
  const standaloneEnd = (view: RecordView) => view.tip.kind === "at" && view.tip.sha === published
    && view.version(path) === version && binding.spent() ? noOutstandingWrites({ git, common, input: { expectedOwn: own } }) : stale;
  if (!standaloneEnd(initial).ok) return;
  const step = (operation: SessionOperation) => select(bound, operation, token => runPairedSession(token, operation,
    async scope => isDeepStrictEqual(scope, { ...bound.scope, operation }) && await binding.granted() ? { ok: true, value: true } : stale,
    { ...systemBoardWriter, standaloneEnd }));
  const seen = await step({ action: "notice", spec, generation });
  if (!seen.ok || seen.value.kind !== "notice" || seen.value.sha !== published || !sameActor(seen.value.actor, actor)
    || seen.value.receipt.sessionVersion !== version || seen.value.receipt.mode !== "execute"
    || (planVersion !== undefined && seen.value.receipt.planVersion !== planVersion)) return;
  const ended = await step({ action: "end", spec, generation, receipt: seen.value.receipt });
  if (ended.ok && ended.value.kind === "ended" && sameActor(ended.value.actor, actor)) return ended.value.sha;
}
