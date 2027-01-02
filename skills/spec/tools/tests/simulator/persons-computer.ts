import { DAILY } from "../../sync/stuck-specs-rules";
import { claimOfRow } from "../../claims/claim-row";
import { claimsOf } from "../../claims/claim-store";
import type { ClaimWorld } from "../../claims/world";
import type { ClaimDeps } from "../../commands/claim";
import { releaseCommand } from "../../commands/release-claim";
import { takeCommand } from "../../commands/take-claim";
import { gitAt } from "../../core/git";
import { change } from "../../hub/change";
import { read as readHub, type Hub } from "../../hub/open";
import { planning } from "../../plan/intents";
import { pushGateOn } from "../../plan/push-hold";
import { planSourceOf } from "../../plan/read-plans";
import { startHold } from "../../plan/release-request";
import { saveRevisionHere } from "../../plan/revision/save-here";
import { changesAt } from "../../record/changes-here";
import type { Brought } from "../../record/next-group";
import type { SenderStart } from "../../record/sending-turn";
import { confirmedIn } from "../../record/confirmed";
import { unsentIn, type SavedChange } from "../../record/unsent";
import type { RecordView } from "../../record/view";
import { newsOf } from "../../sessions/news";
import { bringTickCommit } from "../../sync/tick-commit";
import { upkeepOn, type UpkeepPorts } from "../../sync/keep-current";
import { sendGroup } from "../../sync/send";
import { sendClaims } from "../../sync/send-claims";
import { sendWork } from "../../sync/send-work";
import { sendUntilNothingIsLeft } from "../../sync/sender";
import { sendPlanning } from "../../sync/sender-ports";
import { giveBack } from "../../sync/give-back";
import { settleAttempts, type SettlePorts } from "../../sync/settle-attempts";
import { sendWhatIsLeft } from "../../sync/start-sender";
import { askToSend } from "../../sync/turn-ended";
import { fakeRecordReadPort, historyOf, viewOf } from "../fake-record";
import { valueOf } from "../hub-fixture";
import { gitStub } from "../stub-runner";
import { foldersOf } from "./folders";
import type { Process, Processes } from "./processes";
import { Died, SPECS, type Phase, type SharedOrigin } from "./shared-origin";

// No computer has a process with this number.
const GONE = "process 4194305";
const OFFLINE = "origin unreachable";

export interface Around {
  origin: SharedOrigin;
  jobs: Processes;
  project: string;
  // A folder with the project's settings.
  folder: string;
  now(): number;
  // Stops the process until the steps let it go on. The time it wanted to wait has passed then, or more.
  wait(self: Process, ms: number): Promise<void>;
}

// The computer of one person, with its hub. Everything that saves, sends, reads and claims is the real code. Only Git, the
// processes and the time are made up.
export function personsComputer({ origin, jobs, project, folder, now, wait }: Around, person: string, hub: Hub, sessions: readonly string[]) {
  const commonDir = `/${person}/.git`, host = `${person}-mac`, runner = gitStub({ commonDir, branch: "main", ident: person });
  // `losesSender`: the next process that should send never comes up.
  const line = { offline: false, needsLook: false, losesSender: false }, board = { ...origin.boardFor(line), commit: (...[base, changes, message]: Parameters<typeof origin.record.commit>) => origin.record.commit(base, changes, `${message}\nPerson: ${person}`) }, remote = origin.claimsFor(line), history = historyOf(origin.record);
  const folders = foldersOf(origin, line, { hub, project, person, sessions });
  const firstPlans = planSourceOf({ kind: "read", live: true, view: viewOf(origin.first) });
  const baseStates = new Map(SPECS.map((spec) => [spec as string, firstPlans.state({ name: spec, dir: `/specs/${spec}` })]));

  // `onEnd` signs what the process leaves behind with a number that nobody has any more.
  const run = (name: string, work: (self: Process) => Promise<unknown>, onEnd: (died: boolean) => void = () => {}) => jobs.start(name, async (self) => {
    let died = false;
    try { await work(self); } catch (error) {
      if (!(error instanceof Died)) throw error;
      died = true;
    }
    onEnd(died);
  });
  const write = (query: string, ...values: (string | number)[]) => void valueOf(change(hub, (db) => (db.run(query, values), { ok: true, value: undefined, events: "bookkeeping" })));

  write("INSERT INTO projects (id, remote) VALUES (?, 'origin') ON CONFLICT DO NOTHING", project);
  write("INSERT INTO clones (common_dir, project, main_dir) VALUES (?1, ?2, ?1) ON CONFLICT DO UPDATE SET project = ?2", commonDir, project);

  const upkeepOf = (self: Process) => upkeepOn(hub, project, {
    now, history, follow: async () => {}, settle: async () => ({ end: "finished", again: DAILY }), settleSoon: () => {}, bringSoon: () => {}, pause: (ms) => wait(self, ms),
    sendWhatIsLeft: (on) => sendWhatIsLeft(on, project, commonDir, now(), startSender),
    pulls: { lists: async () => line.offline ? { ok: false, reason: OFFLINE } : { ok: true, value: { open: origin.pulls.filter(({ state }) => state === "OPEN"), recent: [...origin.pulls] } }, observe: async () => new Map() },
    async remote({ claims }) {
      const seen = line.offline ? undefined : origin.read(claims);
      await wait(self, 100);
      return seen ? { ok: true, value: seen } : { ok: false, reason: OFFLINE };
    },
  } satisfies UpkeepPorts);

  const mayKeep: SettlePorts["mayKeep"] = (claim) => startHold(folder, deps(), { spec: claim.spec, phase: claim.phase, claim: claim.takenFrom ? "take-over" : "new" }) ?? "yes";

  // As sync/sender-main.ts does it.
  function startSender({ turn }: SenderStart) {
    // Every sender here is of this version, and none leaves before everything is given back.
    if (!turn) return;
    if (line.losesSender) {
      line.losesSender = false;
      line.needsLook = true;
      return;
    }
    line.needsLook = false;
    void run("sender", async (self) => {
      await wait(self, 100);
      const upkeep = upkeepOf(self);
      const refresh = async () => await upkeep.refresh({ every: 0, after: now() - 1, patience: 30_000 }) ? undefined : OFFLINE;
      await sendUntilNothingIsLeft({ hub, project, pid: process.pid, now, pause: (ms) => wait(self, ms),
        sendClaims: (goesOn) => sendClaims({ hub, project, remote, now, mayKeep }, goesOn),
        send: goesOn => sendGroup({ ...sendPlanning, hub, project, record: board, now, history: () => history,
          bring: (change, view) => bringTickCommit(hub, project, change, (commit) => bring(commit, view)), bringOlder: async () => new Map(), refresh }, goesOn),
        sendWork: (goesOn) => sendWork({ hub, project, now, refresh, ...folders.ports, afterMerge: () => ({ kind: "starts again" }) }, goesOn),
        giveBack: (goesOn) => giveBack({ hub, project, remote, now, by: self.id, isOnOrigin: (_, sha) => folders.all.some(({ pushed }) => pushed.has(sha)), endSession: async () => undefined }, goesOn),
        settleClaims: () => settleAttempts({ hub, project, remote, now, mayKeep }) }, turn);
    }, (died) => {
      // It also gives up after half an hour without origin.
      line.needsLook ||= died || line.offline;
      write("UPDATE leases SET holder = ? WHERE name = ? AND epoch = ?", GONE, turn.name, turn.epoch);
    });
  }

  // As sync/sender-ports.ts does it with Git.
  function bring(commit: { sha: string; branch: string }, view: RecordView): Brought {
    const hold = pushGateOn(view)(commit.branch);
    if (hold) return { kind: "waits", reason: hold.reason };
    if (line.offline) return { kind: "offline", reason: OFFLINE };
    if (origin.rewritten.has(commit.sha)) return { kind: "gone", reason: "its branch went on without it" };
    origin.commits.add(commit.sha);
    return { kind: "pushed" };
  }

  const changes = (pause: (ms: number) => Promise<void> = async () => {}) => changesAt({ project, commonDir, on: (work) => work(hub), start: startSender, pause, isThere: () => false });
  const boardHere = () => valueOf(readHub(hub, (db) => ({ readAt: now(), view: confirmedIn(db, project), unsent: unsentIn(db, project) })));
  function deps(self?: Process): ClaimDeps {
    const read = { ...fakeRecordReadPort(origin.record), fetchTip: board.fetchTip, shared: boardHere, unsent: () => [] };
    return { runner, asyncRunner: { run: async (argv) => runner.run(argv) }, claudeHome: "/none", env: {}, now: new Date(now()), host,
      seams: { startSender, recordPorts: () => ({ port: board, read, changes: changes(self && ((ms) => wait(self, ms))) }) } };
  }

  function claimWorld(session: string): ClaimWorld {
    const claims = valueOf(claimsOf(hub, project)), at = new Date(now());
    const live = sessions.map((sessionId) => ({ sessionId, cwd: folders.of(sessionId).path, status: "busy" as const, updatedAt: at, updatedFrom: "updatedAt" as const }));
    return { git: gitAt(folder, runner), hub, project, claims, previous: claims.filter(({ machine }) => machine === host).map(claimOfRow), activity: new Map(), currentPath: folders.of(session).path, remote,
      holder: { user: person, host }, now: at, context: { sessions: { ok: true, value: live }, unlistedMayRun: false, worktrees: new Set(folders.all.map(({ path }) => path)), baseStates } };
  }

  const claimCommand = (session: string, work: (self: Process) => Promise<string>, told: (line: string) => void) => run(session, async (self) => told(await work(self)),
    (died) => {
      line.needsLook ||= died;
      write("UPDATE claim_attempts SET sender = ? WHERE project = ? AND session = ? AND sender <> 'nobody'", GONE, project, session);
    });

  return {
    person, host, hub, line, folders,
    // As hooks/unsaved-work.ts does it.
    endTurn(session: string) {
      folders.of(session).turnAt = now();
      for (const each of askToSend(hub, { session, host, now: now(), every: 0, isThere: () => true })) startSender(each);
    },
    // What the session reads at its next step.
    async news(session: string): Promise<string[]> {
      const news = valueOf(await newsOf(hub, session, now(), host));
      if (news) valueOf(news.heard());
      return news?.text ? [news.text] : [];
    },
    look: () => run("look", (self) => upkeepOf(self).refresh({ every: 15_000, patience: 5_000 })),
    take: (session: string, phase: Phase, takeOver: boolean, told: (line: string) => void) =>
      claimCommand(session, (self) => takeCommand(folder, claimWorld(session), { ...phase, session, ...(takeOver && { word: "take it over" as const }) }, deps(self)), told),
    release: (session: string, phase: Phase, told: (line: string) => void) =>
      claimCommand(session, (self) => releaseCommand(claimWorld(session), { ...phase, session }, deps(self)), told),
    // As `finish` gives it back: nobody waits, and commits that leave by themselves are on their way.
    close: (session: string, phase: Phase, head: string | undefined, told: (line: string) => void) =>
      claimCommand(session, (self) => releaseCommand(claimWorld(session), { ...phase, session }, { ...deps(self), later: head === undefined ? {} : { head } }), told),
    // As after a damaged file: what waited is still there, and the board has to be read again.
    forgetBoard() {
      line.needsLook = true;
      write("UPDATE synced SET record_tip = NULL WHERE project = ?", project);
    },
    // `plan revise --apply` of a plan that was looked at before. Answers with what the command prints.
    revise(session: string, preview: Record<string, unknown>, also: string[], request: string) {
      const read = { ...fakeRecordReadPort(origin.record), shared: boardHere };
      return saveRevisionHere(folder, preview, also, request, history, { runner, env: { CLAUDE_CODE_SESSION_ID: session }, now: () => new Date(now()), seams: { startSender, recordPorts: () => ({ port: board, read, changes: changes() }) } });
    },
    save(change: SavedChange) {
      const saved = changes().save(change, planning.planners[change.command]!(change.args, change.actor)!, planning);
      if (saved.kind === "saved") void saved.send?.();
      return saved;
    },
  };
}
export type PersonsComputer = ReturnType<typeof personsComputer>;
