import { lstatSync } from "node:fs";
import { changeIfUnchanged, readIfPresent } from "../../../claims/atomic-file";
import { stateDirIn } from "../../../core/git";
import { parseJson } from "../../../core/json";
import { isPlainObject } from "../../../record/document";
import { validTime, WINDOW_MS, type DecisionPorts, type Notice } from "./intervention";
import type { WorkerHandle } from "../../../crew/worker-ownership";

type Delivery = { kind: "send" | "recover"; started: number; file: string; intent: string; notice: Notice };
type Stage = Delivery | { kind: "held" | "reconcile" } | { kind: "waiting"; deadline: number } | { kind: "expired"; deadline: number; current(): boolean };
const uncertain = { kind: "reconcile" } as const;
const digest = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");

// The run file pins the generation and the machine census admits only runs and reservations in crew/.
export function runReceipt(handle: WorkerHandle, id: string) {
  const { repository, run, generation, target } = handle.reservation;
  const key = digest([repository, run, generation, target.spec, id]);
  const name = "decision-" + key + ".json";
  if (lstatSync(stateDirIn(repository, "crew", name), { throwIfNoEntry: false }))
    throw Error("reconcile prior decision receipt before sending");
  return stateDirIn(repository, "crew-" + name);
}

export function readReceipt(file: string) {
  const entry = lstatSync(file, { throwIfNoEntry: false });
  if (entry && (!entry.isFile() || entry.nlink !== 1)) throw Error("invalid crew receipt");
  return readIfPresent(file);
}

export function retire(file: string, prior: string) {
  const saved = parseJson(prior);
  if (isPlainObject(saved) && !saved.retired)
    changeIfUnchanged(file, prior, JSON.stringify({ ...saved, retired: true }));
  return uncertain;
}

export function stageNotice(file: string, scope: unknown, message: Omit<Notice, "id">, now: number): Stage {
  const prior = readReceipt(file);
  const id = digest([file, scope, message]);
  const notice = { ...message, id };
  if (!validTime(now)) return prior ? retire(file, prior) : uncertain;
  if (prior === undefined) {
    const intent = JSON.stringify({ id, started: now });
    return changeIfUnchanged(file, undefined, intent) ? { kind: "send", started: now, file, intent, notice } : uncertain;
  }
  const saved = parseJson(prior);
  if (!isPlainObject(saved) || saved.id !== id || typeof saved.started !== "number" || !validTime(saved.started)
    || saved.started > now) return retire(file, prior);
  const { started, at, deadline, seen } = saved;
  if (prior === JSON.stringify({ id, started })) return { kind: "recover", started, file, intent: prior, notice };
  if (typeof at !== "number" || !validTime(at) || at < started || typeof seen !== "number" || !validTime(seen)
    || seen < at || now < seen || deadline !== (message.windowMs ? at + WINDOW_MS : null)
    || prior !== JSON.stringify({ id, started, at, deadline, seen })) return retire(file, prior);
  if (typeof deadline !== "number") return { kind: "held" };
  const text = JSON.stringify({ id, started, at, deadline, seen: now });
  if (text !== prior && !changeIfUnchanged(file, prior, text)) return uncertain;
  if (now < deadline) return { kind: "waiting", deadline };
  return { kind: "expired", deadline, current: () => readReceipt(file) === text };
}

export async function deliver(stage: Delivery, ports: DecisionPorts) {
  const { file, intent, notice, started } = stage;
  const { id, windowMs } = notice;
  const result = stage.kind === "send" ? await ports.notify(structuredClone(notice)) : await ports.reconcile(id);
  const now = ports.now();
  if (!result || result.id !== id || !validTime(result.at) || !validTime(now) || result.at < started || result.at > now)
    return uncertain;
  const at = result.at;
  const deadline = windowMs ? at + WINDOW_MS : null;
  const text = JSON.stringify({ id, started, at, deadline, seen: now });
  if (!changeIfUnchanged(file, intent, text)) return uncertain;
  return deadline === null ? { kind: "held" } as const : { kind: "waiting", deadline } as const;
}
