import { expect, test } from "bun:test";
import { attemptsOf, leaveAttempt, saveAttempt } from "../claims/claim-attempts";
import { claimsOf } from "../claims/claim-store";
import { encodeRemotePayload } from "../claims/remote-payload";
import { takeUnsent, unsentClaims } from "../claims/unsent-claims";
import type { ClaimRow } from "../claims/claim-row";
import type { Answer } from "../crew/rules/release-hold";
import { unsaidIn } from "../crew/run-notes";
import { bookkeeping, change } from "../hub/change";
import { closingsOf, givePhasesBack } from "../sessions/closings";
import { lostPhaseOf, phaseFolders } from "../sessions/phase-folders";
import { sendClaims } from "../sync/send-claims";
import { claim as claimOf } from "./factories";
import { fakeRemote, pushTo } from "./fake-remote";
import { hubFolder, valueOf } from "./hub-fixture";
import { STUB_ORIGIN } from "./stub-runner";

const AT = { spec: "alpha", phase: "1" }, ME = { user: "anton", host: "mac" }, TARAS = { user: "taras", host: "tmac" };
const LATER = 3 * 60_000;

function computer() {
  const home = hubFolder(), hub = home.open(), remote = fakeRemote();
  const project = valueOf(bookkeeping.rememberClone(hub, { commonDir: "/crm/.git", mainDir: "/crm", origin: STUB_ORIGIN }));
  let now = Date.now();
  valueOf(change(hub, (db) => (db.run("INSERT INTO synced (project, claims_at) VALUES (?, 1)", [project]), { ok: true, value: undefined, events: "bookkeeping" })));
  const holder = () => valueOf(claimsOf(hub, project))[0];
  return {
    hub, project, remote, holder, [Symbol.dispose]: () => home[Symbol.dispose](),
    // Answers with who has the phase instead.
    take: (session: string, had?: ClaimRow) => valueOf(takeUnsent(hub, project, { claim: claimOf({ ...AT, sessionId: session, workspace: `/trees/${session}`, claimedAt: new Date(now += 1_000).toISOString() }), holder: ME }, had, now))?.session,
    giveBack: () => valueOf(givePhasesBack(hub, "/crm/.git", [holder()!], undefined, now)),
    send: (mayKeep: Answer = "yes") => sendClaims({ hub, project, remote, mayKeep: () => mayKeep, now: () => now }, () => true),
    wait: (ms: number) => { now += ms; },
    there: () => [...remote.refs.values()].map(({ claim }) => claim.sessionId),
    count: (table: string) => hub.db.query<{ n: number }, []>(`SELECT count(*) AS n FROM ${table}`).get()!.n,
    write: (query: string, ...values: string[]) => void valueOf(change(hub, (db) => (db.run(query, values), { ok: true, value: undefined, events: "bookkeeping" }))),
  };
}

test("of two that saw the phase free, or the same holder, exactly one gets it", () => {
  using mac = computer();
  expect([mac.take("a"), mac.take("b")]).toEqual([undefined, "a"]);
  const seen = mac.holder();
  expect([mac.take("b", seen), mac.take("c", seen), mac.holder()?.session]).toEqual([undefined, "b", "b"]);
  mac.send();
  expect([mac.there(), mac.holder()]).toEqual([["b"], expect.objectContaining({ session: "b", sha: expect.any(String) })]);
});

// An older version drops ticks of a folder without a claim, and forgets a give-back that has none.
test("until origin decided, a claim that was taken and given back is in no table that older versions read", () => {
  using mac = computer();
  const tables = ["claims", "claim_attempts", "closings", "phase_folders"], none = tables.map(() => 0);
  mac.take("a");
  mac.remote.offline = true;
  mac.send();
  expect(mac.giveBack(), "its push can have arrived").toEqual([]);
  expect([tables.map(mac.count), valueOf(closingsOf(mac.hub, mac.project)).length, valueOf(unsentClaims(mac.hub, mac.project)).length]).toEqual([none, 1, 1]);
});

test("a claim that arrived is given back by a closing and its folder is looked after", () => {
  using mac = computer();
  mac.take("a");
  const { push } = mac.remote;
  mac.remote.push = (...claim) => { push(...claim); mac.remote.offline = true; return { kind: "offline", reason: "no answer" }; };
  mac.send();
  mac.giveBack();
  mac.remote.offline = false;
  expect(mac.send()).toBeUndefined();
  expect([mac.holder()?.sha, valueOf(closingsOf(mac.hub, mac.project)), valueOf(phaseFolders(mac.hub, mac.project))]).toEqual([expect.any(String),
    [expect.objectContaining({ session: "a", phase: AT, revision: expect.any(String) })], [expect.objectContaining({ session: "a", isReleased: true, askedAt: expect.any(Number) })]]);
});

test("a start in the cloud and a session here never both get the phase", () => {
  using mac = computer();
  const attempt = { claim: claimOf({ ...AT, sessionId: "cloud" }), holder: ME, sha: "c".repeat(40) }, read = { ...attempt, body: encodeRemotePayload(attempt.claim, ME) };
  valueOf(saveAttempt(mac.hub, mac.project, read, process.pid, Date.now()));
  expect(() => mac.take("a")).toThrow("just claiming it");
  // Its start was refused, and its push can still arrive. That is no loss for whoever took the phase since.
  valueOf(leaveAttempt(mac.hub, mac.project, read.sha, false));
  mac.take("a");
  mac.remote.refs.set("alpha/1", attempt);
  expect([mac.send(), mac.holder()?.session]).toEqual([expect.stringContaining("being settled"), "a"]);
  expect(saveAttempt(mac.hub, mac.project, { ...read, sha: "d".repeat(40) }, process.pid, Date.now())).toMatchObject({ ok: false });
  expect(valueOf(attemptsOf(mac.hub, mac.project, Date.now()))).toHaveLength(1);
});

function crewWorker(mac: ReturnType<typeof computer>, session: string) {
  mac.write("INSERT INTO workers (id, project, run, host, kind, spec, target, title, made_at, state, session) VALUES ('w', ?, 'crew', 'claude', 'execute', 'alpha', '1', 'alpha 1', 1, 'started', ?)", mac.project, session);
  return () => valueOf(unsaidIn(mac.hub, "crew"));
}

test("whoever loses to another computer stops, and the overseer of the crew reads who has it and what to do", () => {
  using mac = computer();
  const heard = crewWorker(mac, "a");
  mac.take("a");
  pushTo(mac.remote, { claim: claimOf({ ...AT, sessionId: "t" }), holder: TARAS }, { kind: "absent" });
  expect(mac.send()).toBeUndefined();
  expect([mac.holder()?.session, valueOf(unsentClaims(mac.hub, mac.project))]).toEqual(["t", []]);
  expect(lostPhaseOf(mac.hub, mac.project, "a", AT)).toContain("taras does");
  expect(heard()).toEqual([expect.stringMatching(/^alpha 1 · taras@tmac .*first.*Ask taras/)]);
});

test("a release that came first takes the claim back, and one that can't be read leaves it for later", () => {
  using mac = computer();
  const heard = crewWorker(mac, "a");
  mac.take("a");
  expect([mac.send({ reason: "no answer", unread: true }), mac.holder()?.session]).toEqual(["no answer", "a"]);
  expect(mac.send({ reason: "it waits for PR #7" })).toBeUndefined();
  expect([mac.there(), mac.holder()]).toEqual([[], undefined]);
  expect(heard()).toEqual([expect.stringContaining("it waits for PR #7")]);
});

test("a take-over replaces exactly whom it was meant for", () => {
  using mac = computer();
  const first = pushTo(mac.remote, { claim: claimOf({ ...AT, sessionId: "t", claimedAt: "2026-12-30T10:00:00Z" }), holder: TARAS }, { kind: "absent" });
  if (first.kind !== "pushed") throw Error(first.kind);
  const seen: ClaimRow = { project: mac.project, ...AT, session: "t", person: "taras", machine: "tmac", cwd: "/there", takenAt: "2026-12-30T10:00:00Z", sha: first.sha };
  mac.write("INSERT INTO claims (project, spec, phase, session, person, machine, cwd, taken_at, remote_sha) VALUES (?, 'alpha', '1', 't', 'taras', 'tmac', '/there', '2026-12-30T10:00:00Z', ?)", mac.project, first.sha);
  mac.take("a", seen);
  // They gave it back and took it again since.
  mac.remote.refs.clear();
  pushTo(mac.remote, { claim: claimOf({ ...AT, sessionId: "t", claimedAt: "2026-12-30T11:00:00Z" }), holder: TARAS }, { kind: "absent" });
  mac.wait(LATER);
  expect(mac.send()).toBeUndefined();
  expect([mac.there(), mac.holder()?.session]).toEqual([["t"], "t"]);
});
