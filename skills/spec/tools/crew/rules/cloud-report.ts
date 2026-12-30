import { isGateItem } from "../../core/gate";
import type { Worker } from "./crews";
import type { CloudRun } from "./cloud-run";
import type { PhaseDoc } from "../../plan/docs/phase-doc";

// What a cloud worker says in the messages of its commits. Nobody can ask it, so its branch is all there is.

export interface CloudNote {
  name: string;
  value: string;
}

// A commit of the worker's own line, oldest first. `notes` are the ones Git read from the last paragraph.
export interface CloudCommit {
  sha: string;
  subject: string;
  body: string;
  notes: readonly CloudNote[];
}

export type CloudState = { kind: "working" } | { kind: "parked"; question: string; sha: string } | { kind: "done"; checks: string; sha: string };

export interface CloudReport {
  // In the order they were pushed, each with the first commit that names it. So reading again gives the same.
  tasks: { id: string; sha: string }[];
  state: CloudState;
  // Claude's own id, when the machine showed it.
  session?: string;
  acknowledged: number;
  answerConfirmed?: boolean;
  // The last words, for whoever goes on.
  lastBody?: string;
  // What the worker should hear about. None of it changes the rest.
  problems: string[];
  // Its newest commit says "done", and that doesn't hold.
  doneTooEarly?: true;
}

export interface CloudQuestion {
  cloud?: CloudRun;
  phase: string;
  // Every phase of the spec, because a task keeps its id when it moves.
  phases: readonly Pick<PhaseDoc, "id" | "tasks">[];
  // The message that answered a parked commit. The commits can't tell it from any other message.
  answered?: { sha: string; number: number };
}

export function reportFor({ cloud, message, target }: Worker, phases: CloudQuestion["phases"]): CloudQuestion {
  const { sha, answerNumber: number } = cloud?.question ?? {};
  const boundaries = message?.number && message.boundary ? { ...cloud?.boundaries, [message.number]: message.boundary } : cloud?.boundaries;
  return { phase: target, phases, ...(cloud && { cloud: { ...cloud, boundaries } }),
    ...(sha !== undefined && number !== undefined && { answered: { sha, number } }) };
}

export function readReport(commits: readonly CloudCommit[], at: CloudQuestion): CloudReport {
  const said = commits.flatMap((commit) => commit.notes.map((note) => ({ commit, ...normal(note) })));
  const wrong = said.flatMap((each) => noteProblems(each, at));
  const tasks = finishedTasks(said, at);
  const { acknowledged, isConfirmed } = confirmations(commits, said, at, wrong), answerConfirmed = isConfirmed(at.answered?.number);
  const done = doneAtTip(commits.at(-1), tasks, at);
  const session = said.find(({ name, value }) => name === "spec-session" && value)?.value;
  const lastBody = commits.map(words).findLast((each) => each !== undefined);
  return {
    tasks: [...tasks].map(([id, sha]) => ({ id, sha })),
    state: done?.state ?? parkedOn(said, isConfirmed, at) ?? { kind: "working" },
    ...(session && { session }), acknowledged, ...(at.answered && { answerConfirmed }), ...(lastBody && { lastBody }),
    problems: [...startProblems(commits), ...commits.flatMap((commit, index) => unreadNotes(commit, commits.slice(index))), ...wrong, ...(done?.problems ?? [])],
    ...(done?.problems.length && { doneTooEarly: true as const }),
  };
}

type Said = CloudNote & { commit: CloudCommit };

const told = ({ sha }: CloudCommit, problem: string) => `${sha.slice(0, 7)}: ${problem}`;

// Git reads a name in any case.
const normal = ({ name, value }: CloudNote): CloudNote => ({ name: name.toLowerCase(), value: value.trim() });

function confirmations(commits: readonly CloudCommit[], said: Said[], { cloud }: CloudQuestion, problems: string[]) {
  const positions = new Map(commits.map(({ sha }, index) => [sha, index]));
  const eligible = (number: number, commit: CloudCommit) => {
    if (!cloud) return true;
    const before = cloud.boundaries?.[number];
    if (!before || number > (cloud.lastNumber ?? 0)) return false;
    return before === cloud.base || (positions.get(before) ?? Infinity) < positions.get(commit.sha)!;
  };
  const acks: { n: number; commit: CloudCommit }[] = [];
  for (const { name, value, commit } of said) {
    if (name !== "spec-ack") continue;
    const n = Number(value);
    if (!/^\d+$/.test(value) || !Number.isSafeInteger(n) || n <= 0 || !eligible(n, commit)) {
      problems.push(told(commit, `Spec-Ack "${value}" doesn't match a message you could have received`));
      continue;
    }
    acks.push({ n, commit });
  }
  const isConfirmed = (number: number | undefined) => number !== undefined
    && acks.some(({ n, commit }) => n === number || (!cloud?.leaves && n > number && eligible(number, commit)));
  return { acknowledged: Math.max(0, ...acks.map(({ n }) => n)), isConfirmed };
}

const isState = ({ name, value }: CloudNote, state: string) => name === "spec-state" && value === state;
const idsIn = ({ name, value }: CloudNote) => name === "spec-task" ? value.split(",").map((id) => id.trim()) : [];

function noteProblems(said: Said, at: CloudQuestion): string[] {
  const { name, value, commit } = said;
  if (name === "spec-task") return idsIn(said).flatMap((id) => taskProblem(id, at) ?? []).map((problem) => told(commit, problem));
  if (name === "spec-state" && !isState(said, "parked") && !isState(said, "done")) return [told(commit, `Spec-State is parked or done, not "${value}"`)];
  return [];
}

function finishedTasks(said: readonly Said[], at: CloudQuestion): Map<string, string> {
  const tasks = new Map<string, string>();
  for (const each of said) for (const id of idsIn(each)) if (!tasks.has(id) && taskProblem(id, at) === undefined) tasks.set(id, each.commit.sha);
  return tasks;
}

// The newest question, until its own answer is confirmed.
function parkedOn(said: readonly Said[], isConfirmed: (number: number | undefined) => boolean, { cloud, answered }: CloudQuestion): CloudState | undefined {
  const commit = said.findLast((each) => isState(each, "parked"))?.commit;
  if (!commit || isConfirmed(answered?.sha === commit.sha ? answered.number : cloud?.answers?.[commit.sha])) return undefined;
  return { kind: "parked", question: words(commit) ?? commit.subject, sha: commit.sha };
}

// "Done" is a claim to check. It holds with every open task named and what the checks said.
function doneAtTip(tip: CloudCommit | undefined, tasks: ReadonlyMap<string, string>, at: CloudQuestion): { state?: CloudState; problems: string[] } | undefined {
  if (!tip?.notes.some((note) => isState(normal(note), "done"))) return undefined;
  const checks = words(tip), missing = openTasks(at).filter((id) => !tasks.has(id));
  if (!missing.length && checks !== undefined) return { state: { kind: "done", checks, sha: tip.sha }, problems: [] };
  return { problems: [
    ...(missing.length ? [told(tip, `done, but no commit names ${missing.join(", ")}`)] : []),
    ...(checks === undefined ? [told(tip, "done, but its message has no results of the checks")] : []),
  ] };
}

// Only a task that began in this phase can have moved away from it. Any other one belongs to somebody else's work.
function taskProblem(id: string, { phase, phases }: CloudQuestion): string | undefined {
  const home = phases.find(({ tasks }) => tasks.some((each) => each.id === id)), task = home?.tasks.find((each) => each.id === id);
  if (!home || !task) return `there is no task "${id}"`;
  if (home.id !== phase && !id.startsWith(`${phase}.`)) return `${id} belongs to phase ${home.id}, not to phase ${phase}`;
  return isApproval(task) ? `${id} is an approval, which no commit can give; park and ask for it` : undefined;
}

// Approvals are left out. No commit can give one.
export const openTasks = ({ phase, phases }: CloudQuestion): string[] => phases.filter(({ id }) => id === phase).flatMap(({ tasks }) => tasks.filter((task) => !task.done && !isApproval(task)).map(({ id }) => id));

const isApproval = (task: PhaseDoc["tasks"][number]) => task.gate || isGateItem(task.text);

// Merging one's own branch into another one leaves only the other one's commits in this line.
function startProblems([first]: readonly CloudCommit[]): string[] {
  if (!first || first.notes.some((note) => normal(note).name === "spec-session")) return [];
  return [told(first, "this branch doesn't begin with your Spec-Session commit, so earlier commits may be hidden. Always merge into your own branch, and name what is missing again in an empty commit")];
}

const NAMES = new Set(["spec-session", "spec-task", "spec-state", "spec-ack"]);
const NOTE_LINE = /^(Spec-[A-Z]\w*|spec-(?:session|task|state|ack))\s*:(.*)$/gm;

// Notes that stand where Git reads none, or that have a name nobody reads. A later commit that says it properly settles it.
function unreadNotes(commit: CloudCommit, from: readonly CloudCommit[]): string[] {
  const read = new Set(from.flatMap(({ notes }) => notes.map(normal)).map(({ name, value }) => `${name}:${value}`));
  return [...`${commit.subject}\n${commit.body}`.matchAll(NOTE_LINE)].flatMap(([line, name = "", value = ""]) => {
    const note = normal({ name, value });
    if (!NAMES.has(note.name)) return [told(commit, `nobody reads ${name}`)];
    return read.has(`${note.name}:${note.value}`) ? [] : [told(commit, `"${line.trim()}" doesn't count there. Notes stand together in the last paragraph, with Co-Authored-By`)];
  });
}

const NOTE_OR_SIGNATURE = /^(Spec-\w+|[\w-]+-by|Claude-Session)\s*:/i;

// Without the notes. The last paragraph can hold more than them: "Recommended: yes" looks like a note to Git.
function words({ body }: CloudCommit): string | undefined {
  return body.split("\n").filter((line) => !NOTE_OR_SIGNATURE.test(line)).join("\n").trim() || undefined;
}
