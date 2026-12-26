import { isDeepStrictEqual } from "node:util";
import type { Result } from "../../core/result";
import type { RowStore } from "../../core/run-action";
import type { Crews, Worker } from "../rules/crews";
import { startRefusal } from "../rules/takeover";
import { changeWorker } from "../rules/worker-life";

// Where the crews of this computer are kept. A change is one transaction: it reads, decides and saves, or changes nothing.
export interface CrewStore {
  read(): Crews;
  change(edit: (crews: Crews) => Result<Crews>): Result<Crews>;
}

export function workerRow(store: CrewStore, by: string, id: string): RowStore<Worker> {
  const rowOf = ({ workers }: Crews) => workers.find((worker) => worker.id === id);
  return {
    read: () => rowOf(store.read()),
    save(from, to) {
      if (!to) return "a worker's row is never deleted";
      const saved = store.change(crews => {
        if (!isDeepStrictEqual(rowOf(crews), from)) return { ok: false, reason: "somebody changed this worker meanwhile" };
        if (!isDeepStrictEqual(from.moveToCloud, to.moveToCloud)) {
          const why = startRefusal(crews.runs.find(run => run.id === from.run), by);
          if (why) return { ok: false, reason: why };
        }
        return changeWorker(crews, by, from, to);
      });
      return saved.ok ? undefined : saved.reason;
    },
  };
}
