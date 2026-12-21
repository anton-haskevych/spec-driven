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

export interface Clock { boot: string; time: number }
export interface Waiter extends Demand {
  position: number;
  offer?: { id: string; boot: string; until: number };
}
export interface SlotQueue { tail: number; rows: Waiter[] }

export function sameRun(a: Pick<Demand, "repository" | "run">, b: Pick<Demand, "repository" | "run">) {
  return a.repository === b.repository && a.run === b.run;
}

function currentRows(rows: Waiter[], clock: Clock, eligible: (row: Waiter) => boolean) {
  return rows.filter(row => eligible(row)
    && (!row.offer || (row.offer.boot === clock.boot && row.offer.until > clock.time)));
}

export function queueRoom(rows: Waiter[], clock: Clock, eligible: (row: Waiter) => boolean, free: number,
  run: Pick<Demand, "repository" | "run" | "generation">) {
  const current = currentRows(rows, clock, eligible);
  const own = current.find(row => sameRun(row, run) && row.generation === run.generation);
  const unoffered = current.filter(row => !row.offer);
  const rank = own && !own.offer ? unoffered.indexOf(own) + 1 : undefined;
  const remaining = free - (current.length - unoffered.length);
  const next = own?.offer || (rank && rank <= remaining);
  const available = Math.max(0, remaining - unoffered.length) + (next && free ? 1 : 0);
  return { rank, offered: !!own?.offer, available };
}

export function allocate(queue: SlotQueue, clock: Clock, free: number,
  eligible: (row: Waiter) => boolean, demand?: Demand): SlotQueue {
  let tail = queue.tail;
  const rows = currentRows(queue.rows, clock, eligible);
  if (demand) {
    const i = rows.findIndex(row => sameRun(row, demand));
    const prior = rows[i];
    if (prior) {
      const key = prior.target === demand.target && !prior.resume && !demand.resume ? prior.key : demand.key;
      rows[i] = { ...demand, key, position: prior.position, offer: prior.offer };
    } else rows.push({ ...demand, position: ++tail });
  }
  let room = free - rows.filter(row => row.offer).length;
  return { tail, rows: rows.map(row => {
    if (row.offer || room <= 0) return row;
    room--;
    return { ...row, offer: { id: crypto.randomUUID(), boot: clock.boot, until: clock.time + 45 } };
  }) };
}
