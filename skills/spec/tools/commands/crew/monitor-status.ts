import { existsSync } from "node:fs";
import { join } from "node:path";
import { gitAt, gitCommonDir, stateDirIn } from "../../core/git";
import { type CrewDeps, type RunFileStore, runFileName } from "../../crew/deps";
import { runIdentity } from "../../crew/background-admission";
import { queueRoom } from "../../crew/slot-queue";
import { waiting } from "../../crew/slot-admission";
import { slotClock, slotStore } from "../../crew/slot-store";
import { machineFree, MACHINE_WORKERS } from "../../crew/machine";
import { sectionLines } from "../../core/markdown-sections";
import { activeGrant, storedGrant, witnessed } from "../../crew/run-authority";
import { liveMonitor } from "../../crew/coordinator-process";
import { parseRunFile, type RunFile } from "../../crew/run-state";
import { legacyClaudeRef, ownSessionId } from "../../sessions/own";
import { enrollmentScope } from "../../crew/background-enrollment";
import { participants } from "../../crew/machine-participants";
import { closedLaunches, readCodex, readWorkers } from "../../crew/gather-liveness";
import { awaitingMergeBack, executePicks, holdsOf } from "../../crew/holds";
import { capacityFrom } from "../../crew/ordinary-capacity";
import { executionRoom } from "../../crew/reservations";
import { sessionHost } from "../../runtime/crew-host";

export async function observeRoom(root: string, spec: string | undefined, run: RunFile, deps: CrewDeps, store: RunFileStore, text?: string) {
  const common = gitCommonDir(gitAt(root, deps.runner));
  if (!common.ok) throw Error(common.reason);
  const repository = common.value;
  const own = ownSessionId(deps.env);
  if (!deps.machine?.automatic || !own) throw Error("worker inventory unavailable");
  const machine = deps.machine.host;
  const directory = deps.machine.directory(repository);
  const session = sessionHost()?.own ?? legacyClaudeRef(own);
  const { previous, scope } = enrollmentScope(directory, repository, { machine, session }, deps);
  if ((!previous && (existsSync(join(directory, "crew-members.json")) || existsSync(stateDirIn(repository, "crew-machine.json"))))
    || (previous && (previous.machine !== machine || previous.claudeHome && previous.claudeHome !== scope.claudeHome)))
    throw Error("machine membership unverified");
  const records = participants(scope, "ordinary");
  const generation = text && runIdentity(store, text, machine)?.generation;
  const current = { repository, run: runFileName(spec), generation: generation ?? "" };
  const codex = await readCodex(deps, records);
  const enrolled = previous?.claudeHome ? { ...scope, epoch: previous.epoch } : scope;
  const capacity = capacityFrom(enrolled, current, deps, run.caps, records, undefined, undefined, codex);
  if (!capacity.ok) throw Error(capacity.reason);
  if (!records) throw Error("assignments unavailable");
  const workers = records.workers.get(repository);
  if (!workers) throw Error("assignments unavailable");
  const room = executionRoom({ run: capacity.value, workers }, machine);
  const launches = [...records.launches.values()].filter(row => row.repository === repository);
  const readings = readWorkers(deps, previous?.claudeHome, codex);
  const busy = executePicks(holdsOf({ workers, launches }, readings, closedLaunches(repository)));
  const rows = previous ? slotStore(previous, () => false).rows : [];
  const free = machineFree(room.machineBusy);
  const queue = rows.length ? queueRoom(rows, slotClock(), row => waiting(row, records), free, current)
    : { available: free, rank: undefined, offered: false };
  return { ...room, ...queue, busy, awaitingMerge: awaitingMergeBack({ workers, launches }), sources: capacity.value.sources };
}

export function capacityLine(room: Awaited<ReturnType<typeof observeRoom>>) {
  const turn = room.offered ? " · slot offered" : room.rank ? " · queue position " + room.rank : "";
  return room.machineBusy + " of " + MACHINE_WORKERS + " busy · " + machineFree(room.machineBusy) + " open" + turn;
}

export async function monitorStatus(root: string, store: RunFileStore, text: string, deps: CrewDeps) {
  const run = parseRunFile(text);
  const grant = storedGrant(text);
  const valid = grant && activeGrant(text, grant.binding) && witnessed(store.path, text);
  const pkg = grant && { root: join(import.meta.dir, "../../../../.."), revision: grant.binding.revision };
  const directory = grant && deps.machine?.directory(grant.binding.repository);
  const timing = valid && pkg && directory && await liveMonitor(directory, pkg, grant.id).catch(() => undefined);
  const capacity = await observeRoom(root, run.spec, run, deps, store, text).then(room =>
    capacityLine(room) + (room.slots ? "" : " · crew capacity reached"), () => "capacity unavailable");
  const events = sectionLines(text, "Log").flatMap(line => {
    const at = /^- (\S+) /.exec(line)?.[1];
    if (!at || !Number.isFinite(Date.parse(at))) return [];
    if (line.includes(" · close-out ok · ")) return ["closed out " + at];
    return line.includes(" launched ") ? ["launched " + at] : [];
  });
  const last = events.at(-1);
  return [run.state, capacity, last ? "last progress " + last : "no verified progress",
    timing || "next check unavailable"].join(" · ");
}
