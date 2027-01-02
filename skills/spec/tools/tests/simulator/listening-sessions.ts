import { writeFileSync } from "node:fs";
import { printAndMark } from "../../hooks/hub-news";
import { bookkeeping } from "../../hub/change";
import { read, type Hub } from "../../hub/open";
import { projectOf } from "../../hub/project-id";
import { FILES_LAYOUT } from "../../mainline/committed-files";
import { phaseDocPath, questionDocPath, specDocPath } from "../../plan/kinds";
import type { PhaseDoc } from "../../plan/docs/phase-doc";
import { storedTip } from "../../record/confirmed";
import { serializeDoc } from "../../record/document";
import { unsentChanges, type SavedChange } from "../../record/unsent";
import { listen } from "../../sessions/listen";
import { forgetOldListeners, listenerIn } from "../../sessions/listeners";
import { newsOf } from "../../sessions/news";
import { legacyClaudeRef } from "../../sessions/own";
import { sessionDocPath } from "../../sessions/session-doc";
import type { RemoteState } from "../../sync/fetch";
import { docOf } from "../fake-record";
import { hubFolder, valueOf } from "../hub-fixture";
import { questionDoc, task } from "../record-factories";
import { personsComputer, type PersonsComputer } from "./persons-computer";
import type { Process } from "./processes";
import { sharedOrigin, type Phase } from "./shared-origin";
import { toldTheNews, type Moment } from "./told-the-news";
import { turns } from "./turns";
import { ALPHAS_CLAUDE_MD, BOARD } from "./what-concerns";

export const LISTENING = ["a", "b"] as const, OTHERS = ["taras", "vera"] as const, STATUSES = ["active", "paused", "done"] as const;
type Session = (typeof LISTENING)[number];
type Other = (typeof OTHERS)[number];
export type LookEnds = "well" | "in the middle" | "without the claims";
export const TERMS = ["retitles", "another outcome", "gates", "another wait", "shares files", "gives a reason"] as const;
export type Change = "rewords" | "adds" | "finishes" | "merges" | "deploys" | (typeof TERMS)[number];

const ORIGIN = "git@github.com:team/shop.git", COMMON = "/anton/.git", PROJECT = projectOf(ORIGIN, COMMON).id;

// Two sessions at work on alpha on one computer, and two people elsewhere who change the board. The hub is a file of its own
// for each run, because it can be damaged. Listening, comparing, printing and saving are the real code.
export function listeningSessions(folder: string, reached = new Set<Moment>()) {
  const { jobs, pass, now, wait, letRun } = turns(), home = hubFolder();
  const origin = sharedOrigin(now, BOARD), told = toldTheNews(origin, reached), seen = origin.read;
  let hub: Hub, computer: PersonsComputer, changes = 0, fortnights = 0, ends: LookEnds = "well";
  const printed = new Set<string>(), saved: { session: Session; marker: string }[] = [];
  // The board and the claims are stored one after the other, and the look can end in between.
  origin.read = (known) => {
    const { claims, ...state } = seen(known);
    return { ...state, main: { name: "main", tip: "main", person: "anton", subject: "work" }, get claims(): RemoteState["claims"] {
      if (ends === "in the middle") throw Error("it was stopped");
      return ends === "well" ? claims : { ok: false, reason: "the claims can't be read" };
    } };
  };
  const use = () => { computer = personsComputer({ origin, jobs, project: PROJECT, folder, wait, now }, "anton", hub = home.open(), LISTENING); };
  use();

  const tip = () => valueOf(storedTip(hub, PROJECT));
  const has = (what: string) => valueOf(read(hub, (db) => db.query(`SELECT 1 FROM synced WHERE project = ? AND ${what}`).get(PROJECT) !== null));
  const isRead = () => has("record_at > 0 AND claims_at > 0");
  const isBusy = (session: string) => jobs.waiting().some(({ by }) => by === session);
  const hooksOf = (session: string) => jobs.waiting().filter(({ by }) => by === `hook of ${session}`);
  const lands = (by: Other, path: string, doc: unknown) => void origin.record.landFromAnotherMachine([{ path, text: serializeDoc(doc) },
    { path: sessionDocPath(legacyClaudeRef(by)), text: serializeDoc({ wrote: ++changes }) }], `record: a change\n\nPerson: ${by}`);

  async function look(how: LookEnds = "well") {
    ends = how;
    // The last one is long enough ago, or this one would do nothing.
    pass(16_000);
    // As a command begins, sync/keep-current.ts → openUpkeep.
    bookkeeping.rememberClone(hub, { commonDir: COMMON, mainDir: folder, origin: ORIGIN });
    bookkeeping.pruneEvents(hub, now());
    forgetOldListeners(hub, now());
    await computer.look();
  }

  // What was dropped and not told by then is not told any more, a known limit.
  function forgetDropped() {
    const waits = new Set(valueOf(unsentChanges(hub, PROJECT)).map(({ marker }) => marker));
    saved.splice(0, saved.length, ...saved.filter(({ marker }) => waits.has(marker)));
  }

  return {
    origin, told, jobs, pass, letRun, look,
    // As every command that shows a plan brings main's documents.
    readsMain() {
      const { was } = valueOf(read(hub, (db) => db.query<{ was: string | null }, [string]>("SELECT docs_tip AS was FROM synced WHERE project = ?").get(PROJECT))) ?? {};
      if (was === null) valueOf(bookkeeping.keepMainDocuments(hub, PROJECT, { was, tip: "main", layout: FILES_LAYOUT, files: new Map([["docs/specs/alpha/CLAUDE.md", ALPHAS_CLAUDE_MD]]) }));
    },
    async opens(session: Session, wanted?: Phase["phase"]) {
      const at = tip(), holds = told.minds.get(session)?.holds, phase = wanted && (holds ?? wanted);
      if (isBusy(session) || hooksOf(session).length > 0 || !at || !isRead()) return;
      // In the order of commands/context.ts.
      valueOf(listen(hub, PROJECT, session, { spec: "alpha" }, now()));
      told.listens(session, at);
      await jobs.start(session, async (self) => {
        await wait(self, 10);
        if (phase !== undefined) valueOf(listen(hub, PROJECT, session, { spec: "alpha", phase }, now(), computer.host));
        told.reads(session, tip()!, phase);
      });
    },
    async hook(session: Session) {
      if (isBusy(session) || hooksOf(session).length > 1) return;
      await jobs.start(`hook of ${session}`, async (self: Process) => {
        const news = valueOf(await newsOf(hub, session, now(), computer.host));
        if (!news) return;
        const { text, heard } = news, at = tip();
        if (!at) return void (text && told.wrong.push(`${session} heard "${text}" from an empty hub`));
        const mind = told.looks(session, at, text, hooksOf(session).length === 1), whole = isRead() && has("docs_tip IS NOT NULL");
        await printAndMark(text, { told() { heard(); if (whole) mind.saves(); } }, async () => {
          await wait(self, 10);
          mind.prints();
          printed.add(self.id);
          await wait(self, 10);
        });
      });
    },
    // The host stops it: before it printed, or before it saved that.
    hookDies(session: Session) {
      const hook = hooksOf(session)[0];
      if (!hook) return;
      reached.add(printed.has(hook.id) ? "died before it saved" : "died before it printed");
      jobs.kill(hook.id);
    },
    async take(session: Session, phase: Phase["phase"], takeOver: boolean) {
      const mind = told.minds.get(session);
      if (!mind || isBusy(session) || hooksOf(session).length > 0 || (mind.holds ?? phase) !== phase || !isRead()) return;
      await computer.take(session, { spec: "alpha", phase }, takeOver, (line) => { if (line.startsWith("claim: ")) told.takes(session, phase); });
    },
    async release(session: Session) {
      const phase = told.minds.get(session)?.holds;
      if (!phase || isBusy(session) || hooksOf(session).length > 0) return;
      await computer.release(session, { spec: "alpha", phase }, (line) => {
        const isGone = line.includes("You don't have phase");
        if (isGone && origin.holderOf({ spec: "alpha", phase })?.claim.sessionId === session) told.wrong.push(`${session} heard "${line}", and origin has it as theirs`);
        if (isGone || /^claim: (released|.* goes back by itself)/.test(line)) told.leaves(session, phase);
      });
    },
    // Another person takes a phase over, or gives back what they have.
    takesOver(by: Other, phase: string) {
      const had = origin.holderOf({ spec: "alpha", phase }), remote = origin.claimsFor({ offline: false });
      if (had?.holder.user === by) return void remote.remove("alpha", phase, had.sha);
      const claim = valueOf(remote.prepare({ claim: { spec: "alpha", phase, sessionId: by, workspace: `/${by}`, claimedAt: new Date(now()).toISOString() }, holder: { user: by, host: `${by}-mac` } }));
      remote.push(claim, had ? { kind: "at", sha: had.sha } : { kind: "absent" });
      told.takenBy(by, phase);
    },
    changes(by: Other, spec: string, id: string, what: Change) {
      const path = phaseDocPath(spec, id), phase = docOf(origin.record, path) as PhaseDoc, words = `words ${changes + 1}`, isDone = phase.tasks.every(({ done }) => done);
      if ((what === "merges" || what === "deploys") && !isDone) return;
      const { tasks } = phase, one = changes % tasks.length;
      lands(by, path, { ...phase, ...{
        rewords: { tasks: tasks.with(one, { ...tasks[one]!, text: words }) },
        adds: { tasks: [...tasks, task({ id: `${id}.${tasks.length + 1}`, text: words })] },
        finishes: { tasks: tasks.map((each) => ({ ...each, done: true })) },
        merges: { merges: [{ number: 7, head: "4ead", mergedSha: "3e6d", tasks: tasks.map((each) => each.id) }] },
        deploys: { deployed: "2026-12-23" },
        retitles: { title: words },
        "another outcome": { outcome: words },
        gates: { gate: phase.gate === "design" ? "outward" as const : "design" as const },
        "another wait": { needs: phase.needsMerged ?? [], needsMerged: phase.needs },
        "shares files": { sameFilesAs: phase.sameFilesAs?.length ? [] : ["9"] },
        "gives a reason": { why: { "8": words } },
      }[what] });
    },
    answers: (by: Other, phase: string, id: string) => lands(by, questionDocPath("alpha", id), questionDoc({ id, about: `alpha#${phase}`, answer: { text: `answer ${changes + 1}`, by: "Taras", at: "2026-12-23T10:00:00-08:00" } })),
    setsStatus: (by: Other, spec: string, status: string) => lands(by, specDocPath(spec), { ...docOf(origin.record, specDocPath(spec)) as object, status }),
    // Saved here first. It leaves with the sender, or is dropped.
    saves(session: Session, phase: string, what: "rewords" | "adds" | "ticks", n: string) {
      if (!tip()) return;
      const actor = { ref: legacyClaudeRef(session), host: computer.host }, text = `words ${++changes}`, at = new Date(now()).toISOString(), who = { ...actor, who: "anton", tree: "anton" }, about = { spec: "alpha", phase };
      const change: SavedChange = { actor, facts: who, ...{ rewords: { command: "task", args: { ...about, action: "edit", task: `${phase}.${n}`, text } }, adds: { command: "task", args: { ...about, action: "add", texts: [text] } },
        ticks: { command: "tick", args: { ...about, task: `${phase}.${n}`, evidence: "c".repeat(40) + " on origin/feat/test", at, session, actor, tree: "anton" } } }[what] };
      const outcome = computer.save(change);
      if (outcome.kind === "saved") saved.push({ session, marker: valueOf(unsentChanges(hub, PROJECT)).find(({ id }) => id === outcome.id)!.marker });
    },
    // An older version of a hook wrote the row again. It knows no details, and its stamp has no word for them.
    olderVersionWrites(session: Session) {
      const row = valueOf(read(hub, (db) => listenerIn(db, session)))?.told;
      if (!row) return;
      const stamp = JSON.stringify((JSON.parse(row.stamp) as unknown[]).slice(0, 4));
      for (const { phases } of Object.values(row.heard.specs)) for (const phase of Object.values(phases)) delete phase.details;
      hub.db.run("PRAGMA query_only = OFF");
      hub.db.run("UPDATE listeners SET heard = ?, stamp = ? WHERE id = ?", [JSON.stringify(row.heard), stamp, session]);
    },
    // The file is damaged. Whoever notices starts the next one with what can still be read, and every process that has the
    // old one ends.
    rebuild() {
      for (const { id } of jobs.waiting()) jobs.kill(id);
      forgetDropped();
      writeFileSync(home.file(`hub-${hub.number + 1}.sqlite`), "");
      use();
      told.forgetsNames("heard only after a rebuild");
    },
    // A fortnight later the old events go.
    oldEventsGo() {
      // After 60 days nobody listens any more.
      if (++fortnights > 3) return;
      forgetDropped();
      pass(15 * 24 * 60 * 60 * 1000);
      told.forgetsNames("heard after old events were dropped");
    },
    wrongAtTheEnd: () => [...told.wrong,
      ...[...told.minds].flatMap(([session, { holds, notKept }]) => [
        ...holds && origin.holderOf({ spec: "alpha", phase: holds })?.claim.sessionId !== session ? [`${session} was never told that phase ${holds} is not theirs any more`] : [],
        ...saved.filter((each) => each.session === session && !origin.has(each.marker)).length > notKept ? [`${session} was never told that a change of theirs was not kept`] : [],
      ])],
    [Symbol.dispose]: () => home[Symbol.dispose](),
  };
}
export type ListeningSessions = ReturnType<typeof listeningSessions>;
