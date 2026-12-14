import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { MANAGED_SOURCE, managedSourcePlan, readManagedSource } from "../../cards/intents";
import { readFieldIntent } from "../../plan/ops/field";
import { reconcileAttempt } from "../../record/replay";
import { openRecordView } from "../../record/view";
import { CLAUDE_CODE_SOURCE, sameActor } from "../../sessions/session-doc";
import { bindBoardInvocation, boardWriterSelection, type BoardBinding } from "./board-invocation";
import { sourceTarget } from "./card-source-preview";
import { attemptedWriter } from "./field-conflict";
import { applyFieldRequest } from "./field-request";
import type { RestartCatalogs } from "./installed-restart";
import { recordQueue, runPairedExport, type RecordScope } from "./paired-export";

type Queue = NonNullable<ReturnType<typeof recordQueue>>;
const blocked = { ok: false, reason: "Verify the pending editor, original change and current board. Keep the queue intact." } as const;
const moved = { ok: false, reason: "The board changed since the source was approved. Keep the pending change and review the card before retrying." } as const;
const digest = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");

async function preview(bound: BoardBinding, queue: Queue) {
  const { cwd, common, git, holder, input, pin } = bound;
  const actor = { ref: input.expectedOwn, host: holder.host };
  const sources = queue.filter(({ entry }) => entry.command === MANAGED_SOURCE && entry.actor && sameActor(entry.actor, actor));
  const [item] = sources;
  if (sources.length !== 1 || !item || item.entry.refused !== undefined || !item.entry.attempt) return blocked;
  const { entry, text } = item;
  const { attempt } = item.entry;
  const intent = readManagedSource(entry.args);
  if (!intent?.expectedTip || intent.source.role === "origin" || !entry.actor || !isDeepStrictEqual(intent.actor, entry.actor)) return blocked;
  const writer = await boardWriterSelection(bound);
  if (!writer || writer.generation !== intent.generation || input.executionPath !== join(writer.selection.codexRoot, "skills/spec/SKILL.md")) return blocked;
  const base = { ...writer.selection, executionPath: input.executionPath, common, holder };
  const reader = { base, pin, git, generation: writer.generation };
  const original = attemptedWriter(bound, entry);
  if (!original || original.stamp.mode !== "execute") return blocked;
  const { port, first } = original;
  const tip = port.fetchTip();
  if (tip.kind !== "at") return blocked;
  const parent = git.out(["--no-replace-objects", "show", "-s", "--format=%P", first]);
  if (!parent.ok || parent.value !== intent.expectedTip) return blocked;
  const previous = reconcileAttempt(port, tip, entry, attempt);
  if (previous && !("unchanged" in previous)) return blocked;
  const landed = !!previous;
  if (!landed && tip.sha !== intent.expectedTip) return moved;
  if (!landed && queue.length !== 1) return blocked;
  const opened = openRecordView(port, tip);
  if (!opened.ok) return blocked;
  const target = sourceTarget(reader, intent.source, opened.value);
  if (!target || target.cardVersion !== intent.cardVersion || target.stamp.spec !== original.stamp.spec
    || target.stamp.planVersion !== original.stamp.planVersion) return moved;
  const change = managedSourcePlan(landed ? { ...intent, expectedTip: tip.sha } : intent)(opened.value);
  if (landed ? !("unchanged" in change) : !("ops" in change)) return moved;
  const { generation } = writer;
  const operation = landed ? { action: "reconcile-source", n: entry.n, generation, tip: tip.sha } as const
    : { action: "sync", generation, tip: tip.sha } as const;
  const scope: RecordScope = { ...base, operation, preview: { entries: queue.map(row => row.entry) } };
  const key = digest([pin, text, { ...scope, selectionId: pin.originalTurn }]);
  return { ok: true, scope, operation, receipt: key } as const;
}

export async function runRecordSync(argv: readonly string[], readers?: RestartCatalogs) {
  try {
    if (!isDeepStrictEqual(argv, ["record", "sync"])) return blocked;
    const bound = await bindBoardInvocation("question", readers);
    if (!bound || bound.active.selectionId !== bound.pin.originalTurn || !bound.active.matchesRequest("record sync") || !bound.current()) return blocked;
    const read = () => recordQueue(bound.common, [bound.input.expectedOwn.source, CLAUDE_CODE_SOURCE]);
    const queue = read();
    if (!queue?.length) return blocked;
    if (queue.length === 1 && queue[0]?.entry.command === "field") {
      const intent = readFieldIntent(queue[0].entry.args);
      if (!intent || attemptedWriter(bound, queue[0].entry)?.stamp.spec !== intent.spec) return blocked;
      return await applyFieldRequest(bound, { action: "sync" }, queue[0].text);
    }
    const draft = await preview(bound, queue);
    if (!draft.ok) return draft;
    const current = () => bound.current() && isDeepStrictEqual(read(), queue);
    if (!(await bound.active.refresh()).ok || !current()) return blocked;
    const result = await runPairedExport(bound.input, draft.operation, async scope => {
      if (!isDeepStrictEqual(scope, draft.scope) || scope.selectionId !== bound.active.selectionId
        || !(await bound.active.refresh()).ok || !current() || !bound.consume(draft.receipt)) return blocked;
      return { ok: true, value: true };
    }, { ...bound.deps, current: bound.current });
    if (!result.ok) return "attemptedBy" in result ? { ...result, uncertain: true } as const : result;
    return result.attemptedBy && sameActor(result.attemptedBy, { ref: bound.input.expectedOwn, host: bound.holder.host })
      && result.value.kind === "synced" && result.value.sha && "pending" in result.value
      ? { ok: true, value: { ...result.value, kind: "synced" }, attemptedBy: result.attemptedBy } as const : blocked;
  } catch { return blocked; }
}

if (import.meta.main) {
  const result = await runRecordSync(Bun.argv.slice(2));
  console.log(JSON.stringify(result));
  if (!result.ok) process.exitCode = 1;
}
