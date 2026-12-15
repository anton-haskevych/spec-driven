import { realpathSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { stateDirIn } from "../../../../core/git";
import { isRecord } from "../../../../core/frontmatter";
import { parseJson } from "../../../../core/json";
import { reservationDocument, type ReservedWorker } from "../../../../crew/reservations-document";
import { readEntry } from "../../../../runtime/codex/managed-entry-intent";
import type { WorkerRun } from "../../../../crew/worker-authority";
import { LOCAL_CODEX } from "../../../../hooks/codex-scope";
import { terminalWord } from "../../../../launch/request";
import { sameSource, sameSession } from "../../../../runtime/identity";
import { type Sample, type Controller, type CrewRequest, type Checked } from "./crew-entry-control";

const token = (v: unknown): v is string => typeof v === "string" && v.trim() === v && terminalWord(v);
const digest = (v: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(v), "hex");

export function valid(sample: Sample, controller: Controller, spec: string | null) {
  const { current, caller, inputs, controllers, installations, version } = sample;
  const { owner, installation, cwd, common } = controller;
  const callers = inputs.snapshot.sessions.filter(s => sameSession(s.ref, owner.session));
  const callerRow = callers[0];
  const installed = installations.filter(i => sameSource(i.source, LOCAL_CODEX));
  return token(version) && sample.coverage === "complete"
    && inputs.snapshot.coverage.some(row => sameSource(row.source, LOCAL_CODEX) && row.state === "complete")
    && current.repository === common && current.spec === spec && current.runner === owner.user
    && isDeepStrictEqual(controllers, [current]) && isDeepStrictEqual(current.owner, owner) && isDeepStrictEqual(caller, owner)
    && sameSource(owner.session.source, LOCAL_CODEX) && isDeepStrictEqual(installed, [installation])
    && inputs.currentPath === cwd && callers.length === 1 && callerRow?.cwd === cwd && callerRow.status === "busy"
    && !callerRow.attention && !callerRow.parent && !callerRow.continuation
    && sample.run.overseer === undefined && (sample.run.spec ?? null) === spec && sample.state === sample.run.state
    && (sample.state === "paused" || sample.state === "running") && !sample.noLaunch;
}

export function policy(sample: Sample, request: CrewRequest) {
  const { inputs, current, run, projectShip, installations, checkouts, otherRuns, held, legacy, otherRepositoryReservations } = sample;
  const { state, ...details } = run;
  const record = inputs.plans.record;
  if (record.kind !== "read" || !record.live || record.view.tip.kind !== "at") return;
  const selected = checkouts.filter(c => request.choices.some(choice => choice.assignment.path === c.assignment.path));
  const target = request.spec ?? request.choices[0]?.target.spec;
  const ship = target ? inputs.nodes.get(target)?.meta.ship ?? projectShip : projectShip;
  return structuredClone({ current, details, projectShip, ship, installations, otherRuns, held,
    legacy: current.capacityScope?.epoch ? legacy.filter(job => job.repository === current.repository) : legacy,
    otherRepositoryReservations: current.capacityScope?.epoch ? [] : otherRepositoryReservations,
    base: [inputs.base.branch, inputs.base.sha], record: record.view.tip.sha, registry: sample.registry,
    checkouts: selected.map(({ assignment, clean, pr, deployGate }) => ({
      assignment, clean, pr, ...(deployGate !== undefined && { deployGate }),
    })) });
}

export function approval(controller: Controller, request: CrewRequest, checked: Checked) {
  const mode = request.mode ?? "hold";
  const answer = mode === "hold" ? "Yes, resume with holds" : "Yes, resume in auto";
  const key = digest([controller.binding, controller.origin, mode, checked, ...(controller.delivery ? [controller.delivery] : [])]);
  const entries = checked.chosen.map(({ target, assignment, host, hold, number }) =>
    JSON.stringify({ target, branch: assignment.branch, head: assignment.head, cwd: assignment.path, number, host, hold }));
  const question = [
    "Resume the " + (request.spec ?? "whole board") + " crew in " + mode + " mode for this scheduling pass?",
    ...(controller.delivery ? [
      "Delivery check only. One native reply and no phase work.",
      "Allow a separate archive and slot release only for the verified tool-free receipt.",
    ] : []),
    "Current reservations " + checked.remaining.length + ". Limits " + JSON.stringify(checked.pin.details.caps),
    ...entries,
    "Reply “" + answer + "” to approve this pass. Existing review, deployment and approval gates still apply.",
    "Crew check " + key,
  ].join("\n");
  return { question, answer };
}

export function confirmationFile(controller: Controller, expected: WorkerRun) {
  const key = digest([expected, controller.binding, controller.originalTurn, ...(controller.dispatch ? [controller.dispatch] : [])]);
  return stateDirIn(controller.common, "crew-confirm-" + key + ".json");
}

export function confirmation(controller: Controller, expected: WorkerRun, question: string, remaining: ReservedWorker[] = [],
  approvedPr?: unknown) {
  const file = confirmationFile(controller, expected);
  const text = JSON.stringify({ schema: 1, selectionId: controller.selectionId, question: digest(question),
    ...(remaining.length && { remaining }), ...(approvedPr ? { approvedPr } : {}) });
  return { file, text };
}

export function dispatchReceipt(controller: Controller, request: CrewRequest, checked: Checked) {
  const { expected, chosen, remaining, pin } = checked;
  if (controller.delivery || !controller.dispatch || !controller.enrolled?.(expected) || !controller.admissionCurrent
    || request.mode === "auto" || controller.selectionId !== controller.originalTurn || checked.state !== "running"
    || chosen.length !== 1 || !isDeepStrictEqual(chosen, request.choices)) return;
  const approvedPr = chosen[0]?.target.kind === "babysit" ? pin.checkouts[0]?.pr : undefined;
  const file = confirmationFile(controller, expected);
  const text = JSON.stringify({ schema: 2, selectionId: controller.selectionId, dispatch: controller.dispatch, version: checked.version, base: chosen[0]!.assignment.base,
    snapshot: digest([controller.binding, controller.origin, request.mode, checked]), ...(remaining.length && { remaining }), approvedPr });
  return { file, text };
}

export function selectedRequest(controller: Controller, { spec, mode }: CrewRequest) {
  const { executionPath, installation } = controller;
  const canonical = executionPath === join(installation.root, "skills/spec/SKILL.md");
  if (spec === null) return canonical && mode === undefined && controller.matchesRequest("oversee-crew");
  return (canonical || executionPath === join(installation.root, "skills/spec-oversee-crew/SKILL.md"))
    && controller.matchesRequest((canonical ? "oversee-crew " : "") + spec + (mode ? " " + mode : ""));
}

export function workerConfirmation(controller: Controller, request: CrewRequest, sample: Sample, machine: string,
  publication?: { head: string; originalTip: string }) {
  const { current: expected, version, state } = sample;
  const [choice] = request.choices;
  if ((request.action !== "confirm-resume" && request.action !== "run") || (request.mode !== undefined && request.mode !== "hold")
    || request.choices.length !== 1 || choice?.host !== "codex"
    || (choice.target.kind === "babysit" && (!request.spec || !controller.admissionCurrent || controller.delivery || publication))
    || (request.spec !== null && choice.target.spec !== request.spec) || (choice.target.kind === "execute" ? choice.hold : !choice.hold && (request.action !== "run" || !!request.mode))
    || choice.assignment.base.url !== controller.originUrl
    || (state !== "running" && !(state === "paused" && publication && request.action === "run")) || !valid(sample, controller, request.spec) || !token(controller.peerBinding)
    || !selectedRequest(controller, request)) return;
  const pin = policy(sample, request);
  if (!pin || pin.checkouts.length !== 1 || !pin.checkouts[0]?.clean) return;
  if (publication) {
    if (!pin.registry || pin.checkouts[0].assignment.head !== publication.head) return;
    // Reconstruct the dispatch snapshot without changing the live publication evidence.
    pin.checkouts[0].assignment.head = choice.assignment.head;
    pin.record = pin.registry.tip = publication.originalTip;
  }
  if (!isDeepStrictEqual(pin.checkouts[0].assignment, choice.assignment)) return;
  const marker = parseJson(readEntry(confirmationFile(controller, expected)) ?? "");
  const remaining = isRecord(marker) && "remaining" in marker
    ? reservationDocument(JSON.stringify({ schemaVersion: 1, workers: marker.remaining }), controller.common) : [];
  if (!remaining) return;
  const approvedPr = isRecord(marker) ? marker.approvedPr : undefined;
  if (choice.target.kind === "babysit") {
    const checkout = pin.checkouts[0];
    const live = checkout.pr;
    if (!live || !isRecord(approvedPr) || !choice.number || live.number !== choice.number
      || live.headRefOid !== choice.assignment.head || live.headRefName !== choice.assignment.branch
      || live.baseRefName !== choice.assignment.base.branch || live.baseRefOid !== choice.assignment.base.head
      || live.origin !== controller.originUrl || live.state !== "OPEN" || live.isDraft || live.crossRepository
      || live.checksHead !== live.headRefOid || live.deployment !== "clear" || approvedPr.url !== live.url) return;
    // Only the live sample can prove a verdict. Retain the original PR detail for the dispatch digest.
    Object.assign(checkout, { pr: approvedPr });
  } else if (approvedPr !== undefined) return;
  if (request.action === "run") {
    if (!isRecord(marker) || typeof marker.version !== "string" || (state !== "paused" && marker.version !== version)) return;
    return dispatchReceipt(controller, request, {
      expected, state: "running", version: marker.version, pin, chosen: [choice], remaining, machine: realpathSync(machine),
    });
  }
  const { question, answer } = approval(controller, request, {
    expected, state, version, pin, chosen: [choice], remaining, machine: realpathSync(machine),
  });
  if (!controller.matchesQuestion(question) || !controller.matchesAnswer(answer)) return;
  return confirmation(controller, expected, question, remaining, approvedPr);
}
