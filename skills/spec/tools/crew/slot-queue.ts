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

export function sameRun(a: Demand, b: Demand) {
  return a.repository === b.repository && a.run === b.run;
}

export function allocate(queue: SlotQueue, clock: Clock, free: number,
  eligible: (row: Waiter) => boolean, demand?: Demand): SlotQueue {
  let tail = queue.tail;
  const rows = queue.rows.filter(row => eligible(row)
    && (!row.offer || (row.offer.boot === clock.boot && row.offer.until > clock.time)));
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
