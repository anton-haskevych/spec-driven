import { isDeepStrictEqual } from "node:util";
import type { Env } from "../core/env";
import { gitAt, stateDir } from "../core/git";
import type { Result } from "../core/result";
import { sameSession, sameSource, sourceKey } from "../runtime/identity";
import type { SessionRef, SessionSnapshot } from "../runtime/sessions";
import type { WriterInstallation } from "../runtime/writer-contract";
import { verifyManagedReuse } from "../trees/managed-effects";
import type { ManagedTreeDeps, ManagedTreeObservation } from "../trees/managed-state";
import { activeCaller, activeSelection } from "./continuation-sessions";
import { matchesInstallation, type InteractiveTarget, type LaunchEvidence } from "./interactive";
import { planInteractivePr, type InteractivePrEvidence, type PrContinuation } from "./interactive-pr";
import { planManagedLaunch, type DeliveryWorkspace, type ManagedLaunchObservation } from "./managed";
import { inspectLaunchInstallation, terminalLaunchPlan } from "./managed-terminal";
import { validTarget, verifyNoPendingLaunch } from "./managed-terminal-state";
import {
  deliverSelection, routeContinuations, selectInstallation, type Delivery, type ManagedLaunchInput as Route,
  type ContinuationResult, type NextSessions, type RoutingEvidence, type Selection,
} from "./routing";

type NumberedChoice = { reply: string; host?: string; latest: NextSessions | undefined };
type Choice = NumberedChoice | (PrContinuation & { mode: "babysit"; session: SessionRef });
type Observation = ManagedTreeObservation & {
  routing: RoutingEvidence;
  babysit?: Pick<InteractivePrEvidence, "node" | "projectShip" | "pr" | "launch">;
};

interface Authority {
  workspace: Omit<ManagedTreeDeps, "read"> & { read(): Promise<Result<Observation>> };
  readApprovedChoice(): Promise<Result<Choice>>;
  refreshPr?: NonNullable<DeliveryWorkspace["refreshDelivery"]>;
  readReservedChoice?(): Result<Choice>;
}

export interface ContinuationPort {
  preflight(routes: Route[], workspaceFor: (route: Route) => ManagedTreeDeps): Promise<Result<true>>;
  deliver(route: Route, workspace: DeliveryWorkspace): Promise<Delivery>;
}

export interface ContinuationDeps extends Authority {
  portFor(installation: LaunchEvidence["installation"]): ContinuationPort;
}

interface Binding {
  cwd: string;
  own: SessionRef;
  sources: string[];
  choice: Choice;
  installation: LaunchEvidence["installation"];
  deps: Authority;
}

const changed = { ok: false, reason: "continuation caller or approved selection changed. Refresh Next sessions" } as const;

function validOptions(choice: Choice): boolean {
  if (choice.host !== undefined && choice.host !== "codex" && choice.host !== "claude") return false;
  const keys = Object.keys(choice);
  if (!("mode" in choice)) return keys.every(key => ["reply", "latest", "host"].includes(key));
  return choice.mode === "babysit" && (choice.hold === undefined || typeof choice.hold === "boolean")
    && keys.every(key => ["mode", "session", "spec", "group", "number", "head", "cwd", "owner", "host", "hold"].includes(key));
}

function select(choice: Choice, observed: Observation, remaining?: Selection["routes"]): Result<Selection> {
  const { routing, babysit, snapshot } = observed;
  if ("mode" in choice) {
    if (!babysit || !sameSession(choice.session, routing.session)) return changed;
    const plan = planInteractivePr(choice, { ...babysit, ...routing, launch: { ...babysit.launch, snapshot } });
    if (!plan.ok) return plan;
    const { request, assignment, prNumber } = plan.value;
    return { ok: true, value: { routes: [{ request, assignment, number: prNumber }], deferred: [] } };
  }
  const reply = remaining ? remaining.map(route => route.number).join(" ") : choice.reply;
  return routeContinuations({ reply, host: choice.host }, choice.latest, routing);
}

function checkedWorkspace(binding: Binding, remaining: Route[]) {
  const { deps, cwd, own, choice, installation } = binding;
  const { workspace } = deps;
  const current = () => sameSession(workspace.own, own)
    && isDeepStrictEqual(workspace.sources.map(sourceKey).sort(), binding.sources);
  const destinations = remaining.map(route => route.assignment.path);
  const active = (snapshot: SessionSnapshot, root?: SessionRef) => current() && activeSelection(binding, destinations, snapshot, root);
  async function refreshDelivery(root: SessionRef) {
    if (!sameSource(root.source, installation.source)) return changed;
    const pr = "mode" in choice;
    const result = pr ? await deps.refreshPr?.(root) : await workspace.refreshSessions();
    if (!result) return changed;
    if (!result.ok) return result;
    if (pr && result.value.snapshot.sessions.filter(s => sameSession(s.ref, root)).length !== 1) return changed;
    const approval = deps.readReservedChoice ? deps.readReservedChoice() : await deps.readApprovedChoice();
    if (!approval.ok || !isDeepStrictEqual(approval.value, choice) || !active(result.value.snapshot, root)) return changed;
    return result;
  }
  const checked: ManagedTreeDeps = {
    ...workspace, own: structuredClone(own),
    verifyWriter: verify => current() ? workspace.verifyWriter(verify) : changed,
    async read(): Promise<Result<ManagedLaunchObservation>> {
      const observed = await workspace.read();
      if (!observed.ok) return observed;
      const { routing, snapshot } = observed.value;
      if (!active(snapshot) || observed.value.currentPath !== cwd || routing.board.here !== cwd
        || !sameSession(own, routing.session)) return changed;
      const host = selectInstallation(routing, choice.host);
      if (!host.ok || !isDeepStrictEqual(host.value, installation)) return changed;
      const fresh = select(choice, observed.value, remaining);
      if (!fresh.ok) return fresh;
      if (!isDeepStrictEqual(fresh.value.routes, remaining)) return changed;
      if (!("mode" in choice) || !observed.value.babysit) return observed;
      const { node, pr, projectShip } = observed.value.babysit;
      const approvedPr = { choice, evidence: { ...routing, node, pr, projectShip } };
      return { ok: true, value: { ...observed.value, approvedPr } };
    },
    async refreshSessions() {
      const approval = await deps.readApprovedChoice();
      if (!approval.ok) return approval;
      if (!isDeepStrictEqual(approval.value, choice)) return changed;
      const result = await workspace.refreshSessions();
      if (!result.ok) return result;
      return active(result.value.snapshot) ? result : changed;
    },
  };
  return { checked, refreshDelivery };
}

function blockedRow(route: Route, reason: string) {
  const { number, request, assignment } = route;
  const target = request.args.join(" ") + " in " + JSON.stringify(assignment.path);
  return { ok: false, number, reason: `Row ${number} cannot launch ${target} (${reason}). `
    + "No new sessions started. Select the other rows separately." } as const;
}

export function checkPending(cwd: string, workspace: ManagedTreeDeps, routes: Selection["routes"]) {
  const state = stateDir(gitAt(cwd, workspace.runner));
  if (!state.ok) return state;
  for (const route of routes) {
    const free = verifyNoPendingLaunch(state.value, route.assignment);
    if (!free.ok) return routes.length > 1 ? blockedRow(route, free.reason) : free;
  }
  return { ok: true, value: true } as const;
}

export async function previewSelections(cwd: string, routes: Route[], installation: WriterInstallation,
  env: Env, workspaceFor: (route: Route) => ManagedTreeDeps) {
  const [first] = routes;
  if (!first || routes.length > 3) return changed;
  const workspace = workspaceFor(first);
  const free = checkPending(cwd, workspace, routes);
  if (!free.ok) return free;
  const rows: { number: number; target: InteractiveTarget }[] = [];
  for (const route of routes) {
    const plan = await planManagedLaunch(cwd, route.request, route.assignment, {
      workspace: route === first ? workspace : workspaceFor(route),
      verifyManagedReuse,
      inspectInstallation: () => inspectLaunchInstallation(installation),
      plan: (input, evidence) => terminalLaunchPlan(input, evidence, env),
    });
    if (!plan.ok) return blockedRow(route, plan.reason);
    rows.push({ number: route.number, target: plan.value.target });
  }
  const checked = checkPending(cwd, workspace, routes);
  return checked.ok ? { ok: true, value: rows } as const : checked;
}

async function authorized(workspace: ManagedTreeDeps): Promise<Result<true>> {
  const approval = await workspace.refreshSessions();
  if (!approval.ok) return approval;
  const fresh = await workspace.read();
  return fresh.ok ? { ok: true, value: true } : fresh;
}

function operations(binding: Binding, port: ContinuationPort) {
  return {
    async check(routes: Route[]) {
      const ready = await authorized(checkedWorkspace(binding, routes).checked);
      if (!ready.ok) return ready;
      return port.preflight(structuredClone(routes), route => checkedWorkspace(binding, [route]).checked);
    },
    async send(remaining: Route[]): Promise<Delivery> {
      const { checked, refreshDelivery } = checkedWorkspace(binding, remaining);
      try {
        const ready = await authorized(checked);
        if (!ready.ok) return { ...ready, kind: "unsent" };
      } catch {
        return { ...changed, kind: "unsent" };
      }
      const route = remaining[0]!;
      const reply = await port.deliver(structuredClone(route), { ...checked, refreshDelivery });
      if (!reply.ok) return reply;
      const { target, id } = reply.value;
      const { request, assignment } = route;
      if (reply.value.kind !== "acknowledged" || !id?.trim() || !validTarget(target)
        || (target.mode === "babysit" && (target.prNumber !== route.number || target.hold !== (request.args[3] === "hold")))
        || !isDeepStrictEqual(target.installation, binding.installation)
        || target.cwd !== request.cwd || target.commit !== request.commit || target.branch !== assignment.branch
        || !isDeepStrictEqual(request.args.slice(0, 3), [target.mode, target.spec, target.phase]))
        return { ok: false, reason: "unverified delivery receipt" };
      return reply;
    },
  };
}

export async function runContinuationEntry(cwd: string, input: Choice, deps: ContinuationDeps): Promise<ContinuationResult> {
  try {
    const choice = structuredClone(input);
    if (!validOptions(choice))
      return { ok: false, reason: "unsupported continuation options. Hold is only available for PR babysit" } as const;
    const { workspace } = deps;
    const own = structuredClone(workspace.own);
    const sources = workspace.sources.map(sourceKey).sort();
    if (new Set(sources).size !== sources.length) return changed;
    const observed = await workspace.read();
    if (!observed.ok) return observed;
    const { routing, snapshot, currentPath } = observed.value;
    if (currentPath !== cwd || routing.board.here !== cwd || !sameSession(own, routing.session)
      || !activeCaller(snapshot, own, cwd)) return changed;
    const selected = select(choice, observed.value);
    if (!selected.ok) return selected;
    const { routes, deferred } = selected.value;
    if ("reply" in choice && (choice.reply.match(/\d+/g)?.length ?? 0) > routes.length + deferred.length)
      return { ok: false, reason: "choose each row only once" } as const;
    const host = selectInstallation(routing, choice.host);
    if (!host.ok) return host;
    if (routes.some(({ request }) => !matchesInstallation(request, host.value))) return changed;
    const binding = { cwd, own, sources, choice, installation: structuredClone(host.value), deps };
    const approval = await deps.readApprovedChoice();
    if (!approval.ok) return approval;
    if (!isDeepStrictEqual(approval.value, choice) || !isDeepStrictEqual(input, choice) || !sameSession(workspace.own, own)) return changed;
    const port = deps.portFor(structuredClone(binding.installation));
    return await deliverSelection(selected.value, operations(binding, port));
  } catch {
    return { ok: false, reason: "cannot verify continuation. Reconcile pending launches before retrying" } as const;
  }
}

export function prepDestination(binding: { own: SessionRef; cwd: string; installation: LaunchEvidence["installation"] },
  destination: string, snapshot: SessionSnapshot, root?: SessionRef) {
  const { own, installation } = binding;
  const sources = [sourceKey(installation.source)];
  if (root) {
    const matches = snapshot.sessions.filter(s => sameSession(s.ref, root));
    const found = matches[0];
    if (!sameSource(root.source, installation.source) || sameSession(own, root) || matches.length !== 1
      || !found || found.cwd !== destination || found.attention || found.parent || found.continuation) return false;
  }
  return activeSelection({ ...binding, sources }, [destination], snapshot, root);
}
