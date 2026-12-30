import type { CrewStore } from "../../crew/actions/worker-row";
import type { CrewRun } from "../../crew/rules/crews";
import { isClosed } from "./checks";
import type { FakeHosts, Sent } from "./fake-hosts";
import { isForCrews, titleOf, type Phase } from "./plan";

export const isOverseers = (title: string) => title.includes(" oversee-crew ");

interface World { store: CrewStore; hosts: FakeHosts; plan: readonly Phase[]; now: number }

// Judged from the sessions that really exist, not from our rows.
export function wrongToSend({ store, hosts, plan, now }: World, by: string, { title, cwd, wakes, tells }: Sent): string[] {
  const runsHere = store.read().runs;
  const run = runsHere.find(({ spec }) => spec === title.split(" ")[0]) ?? runsHere.find(({ spec }) => !spec)!;
  if (tells) return run.overseer === by ? [] : [`${by} told ${title} something, and ${run.overseer ?? "nobody"} directs that crew`];
  // The next overseer takes no slot, and a paused crew moves too.
  if (isOverseers(title)) return [...(run.overseer !== by ? [`${by} started ${title}, and ${run.overseer ?? "nobody"} directs that crew`] : []),
    ...([...hosts.sessions, ...hosts.onItsWay()].some((other) => other.title === title) ? [`${title} was started twice`] : [])];
  const { workers, queue, runs } = store.read();
  const placed = workers.filter((worker) => worker.kind === "execute" && !worker.cloud && ["starting", "uncertain", "started"].includes(worker.state));
  const canTake = ({ id, state, overseer, workers: most }: CrewRun) => state === "running" && overseer !== undefined && placed.filter((worker) => worker.run === id).length < most;
  const promised = queue.places.filter(({ demand, offeredUntil }) => (offeredUntil ?? 0) > now && runs.some((other) => other.id === demand.crew && other.id !== run.id && canTake(other))).length;
  // What a person resumes takes a slot whatever we promised or allowed.
  const everByHand = hosts.sessions.some(({ resumed }) => resumed);
  const phase = plan.find((each) => titleOf(each) === title);
  // A message starts nobody when its session runs, and a second one goes to the same session. That can only be needed
  // when a person woke it before the first one did.
  const isNote = (other: Sent) => other.tells ?? (other.wakes && wakes && everByHand);
  const others = [...hosts.sessions.filter((session) => hosts.alive(session) && !session.byHand && !isClosed(store.read(), session)), ...hosts.onItsWay().filter((other) => !isNote(other))];
  const astray = store.read().workers.some((worker) => worker.astray && worker.cwd === cwd && worker.title !== title);
  return [
    ...(run.overseer !== by ? [`${by} started ${title}, and ${run.overseer ?? "nobody"} directs that crew`] : []),
    ...(run.state !== "running" ? [`${title} was started in a crew that is ${run.state}`] : []),
    ...(phase && !isForCrews(phase) ? [`${title} launched ${phase.work} work`] : []),
    ...(phase?.done && !wakes ? [`${title} was started again after it was done`] : []),
    ...(phase?.asked && !wakes ? [`${title} was started with a question open`] : []),
    ...(phase && phase.needs.some((need) => !plan.find(({ spec, id }) => spec === phase.spec && id === need)?.done) ? [`${title} was started before what it needs`] : []),
    ...(!everByHand && placed.length + promised > 6 ? [`${title} took a slot that was promised to another crew`] : []),
    ...(!everByHand && placed.filter((worker) => worker.run === run.id).length > run.workers ? [`${title} is one worker too many for ${run.id}`] : []),
    ...(others.some((other) => other.title === title) ? [`${title} was started twice`] : []),
    ...(astray ? [`${title} was started in the folder of a worker that came back`] : []),
  ];
}
