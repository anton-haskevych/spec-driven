import { readFileSync, lstatSync } from "node:fs";
import { join } from "node:path";
import { uptime } from "node:os";
import { changeIfUnchanged, readIfPresent } from "../claims/atomic-file";
import { isRecord } from "../core/frontmatter";
import { sendRecheck } from "./coordinator-process";
import type { MachineIndex } from "./machine-index";
import { allocate, sameRun, type Clock, type Demand, type SlotQueue, type Waiter } from "./slot-queue";
import { digest } from "../core/digest";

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
    advance(free: number, eligible: (row: Waiter) => boolean, request?: Demand, clock = slotClock()) {
      const prior = new Set(queue.rows.map(r => r.offer?.id));
      save(allocate(queue, clock, free, eligible, request));
      for (const row of queue.rows) {
        if (row.offer && !prior.has(row.offer.id) && row.grant && (!request || !sameRun(row, request)))
          void sendRecheck(directory, { grant: row.grant, kind: "capacity" });
      }
    },
    consume(key: string) {
      save({ ...queue, rows: queue.rows.filter(row => row.key !== key) });
    },
  };
}
