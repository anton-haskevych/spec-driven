import { noteWaiting, unsentChanges } from "../record/unsent";
import { expect, test } from "bun:test";
import type { Lease } from "../hub/lease";
import { bookkeeping, change } from "../hub/change";
import { holdForRelease } from "../crew/crew-store";
import { claimsOf } from "../claims/claim-store";
import { sendUntilNothingIsLeft } from "../sync/sender";
import { giveBack, type GiveBackPorts } from "../sync/give-back";
import { sendClaims } from "../sync/send-claims";
import type { Sent } from "../sync/send";
import { takeSendingWhenLeft } from "../record/sending-turn";
import { beginGivingBack, closingsOf, endLater, forgetClosing, givePhasesBack, keepPhase } from "../sessions/closings";
import { phaseFolders, settleFolder, workHere } from "../sessions/phase-folders";
import { legacyClaudeRef } from "../sessions/own";
import { putClaim } from "./claims-in-hub";
import { claim } from "./factories";
import { fakeRemote, pushTo } from "./fake-remote";
import { event, hubFolder, valueOf } from "./hub-fixture";
import { STUB_ORIGIN } from "./stub-runner";

// What whoever sends does for a session that closed: first everything it saved, then its phase, then its document. Every
// step writes down what origin got, and nothing waits for real.

const ON = { spec: "alpha", phase: "1" }, SESSION = "a", HEAD = "c".repeat(40), HOST = "mac";
const NOTHING: Sent = { kind: "nothing" };

function closed({ head, ends = false }: { head?: string; ends?: boolean } = {}) {
  const home = hubFolder(), hub = home.open(), commonDir = "/crm/.git", origin = fakeRemote(), got: string[] = [];
  const project = valueOf(bookkeeping.rememberClone(hub, { commonDir, mainDir: "/crm", origin: STUB_ORIGIN }));
  const held = claim({ ...ON, sessionId: SESSION, workspace: "/trees/a" });
  const pushed = pushTo(origin, { claim: held, holder: { user: "anton", host: HOST } }, { kind: "absent" });
  if (pushed.kind !== "pushed") throw Error(pushed.kind);
  putClaim(hub, project, held, { sha: pushed.sha, host: HOST, user: "anton" });
  valueOf(workHere(hub, { project, ...ON, session: SESSION, folder: "/trees/a", person: "anton", host: HOST }));
  const who = { project, session: SESSION, commonDir, person: "anton", host: HOST };
  const saveChange = (marker = "m") => valueOf(change(hub, () => ({ ok: true, value: undefined, events: [event("saved", { project })],
    unsent: [{ project, commonDir, kind: "tick", args: ON, actor: JSON.stringify({ actor: { ref: legacyClaudeRef(SESSION), host: HOST } }), marker }] })));
  let now = 1_000, commitsAre = "here" as "here" | "on origin";
  const line = { board: true };
  const ports: GiveBackPorts = {
    hub, project, by: "sender", now: () => now, isOnOrigin: () => commitsAre === "on origin",
    remote: { fetch: origin.fetch, remove(...at) { const answer = origin.remove(...at); if (answer.kind === "pushed") got.push("phase"); return answer; } },
    async endSession() { if (origin.offline) return "origin unreachable"; got.push("session"); return undefined; },
  };
  return {
    home, hub, project, origin, got, ports, line, saveChange,
    commitsArrive() { commitsAre = "on origin"; },
    folderIsSent() { for (const row of valueOf(phaseFolders(hub, project))) valueOf(settleFolder(hub, row, { copy: undefined, told: {} })); },
    close() {
      valueOf(givePhasesBack(hub, commonDir, valueOf(claimsOf(hub, project)), head, now));
      if (ends) valueOf(endLater(hub, who, now));
    },
    step: () => giveBack(ports, () => true),
    left: () => valueOf(closingsOf(hub, project)).length,
    claims: () => valueOf(claimsOf(hub, project)).length,
    // The sender as a process has it, on a clock of its own.
    async sends(turn: Lease) {
      await sendUntilNothingIsLeft({ hub, project, pid: process.pid, now: () => now, pause: async (ms) => { now += ms; }, sendClaims: () => undefined, settleClaims: () => undefined,
        async send() {
          if (!line.board) return { kind: "problem", reason: "origin unreachable" };
          const { changes } = valueOf(change(hub, (db) => ({ ok: true, value: db.run("DELETE FROM unsent"), events: "bookkeeping" })));
          if (changes) got.push("changes");
          return changes ? { kind: "sent", count: changes } : NOTHING;
        },
        sendWork: async () => { if (commitsAre === "here" && head) { commitsAre = "on origin"; got.push("commits"); } this.folderIsSent(); return NOTHING; },
        giveBack: (goesOn) => giveBack(ports, goesOn) }, turn);
    },
    // Later than the turn of a sender that gave up, whose process is still this one.
    turn: () => takeSendingWhenLeft(hub, project, now += 600_000),
  };
}

for (const [user, host, sessionId] of [["anton", "other", SESSION], ["taras", "other", SESSION], ["taras", HOST, SESSION], ["anton", HOST, "next"]] as const) {
  test(`a delayed return leaves ${user}@${host}'s refreshed claim (${sessionId}) intact`, async () => {
    const f = closed();
    using _ = f.home;
    f.close();
    const prior = f.origin.refs.get("alpha/1")!;
    const next = valueOf(f.origin.prepare({ claim: { ...prior.claim, sessionId }, holder: { user, host } }));
    expect(f.origin.push(next, { kind: "at", sha: prior.sha }).kind).toBe("pushed");
    putClaim(f.hub, f.project, next.claim, { sha: next.sha, host, user });
    f.folderIsSent();
    await f.step();
    expect([f.origin.refs.get("alpha/1")?.sha, valueOf(claimsOf(f.hub, f.project))[0]?.sha, f.left()]).toEqual([next.sha, next.sha, 0]);
  });
}

test("the ref moves after selection and the sender loses the reply", async () => {
  const f = closed();
  using _ = f.home;
  f.close();
  f.folderIsSent();
  const prior = f.origin.refs.get("alpha/1")!;
  const next = valueOf(f.origin.prepare({ claim: prior.claim, holder: { user: "anton", host: "other" } }));
  f.ports.remote.remove = (spec, phase, sha) => {
    f.origin.push(next, { kind: "at", sha: prior.sha });
    f.origin.offline = true;
    return f.origin.remove(spec, phase, sha);
  };
  expect((await f.step()).kind).toBe("problem");
  expect(f.left()).toBe(1);
  f.origin.offline = false;
  f.ports.remote.remove = f.origin.remove;
  await f.step();
  expect([f.origin.refs.get("alpha/1")?.sha, f.left()]).toEqual([next.sha, 0]);
});

test("the changes and commits of a session reach origin before its phase goes, and its document goes last", async () => {
  const f = closed({ head: HEAD, ends: true });
  using _ = f.home;
  f.saveChange();
  f.close();
  await f.sends(f.turn()!);
  expect(f.got).toEqual(["changes", "commits", "phase", "session"]);
  expect([f.origin.refs.size, f.claims(), f.left(), f.turn()]).toEqual([0, 0, 0, undefined]);
});

test("each thing that is still only here keeps the phase", async () => {
  const f = closed({ head: HEAD, ends: true });
  using _ = f.home;
  f.saveChange();
  f.close();
  const keeps = async (why: string) => {
    expect(await f.step()).toEqual({ kind: "blocked", reason: expect.stringContaining(why) });
    expect([f.origin.refs.size, f.got]).toEqual([1, []]);
  };
  await keeps("1 of its changes is not on the board yet");
  valueOf(change(f.hub, (db) => ({ ok: true, value: db.run("DELETE FROM unsent"), events: "bookkeeping" })));
  await keeps("what is in its folder is not on origin yet");
  f.folderIsSent();
  await keeps("ccccccc is not on origin yet");
  f.commitsArrive();
  await f.step();
  expect(f.got).toEqual(["phase", "session"]);
});

test("when sending fails everything stays here, and the next command that looks sends it", async () => {
  const f = closed({ ends: true });
  using _ = f.home;
  f.saveChange();
  f.line.board = false;
  f.origin.offline = true;
  f.close();
  await f.sends(f.turn()!);
  expect([f.got, f.origin.refs.size, f.left()], "it gave up after half an hour").toEqual([[], 1, 2]);
  f.line.board = true;
  // The board answers again and the claims don't yet.
  await f.sends(f.turn()!);
  expect([f.got, f.left()]).toEqual([["changes"], 2]);
  f.origin.offline = false;
  await f.sends(f.turn()!);
  expect([f.got, f.left()]).toEqual([["changes", "phase", "session"], 0]);
});

test("a session that takes its phase again keeps it, and hears when that comes too late", async () => {
  const f = closed();
  using _ = f.home;
  const own = { project: f.project, session: SESSION, ...ON }, [first] = valueOf(claimsOf(f.hub, f.project));
  f.close();
  expect(keepPhase(f.hub, own, 1_000)).toEqual({ ok: true, value: true });
  expect(sendClaims({ ...f.ports, remote: f.origin, mayKeep: () => "yes" }, () => true)).toBeUndefined();
  const [row] = valueOf(claimsOf(f.hub, f.project));
  expect(f.origin.remove("alpha", "1", first!.sha!).kind, "a delete that comes late").toBe("refused");
  f.folderIsSent();
  expect([await f.step(), f.origin.refs.get("alpha/1")?.sha]).toEqual([NOTHING, row!.sha!]);
  f.close();
  const [closing] = valueOf(closingsOf(f.hub, f.project));
  valueOf(change(f.hub, db => ({ok:true, events:"bookkeeping", value:db.run(
    "INSERT INTO document_saves(id, project, common_dir, spec, session, capture) VALUES ('new', ?, '/crm/.git', 'alpha', ?, '{}')", [f.project, SESSION])})));
  f.close();
  expect(valueOf(beginGivingBack(f.hub, closing!, row!, "sender", 1_000))).toBeUndefined();
  valueOf(forgetClosing(f.hub, closing!));
  const [replacement] = valueOf(closingsOf(f.hub, f.project));
  expect(replacement?.saves).toEqual(["new"]);
  expect(valueOf(beginGivingBack(f.hub, replacement!, row!, "sender", 1_000))).toBeUndefined();
  expect(holdForRelease(f.hub, row!, "ended", 1_000).ok).toBeFalse();
  expect(keepPhase(f.hub, { ...own, session: "competitor" }, 1_000).ok).toBeFalse();
  valueOf(change(f.hub, db => ({ok:true, events:"bookkeeping", value:db.run("UPDATE document_saves SET landed=? WHERE id='new'", [HEAD])})));
  const lease = valueOf(beginGivingBack(f.hub, replacement!, row!, "sender", 1_000));
  expect(lease).toBeDefined();
  expect(givePhasesBack(f.hub, "/crm/.git", [row!], HEAD, 1_001).ok).toBeFalse();
  expect(keepPhase(f.hub, own, 1_001)).toEqual({ ok: false, reason: expect.stringContaining("Try again in a moment") });
  valueOf(bookkeeping.giveBackLease(f.hub, lease!));
  f.folderIsSent();
  expect((await f.step()).kind).toBe("sent");
  expect(f.origin.refs.size).toBe(0);
});

test("a denied board write keeps a closing session's claim", async () => {
  const f = closed();
  using _home = f.home;
  f.saveChange();
  f.close();
  f.folderIsSent();
  const [row] = valueOf(unsentChanges(f.hub, f.project));
  valueOf(noteWaiting(f.hub, [{ id: row!.id, reason: "protected ref", deniedAt: "a".repeat(40) }]));
  expect((await f.step()).kind).toBe("blocked");
  expect([f.claims(), f.origin.refs.size, f.left()]).toEqual([1, 1, 1]);
});
