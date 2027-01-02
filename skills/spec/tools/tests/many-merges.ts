import { join } from "node:path";
import type { AsyncRunner, Runner, RunResult } from "../core/run";
import { confirmedClaim, storeReleased, takeHere } from "../claims/claim-store";
import { encodeRemotePayload } from "../claims/remote-payload";
import { bookkeeping } from "../hub/change";
import { newestEvent } from "../hub/events";
import { FILES_LAYOUT } from "../mainline/committed-files";
import { pullAnswer } from "../pr/pull-answers";
import { storedLists, storePulls } from "../pr/seen-pulls";
import { SETTINGS_FILE } from "../playbook/settings";
import { serializeDoc } from "../record/document";
import { storeWrite } from "../record/confirm-write";
import { settle as settleBoard } from "../sync/settle";
import type { SettleEnding } from "../sync/settle-ending";
import { upkeepOn } from "../sync/keep-current";
import { lookedAt } from "../sync/judged-projects";
import { releaseChecks } from "../sync/release-observe";
import { hearStuck } from "../sync/stuck-specs";
import { storedMain } from "../sync/tips";
import { seenMerges } from "../board/seen-merges";
import { read } from "../hub/open";
import { planSourceOf } from "../plan/read-plans";
import { toPrRows } from "../pr/checks/rollup";
import { confirmedRecord } from "../record/confirmed";
import { settlePorts } from "../sync/settle-ports";
import { countedRecord, madeUpGit, madeUpGitHub } from "./counted-answers";
import { fakeOrigin, originPorts } from "./fake-origin";
import { docOf, fakeRecord, historyOf, seedRecord } from "./fake-record";
import { valueOf } from "./hub-fixture";
import { listedPr, MANUAL, MERGED_AT, mergedWork, type Work } from "./merged-work";
import { specNode } from "./factories";
import { PROJECT, projectInHub, saw, seedProject } from "./project-in-hub";

const READ_MS = 30_000, HANG_MS = 20_000;
const SETTINGS = `---\ndocs: main\nboard:\n  record: on\ndeploy:\n  paths: ["${MANUAL}"]\n---\n`;
interface Change { kind: Work; file: string; doc: (now: unknown) => unknown }

// A board with as much merged work of each kind as asked for. The settle, its rules and the hub are the real ones. Git, GitHub
// and the board's ref are made up, and every question to them is counted.
// Not here: what opening the clone asks, a spec branch that was cut again, and a release that failed and recovered.
export function manyMerges(wanted: Partial<Record<Work, number>>, { minutesLater = 24 * 60, settings = SETTINGS, isListed = true } = {}) {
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
  valueOf(storePulls(hub, PROJECT, isListed ? works.map((work) => pullAnswer(listedPr(work))!) : [], now, lease));
  // As the real port does it after a push.
  record.port.landed = (tip, began) => storeWrite(hub, PROJECT, historyOf(record.port), tip, began);

  const specPath = (kind: Work, file: string) => `specs/${works.find(({ spec }) => spec.startsWith(`${kind}-`))!.spec}/${file}.json`;

  const land = (changes: readonly Change[]) => record.port.landFromAnotherMachine(changes.map(({ kind, file, doc }) => ({ path: specPath(kind, file), text: serializeDoc(doc(docOf(record.port, specPath(kind, file)))) })));
  const ports = { ...settlePorts(hub, PROJECT, { cwd: root, commonDir: join(root, ".git"), runner, network }, record.port, () => now), source: false };
  const endings: SettleEnding[] = [];
  let isDue = false;
  // The tests run from a source checkout, which releases nothing.
  const upkeep = upkeepOn(hub, PROJECT, { ...originPorts(fakeOrigin(), () => now), settleSoon() { isDue = true; }, settle: async (_, at) => {
    const ending = await settleBoard(ports, at);
    endings.push(ending);
    return ending;
  } });

  function waits(after: number) {
    now += after;
    for (const counts of [git.asked, record.asked, github.asked]) for (const what of Object.keys(counts)) delete counts[what];
  }

  // A new read of the board and the PRs.
  function reads(after: number) {
    waits(after);
    storeWrite(hub, PROJECT, historyOf(record.port), record.port.tip!, now);
    valueOf(storePulls(hub, PROJECT, [], now, lease));
  }

  async function run() {
    const before = record.port.tip;
    await upkeep.settle();
    if (unanswered.length) throw Error(`nobody made up an answer to ${unanswered.join(", ")}`);
    const said = endings.pop();
    if (!said) throw Error("the settle didn't get to its end");
    return { said, wrote: record.port.tip !== before, git: { ...git.asked }, board: { ...record.asked }, github: { ...github.asked } };
  }

  // Whether or not one is due.
  async function settle(after = 60_000) {
    reads(after);
    return run();
  }

  // As a session's look does it. Undefined: it found nothing to start a settle for.
  async function round(after = READ_MS) {
    reads(after);
    return looks();
  }

  async function looks() {
    isDue = false;
    await upkeep.refresh({ every: Infinity, pulls: Infinity });
    return isDue ? run() : undefined;
  }

  return {
    settle, round,
    // The specs whose merge a board calls owed, with what the hub has now.
    boardOwes() {
      const plans = planSourceOf({ kind: "read", view: valueOf(confirmedRecord(hub, PROJECT)), live: true }), { open, recent } = valueOf(storedLists(hub, PROJECT));
      const specs = works.map(({ spec }) => ({ name: spec, dir: `docs/specs/${spec}` }));
      const states = new Map(specs.map((spec) => [spec.name, plans.state(spec)])), nodes = new Map(specs.map((spec) => [spec.name, specNode({ spec, phases: plans.marks(spec.name) ?? [] })]));
      const main = valueOf(storedMain(hub, PROJECT))!, shared = { project: PROJECT, main, lookedAt: valueOf(read(hub, (db) => lookedAt(db, PROJECT))) };
      return seenMerges({ states, nodes, plans, rows: toPrRows(open, recent), defaultBranch: main.name }, shared).merged.map(({ spec }) => spec.replace(/-\d+$/, "")).sort();
    },
    // Time passes, and nobody reads the PRs again.
    async onlyWaits(after: number) { waits(after); return looks(); },
    // How long until a round starts the next one, when nothing happens meanwhile.
    async untilDue(limit: number) {
      for (let waited = READ_MS; waited <= limit; waited += READ_MS) if (await round()) return waited;
      return undefined;
    },
    // Until a round has nothing to do. That one counts as the first of a wait.
    async untilStill() {
      for (let left = works.length + 5; left >= 0; left--) if (!await round()) return;
      throw Error("each round finds something to do");
    },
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
    somebodyWrites(changes: readonly Change[]) { land(changes); },
    // Somebody else's change lands right before each of the next pushes, so each of them is turned down.
    othersWrite(changes: readonly (readonly Change[])[]) {
      const left = [...changes], askedByThen: number[] = [];
      const next = () => {
        askedByThen.push(Object.values(git.asked).reduce((sum, each) => sum + each, 0));
        const now = left.shift();
        if (!now) return;
        record.port.racerBeforeNextPush = next;
        land(now);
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
    // Each Git takes so long, and one about a commit of these specs never ends by itself.
    gitTakes(ms: number, hangsOn?: Work) {
      git.state.took = (isHung) => { now += isHung ? HANG_MS : ms; };
      if (hangsOn) git.state.hangsOn = hangsOn;
      else delete git.state.hangsOn;
    },
    now: () => now,
    // What somebody who looks at the board hears.
    hears: () => hearStuck(hub, PROJECT, now),
    releases: () => valueOf(releaseChecks(hub, PROJECT)),
    workOf: (kind: Work) => works.find(({ spec }) => spec.startsWith(`${kind}-`))!,
    // The process ends at this question to Git.
    async diesAt(question: number) {
      git.state.diesAfter = question;
      reads(READ_MS);
      await settleBoard(ports, now).then(() => { throw Error("it got to its end"); }, () => {});
      delete git.state.diesAfter;
    },
    github: github.state,
    // Somebody takes a phase of this spec, or gives it back.
    takes(kind: Work) { void valueOf(takeHere(hub, PROJECT, claimOf(works.find(({ spec }) => spec.startsWith(`${kind}-`))!.spec), () => false)); },
    givesBack(kind: Work) {
      const { spec } = works.find((work) => work.spec.startsWith(`${kind}-`))!;
      const claim = valueOf(confirmedClaim(hub, PROJECT, { spec, phase: "1" }));
      if (claim) valueOf(storeReleased(hub, claim, valueOf(newestEvent(hub))));
    },
    // Main gets a commit with other settings.
    settingsAre(text: string) {
      const was = git.main(), tip = git.gets(Bun.SHA1.hash(text, "hex"));
      valueOf(bookkeeping.keepMainDocuments(hub, PROJECT, { was, tip, layout: FILES_LAYOUT, files: new Map([[SETTINGS_FILE, text]]) }));
      saw(hub, tip, now);
    },
    cutsClone(isCut: boolean) { git.clone.isShallow = isCut; },
    judged: () => hub.db.query("SELECT * FROM judged_projects ORDER BY rules").all(),
    // What was judged here so far was judged by a version with other rules.
    becomesAnotherVersion() {
      hub.db.run("PRAGMA query_only = OFF");
      hub.db.run("UPDATE judged_projects SET rules = rules - 1");
      hub.db.run("PRAGMA query_only = ON");
      return hub.db.query("SELECT * FROM judged_projects").all();
    },
    boardIsAway(isAway: boolean) { record.port.offline = isAway; },
    // The commits that were in no clone here turn out to be in their PRs.
    commitsArrive: (kind: Work = "missing") => git.arrive(kind),
    // Every document on the board.
    board: () => Object.fromEntries(record.port.filesAt(record.port.tip)),
    forgetsAnswers() {
      hub.db.run("PRAGMA query_only = OFF");
      hub.db.run("DELETE FROM git_answers");
      hub.db.run("PRAGMA query_only = ON");
    },
    // With force, back to an earlier merge or to the start.
    mainIsRewritten(to: number) { saw(hub, git.goesBack(to), now); },
    // Main gets the merges that it lacked.
    mainMoves() { saw(hub, git.moves(), now); },
    [Symbol.dispose]: () => project[Symbol.dispose](),
  };
}

function claimOf(spec: string) {
  const payload = { claim: { spec, phase: "1", sessionId: "somebody", workspace: "/somebody", claimedAt: MERGED_AT }, holder: { user: "somebody", host: "another-mac" } };
  return { ...payload, sha: `claim of ${spec}`, body: encodeRemotePayload(payload.claim, payload.holder) };
}
