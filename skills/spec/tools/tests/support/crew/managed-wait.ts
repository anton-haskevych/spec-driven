import { isDeepStrictEqual } from "node:util";
import type { Result } from "../../../core/result";
import { pollUntil, type Polled, type PollOptions } from "../../../pr/babysit/poll";
import type { CrewCheck } from "./managed-check";
import { managedCheck, type ManagedCheckPorts, type ManagedTickContext } from "./managed-tick";
import { reservationOf } from "../../../crew/reservations-document";

export async function managedWait(input: ManagedTickContext, ports: ManagedCheckPorts,
  options: PollOptions): Promise<Result<Polled<CrewCheck>>> {
  const { intervalMs, timeoutMs } = options;
  if (!Number.isSafeInteger(intervalMs) || intervalMs <= 0 || !Number.isSafeInteger(timeoutMs) || timeoutMs < 0)
    return { ok: false, reason: "invalid crew wait duration" };
  const ctx = { ...input, expected: structuredClone(input.expected) };
  let initial: CrewCheck | undefined;
  const poll = async (): Promise<Result<CrewCheck>> => {
    const result = await managedCheck(ctx, ports);
    if (!result.ok) return result;
    const current = result.value;
    initial ??= current;
    if (initial.workers.some(old => !current.workers.some(row =>
      isDeepStrictEqual(reservationOf(row.worker), reservationOf(old.worker)))))
      return { ok: false, reason: "crew worker changed during wait; reconcile before continuing" };
    return result;
  };
  const { value, settled } = await pollUntil(poll,
    result => !result.ok || result.value.kind !== "wait" || !isDeepStrictEqual(initial, result.value), options);
  return value.ok ? { ok: true, value: { value: value.value, settled } } : value;
}
