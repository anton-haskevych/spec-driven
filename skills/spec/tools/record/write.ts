import { landOnRef, type FileChange, type RefEdit, type Tip } from "../core/land-on-ref";
import { mergePatch, serializeDoc } from "./document";
import { BOARD_LAYOUT, META_PATH, OLDER_PLUGIN } from "./layout";
import { planWrites, type Conflict, type RecordOp, type Validate } from "./plan-writes";
import type { RecordPort } from "./ref";
import { openRecordView, readRecordSnapshot, recordLayout, type RecordView } from "./view";

export type RecordPlan = (view: RecordView) => Planned | Refusal | { unchanged: true };

interface Planned {
  ops: RecordOp[];
  alongside?: RecordOp[];
  message?: string;
  // It fits, and has to wait until something on the board ends. People here see it meanwhile.
  hold?: string;
  // What its author should hear about it once it is there.
  said?: Said[];
}

export interface Said { spec: string; phase?: string; text: string }

// `waits`: nothing is wrong with the change. It is tried again until what holds it ends.
interface Refusal {
  refused: string;
  waits?: true;
  // Nothing that still waits on this computer could change it.
  final?: true;
  // Documents that this change was to make and somebody else made. What was saved later was meant for its own ones.
  taken?: string[];
}

type Interrupted = { kind: "failed"; reason: string } | { kind: "offline"; reason: string };
type Stopped = { kind: "unchanged" } | { kind: "refused"; reason: string; waits?: true } | Conflict | { kind: "invalid"; problems: string[] } | Interrupted;
type Prepared = ReturnType<RecordPlan> | Interrupted;
export type PreparedPlan = (view: RecordView) => Prepared | Promise<Prepared>;

export type StoreWrite = { kind: "landed"; tip: string; versions: Record<string, string> } | Stopped;

export interface WriteOptions {
  snapshot?: true;
  validate: Validate;
  // Above the usual op limit, for a write that must land whole.
  maxOps?: number;
  pause?: (ms: number) => Promise<void>;
}

const DEFAULT_MESSAGE = "record: write";

export async function writeRecord(port: RecordPort, plan: PreparedPlan, options: WriteOptions): Promise<StoreWrite> {
  const began = Date.now();
  const landing = await landOnRef<Record<string, string>, Stopped>(port, (tip) => planEdit(port, tip, plan, options), {
    name: "the board's record",
    pause: options.pause ?? port.retryPause,
  });
  if (landing.kind === "landed") {
    port.landed?.(landing.sha, began);
    return { kind: "landed", tip: landing.sha, versions: landing.landed };
  }
  return landing.kind === "stopped" ? landing.outcome : landing;
}

async function planEdit(port: RecordPort, tip: Tip, plan: PreparedPlan, { validate, maxOps, snapshot }: WriteOptions): Promise<RefEdit<Record<string, string>, Stopped>> {
  const view = snapshot && tip.kind === "at" ? readRecordSnapshot(port, tip.sha) : openRecordView(port, tip);
  if (!view.ok) return stop({ kind: "failed", reason: view.reason });
  const layout = recordLayout(view.value);
  if (layout === undefined && view.value.version(META_PATH) !== undefined) return stop({ kind: "refused", reason: "unreadable board layout" });
  if (layout !== undefined && layout > BOARD_LAYOUT) return stop({ kind: "refused", reason: OLDER_PLUGIN });

  const intent = await plan(view.value);
  if ("kind" in intent) return stop(intent);
  if ("refused" in intent) return stop({ kind: "refused", reason: intent.refused, ...(intent.waits && { waits: intent.waits }) });
  if ("unchanged" in intent) return stop({ kind: "unchanged" });
  const planned = planWrites(view.value, intent.ops, validate, intent.alongside, maxOps);
  if (planned.kind !== "planned") return stop(planned);
  if (planned.changes.length === 0) return stop({ kind: "unchanged" });
  return { kind: "commit", changes: withBoardLayout(planned.changes, view.value), message: intent.message ?? DEFAULT_MESSAGE, landed: planned.versions };
}

// The first write of this version raises the layout. That is what stops an older plugin.
export function withBoardLayout(changes: FileChange[], view: RecordView): FileChange[] {
  return recordLayout(view) === BOARD_LAYOUT ? changes : [{ path: META_PATH, text: serializeDoc(mergePatch(view.doc(META_PATH), { layout: BOARD_LAYOUT })) }, ...changes];
}

function stop(outcome: Stopped): RefEdit<Record<string, string>, Stopped> {
  return { kind: "stop", outcome };
}
