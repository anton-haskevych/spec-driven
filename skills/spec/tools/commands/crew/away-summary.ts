import { APP_NAMES } from "../../runtime/identity";
import { cloudKey, occupies, type Worker } from "../../crew/rules/crews";
import type { Task } from "../../plan/docs/phase-doc";

// One line for whoever was away: what became of the workers in the cloud since the overseer's own last look.

// Its wait gives up after 30 minutes and looks again. After longer than this the computer slept, or nobody waited.
const AWAY_MS = 45 * 60_000;

export interface Away {
  // When the overseer looked last.
  since: number | undefined;
  now: number;
  own: readonly Worker[];
  tasksOf(worker: Worker): readonly Pick<Task, "done" | "doneAt">[] | undefined;
  // How one that is still there stands, and how one ended.
  stepOf(worker: Worker): string;
  endOf(worker: Worker): string;
}

export const wasAway = ({ since, now }: Pick<Away, "since" | "now">): boolean => since !== undefined && now - since > AWAY_MS;

export function awayLine({ since, now, own, tasksOf, stepOf, endOf }: Away): string | undefined {
  if (!wasAway({ since, now })) return undefined;
  const inCloud = own.filter((worker) => worker.cloud && (occupies(worker) || (worker.leftAt ?? 0) >= since!));
  if (!inCloud.length) return undefined;
  const line = (worker: Worker) => {
    const tasks = tasksOf(worker), done = tasks?.filter((task) => task.done) ?? [], fresh = done.filter(({ doneAt }) => Date.parse(doneAt ?? "") >= since!).length;
    return [`${worker.spec} ${worker.target}`, APP_NAMES[cloudKey(worker.host)], occupies(worker) ? stepOf(worker) : endOf(worker), tasks && `${done.length} of ${tasks.length} tasks done${fresh ? `, ${fresh} of them since then` : ""}`].filter(Boolean).join(" · ");
  };
  return [`Nobody looked for ${away(now - since!)}. In the cloud since then:`, ...inCloud.map((worker) => `  ${line(worker)}`), "Tell the user all of it in one message."].join("\n");
}

const away = (ms: number) => ms < 2 * 60 * 60_000 ? `${Math.round(ms / 60_000)} minutes` : `${Math.round(ms / (60 * 60_000))} hours`;
