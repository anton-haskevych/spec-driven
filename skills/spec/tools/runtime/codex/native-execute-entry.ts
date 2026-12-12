import { fullCommit } from "../../core/commit";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import { readEntry, validOperation } from "./managed-entry-intent";
import type { bindNativeStep } from "./native-pickup";
import { entryOperation } from "./shared-handoff";

type Bound = Extract<Awaited<ReturnType<typeof bindNativeStep>>, { ok: true }>["value"];

export function pickupSource(saved: Record<string, unknown>) {
  const pin = saved.mode === "resume" && saved.execute === undefined ? saved.resume
    : saved.mode === "execute" && saved.resume === undefined && saved.orientationTurn === undefined ? saved.execute : undefined;
  if (!isRecord(pin) || typeof pin.originKey !== "string" || !pin.originKey) return;
  const { recordHead } = pin;
  const plan = pin.plan === "files" ? { kind: "files" } as const
    : pin.plan === "joined" && typeof recordHead === "string" && fullCommit(recordHead)
      ? { kind: "joined", recordHead } as const : undefined;
  if (plan) return { plan, originKey: pin.originKey };
}

export function nativeEntry({ base, native, origin, file }: Bound) {
  const saved = parseJson(readEntry(file) ?? "");
  if (!isRecord(saved) || !isRecord(saved.target) || typeof saved.target.head !== "string" || !fullCommit(saved.target.head)
    || readEntry(file + ".handoff") !== undefined) return;
  const source = pickupSource(saved);
  if (!source || source.originKey !== origin) return;
  const { plan } = source;
  const target = { ...base.target, head: saved.target.head, ...(saved.target.fresh === true && { fresh: true as const }) };
  const op = entryOperation({ ...base, target, runtime: "codex", plan }, saved, native);
  if (op && validOperation(op) && op.action === (saved.mode === "resume" ? "confirm" : "execute")) return { target, plan, op };
}
