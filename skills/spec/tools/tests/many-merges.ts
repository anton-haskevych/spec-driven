import { join } from "node:path";
import { gitCommand } from "../core/git-process";
import type { AsyncRunner, Runner, RunResult } from "../core/run";
import { bookkeeping } from "../hub/change";
import { pullAnswer } from "../pr/pull-answers";
import { storePulls } from "../pr/seen-pulls";
import { SETTINGS_FILE } from "../playbook/settings";
import { serializeDoc } from "../record/document";
import { storeWrite } from "../record/confirm-write";
import { settle as settleBoard } from "../sync/settle";
import { settlePorts } from "../sync/settle-ports";
import { fakeHistory } from "./fake-history";
import { docOf, fakeRecord, historyOf, seedRecord, type FakeRecord } from "./fake-record";
import { valueOf } from "./hub-fixture";
import { listedPr, MANUAL, MERGED_AT, mergedWork, ROOT, type MergedWork, type Work } from "./merged-work";
import { PROJECT, projectInHub, saw, seedProject } from "./project-in-hub";
import { STUB_ORIGIN } from "./stub-runner";

const SETTINGS = `---\ndocs: main\nboard:\n  record: on\ndeploy:\n  paths: ["${MANUAL}"]\n---\n`;
const said = (stdout: string): RunResult => ({ code: 0, stdout, stderr: "" });

type Counts = Record<string, number>;
const count = (counts: Counts, what: string) => { counts[what] = (counts[what] ?? 0) + 1; };

// A board with as much merged work of each kind as asked for. The settle, its rules and the hub are the real ones. Git, GitHub
// and the board's ref are made up, and every question to them is counted.
// Not here: what opening the clone asks, a spec branch that was cut again, and a release that failed and recovered.
export function manyMerges(wanted: Partial<Record<Work, number>>, { minutesLater = 24 * 60, settings = SETTINGS } = {}) {
  const project = projectInHub("many-merges-"), { root, hub } = project;
  const works = Object.entries(wanted).flatMap(([kind, many]) => Array.from({ length: many }, () => kind as Work)).map((kind, n) => mergedWork(kind, n + 1));
  const git = madeUpGit(root, works), record = countedRecord(fakeRecord()), github = madeUpGitHub(works), unanswered: string[] = [];
  const answered = (argv: readonly string[], answer: RunResult | undefined) => answer ?? (unanswered.push(argv.join(" ")), { code: 1, stdout: "", stderr: "nobody made this up" });
  const runner: Runner = { run: (argv) => answered(argv, git.answer(argv)) };
  const network: AsyncRunner = { run: async (argv) => answered(argv, github.answer(argv)) };
  let now = Date.parse(MERGED_AT) + minutesLater * 60_000;

  const docs: Record<string, unknown> = Object.assign({}, ...works.map((work) => work.docs));
  seedProject(hub, root, { main: git.main(), at: now, files: new Map([[SETTINGS_FILE, settings]]), record: { tip: seedRecord(record.port, docs), docs } });
  const lease = valueOf(bookkeeping.takeLease(hub, "round", "round", now, 1000))!;
  valueOf(storePulls(hub, PROJECT, works.map((work) => pullAnswer(listedPr(work))!), now, lease));
  // As the real port does it after a push.
  record.port.landed = (tip, began) => storeWrite(hub, PROJECT, historyOf(record.port), tip, began);

  const specPath = (kind: Work, file: string) => `specs/${works.find(({ spec }) => spec.startsWith(`${kind}-`))!.spec}/${file}.json`;

  async function settle() {
    // As after a new read of the board and the PRs.
    now += 60_000;
    storeWrite(hub, PROJECT, historyOf(record.port), record.port.tip!, now);
    const before = record.port.tip;
    for (const counts of [git.asked, record.asked, github.asked]) for (const what of Object.keys(counts)) delete counts[what];
    const ports = settlePorts(hub, PROJECT, { cwd: root, commonDir: join(root, ".git"), runner, network }, record.port, () => now);
    // The tests run from a source checkout, which releases nothing.
    const answer = await settleBoard({ ...ports, source: false }, now);
    if (unanswered.length) throw Error(`nobody made up an answer to ${unanswered.join(", ")}`);
    return { said: answer, wrote: record.port.tip !== before, git: { ...git.asked }, board: { ...record.asked }, github: { ...github.asked } };
  }

  return {
    settle,
    // The first settle that neither writes nor asks GitHub. One looks at ten merges at most.
    async untilQuiet() {
      for (let left = works.length; left >= 0; left--) {
        const done = await settle();
        if (!done.wrote && !Object.keys(done.github).length) return done;
      }
      throw Error("the settle always finds something to do");
    },
    // The document of the first spec of this kind.
    docOf: (kind: Work, file: string) => docOf(record.port, specPath(kind, file)),
    otherDocOf: (spec: string, file: string) => docOf(record.port, `specs/${spec}/${file}.json`),
    // Somebody else's change lands right before each of the next pushes, so each of them is turned down.
    othersWrite(changes: readonly { kind: Work; file: string; doc: (now: unknown) => unknown }[][]) {
      const left = [...changes], askedByThen: number[] = [];
      const next = () => {
        askedByThen.push(Object.values(git.asked).reduce((sum, each) => sum + each, 0));
        const now = left.shift();
        if (!now) return;
        record.port.racerBeforeNextPush = next;
        record.port.landFromAnotherMachine(now.map(({ kind, file, doc }) => ({ path: specPath(kind, file), text: serializeDoc(doc(docOf(record.port, specPath(kind, file)))) })));
      };
      record.port.racerBeforeNextPush = next;
      // How often Git was asked before each push from then on.
      return askedByThen;
    },
    // Somebody opens the next PR from the branch of a merged one.
    opensAnother(kind: Work, number: number) {
      const { spec, head, merge } = works.find((work) => work.spec.startsWith(`${kind}-`))!;
      const pr = { ...listedPr(works[0]!), number, headRefName: `feat/${spec}`, headRefOid: merge, state: "OPEN", mergeCommit: null, mergedAt: null };
      valueOf(storePulls(hub, PROJECT, [pullAnswer(pr)!], now, lease));
      return head;
    },
    // Every Git with this command runs out of time, until told otherwise.
    gitFails(command: string | undefined) { git.state.fails = command; },
    workOf: (kind: Work) => works.find(({ spec }) => spec.startsWith(`${kind}-`))!,
    boardIsAway(isAway: boolean) { record.port.offline = isAway; },
    // The commits that were in no clone here turn out to be in their PRs.
    commitsArrive: () => git.arrive(),
    // Main gets the merges that it lacked.
    mainMoves() { saw(hub, git.moves(), now); },
    [Symbol.dispose]: () => project[Symbol.dispose](),
  };
}

function madeUpGit(root: string, works: readonly MergedWork[]) {
  const asked: Counts = {}, files = new Map(works.flatMap((work) => work.files));
  const history = fakeHistory(new Map<string, readonly string[]>([[ROOT, []], ...works.flatMap(({ parents }) => parents)]), undefined, files), { parents, refs } = history;
  const origin = "refs/remotes/origin/main", main = () => refs.get(origin)!;
  const merges = (these: readonly MergedWork[]) => { for (const { merge } of these) { parents.set(merge, [main()]); refs.set(origin, merge); } };
  refs.set(origin, ROOT);
  merges(works.filter(({ onMain }) => onMain));
  const late = works.filter(({ onMain }) => !onMain);
  for (const { merge } of late) parents.set(merge, [main()]);
  const state: { fails?: string } = {};
  return {
    asked, main, state,
    arrive() { for (const { head, work } of works.filter(({ isMissing }) => isMissing)) { parents.set(work, [ROOT]); parents.set(head, [work]); } },
    moves() { merges(late.splice(0)); return main(); },
    answer(argv: readonly string[]) {
      const words = gitCommand(argv), [command = ""] = words;
      // Git's own files answer it, without a process (core/git-process.ts).
      if (words.includes("--git-common-dir")) return said(join(root, ".git"));
      count(asked, command);
      if (command === state.fails) return { code: 124, stdout: "", stderr: "timed out after 20000 ms" };
      const known = history.answer(argv);
      if (known) return known;
      // A PR's commits come in with it. Nobody has more of these.
      if (command === "fetch") return said("");
      if (command === "ls-remote" && words.includes("--symref")) return said(`ref: refs/heads/main\tHEAD\n${main()}\tHEAD\n`);
      if (command === "remote") return said(STUB_ORIGIN);
      return words.includes("--show-prefix") ? said("") : undefined;
    },
  };
}

// Each of these is at least one process of the real port.
function countedRecord(port: FakeRecord) {
  const asked: Counts = {};
  const { fetchTip, blobIdsByPath, readBlob, readBlobs } = port;
  Object.assign(port, {
    fetchTip: () => (count(asked, "fetchTip"), fetchTip()),
    blobIdsByPath: (tip: string) => (count(asked, "blobIdsByPath"), blobIdsByPath(tip)),
    readBlob: (version: string) => (count(asked, "readBlob"), readBlob(version)),
    readBlobs: (versions: readonly string[]) => (count(asked, "readBlobs"), readBlobs(versions)),
  });
  return { asked, port };
}

// It merged every PR, and no workflow ran for any of them.
function madeUpGitHub(works: readonly MergedWork[]) {
  const asked: Counts = {};
  return {
    asked,
    answer(argv: readonly string[]) {
      const path = argv.find((word) => word.startsWith("repos/"))?.slice("repos/o/r/".length) ?? "";
      const [, number, part] = /^pulls\/(\d+)(\/files)?/.exec(path) ?? [], work = works.find((each) => each.number === Number(number));
      count(asked, work ? "pulls" : "runs");
      if (path.startsWith("actions/runs?")) return said(JSON.stringify([{ total_count: 0, workflow_runs: [] }]));
      if (!work) return undefined;
      const { head, merge } = work, files = work.files[0]![1];
      return said(JSON.stringify(part ? [files.map((filename) => ({ filename, status: "modified" }))]
        : { number: work.number, merged: true, merge_commit_sha: merge, base: { ref: "main" }, head: { sha: head }, merged_at: MERGED_AT, changed_files: files.length }));
    },
  };
}
