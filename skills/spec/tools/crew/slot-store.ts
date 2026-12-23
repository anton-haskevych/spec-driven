import { readFileSync, lstatSync } from "node:fs";
import { join } from "node:path";
import { uptime } from "node:os";
import { changeIfUnchanged, readIfPresent } from "../claims/atomic-file";
import { isRecord } from "../core/frontmatter";
import { sendRecheck } from "./coordinator-process";
import type { MachineIndex } from "./machine-index";
import { advanceQueue, roomFor, type Place, type Room } from "./rules/slot-queue";
import { digest } from "../core/digest";

// How the queue file names a waiting crew.
export interface Demand {
  repository: string;
  run: string;
  generation: string;
  controller: string;
  grant?: string;
  target: string;
  key: string;
  resume?: string;
}
// Seconds since the computer started. After a restart they mean nothing.
export interface Clock { boot: string; time: number }
export interface Waiter extends Demand {
  position: number;
  offer?: { id: string; boot: string; until: number };
}
interface SlotQueue { tail: number; rows: Waiter[] }

export function sameRun(a: Pick<Demand, "repository" | "run">, b: Pick<Demand, "repository" | "run">) {
  return a.repository === b.repository && a.run === b.run;
}

interface FileDemand { crew: string; target: string; row: Demand }

const crewOf = ({ repository, run }: Pick<Demand, "repository" | "run">) => JSON.stringify([repository, run]);
const inLine = (row: Demand): FileDemand => ({ crew: crewOf(row), target: row.target, row });

function placeOf(row: Waiter, clock: Clock): Place<FileDemand> {
  const { offer, position } = row;
  if (!offer) return { demand: inLine(row), position };
  return { demand: inLine(row), position, offeredUntil: offer.boot === clock.boot ? offer.until * 1000 : -Infinity };
}

function advanced({ tail, rows }: SlotQueue, clock: Clock, free: number, eligible: (row: Demand) => boolean, asks?: Demand): SlotQueue {
  const prior = asks && rows.find(row => sameRun(row, asks));
  // Asking again for the same start keeps its key, so a launch that was interrupted is found again.
  const demand = prior && asks && prior.target === asks.target && !prior.resume && !asks.resume ? { ...asks, key: prior.key } : asks;
  const line = { free, now: clock.time * 1000, waits: ({ row }: FileDemand) => eligible(row) };
  const queue = advanceQueue({ tail, places: rows.map(row => placeOf(row, clock)) }, line, demand && inLine(demand));
  return { tail: queue.tail, rows: queue.places.map(({ demand: { row }, position, offeredUntil }) => {
    const offer = offeredUntil === undefined ? undefined
      : rows.find(before => before.position === position)?.offer ?? { id: crypto.randomUUID(), boot: clock.boot, until: offeredUntil / 1000 };
    return { ...row, position, offer };
  }) };
}

let boot: string | undefined;
export function slotClock(): Clock {
  boot ??= (process.platform === "darwin"
    ? Bun.spawnSync(["/usr/sbin/sysctl", "-n", "kern.bootsessionuuid"]).stdout.toString()
    : readFileSync("/proc/sys/kernel/random/boot_id", "utf8")).trim();
  if (!boot) throw Error("Cannot verify capacity clock");
  return { boot, time: uptime() };
}

const file = (dir: string) => join(dir, "slot-queue.json");

function valid(row: unknown): row is Waiter {
  if (!isRecord(row) || !Number.isSafeInteger(row.position)) return false;
  const { repository, run, generation, controller, grant, target, key, resume, offer } = row;
  return [repository, run, generation, controller, target, key, grant ?? "-", resume ?? "-"]
    .every(s => typeof s === "string" && s.length > 0) && typeof run === "string" && /^run(-[^/]+)?\.md$/.test(run)
    && (!offer || (isRecord(offer) && typeof offer.id === "string"
      && typeof offer.boot === "string" && Number.isFinite(offer.until)));
}

function decode(bytes: string | undefined, epoch: string): SlotQueue {
  if (bytes === undefined) return { tail: 0, rows: [] };
  const data = JSON.parse(bytes);
  const { queue } = data;
  if (data.epoch !== epoch || data.version !== 1 || data.check !== digest([epoch, queue])
    || !Number.isSafeInteger(queue.tail) || queue.tail < 0 || !Array.isArray(queue.rows)
    || !queue.rows.every(valid)) throw Error("Unverified slot queue");
  const seen = new Set<string>();
  let last = 0;
  for (const row of queue.rows) {
    const id = JSON.stringify([row.repository, row.run]);
    if (seen.has(id) || row.position <= last || row.position > queue.tail) throw Error("Invalid slot order");
    seen.add(id);
    last = row.position;
  }
  return queue;
}

export function slotStore(index: MachineIndex, current: () => boolean) {
  const { directory, epoch } = index;
  const path = file(directory);
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (stat && (!stat.isFile() || stat.nlink !== 1)) throw Error("Invalid slot store");
  let bytes = readIfPresent(path);
  let queue = decode(bytes, epoch);
  const save = (next: SlotQueue) => {
    const text = JSON.stringify({ version: 1, epoch, queue: next, check: digest([epoch, next]) });
    if (!current() || (text !== bytes && !changeIfUnchanged(path, bytes, text))) throw Error("Slot queue changed");
    bytes = text;
    queue = next;
  };
  return {
    get rows() { return queue.rows; },
    advance(free: number, eligible: (row: Demand) => boolean, request?: Demand, clock = slotClock()) {
      const prior = new Set(queue.rows.map(r => r.offer?.id));
      save(advanced(queue, clock, free, eligible, request));
      for (const row of queue.rows) {
        if (row.offer && !prior.has(row.offer.id) && row.grant && (!request || !sameRun(row, request)))
          void sendRecheck(directory, { grant: row.grant, kind: "capacity" });
      }
    },
    room(free: number, eligible: (row: Demand) => boolean, run: Pick<Demand, "repository" | "run" | "generation">, clock = slotClock()): Room {
      const own = queue.rows.find(row => sameRun(row, run) && row.generation === run.generation);
      return roomFor(queue.rows.map(row => placeOf(row, clock)), { free, now: clock.time * 1000, waits: ({ row }) => eligible(row) }, own && crewOf(own));
    },
    consume(key: string) {
      save({ ...queue, rows: queue.rows.filter(row => row.key !== key) });
    },
  };
}
