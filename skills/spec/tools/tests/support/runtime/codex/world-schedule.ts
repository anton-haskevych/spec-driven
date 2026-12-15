import { isDeepStrictEqual } from "node:util";
import type { BriefRequest } from "../../../../crew/brief";
import type { ManagedTickContext, ManagedTickEvidence, ManagedTickPorts } from "../../crew/managed-tick";
import { managedWorldReader, type ManagedWorldSample } from "../../crew/managed-world";
import type { ManagedChoice } from "../../crew/managed-world-offers";
import type { ReservationRequest } from "../../../../crew/reservations";
import type { ReadAuthority } from "../../../../crew/worker-authority";
import type { SessionRef } from "../../../../runtime/sessions";
import { sameSession, sameSource } from "../../../../runtime/identity";
import { unverified } from "./worker-qualification";
import { scheduleWorkers } from "./worker-schedule";
import type { WorkerStartPorts } from "./worker-start";

interface WorldPorts {
  receiptOnly?: boolean;
  read: ReadAuthority<ManagedWorldSample>;
  launch: ManagedTickPorts["launch"];
  observers?: ManagedTickPorts["observers"];
  decisions?: ManagedTickPorts["decisions"];
  codex: Omit<WorkerStartPorts, "read">;
}

const CHANGED = { ok: false, reason: "crew launch evidence changed" } as const;

function shipFor(sample: ManagedWorldSample, spec: string): BriefRequest["ship"] {
  const mode = sample.inputs.nodes.get(spec)?.meta.ship;
  if (mode) return { mode, from: "spec" };
  return sample.projectShip ? { mode: sample.projectShip, from: "settings" } : undefined;
}

type WorldRead = ReadAuthority<ManagedTickEvidence & { observation: ManagedWorldSample }>;
type WorldReader = (...args: [...Parameters<WorldRead>, receiver?: SessionRef]) => ReturnType<WorldRead>;

// Only the empty thread just verified by worker-start can occupy the tree during a send recheck.
function beforePrSend(sample: ManagedWorldSample, request: ReservationRequest, receiver: SessionRef) {
  const { inputs } = sample;
  const { snapshot } = inputs;
  const roots = snapshot.sessions.filter(s => sameSession(s.ref, receiver));
  if (!roots.length) return sample;
  const [root] = roots;
  if (!request.heldPr || roots.length !== 1 || !root || root.cwd !== request.cwd || root.status !== "idle"
    || root.parent || root.continuation || root.attention || !sameSource(receiver.source, request.source)
    || inputs.sessionDocs.some(doc => sameSession(doc.ref, receiver))) return;
  return { ...sample, inputs: { ...inputs, snapshot: { ...snapshot, sessions: snapshot.sessions.filter(s => s !== root) } } };
}

function startReader(read: WorldReader, receiptOnly?: boolean): WorkerStartPorts["read"] {
  let recoveryTarget: ReservationRequest | undefined;
  return async (nonce, verify, request, receiver) => {
    const fresh = await read(nonce, verify, request, receiver);
    if (!fresh.ok) return fresh;
    if (request) recoveryTarget = request;
    if (!recoveryTarget) return CHANGED;
    const { observation, world } = fresh.value;
    const { target: { spec }, cwd, source } = recoveryTarget;
    const installation = observation.installations.find(i => sameSource(i.source, source));
    const tree = observation.checkouts.find(t => t.assignment.path === cwd);
    const published = world.layouts.get(spec);
    if (!installation || !tree || !published) return CHANGED;
    const { assignment: { branch, head }, checkout, clean } = tree;
    const { snapshot, worktrees } = observation.inputs;
    const launch = {
      commit: head, notes: [], ship: shipFor(observation, spec), receiptOnly,
      evidence: { installation, published, checkout, clean, snapshot, worktrees,
        placement: { kind: "found" as const, path: cwd, branch } },
    };
    return { ok: true, value: { ...fresh.value, launch } };
  };
}

function worldReader(projectDir: string, spec: string | null, choices: readonly ManagedChoice[], ports: WorldPorts): WorldReader {
  const pinned = structuredClone(choices);
  let initial: { ships: Map<string, BriefRequest["ship"]>; installations: ManagedWorldSample["installations"] } | undefined;
  return async (nonce, verify, request, receiver) => {
    const fresh = await ports.read(nonce, verify, request);
    if (!fresh.ok) return fresh;
    const observation = request && receiver ? beforePrSend(fresh.value, request, receiver) : fresh.value;
    if (!observation || observation.current.spec !== spec || observation.inputs.currentPath !== projectDir) return CHANGED;
    const result = await managedWorldReader(pinned, async () => ({ ok: true, value: observation }))(nonce, verify, request);
    if (!result.ok) return result;
    initial ??= { ships: new Map(pinned.map(c => [c.target.spec, shipFor(observation, c.target.spec)])),
      installations: structuredClone(observation.installations) };
    if ([...initial.ships].some(([target, ship]) => !isDeepStrictEqual(ship, shipFor(observation, target)))) return CHANGED;
    if (request) {
      const matches = (i: ManagedWorldSample["installations"][number]) => sameSource(i.source, request.source);
      if (!initial.ships.has(request.target.spec)
        || !isDeepStrictEqual(initial.installations.find(matches), observation.installations.find(matches))) return CHANGED;
      if (request.source.runtime === "codex" && !sameSource(request.source, ports.codex.source)) return CHANGED;
      if (request.source.runtime === "codex") {
        if (request.target.kind === "babysit" && observation.current.capacityScope
          && (!request.heldPr || result.value.selection?.hold !== !request.heldPr.auto || ports.receiptOnly)) return CHANGED;
        if (request.target.kind === "execute" && result.value.selection?.hold) return { ok: false, reason: "Codex execute cannot accept a hold argument" };
        if (request.target.kind === "execute" && observation.current.capacityScope && !ports.receiptOnly) {
          const support = ports.codex.delegation?.check(request) ?? unverified;
          if (!support.ok) return support;
        }
      }
    }
    return { ok: true, value: { ...result.value, observation } };
  };
}

export async function scheduleWorld(context: ManagedTickContext, choices: readonly ManagedChoice[], ports: WorldPorts) {
  const { spec } = context.expected;
  if (spec === null ? ports.receiptOnly : choices.some(c => c.target.spec !== spec)) return CHANGED;
  const { codex } = ports;
  const read = worldReader(context.projectDir, spec, choices, ports);
  return scheduleWorkers(context, { read, launch: ports.launch, observers: ports.observers,
    decisions: ports.receiptOnly ? undefined : ports.decisions }, {
    get source() { return codex.source; },
    cancel: codex.cancel,
    delegation: codex.delegation,
    prepareDispatch: codex.prepareDispatch?.bind(codex),
    request: (call, signal) => codex.request(call, signal),
    read: startReader(read, ports.receiptOnly),
  });
}
