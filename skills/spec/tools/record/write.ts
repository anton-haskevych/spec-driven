import { landOnRef, type FileChange, type RefEdit, type Tip } from "../core/land-on-ref";
import { mergePatch, serializeDoc } from "./document";
import { boardRefusal, type BoardBinding } from "../sessions/board-writer";
import { META_PATH, RECORD_LAYOUT, REVISION_LAYOUT } from "./layout";
import { planWrites, type Conflict, type RecordOp, type Validate } from "./plan-writes";
import type { RecordPort } from "./ref";
import { openRecordView, readRecordSnapshot, recordLayout, type RecordView } from "./view";

export type RecordPlan = (view: RecordView) => { ops: RecordOp[]; alongside?: RecordOp[]; message?: string } | Refusal | { unchanged: true };

// `waits`: nothing is wrong with the change. It is tried again until what holds it ends.
interface Refusal {
  refused: string;
  waits?: true;
}

type Interrupted = { kind: "failed"; reason: string } | { kind: "offline"; reason: string };
type Stopped = { kind: "unchanged" } | { kind: "refused"; reason: string; waits?: true } | Conflict | { kind: "invalid"; problems: string[] } | Interrupted;
export type PreparedPlan = (view: RecordView) => ReturnType<RecordPlan> | Interrupted;

// `offline` never reaches a caller as is: the outbox turns it into `queued`.
export type StoreWrite = { kind: "landed"; tip: string; versions: Record<string, string> } | Stopped;

export interface WriteOptions extends BoardBinding {
  planRevision?: true;
  snapshot?: true;
  validate: Validate;
  // Above the usual op limit, for a write that must land whole.
  maxOps?: number;
  pause?: (ms: number) => Promise<void>;
}

export const OLDER_PLUGIN = "record: this plugin is older than the board's layout; update it";
const DEFAULT_MESSAGE = "record: write";

export async function writeRecord(port: RecordPort, plan: PreparedPlan, options: WriteOptions): Promise<StoreWrite> {
  const began = Date.now();
  const landing = await landOnRef<Record<string, string>, Stopped>(port, (tip) => planEdit(port, tip, plan, options), {
    name: "the board's record",
    beforePush: () => boardRefusal(options),
    pause: options.pause ?? port.retryPause,
  });
  if (landing.kind === "landed") {
    port.landed?.(landing.sha, began);
    return { kind: "landed", tip: landing.sha, versions: landing.landed };
  }
  return landing.kind === "stopped" ? landing.outcome : landing;
}

function planEdit(port: RecordPort, tip: Tip, plan: PreparedPlan, { validate, maxOps, planRevision, snapshot }: WriteOptions): RefEdit<Record<string, string>, Stopped> {
  const view = snapshot && tip.kind === "at" ? readRecordSnapshot(port, tip.sha) : openRecordView(port, tip);
  if (!view.ok) return stop({ kind: "failed", reason: view.reason });
  const layout = recordLayout(view.value);
  if (layout === undefined && view.value.version(META_PATH) !== undefined) return stop({ kind: "refused", reason: "unreadable board layout" });
  if (layout !== undefined && layout > RECORD_LAYOUT) return stop({ kind: "refused", reason: OLDER_PLUGIN });

  const intent = plan(view.value);
  if ("kind" in intent) return stop(intent);
  if ("refused" in intent) return stop({ kind: "refused", reason: intent.refused, ...(intent.waits && { waits: intent.waits }) });
  if ("unchanged" in intent) return stop({ kind: "unchanged" });
  const planned = planWrites(view.value, intent.ops, validate, intent.alongside, maxOps);
  if (planned.kind !== "planned") return stop(planned);
  if (planned.changes.length === 0) return stop({ kind: "unchanged" });
  const changes = planRevision ? [{ path: META_PATH, text: serializeDoc(mergePatch(view.value.doc(META_PATH), { layout: REVISION_LAYOUT, planRevisions: 1 })) }, ...planned.changes]
    : withMeta(planned.changes, layout, view.value);
  return { kind: "commit", changes, message: intent.message ?? DEFAULT_MESSAGE, landed: planned.versions };
}

export const withBoardLayout = (changes: FileChange[], view: RecordView): FileChange[] => withMeta(changes, recordLayout(view), view);

// Raising the layout is what makes an older plugin stop writing to homes this one no longer reads.
function withMeta(changes: FileChange[], layout: number | undefined, view: RecordView): FileChange[] {
  return layout === RECORD_LAYOUT ? changes : [{ path: META_PATH, text: serializeDoc(mergePatch(view.doc(META_PATH), { layout: RECORD_LAYOUT })) }, ...changes];
}

function stop(outcome: Stopped): RefEdit<Record<string, string>, Stopped> {
  return { kind: "stop", outcome };
}
