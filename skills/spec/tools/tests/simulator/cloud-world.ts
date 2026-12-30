import type { CloudCommit } from "../../crew/rules/cloud-report";
import type { CloudSight } from "../../crew/cloud-observer";
import { occupies, type CrewRun, type Worker } from "../../crew/rules/crews";
import { askedQuestions, hears, type Mind } from "./cloud-talk";
import type { Session } from "./fake-hosts";
import type { Phase } from "./plan";

// What cloud workers pushed, the phases' branches on origin and what the board says of their tasks, as it really is.

export const BASE = "c0ffee";
const LIVE = ["starting", "uncertain", "started"];

export interface Tick { spec: string; phase: string; task: string; sha: string; by: string; at: "here" | "origin" }

// What is wrong with a commit until the worker pushes another one.
export type Wrong = "conflict" | "doctor" | "key";

// `heard`: how much it was told before it last pushed. `at`: when it first did. `read`: its last push when a tick last read it.
interface Line { at?: number; last?: number; read?: { last: number | undefined }; commits: CloudCommit[]; heard: number; mind: Mind; wrong?: { tip: string; what: Wrong } }

export type CloudDoes = "claims" | "finishes" | "asks" | "dies" | "leaves edits" | "gives back" | "one task" | "all but done" | "done too early";

export const tasksOf = ({ id }: Pick<Phase, "id">) => [`${id}.1`, `${id}.2`];
export const laneOf = ({ spec, group }: Pick<Phase, "spec" | "group">) => `feat/${spec}-${group}`;

export function cloudWorld(plan: readonly Phase[], workers: () => readonly Worker[], violations: string[], now: () => number) {
  const writes: { worker: string; tip: string; destination: string }[] = [];
  const lines = new Map<string, Line>();
  // Which commits each commit has, itself included.
  const holds = new Map<string, ReadonlySet<string>>([[BASE, new Set([BASE])]]);
  const branches = new Map<string, string>(plan.map((phase) => [laneOf(phase), BASE]));
  let ticks: Tick[] = [], made = 0;
  // The tips as the last round on this computer saw them.
  const saved = new Map<string, { tip: string; since: number }>();
  let readAt = 0;
  // What was pushed for a launch that was closed already.
  const late = new Set<string>();
  // Sessions whose machine failed in its setup. Claude says that they started. A message wakes one, if its setup works by then.
  const stuck = new Set<string>(), woken = new Set<string>();
  const machines = { setupFails: false };
  // By start: who was over when it looked for the last time, right before its claim. After that nothing calls it back.
  const overWhenAsked = new Map<string, ReadonlySet<string>>();

  const has = (commit: string, sha: string) => holds.get(commit)?.has(sha) === true;
  const phaseOf = ({ spec, target }: Pick<Worker, "spec" | "target">) => plan.find((phase) => phase.spec === spec && phase.id === target)!;
  const isDone = (phase: Phase, task: string) => phase.done || ticks.some((tick) => tick.spec === phase.spec && tick.task === task);

  function commit(...parents: string[]): string {
    const sha = `c${String(++made).padStart(6, "0")}`;
    holds.set(sha, new Set([sha, ...parents.flatMap((parent) => [...holds.get(parent) ?? []])]));
    return sha;
  }

  function lineOf({ cloud }: Worker): Line {
    const known = lines.get(cloud!.branch) ?? { commits: [], heard: 0, mind: { known: new Set(), answers: new Map(), texts: new Map() } };
    lines.set(cloud!.branch, known);
    return known;
  }

  function push(row: Worker, { subject = "work", body = "", notes = [], merges = [] }: { subject?: string; body?: string; notes?: string[]; merges?: string[] }) {
    const line = lineOf(row), { commits } = line, said = [...commits.length ? [] : ["Spec-Session: session_01Claude"], ...notes];
    const sha = commit(commits.at(-1)?.sha ?? row.cloud!.base!, ...merges);
    line.at ??= now();
    if (occupies(row)) line.last = now();
    if (!occupies(row)) late.add(sha);
    commits.push({ sha, subject, body, notes: said.map((note) => ({ name: note.split(": ")[0]!, value: note.split(": ")[1]! })) });
    branches.set(row.cloud!.branch, sha);
  }

  const questions = askedQuestions(plan);
  // It sleeps after its "done" or its question until somebody writes to it.
  function isAsleep(row: Worker, told: number): boolean {
    const { commits, heard } = lineOf(row), tip = commits.at(-1);
    return tip?.notes.some(({ value }) => value === "done" || value === "parked") === true && heard === told;
  }

  function act(session: Session, does: CloudDoes): void {
    const row = workers().find((worker) => worker.session === session.id && worker.cloud);
    if (does === "dies" || does === "leaves edits") session.life = "died";
    if (!row || session.life === "died" || isAsleep(row, session.told.length)) return;
    if (stuck.has(session.id)) {
      if (machines.setupFails || !session.told.length) return;
      stuck.delete(session.id);
      woken.add(session.id);
    }
    const phase = phaseOf(row), tasks = tasksOf(phase), lane = branches.get(laneOf(phase))!;
    const unread = session.told.slice(lineOf(row).heard), ack = unread.map((text) => `Spec-Ack: ${/^Message (\d+)/.exec(text)![1]}`);
    for (const text of unread) violations.push(...hears(lineOf(row).mind, `${row.title} (${row.id})`, text));
    lineOf(row).heard = session.told.length;
    switch (does) {
      case "one task": return push(row, { body: "one is done", notes: [...ack, `Spec-Task: ${tasks.find((task) => !isDone(phase, task)) ?? tasks[0]}`] });
      case "asks": return push(row, { body: `Which one, ${row.id} ${lineOf(row).commits.length}?\nRecommended: the first`, notes: [...ack, "Spec-State: parked"] });
      case "all but done": return push(row, { body: "all of it", notes: [...ack, ...tasks.map((task) => `Spec-Task: ${task}`)], merges: [lane] });
      case "done too early": return push(row, { notes: [...ack, "Spec-State: done"] });
      case "finishes": return push(row, { body: "verify: passed", notes: [...ack, ...tasks.map((task) => `Spec-Task: ${task}`), "Spec-State: done"], merges: [lane] });
      default: return push(row, { body: "half of it", notes: ack });
    }
  }

  // The newest worker whose machine really never came up, as of then, unless one that was made after it did. `tried`: who
  // was sent since and shows nothing yet. `upTo`: judged for this start, by whoever was made before it and was over when it
  // was last asked whether to go. `begun`: what shows that a later one began.
  function trouble(at: number, { upTo, begun }: { upTo?: Worker; begun?(row: Worker): boolean } = {}) {
    const rows = workers(), made = upTo ? rows.slice(0, rows.findIndex(({ id }) => id === upTo.id) + 1) : rows;
    const there = made.filter(({ cloud, sentAt }) => cloud && sentAt !== undefined), hasPushed = (row: Worker) => { const [first] = lineOf(row).commits; return first !== undefined && !late.has(first.sha); };
    const over = upTo && overWhenAsked.get(upTo.id);
    const isDead = (row: Worker) => (row.leftAt ?? Infinity) <= at && (!over || over.has(row.id)) && !hasPushed(row) && (row.state === "withdrawn" || row.cloud?.leaves?.why === "silent");
    // For starts at the same time, the first in stored order sets the hour.
    const dead = there.filter(isDead).toSorted((a, b) => b.madeAt - a.madeAt)[0], later = there.filter(({ madeAt }) => dead && madeAt > dead.madeAt);
    if (!dead || later.some(begun ?? hasPushed)) return { dead: undefined, isPaused: false, tried: [] };
    return { dead, isPaused: at - dead.leftAt! < 60 * 60_000, tried: later.filter((row) => occupies(row) && at - row.madeAt < 60 * 60_000) };
  }

  const sight: CloudSight = {
    branch: ({ cloud }) => ({ ok: true, value: { ...saved.get(cloud!.branch), readAt } }),
    commits(worker, tip) {
      const { commits } = lineOf(worker);
      return { ok: true, value: commits.slice(0, commits.findIndex(({ sha }) => sha === tip) + 1) };
    },
  };

  return {
    late, sight, stuck, woken, machines, overWhenAsked,
    // Number of rows already present when the overseer requested each move.
    movedAt: new Map<string, number>(),
    rows: () => workers().filter(({ cloud }) => cloud),
    // A start without an answer never arrived, from now on.
    losesStarts: false,
    // The next message never arrives, whatever Claude says.
    losesNext: false,
    limitIsUsedUp: false,
    // From 90% on.
    isLimitNear: false,
    // It answers every start with a refusal.
    refusesStarts: false,
    // Its pull request is in review, so the phase's branch takes no commits.
    isInReview: false,
    // Every message that was about to be sent, without its number.
    attempts: new Set<string>(),
    pushedAt: (row: Worker) => lineOf(row).at,
    // As far as whoever closed it could know: it reads the branch once, and a push after that is a late one.
    lastPushAt: (row: Worker) => { const { last, read } = lineOf(row); return read ? read.last : last; },
    lastRound: ({ cloud }: Worker) => ({ ...saved.get(cloud!.branch), readAt }),
    // What a round of this computer showed of it, as crew/cloud-sight.ts reads it from the hub.
    isSeenPushing: ({ cloud }: Worker) => (saved.get(cloud?.branch ?? "")?.tip ?? cloud?.base) !== cloud?.base,
    trouble,
    wrongToStart: ({ id, title, cloud }: Worker) => [
      ...cloud?.base !== undefined && branches.get(cloud.branch) === cloud.base ? [] : [`${title} (${id}) was started without a branch of its own`],
    ],
    // One that a crew chose by itself.
    wrongToFill(row: Worker, runs: readonly CrewRun[]): string[] {
      if (!row.cloud?.filled) return [];
      const own = workers().filter(({ cloud, run, state }) => cloud && run === row.run && LIVE.includes(state)).length;
      const run = runs.find(({ id }) => id === row.run), refill = run?.cloudRefill;
      const limit = refill === "invalid" ? 0 : refill?.limit ?? run?.cloudWorkers ?? 0;
      const { dead, isPaused, tried } = trouble(now(), { upTo: row }), before = workers().filter(({ id, spec, target, kind }) => id !== row.id && kind === "execute" && spec === row.spec && target === row.target);
      return [
        ...limit !== "uncapped" && own > limit ? [`${row.title} is number ${own} in the cloud, and a person said ${limit}`] : [],
        ...refill && refill !== "invalid" && (row.host !== refill.host || row.cloud.profile?.home !== refill.home) ? [`${row.title} went to the wrong account`] : [],
        ...dead && (isPaused || tried.some(({ id }) => id !== row.id)) ? [`${row.title} was sent to the cloud by itself, and ${dead.title} never began there`] : [],
        ...phaseOf(row).offCloud ? [`${row.title} went to the cloud, and its file says cloud: false`] : [],
        ...before.some(({ cloud, leftWhy, sentAt, state }) => cloud && ((state === "withdrawn" && sentAt !== undefined) || leftWhy === "went quiet in the cloud" || leftWhy === "was brought back to this computer")) ? [`${row.title} was sent to the cloud again by itself`] : [],
      ];
    },
    // A round of this computer. It keeps the tip of a branch that is gone.
    round() {
      readAt = now();
      for (const { cloud } of workers().filter((worker) => worker.cloud && occupies(worker))) {
        const tip = branches.get(cloud!.branch);
        if (tip !== undefined && saved.get(cloud!.branch)?.tip !== tip) saved.set(cloud!.branch, { tip, since: readAt });
      }
    },
    unreadable: new Set<string>(),
    pulls: new Map<string, import("../../pr/pull-event-rules").SeenPull>(),
    shared: new Set<string>(),
    merge(worker: Worker, destination: string) {
      branches.set("main", commit(branches.get("main") ?? BASE, branches.get(destination)!));
      phaseOf(worker).merged = true;
    },
    prepare(worker: Worker) {
      const phase = phaseOf(worker), lane = laneOf(phase), head = branches.get(lane), main = branches.get("main");
      if (phase.needsMerged?.length && head && main && !has(head, main)) branches.set(lane, commit(head, main));
      return branches.get(lane);
    },
    plan, branches, violations, questions, has, phaseOf, isDone, lineOf, act, push,
    // Which process is at a worker, by its turn and in truth.
    turns: new Map<string, string>(),
    delivering: new Map<string, string>(),
    // By worker and commit.
    observations: [] as string[][],
    writes,
    snapshots: new Set<string>(),
    sharedPushes: [] as string[],
    get delivered() { return new Set(writes.map(({ worker, tip }) => worker + " " + tip)); },
    notes: new Map<string, string>(),
    tickAttempts: [] as string[],
    ticks: () => ticks,
    unsent: () => ticks.filter(({ at }) => at === "here").map((tick) => ({ ...tick, held: false })),
    // The board as this computer shows it, also with what is only saved here.
    tick(tick: Tick) {
      this.tickAttempts.push(tick.task);
      const phase = phaseOf({ spec: tick.spec, target: tick.phase });
      if (!isDone(phase, tick.task)) ticks.push(tick);
      phase.done = tasksOf(phase).every((task) => isDone(phase, task));
    },
    // The board didn't keep it.
    drop(tick: Tick) {
      ticks = ticks.filter((each) => each !== tick);
      phaseOf({ spec: tick.spec, target: tick.phase }).done = false;
    },
    advance(branch: string) { branches.set(branch, commit(branches.get(branch)!)); },
    laneMoves(row: Worker) { this.advance(laneOf(phaseOf(row))); },
    goesWrong(row: Worker, what: Wrong) { const tip = lineOf(row).commits.at(-1)?.sha; if (tip) lineOf(row).wrong = { tip, what }; },
  };
}
export type CloudWorld = ReturnType<typeof cloudWorld>;
