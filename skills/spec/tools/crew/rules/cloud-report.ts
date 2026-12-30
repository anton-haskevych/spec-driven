import { isGateItem } from "../../core/gate";
import type { WorkKind } from "../../core/work-kind";
import type { Worker } from "./crews";
import type { CloudRun } from "./cloud-run";
import { closesWithEvidence } from "./cloud-evidence";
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

export interface FinishedTask {
  id: string;
  sha: string;
  // What the worker saw or did. Only for setup and checks.
  saw?: string;
  // Pushed after its work was last brought home.
  isNew?: true;
}

export interface CloudReport {
  // In the order they were pushed. Code keeps the first commit that names a task, so reading again gives the same. For setup
  // and checks the newest one counts, because its text is the evidence.
  tasks: FinishedTask[];
  state: CloudState;
  // Claude's own id, when the machine showed it.
  session?: string;
  acknowledged: number;
  answerConfirmed?: boolean;
  // The last words, for whoever goes on.
  lastBody?: string;
  // Every text of setup and checks that is no evidence. A change outside Git can be noted in any of them.
  noted?: string;
  // What the worker should hear about. None of it changes the rest.
  problems: string[];
  // Its newest commit says "done", and that doesn't hold.
  doneTooEarly?: true;
}

export interface CloudQuestion {
  cloud?: CloudRun;
  phase: string;
  // The kind of work it was sent for.
  work?: WorkKind;
  // Every phase of the spec, because a task keeps its id when it moves.
  phases: readonly Pick<PhaseDoc, "id" | "tasks">[];
  // The message that answered a parked commit. The commits can't tell it from any other message.
  answered?: { sha: string; number: number };
}

export function reportFor({ cloud, message, target, launch }: Worker, phases: CloudQuestion["phases"]): CloudQuestion {
  const { sha, answerNumber: number } = cloud?.question ?? {};
  const boundaries = message?.number && message.boundary ? { ...cloud?.boundaries, [message.number]: message.boundary } : cloud?.boundaries;
  return { phase: target, phases, ...(launch?.work && { work: launch.work }), ...(cloud && { cloud: { ...cloud, boundaries } }),
    ...(sha !== undefined && number !== undefined && { answered: { sha, number } }) };
}

export function readReport(commits: readonly CloudCommit[], at: CloudQuestion): CloudReport {
  const said = commits.flatMap((commit) => commit.notes.map((note) => ({ commit, ...normal(note) })));
  const { tasks, wrong: unclosed } = closesWithEvidence(at.work) ? seenTasks(commits, at) : { tasks: finishedTasks(said, at), wrong: [] };
  const wrong = [...said.flatMap((each) => noteProblems(each, at)), ...unclosed];
  const { acknowledged, isConfirmed } = confirmations(commits, said, at, wrong), answerConfirmed = isConfirmed(at.answered?.number);
  const done = doneAtTip(commits.at(-1), tasks, at);
  const session = said.find(({ name, value }) => name === "spec-session" && value)?.value;
  const lastBody = commits.map(words).findLast((each) => each !== undefined);
  const noted = closesWithEvidence(at.work) ? textsBeside(tasks, commits) : undefined;
  return {
    tasks: [...tasks.values()],
    state: done?.state ?? parkedOn(said, isConfirmed, at) ?? { kind: "working" },
    ...(session && { session }), acknowledged, ...(at.answered && { answerConfirmed }), ...(lastBody && { lastBody }), ...(noted && { noted }),
    problems: [...startProblems(commits), ...commits.flatMap((commit, index) => unreadNotes(commit, commits.slice(index))), ...wrong, ...(done?.problems ?? [])],
    ...(done?.problems.length && { doneTooEarly: true as const }),
  };
}

function textsBeside(tasks: ReadonlyMap<string, FinishedTask>, commits: readonly CloudCommit[]): string {
  const evidence = new Set([...tasks.values()].map(({ sha }) => sha));
  return commits.flatMap((commit) => evidence.has(commit.sha) ? [] : words(commit) ?? []).join("\n\n");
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
  if (name === "spec-task" && closesWithEvidence(at.work)) return [told(commit, `phase ${at.phase} is ${at.work} work, which no commit finishes. Say what you saw in the text of an empty commit and name the task there with Spec-Evidence: ${value}`)];
  if (name === "spec-task") return idsIn(said).flatMap((id) => taskProblem(id, at) ?? []).map((problem) => told(commit, problem));
  if (name === "spec-evidence" && !closesWithEvidence(at.work)) return [told(commit, `phase ${at.phase} is code. Name the task with Spec-Task: ${value}, on the commit that finishes it or on an empty one`)];
  if (name === "spec-state" && !isState(said, "parked") && !isState(said, "done")) return [told(commit, `Spec-State is parked or done, not "${value}"`)];
  return [];
}

function finishedTasks(said: readonly Said[], at: CloudQuestion): Map<string, FinishedTask> {
  const tasks = new Map<string, FinishedTask>();
  for (const each of said) for (const id of idsIn(each)) if (!tasks.has(id) && taskProblem(id, at) === undefined) tasks.set(id, { id, sha: each.commit.sha });
  return tasks;
}

// What setup and checks say. A later commit that counts settles what was wrong about the same task before.
function seenTasks(commits: readonly CloudCommit[], at: CloudQuestion): { tasks: Map<string, FinishedTask>; wrong: string[] } {
  const tasks = new Map<string, FinishedTask>(), carried = commits.findIndex(({ sha }) => sha === at.cloud?.carried);
  let wrong: { id: string; problem: string }[] = [];
  for (const [index, commit] of commits.entries()) {
    const named = commit.notes.map(normal).filter(({ name }) => name === "spec-evidence").map(({ value }) => value);
    for (const value of named) {
      const [id = ""] = value.split(/[\s,]+/), saw = words(commit);
      if (isDoneElsewhere(id, at)) continue;
      const problem = evidenceProblem(commit, { id, isAlone: named.length === 1 && id === value }, at);
      if (problem !== undefined) wrong.push({ id, problem: told(commit, problem) });
      else if (saw !== undefined) {
        tasks.set(id, { id, sha: commit.sha, saw, ...(index > carried && { isNew: true as const }) });
        wrong = wrong.filter((each) => each.id !== id);
      }
    }
  }
  return { tasks, wrong: wrong.map(({ problem }) => problem) };
}

function evidenceProblem(commit: CloudCommit, { id, isAlone }: { id: string; isAlone: boolean }, at: CloudQuestion): string | undefined {
  if (!isAlone) return "Spec-Evidence names one task and nothing else, once in a commit. What you saw goes in the text above the notes. Push an empty commit for each task";
  const wrongTask = taskProblem(id, at);
  if (wrongTask) return wrongTask;
  if (at.phases.some((phase) => phase.id !== at.phase && phase.tasks.some((task) => task.id === id))) return `${id} is in another phase now, so it is not yours any more`;
  if (commit.notes.some((note) => isState(normal(note), "parked"))) return `this text is a question, so it is no evidence for ${id}. Name the task in a commit of its own that says what you saw`;
  return words(commit) === undefined ? `nothing says what was seen for ${id}, and the subject doesn't count. Push an empty commit with that below the subject and Spec-Evidence: ${id}` : undefined;
}

const isDoneElsewhere = (id: string, { phase, phases }: CloudQuestion) => phases.some((each) => each.id !== phase && each.tasks.some((task) => task.id === id && task.done));

// The newest question, until its own answer is confirmed.
function parkedOn(said: readonly Said[], isConfirmed: (number: number | undefined) => boolean, { cloud, answered }: CloudQuestion): CloudState | undefined {
  const commit = said.findLast((each) => isState(each, "parked"))?.commit;
  if (!commit || isConfirmed(answered?.sha === commit.sha ? answered.number : cloud?.answers?.[commit.sha])) return undefined;
  return { kind: "parked", question: words(commit) ?? commit.subject, sha: commit.sha };
}

// "Done" is a claim to check. It holds with every open task named and what the checks said.
function doneAtTip(tip: CloudCommit | undefined, tasks: ReadonlyMap<string, FinishedTask>, at: CloudQuestion): { state?: CloudState; problems: string[] } | undefined {
  if (!tip?.notes.some((note) => isState(normal(note), "done"))) return undefined;
  const checks = words(tip), missing = openTasks(at).filter((id) => !tasks.has(id));
  if (!missing.length && checks !== undefined) return { state: { kind: "done", checks, sha: tip.sha }, problems: [] };
  return { problems: [
    ...(missing.length ? [told(tip, `done, but no commit ${closesWithEvidence(at.work) ? "says what was seen for" : "names"} ${missing.join(", ")}`)] : []),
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

const NAMES = new Set(["spec-session", "spec-task", "spec-evidence", "spec-state", "spec-ack"]);
const NOTE_LINE = /^(Spec-[A-Z]\w*|spec-(?:session|task|evidence|state|ack))\s*:(.*)$/gm;

// Notes that stand where Git reads none, or that have a name nobody reads. A later commit that says it properly settles it.
function unreadNotes(commit: CloudCommit, from: readonly CloudCommit[]): string[] {
  const read = new Set(from.flatMap(({ notes }) => notes.map(normal)).map(({ name, value }) => `${name}:${value}`));
  return [...`${commit.subject}\n${commit.body}`.matchAll(NOTE_LINE)].flatMap(([line, name = "", value = ""]) => {
    const note = normal({ name, value });
    if (!NAMES.has(note.name)) return [told(commit, `nobody reads ${name}`)];
    return read.has(`${note.name}:${note.value}`) ? [] : [told(commit, `"${line.trim()}" doesn't count there. Notes stand together in the last paragraph, with Co-Authored-By. An empty line comes before them, and nothing else stands there`)];
  });
}

const NOTE_OR_SIGNATURE = /^(Spec-\w+|[\w-]+-by|Claude-Session)\s*:/i;

// Without the notes. The last paragraph can hold more than them: "Recommended: yes" looks like a note to Git.
function words({ body }: CloudCommit): string | undefined {
  return body.split("\n").filter((line) => !NOTE_OR_SIGNATURE.test(line)).join("\n").trim() || undefined;
}
