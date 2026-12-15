import { realpathSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { createExclusive } from "../../../../claims/atomic-file";
import { gitAt, gitCommonDir } from "../../../../core/git";
import type { Result } from "../../../../core/result";
import type { Runner } from "../../../../core/run";
import { reservationOf, targetKey, type ReservedWorker } from "../../../../crew/reservations-document";
import type { DecisionReport } from "../../crew/intervention";
import { handleDecisions } from "../../crew/managed-decisions";
import { managedWorldReader } from "../../crew/managed-world";
import { SPEC_NAME } from "../../../../launch/title";
import { withWorkspaceLease } from "../../../../workspaces/coordination";
import { recordDeliveryIntent } from "./crew-delivery-receipt";
import { approval, confirmation, dispatchReceipt, policy, selectedRequest, valid } from "./crew-confirmation";
import { changed, inspect, reservations, reservedChoice, token,
  type Checked, type Controller, type CrewEntryPorts, type CrewRequest, type ReservationHold, type Scheduler } from "./crew-entry-selection";
import { scheduleWorld } from "./world-schedule";

export { confirmationFile, policy, workerConfirmation } from "./crew-confirmation";
export type { Checked, Controller, CrewEntryPorts, CrewRequest, Sample } from "./crew-entry-selection";

const interrupted = { ok: false, reason: "Preserve worker reservations and reconcile the attempted crew operation before continuing." } as const;

type Attempts = Extract<Awaited<ReturnType<typeof scheduleWorld>>, { ok: true }>["value"];
type Outcome = ReservationHold
  | { kind: "question"; question: string; remaining: ReservedWorker[] }
  | { kind: "scheduled" | "reconcile" | "blocked"; attempts: Attempts; remaining: ReservedWorker[]; decisions?: DecisionReport[] };

export async function controlCrew(input: CrewRequest, ports: CrewEntryPorts, controller: Controller, runner: Runner): Promise<Result<Outcome>> {
  let attempted = false;
  try {
    const request = structuredClone(input);
    const { spec, mode, action } = request;
    const { cwd, common, originalTurn, selectionId } = controller;
    if (spec === null && (!controller.admissionCurrent || controller.delivery || mode !== undefined
      || request.choices.length !== 1 || request.choices[0]?.target.kind !== "execute" || request.choices[0].host !== "codex")) return changed;
    if ((spec !== null && (typeof spec !== "string" || !SPEC_NAME.test(spec))) || (mode !== undefined && mode !== "hold" && mode !== "auto")
      || !token(originalTurn) || !token(selectionId) || !token(controller.binding) || !token(controller.origin)
      || (action !== "resume" && action !== "confirm-resume" && action !== "run") || (action !== "confirm-resume") !== (originalTurn === selectionId)
      || !Array.isArray(request.choices) || request.choices.some(c => (spec !== null && c.target.spec !== spec) || typeof c.hold !== "boolean"
        || c.assignment.base.url !== controller.originUrl)
      || new Set(request.choices.map(c => targetKey(c.target))).size !== request.choices.length) return changed;
    if (!selectedRequest(controller, request)) return changed;
    request.choices = request.choices.map(c => c.target.kind === "babysit" && mode !== "auto" && (action !== "run" || mode === "hold") ? { ...c, hold: true } : c);
    const result = await withWorkspaceLease<Checked | ReservationHold>(cwd, runner, async verify => {
      const dir = gitCommonDir(gitAt(cwd, runner));
      if (!dir.ok || realpathSync(dir.value) !== common) return changed;
      const checked = await inspect(request, ports, controller, verify);
      if (!checked) return changed;
      if (request.choices.length && !checked.chosen.length) return reservedChoice(request, checked, controller);
      if (action === "resume") return { ok: true, value: checked };
      if (action === "run") {
        const receipt = dispatchReceipt(controller, request, checked);
        if (!receipt || !verify().ok || !createExclusive(receipt.file, receipt.text, crypto.randomUUID())) return changed;
        return { ok: true, value: checked };
      }
      const { question, answer } = approval(controller, request, checked);
      if (!controller.matchesQuestion(question) || !controller.matchesAnswer(answer)) return changed;
      const approvedPr = controller.admissionCurrent && checked.chosen.length === 1 && checked.chosen[0]?.target.kind === "babysit"
        ? checked.pin.checkouts[0]?.pr : undefined;
      const marker = confirmation(controller, checked.expected, question, checked.remaining, approvedPr);
      if (!verify().ok || !createExclusive(marker.file, marker.text, crypto.randomUUID())) return changed;
      if (checked.state === "running") return { ok: true, value: checked };
      const { expected, version, remaining } = checked;
      attempted = true;
      const resumed = await ports.resumePaused(structuredClone({ expected, version, remaining, state: "paused" }), verify);
      if (!resumed.ok || resumed.value.version === version || !verify().ok) return interrupted;
      const latest = await inspect(request, ports, controller, verify);
      if (!latest || !isDeepStrictEqual(latest, { ...checked, state: "running", version: resumed.value.version })) return interrupted;
      return { ok: true, value: latest };
    });
    if (!result.ok) return attempted ? interrupted : changed;
    const checked = result.value;
    if ("kind" in checked) return { ok: true, value: checked };
    if (action === "resume") return { ok: true, value: {
      kind: "question", question: approval(controller, request, checked).question, remaining: checked.remaining,
    } } as const;
    attempted = true;
    return await scheduleConfirmed({ request, ports, controller, runner }, checked);
  } catch { return attempted ? interrupted : changed; }
}

interface Pass {
  request: CrewRequest;
  ports: CrewEntryPorts;
  controller: Controller;
  runner: Runner;
}

async function scheduleConfirmed(pass: Pass, checked: Checked): Promise<Result<Outcome>> {
  const { request, ports, controller, runner } = pass;
  const { cwd, common } = controller;
  const { spec } = request;
  const { expected, chosen, pin } = checked;
  const context = { projectDir: cwd, runner, expected, sharedMachineDir: checked.machine };
  const read: Scheduler["read"] = async (nonce, verify, target) => {
    const sample = await ports.read(nonce, verify, target);
    if (!sample.ok || sample.value.sample !== nonce || !valid(sample.value, controller, spec) || sample.value.state !== "running"
      || sample.value.version !== checked.version || !isDeepStrictEqual(pin, policy(sample.value, request))
      || !await controller.current() || !verify().ok) return changed;
    const live = reservations(common, expected);
    if (!live || checked.remaining.some(old => !live.some(row => isDeepStrictEqual(row, old)))) return changed;
    if (target && controller.admissionCurrent && !live.some(w => targetKey(reservationOf(w).target) === targetKey(target.target))
      && (!isDeepStrictEqual(live, checked.remaining) || !controller.admissionCurrent(live, sample.value))) return changed;
    return sample;
  };
  const { codex } = ports;
  const marker = controller.delivery && confirmation(controller, expected, approval(controller, request, checked).question);
  const scheduled = await scheduleWorld(context, chosen, {
    read, launch: ports.launch, receiptOnly: !!marker, observers: marker ? undefined : ports.observers,
    codex: !marker ? codex : {
      get source() { return codex.source; },
      cancel: codex.cancel,
      request(call, signal) {
        if (call.method === "turn/start" && !recordDeliveryIntent(controller, request, checked.machine, pin, marker, call))
          return Promise.resolve(interrupted);
        return codex.request(call, signal);
      },
    },
  });
  if (!scheduled.ok) return interrupted;
  const result = await readback(pass, checked, scheduled.value);
  if (!result.ok || result.value.kind !== "scheduled" || marker || !ports.decisions) return result;
  const decisions = await handleDecisions(context, {
    read: managedWorldReader(chosen, read), observers: ports.observers, decisions: ports.decisions,
  }, scheduled.check);
  return { ok: true, value: { ...result.value, decisions } };
}

async function readback(pass: Pass, checked: Checked, attempts: Attempts): Promise<Result<Outcome>> {
  const { request, ports, controller, runner } = pass;
  const { cwd, common } = controller;
  const { spec } = request;
  const { expected, pin } = checked;
  let drift = false;
  const remaining = await withWorkspaceLease<ReservedWorker[]>(cwd, runner, async verify => {
    const nonce = crypto.randomUUID();
    const fresh = await ports.read(nonce, verify);
    if (!fresh.ok || fresh.value.sample !== nonce || !valid(fresh.value, controller, spec)
      || !isDeepStrictEqual(expected, fresh.value.current) || !await controller.current() || !verify().ok) return interrupted;
    const rows = reservations(common, expected);
    if (!rows || checked.remaining.some(old => !rows.some(row => isDeepStrictEqual(old, row)))) return interrupted;
    drift = fresh.value.version !== checked.version || fresh.value.state !== "running"
      || !isDeepStrictEqual(pin, policy(fresh.value, request));
    return { ok: true, value: rows.filter(row => reservationOf(row).run === expected.run) };
  });
  if (!remaining.ok) return interrupted;
  const uncertain = drift || attempts.some(a => a.state === "unconfirmed" || a.state === "outcome-unknown")
    || remaining.value.some(worker => worker.state !== "owned");
  const blocked = attempts.some(a => a.state === "refused" || a.state === "not-created");
  return { ok: true, value: { kind: uncertain ? "reconcile" : blocked ? "blocked" : "scheduled", attempts, remaining: remaining.value } };
}
