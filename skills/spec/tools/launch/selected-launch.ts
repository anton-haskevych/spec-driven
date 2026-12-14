import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { createExclusive } from "../claims/atomic-file";
import type { Env } from "../core/env";
import { gitAt, stateDirIn } from "../core/git";
import { systemRunner, type Runner } from "../core/run";
import { observeLaunchedPeer } from "../runtime/codex/active-capture";
import type { RestartCatalogs } from "../runtime/codex/installed-restart";
import { reconcileInteractiveReceiver } from "../runtime/codex/interactive-receiver";
import { readProofFile } from "../runtime/codex/launch-witness";
import { entryFile } from "../runtime/codex/managed-entry-intent";
import { runContinuationEntry, type ContinuationDeps } from "./continuation-entry";
import type { InteractiveTarget } from "./interactive";
import { recordNumberedDelivery } from "./numbered-delivery";
import { executionApproval, executionFile } from "./interactive-request-approval";
import { inviteClaude, reconcileClaude } from "./interactive-request-claude";
import { interactiveHost } from "./interactive-request-host";
import { pendingInteractiveLaunches, type PendingInteractiveLaunch } from "./managed-terminal-state";
import { nextSessions, routeContinuations, singleDelivery, type NextSessions } from "./routing";
import { selectedRow } from "./selected-attempt";
import type { Choice } from "./selected-choice";
import { blocked, changed, digest, matches, readMenu, rowPin, showMenu, type Host, type Intent } from "./selected-menu";

type Direct = { spec: string; phase: string; text: string; host?: "codex" | "claude" };
type Ports = { reconcile: boolean; terminal: Runner; catalogs?: RestartCatalogs;
  installedPort(host: Host, runner: Runner, env: Env): ContinuationDeps["portFor"] };
type Context = { host: Host; intent: Intent; choice: Choice; ports: Ports; menu?: ReturnType<typeof readMenu> };
type Row = Context & { number: string; record: ReturnType<typeof selectedRow> };
type Outcome = { status: "refused" | "pending" | "observed" | "deferred"; reason?: string; target?: InteractiveTarget };
const pending: Outcome = { status: "pending", reason: "Preserve the original reservation and reconcile its receiver." };
const refused = (reason: string): Outcome => ({ status: "refused", reason });

function current(row: Row) {
  const { host, intent, menu, record } = row;
  return matches(host, intent) && (!menu || menu.current(host)) && record.current();
}

async function waitFor(path: string) {
  const stop = AbortSignal.timeout(110_000);
  while (!stop.aborted) {
    if (readProofFile(path)) return true;
    await Bun.sleep(200);
  }
  return false;
}

async function register(row: Row, attempt: PendingInteractiveLaunch) {
  const { host, intent, record, ports } = row;
  const { common, endpoint } = host.snapshot;
  const { observed, target, id } = attempt;
  const launcher = host.capture.peerBinding;
  if (!observed || !launcher) return;
  const peer = await observeLaunchedPeer(attempt, endpoint, AbortSignal.timeout(5000), ports.catalogs?.codex);
  const session = await host.capture.refresh();
  if (!peer || !session.ok || !current(row)) return;
  const selection = { key: record.key, intent, number: row.number, attempt: id };
  const snapshot = { ...host.snapshot, selection };
  const data = { request: intent.request, snapshot, receiver: digest(peer), launcher };
  const text = JSON.stringify({ ...data, key: digest([data, attempt]) });
  const file = executionFile(common, id);
  if (!createExclusive(file, text, crypto.randomUUID()) && readProofFile(file) !== text) return;
  const entry = entryFile(gitAt(target.cwd, systemRunner), observed.ref, target);
  return entry.ok && await waitFor(entry.value + ".installed") && current(row) && verifiedEntry(row, attempt);
}

function verifiedEntry(row: Row, attempt: PendingInteractiveLaunch) {
  const { common, holder, originKey } = row.host.snapshot;
  const { observed } = attempt;
  return observed && executionApproval(common, observed.ref, holder, originKey, attempt, row.ports.catalogs?.codex, true)?.current();
}

function terminalHost(host: Host, id: string, target: InteractiveTarget) {
  return { ...host, snapshot: { ...host.snapshot, selection: { schemaVersion: 1, id, target } } };
}

async function observe(row: Row, saved: { id: string; target: InteractiveTarget }, wait: boolean): Promise<Outcome> {
  const { host, ports: { catalogs } } = row;
  const { common, cwd, endpoint } = host.snapshot;
  const { id, target } = saved;
  const state = stateDirIn(common);
  const records = pendingInteractiveLaunches(state);
  const attempt = records.ok && records.value.find(item => item.id === id);
  if (!attempt || !isDeepStrictEqual(target, attempt.target) || !current(row)) return pending;
  const done = { status: "observed", target } as const;
  if (target.installation.source.runtime === "claude") {
    if (attempt.observed) return done;
    return await reconcileClaude(terminalHost(host, id, target), attempt, catalogs?.claude, (observed, witness) => {
      if (row.menu && current(row)) recordNumberedDelivery(host, { ...attempt, observed }, witness, row.intent);
    }) ? done : pending;
  }
  if (attempt.observed && readProofFile(executionFile(common, id))) {
    const entry = entryFile(gitAt(target.cwd, systemRunner), attempt.observed.ref, target);
    if (entry.ok && readProofFile(entry.value + ".installed") && verifiedEntry(row, attempt)) return done;
  }
  if (attempt.observed) return await register(row, attempt) ? done : pending;
  if (host.recovery && !isDeepStrictEqual(attempt, host.recovery.attempt)) return pending;
  if (wait && readProofFile(join(state, "launch-delivery-" + id + ".json")))
    await waitFor(join(state, "launch-witness-" + id + ".json"));
  const installation = host.pair.find(item => item.source.runtime === "codex");
  if (!installation || !current(row) || !(await host.capture.refresh()).ok) return pending;
  const workspace = host.workspace({ branch: target.branch, path: target.cwd });
  const proof = await reconcileInteractiveReceiver(cwd, id, { workspace, endpoint, installation }, undefined, undefined, catalogs?.codex);
  if (!proof.ok || !isDeepStrictEqual(proof.value.target, target)) return pending;
  return await register(row, { ...attempt, observed: proof.value.root }) ? done : pending;
}

async function dispatch(row: Row, latest: NextSessions, pin: string, assignment: { path: string; branch: string }): Promise<Outcome> {
  const { host, number, choice, record, ports } = row;
  const { cwd } = host.snapshot;
  const selected = { reply: number, host: choice.host, latest };
  const readReservedChoice = () => current(row) ? { ok: true, value: selected } as const : changed;
  const base = host.workspace(assignment);
  const workspace = { ...base, async read() {
    const observed = await base.readBoard();
    return observed.ok && current(row) && rowPin(observed.value, latest, number) === pin ? observed : changed;
  } };
  const env = { ...process.env };
  let reserved: { id: string; target: InteractiveTarget } | undefined;
  const terminal: Runner = { run(argv, options) {
    if (!reserved || !current(row)) return { code: 1, stderr: changed.reason, stdout: "" };
    const bound = terminalHost(host, reserved.id, reserved.target);
    return inviteClaude(bound, reserved.target, env, ports.terminal).run(argv, options);
  } };
  const result = await runContinuationEntry(cwd, selected, {
    workspace, readReservedChoice,
    async readApprovedChoice() { return await host.valid() ? readReservedChoice() : changed; },
    portFor(installation) {
      const port = ports.installedPort(host, terminal, env)(installation);
      return { ...port, deliver(route, delivery) {
        return port.deliver(route, { ...delivery, bindReservation(attempt) {
          if (reserved || !current(row) || !record.reserve(attempt)) return false;
          reserved = attempt;
          return current(row);
        } });
      } };
    },
  });
  const sent = singleDelivery(result);
  if (reserved && sent.kind === "attempt" && reserved.id === sent.id) return observe(row, reserved, sent.acknowledged);
  if (reserved || result.ok) return pending;
  return record.refuse(result.reason) ? refused(result.reason) : pending;
}

async function runRow(row: Row, direct: Direct | undefined, used: Set<string>): Promise<Outcome> {
  const { host, record, number, menu } = row;
  if (record.existing) {
    const prior = record.previous();
    if (prior?.status === "refused") return refused(prior.reason);
    if (!prior || !current(row)) return pending;
    used.add(prior.attempt.target.cwd);
    return observe(row, prior.attempt, false);
  }
  if (row.ports.reconcile || host.recovery) return pending;
  if (!record.begin() || !current(row)) return pending;
  const decline = (reason: string) => record.refuse(reason) ? refused(reason) : pending;
  const observed = await host.workspace().readBoard();
  if (!observed.ok) return decline(observed.reason);
  const { routing } = observed.value;
  const { session, board } = routing;
  const latest = menu?.latest ?? nextSessions(session, board,
    board.lanes.ready.filter(item => item.spec === direct?.spec && item.phase === direct?.phase && item.next === "execute"));
  if (!menu && latest.rows.length !== 1) return decline("Need one ready phase in an assigned checkout.");
  const selected = routeContinuations({ reply: number, host: row.choice.host }, latest, routing);
  const route = selected.ok && selected.value.routes[0];
  if (!route) return decline(selected.ok ? changed.reason : selected.reason);
  const pin = rowPin(observed.value, latest, number);
  if (!pin || (menu && menu.pins[Number(number) - 1] !== pin)) return decline(changed.reason);
  used.add(route.assignment.path);
  return dispatch(row, latest, pin, route.assignment);
}

async function deliver(context: Context, direct?: Direct) {
  const { choice, host, menu, intent } = context;
  const rows = [];
  const used = new Set<string>();
  for (const number of choice.numbers) {
    const shown = menu?.latest.rows[Number(number) - 1]?.target;
    if (shown && "workspace" in shown && used.has(shown.workspace)) {
      rows.push({ number: Number(number), status: "deferred" as const });
      continue;
    }
    const record = selectedRow(host, intent, number);
    const outcome = await runRow({ ...context, number, record }, direct, used).catch(() => pending);
    rows.push({ number: Number(number), ...outcome });
    if (outcome.status === "pending") break;
  }
  const incomplete = rows.find(row => row.status === "pending") ?? rows.find(row => row.status === "refused");
  if (incomplete) return { ok: false as const, status: incomplete.status === "pending" ? "pending" as const : "blocked" as const,
    reason: incomplete.reason ?? changed.reason, rows };
  const target = rows[0]?.target;
  if (direct && target) return { ok: true, value: { kind: "observed", target } } as const;
  return { ok: true, value: { kind: "selected", rows } } as const;
}

export async function launchSelected(input: Direct | Choice, ports: Ports) {
  const direct = "spec" in input ? input : undefined;
  const choice: Choice = "numbers" in input ? input : { ...input, numbers: ["1"] };
  const menu = direct ? undefined : readMenu(choice);
  if (!direct && !menu) return ports.reconcile ? changed : showMenu(choice.text, ports.catalogs);
  const intent: Intent = menu?.intent ?? { request: choice.text };
  const selection = menu && !intent.numbered ? "reply" : "question";
  let host = await interactiveHost({ activeSelection: selection }, intent.request, ports.catalogs, intent.numbered);
  if (!host.ok && ports.reconcile) host = await interactiveHost({ selection, request: intent.request }, intent.request, ports.catalogs, intent.numbered);
  if (!host.ok && menu && !ports.reconcile) return showMenu(choice.text, ports.catalogs);
  if (!host.ok || !host.capture.peerBinding || !matches(host, intent) || (menu && !menu.current(host))) return changed;
  if (menu && choice.numbers.some(n => !menu.latest.rows[Number(n) - 1])) return changed;
  return deliver({ host, choice, ports, menu, intent }, direct);
}
