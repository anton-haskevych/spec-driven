import { readdirSync } from "node:fs";
import { join } from "node:path";
import { gitAt, stateDirIn } from "../../core/git";
import { parseJson } from "../../core/json";
import { isRecord } from "../../core/frontmatter";
import { readEntry } from "./managed-entry-intent";
import type { WorkerRun } from "../../crew/worker-authority";
import { joinedPrCheckout } from "./joined-pr";
import { isDeepStrictEqual } from "node:util";
import { buildRuntimeBoard } from "../../board/runtime-board";
import { loadRuntimeBoardInputs, type RuntimeBoardInputs } from "../../board/load";
import { machineIndex } from "../../crew/machine-index";
import { participant } from "../../crew/machine-participants";
import { managedCheck, type ManagedTickContext } from "../../crew/managed-tick";
import { managedWorldReader } from "../../crew/managed-world";
import type { ManagedChoice } from "../../crew/managed-world-offers";
import { reservationOf, type ReservedWorker } from "../../crew/reservations-document";
import { baseSettings } from "../../launch/pr-policy";
import { loadSettings } from "../../playbook/settings";
import { specLayout } from "../../pr/groups";
import { withWorkspaceLease } from "../../workspaces/coordination";
import type { Controller } from "./crew-entry-control";
import { registeredCrewStatus, type CrewStatusPorts } from "./crew-status";
import { crewBoardReader, pending, singleRun, workerCheckout, type CrewWorkerAuthority } from "./crew-worker-read";
import { confirmationFile } from "./crew-confirmation";
import { ownedDispatch } from "./worker-dispatch";
import { priorDispatchesClosed, reconcileArchived } from "./joined-close";
import type { JoinedCrewPorts } from "./joined-crew";
import { observeWorker } from "./worker-observe";
import { pendingEvidence } from "./worker-trial";
import { connectPickup } from "./pickup-native";

function candidates(inputs: RuntimeBoardInputs, scope: string | null, controller: Controller, auto: boolean) {
  const { owner } = controller;
  const ready = buildRuntimeBoard(inputs, new Date(), owner.user, owner.session).lanes.ready;
  const targets = ready.flatMap(row => row.next === "execute" && row.phase ? [{ spec: row.spec, id: row.phase }] : []);
  for (const worker of participant(controller.common)?.workers ?? []) {
    const { target } = reservationOf(worker);
    if (target.kind === "execute") targets.push(target);
  }
  const specs = scope === null ? [...new Set(targets.map(t => t.spec))] : [scope];
  return specs.flatMap(spec => placements(inputs, spec, controller, { phases: new Set(targets.filter(t => t.spec === spec).map(t => t.id)), named: scope !== null, auto }));
}

function placements(inputs: RuntimeBoardInputs, spec: string, controller: Controller, selection: { phases: Set<string>; named: boolean; auto: boolean }) {
  const state = inputs.states.get(spec);
  const plan = inputs.plans.joined(spec);
  if (!state || !plan) return [];
  const url = controller.originUrl;
  const choices: ManagedChoice[] = [];
  const base = { url, branch: inputs.base.branch, head: inputs.base.sha };
  for (const [group, { branch, phases }] of specLayout(state, plan.spec.specBranch).groups) {
    const trees = inputs.worktrees.filter(t => t.branch === branch && !t.isMain);
    const [tree] = trees;
    if (trees.length !== 1 || !tree) continue;
    const assignment = { base, branch, head: tree.head, path: tree.path };
    if (selection.named && phases.length && phases.every(p => p.done && p.code)) {
      const doc = inputs.plans.prs(spec)?.find(d => d.group === group);
      if (doc?.number && doc.branch === branch && doc.headRefOid === tree.head && (doc.state === "open" || doc.state === "green"))
        choices.push({ assignment, owner: plan.spec.owner ?? null, hold: !selection.auto, host: "codex", number: doc.number,
          target: { kind: "babysit", spec, id: group } });
    }
    for (const phase of phases) {
      if (selection.phases.has(phase.id) && !phase.done && phase.code) choices.push({ assignment, owner: plan.spec.owner ?? null, hold: false,
        host: "codex", target: { kind: "execute", spec, id: phase.id } });
    }
  }
  return choices;
}

export function dispatchFor(controller: Controller, run: WorkerRun, row: ReservedWorker) {
  const worker = row.state === "owned" ? row.handle : row.state === "outcome-unknown" && row.session
    ? { reservation: row.reservation, session: row.session } : undefined;
  if (!worker || worker.reservation.generation !== run.generation) return;
  const dir = stateDirIn(controller.common);
  const matches: string[] = [];
  for (const name of readdirSync(dir)) {
    if (!/^crew-confirm-[a-f0-9]{64}\.json$/.test(name)) continue;
    const file = join(dir, name);
    if (!ownedDispatch(file, worker)) continue;
    const saved = parseJson(readEntry(file) ?? "");
    if (!isRecord(saved) || saved.schema !== 2 || typeof saved.dispatch !== "string"
      || confirmationFile({ ...controller, dispatch: saved.dispatch }, run) !== file) return;
    matches.push(saved.dispatch);
  }
  return matches.length === 1 ? matches[0] : undefined;
}

function joinedSample(controller: Controller, authority: CrewWorkerAuthority, context: {
  ports: JoinedCrewPorts; board: () => ReturnType<typeof loadRuntimeBoardInputs>; choices: ManagedChoice[]; spec: string | null;
}) {
  const { ports, board, choices, spec } = context;
  const { runner, cwd } = ports.machine;
  return crewBoardReader(controller, spec, authority, {
    board, executionShipInBrief: true, run: () => singleRun(cwd, runner, spec),
    projectShip: () => loadSettings(cwd).pr.ship ?? null,
    async checkouts(inputs) {
      const checkouts = [];
      for (const choice of choices) {
        const checkout = choice.target.kind === "babysit" ? await joinedPrCheckout(choice, inputs, { controller, runner, pr: ports.pr })
          : workerCheckout(cwd, runner, choice, controller.installation, inputs);
        if (checkout) checkouts.push(checkout);
      }
      return [...new Map(checkouts.map(tree => [tree.assignment.path, tree])).values()];
    },
  });
}

export async function selectJoined(spec: string | null, controller: Controller, authority: CrewWorkerAuthority,
  context: { ports: JoinedCrewPorts; status: boolean; hold?: boolean; endpoint: string; check?: { spec: string; id: string } }) {
  const { ports, status, endpoint } = context;
  const { cwd, runner, native } = ports.machine;
  const board = () => loadRuntimeBoardInputs(cwd, { local: false }, ports.board);
  const first = await board();
  if (!first.ok) return first;
  const settings = spec && !context.hold && baseSettings(gitAt(cwd, runner), first.value.base.sha);
  const auto = !!spec && !!settings && (first.value.plans.joined(spec)?.spec.ship ?? settings.pr.ship) === "auto";
  const choices = candidates(first.value, spec, controller, auto);
  const sample = joinedSample(controller, authority, { ports, board, choices, spec });
  const initial = await withWorkspaceLease(cwd, runner, verify => sample(crypto.randomUUID(), verify));
  if (!initial.ok || !await controller.current()) return pending;
  const expected = initial.value.current;
  const read = managedWorldReader(choices, sample);
  const ctx = { expected, runner, projectDir: cwd, sharedMachineDir: authority.sharedMachineDir };
  if (status) {
    const observed = await statusOf(ctx, { choices, read: sample, capacity: ports.machine.observation }, controller, endpoint);
    if (!observed.ok || !await controller.current()) return pending;
    return { ok: true, value: { check: observed.value } } as const;
  }
  if (initial.value.state === "paused" && !ports.shutdown && !ports.writerGeneration) return pending;
  const rows = participant(controller.common)?.workers;
  if (!rows || expected.repository !== native.common) return pending;
  if (!rows.length && !await reconcileEmpty(ctx, controller)) return pending;
  const uncertain = rows.filter(w => w.state !== "owned");
  if (uncertain.length > 1 || (!uncertain.length && !priorDispatchesClosed(controller.common, rows))) return pending;
  const check = await managedCheck(ctx, { read });
  if (!check.ok || !await controller.current()) return pending;
  if (!isDeepStrictEqual(check.value.workers.map(r => r.worker), rows)) return pending;
  const selectedRows = rows.filter(row => {
    const { target } = reservationOf(row);
    return context.check?.spec === target.spec && context.check.id === target.id;
  });
  if (context.check && (selectedRows.length !== 1 || (uncertain.length && selectedRows[0] !== uncertain[0]))) return pending;
  const follow = controller.exclusive || ports.shutdown || !check.value.offers.length;
  const worker = uncertain[0] ?? selectedRows[0] ?? (follow ? rows.at(-1) : undefined);
  controller.dispatch = worker ? dispatchFor(controller, expected, worker) : crypto.randomUUID();
  if (!controller.dispatch) return pending;
  const peers = rows.flatMap(row => row !== worker && row.state === "owned" ? [row.handle] : []);
  if (worker?.state === "owned" && worker.handle.reservation.target.kind === "execute" && (ports.decisions || ports.shutdown || ports.writerGeneration))
    return { ok: true, value: { handle: worker.handle, peers, ctx, board, inputs: initial.value.inputs } } as const;
  if (worker?.state === "owned" && worker.handle.reservation.heldPr && (ports.simulation || worker.handle.reservation.heldPr.auto))
    return { ok: true, value: { sitter: worker.handle, ctx, board, inputs: initial.value.inputs } } as const;
  const row = check.value.workers.find(r => isDeepStrictEqual(r.worker, worker));
  const selected = row ? reservationOf(row.worker) : check.value.offers[0]?.request;
  const choice = choices.find(c => c.assignment.path === selected?.cwd && isDeepStrictEqual(c.target, selected.target));
  return { ok: true, value: { check: check.value, choice, board, recovering: !!row } } as const;
}

async function reconcileEmpty({ projectDir: cwd, runner, expected }: ManagedTickContext, controller: Controller) {
  const sealed = await withWorkspaceLease(cwd, runner, async verify => {
    if (!await controller.current() || !controller.enrolled?.(expected) || !verify().ok
      || participant(controller.common)?.workers.length !== 0
      || !reconcileArchived(controller.common, expected.generation,
        dispatch => confirmationFile({ ...controller, dispatch }, expected))) return pending;
    return verify();
  });
  return sealed.ok;
}

async function statusOf(ctx: ManagedTickContext, ports: CrewStatusPorts, controller: Controller, endpoint: string) {
  const index = machineIndex(ctx.sharedMachineDir);
  const local = participant(controller.common);
  if (!index || !local) return pending;
  const owned = local.workers.flatMap(w => w.state === "owned" ? [w.handle] : []);
  if (!owned.length) return registeredCrewStatus(ctx, ports, index, controller.installation);
  const linked = await connectPickup(endpoint);
  if (!linked.ok) return pending;
  try {
    return await registeredCrewStatus(ctx, { ...ports, observers: owned.map(handle => ({ handle, observe: (current, signal) =>
      observeWorker(current, { handle, ...pendingEvidence(handle),
        read: ({ method, ...args }) => linked.value.request(method, args) }, signal) })) }, index, controller.installation);
  } finally { linked.value.close(); }
}
