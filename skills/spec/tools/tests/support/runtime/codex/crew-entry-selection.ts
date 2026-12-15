import { lstatSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { readIfPresent } from "../../../../claims/atomic-file";
import { stateDirIn } from "../../../../core/git";
import type { Result } from "../../../../core/result";
import { consistentTickEvidence } from "../../crew/managed-tick";
import { managedPicks, type ManagedOffer } from "../../../../crew/managed-tick-picks";
import { managedWorldReader, type ManagedWorldSample } from "../../crew/managed-world";
import type { ManagedChoice } from "../../crew/managed-world-offers";
import { reservationDocument, reservationOf, type ReservedWorker } from "../../../../crew/reservations-document";
import { workerAuthority, type ReadAuthority, type WorkerRun } from "../../../../crew/worker-authority";
import { terminalWord } from "../../../../launch/request";
import type { VerifyLease } from "../../../../workspaces/coordination";
import { sameSession, sameSource } from "../../../../runtime/identity";
import { policy, valid } from "./crew-confirmation";
import { receiptPath } from "./crew-delivery-receipt";
import type { scheduleWorld } from "./world-schedule";

export type Scheduler = Parameters<typeof scheduleWorld>[2];
export type Sample = ManagedWorldSample & { controllers: readonly WorkerRun[]; version: string; registry?: { identity: string; tip: string } };
type Transition = { expected: WorkerRun; version: string; state: "paused"; remaining: ReservedWorker[] };
export interface CrewEntryPorts extends Omit<Scheduler, "read" | "receiptOnly"> {
  delivery?: string;
  sharedMachineDir: string;
  read: ReadAuthority<Sample>;
  resumePaused(expected: Transition, verify: VerifyLease): Promise<Result<{ version: string }>>;
}

export interface CrewRequest {
  action: "resume" | "confirm-resume" | "run";
  spec: string | null;
  mode?: "hold" | "auto";
  choices: readonly ManagedChoice[];
}

export interface Controller {
  exclusive?: import("../../../../runtime/exclusive-writer").ExclusiveWriter;
  cwd: string;
  common: string;
  origin: string;
  originUrl: string;
  owner: WorkerRun["owner"];
  installation: Sample["installations"][number];
  dispatch?: string;
  enrolled?(run: WorkerRun): boolean;
  binding: string;
  delivery?: string;
  peerBinding?: string;
  originalTurn: string;
  selectionId: string;
  executionPath: string;
  admissionCurrent?(rows: ReservedWorker[], sample: Sample): boolean;
  matchesRequest(request: string): boolean;
  matchesQuestion(question: string): boolean;
  matchesAnswer(answer: string): boolean;
  current(): Promise<boolean>;
}

export const changed = { ok: false, reason: "Crew ownership, selection or current policy changed. Refresh the run before continuing." } as const;
export const token = (v: unknown): v is string => typeof v === "string" && terminalWord(v) && v.trim() === v;

export function reservations(common: string, expected: WorkerRun) {
  const dir = stateDirIn(common, "crew");
  const file = join(dir, "reservations.json");
  const folder = lstatSync(dir, { throwIfNoEntry: false });
  if (folder && !folder.isDirectory()) return;
  const info = lstatSync(file, { throwIfNoEntry: false });
  if (!info) return lstatSync(receiptPath(common), { throwIfNoEntry: false }) ? undefined : [];
  if (!info.isFile()) return;
  const rows = reservationDocument(readIfPresent(file) ?? "", common);
  if (rows?.every(worker => {
    const r = reservationOf(worker);
    return r.run !== expected.run || (r.generation === expected.generation && (expected.spec === null || r.target.spec === expected.spec));
  })) return rows;
}

function plan(request: CrewRequest, sample: Sample, offers: ManagedOffer[]) {
  const chosen: ManagedChoice[] = [];
  for (const offer of offers) {
    const { source, target } = offer.request;
    const choice = request.choices.find(c => isDeepStrictEqual(c.target, target));
    if (!choice || (source.runtime === "codex" && target.kind === "execute" && offer.hold)) return;
    if (target.kind === "babysit" && !offer.hold) {
      const ship = sample.inputs.nodes.get(target.spec)?.meta.ship ?? sample.projectShip;
      const pr = sample.checkouts.find(c => c.assignment.path === choice.assignment.path)?.pr;
      const enrolled = request.action === "run" && !request.mode && ship === "auto" && offer.request.heldPr?.auto;
      if ((!enrolled && request.mode !== "auto") || choice.hold || !pr || (ship !== "auto"
        && !(pr.review === "approved" && pr.reviewedHead === choice.assignment.head))) return;
    }
    chosen.push({ ...choice, host: source.runtime, hold: offer.hold });
  }
  return chosen;
}

export async function inspect(request: CrewRequest, ports: CrewEntryPorts, controller: Controller, verify: VerifyLease) {
  const nonce = crypto.randomUUID();
  const read = await ports.read(nonce, verify);
  if (!read.ok || read.value.sample !== nonce || !valid(read.value, controller, request.spec)) return;
  const expected = structuredClone(read.value.current);
  const workers = reservations(controller.common, expected);
  if (!workers || (controller.delivery && workers.length > 1)) return;
  const chosen: ManagedChoice[] = [];
  let sample: Sample | undefined;
  const fresh = managedWorldReader(request.choices, async (key, lease) => {
    const result = await ports.read(key, lease);
    if (!result.ok || !valid(result.value, controller, request.spec) || result.value.version !== read.value.version) return changed;
    sample = result.value;
    return result;
  });
  const check = workerAuthority(expected, fresh, (evidence, capacity) => {
    if (!sample || !consistentTickEvidence(evidence)) return changed;
    const { world } = evidence;
    const picks = managedPicks({ ...world, run: { ...world.run, state: "running" } }, capacity, workers.map(reservationOf), expected.owner.machine);
    if (!picks.ok) return changed;
    const eligible = plan(request, sample, picks.value);
    if (!eligible) return changed;
    chosen.push(...eligible);
    return { ok: true, value: true };
  });
  const verified = await check(verify);
  if (!verified.ok || !sample || !await controller.current() || !verify().ok || !valid(sample, controller, request.spec)
    || !isDeepStrictEqual(expected, sample.current)
    || !isDeepStrictEqual(workers, reservations(controller.common, expected))) return;
  const pin = policy(sample, request);
  if (!pin) return;
  const remaining = workers.filter(w => reservationOf(w).run === expected.run);
  if (chosen.length && ((controller.delivery && workers.length) || (controller.admissionCurrent
    && !controller.admissionCurrent(workers, sample)))) return;
  return { expected, state: sample.state, version: sample.version, pin, chosen, remaining,
    machine: realpathSync(ports.sharedMachineDir) };
}

export type Checked = NonNullable<Awaited<ReturnType<typeof inspect>>>;

export type ReservationHold = { kind: "reconcile"; capacity: "hold"; attempts: []; remaining: ReservedWorker[] };

export function reservedChoice(request: CrewRequest, checked: Checked, controller: Controller): Result<ReservationHold> {
  const [choice] = request.choices;
  const { remaining, expected, pin } = checked;
  const [worker] = remaining;
  if (request.action !== "resume" || (request.mode ?? "hold") !== "hold" || checked.state !== "running"
    || request.choices.length !== 1 || choice?.host !== "codex" || choice.target.kind !== "execute"
    || choice.hold || choice.number !== undefined || remaining.length !== 1 || !worker
    || !pin.registry?.identity || pin.registry.tip !== pin.record) return changed;
  if (worker.state !== "outcome-unknown" && !(worker.state === "owned" && controller.delivery)) return changed;
  const r = reservationOf(worker);
  const session = "handle" in worker ? worker.handle.session : worker.session;
  if (r.machine !== expected.owner.machine || r.user !== expected.owner.user
    || !sameSource(r.source, controller.installation.source) || r.revision !== controller.installation.revision
    || (session && sameSession(session, expected.owner.session))
    || !isDeepStrictEqual(r.target, choice.target) || r.cwd !== choice.assignment.path
    || pin.checkouts.length !== 1 || !isDeepStrictEqual(pin.checkouts[0]?.assignment, choice.assignment)) return changed;
  return { ok: true, value: { kind: "reconcile", capacity: "hold", attempts: [], remaining } };
}
