import { expect, test } from "bun:test";
import { claimsOf, storeReleased } from "../claims/claim-store";
import { bookkeeping } from "../hub/change";
import { openHub } from "../hub/open";
import { pushGate } from "../plan/push-gate";
import { leaveFolder, lostWorkIn, phaseFolders, settleFolder, workHere } from "../sessions/phase-folders";
import { putClaim } from "./claims-in-hub";
import { claim } from "./factories";
import { hubFolder, valueOf } from "./hub-fixture";
import { gitStub, STUB_ORIGIN } from "./stub-runner";

// Who may no longer push from a folder, because somebody else has the phase that was worked on there.

const FOLDER = "/trees/a", ON = { spec: "alpha", phase: "1" };

function phaseIn(folder = FOLDER) {
  const home = hubFolder(), hub = home.open();
  const project = valueOf(bookkeeping.rememberClone(hub, { commonDir: "/crm/.git", mainDir: "/crm", origin: STUB_ORIGIN }));
  bookkeeping.markRead(hub, project, { claims: 1 });
  return {
    home, hub, project,
    takes(session: string, where = folder) {
      putClaim(hub, project, claim({ ...ON, sessionId: session, workspace: where }));
      valueOf(workHere(hub, { project, ...ON, session, folder: where, person: "anton", host: "mac" }));
    },
    givesBack(session: string) {
      for (const row of valueOf(claimsOf(hub, project))) valueOf(storeReleased(hub, row, Infinity));
      valueOf(leaveFolder(hub, { project, ...ON, session }, 5));
      for (const row of valueOf(phaseFolders(hub, project))) valueOf(settleFolder(hub, row, { copy: undefined, told: {} }));
    },
    mayPush: (session: string, where = folder) => lostWorkIn(hub, project, session, where) === undefined,
  };
}

test("everybody who lost a phase in one folder stays known, until they take it again", () => {
  const f = phaseIn();
  using _ = f.home;
  f.takes("a");
  f.takes("b");
  expect([f.mayPush("a"), f.mayPush("b"), f.mayPush("a", "/trees/other")]).toEqual([false, true, true]);
  f.givesBack("b");
  // Who gave it back did not lose it.
  expect([f.mayPush("a"), f.mayPush("b")]).toEqual([false, true]);
  f.takes("c");
  expect([f.mayPush("a"), f.mayPush("b"), f.mayPush("c")]).toEqual([false, true, true]);
  f.takes("a");
  expect([f.mayPush("a"), f.mayPush("b"), f.mayPush("c")]).toEqual([true, true, false]);
});

test("whatever pushes asks whether the session still has its phase, and main still takes documents", () => {
  const hub = valueOf(openHub()), project = valueOf(bookkeeping.rememberClone(hub, { commonDir: "/crm/.git", mainDir: "/crm", origin: STUB_ORIGIN }));
  bookkeeping.markRead(hub, project, { claims: 1 });
  for (const session of ["old", "new"]) {
    putClaim(hub, project, claim({ ...ON, sessionId: session, workspace: `/trees/${session}` }));
    valueOf(workHere(hub, { project, ...ON, session, folder: `/trees/${session}`, person: "anton", host: "mac" }));
  }
  hub.close();
  const gate = (session: string) => pushGate(`/trees/${session}`, { runner: gitStub({ commonDir: "/crm/.git", toplevel: `/trees/${session}` }), env: { CLAUDE_CODE_SESSION_ID: session } });
  expect(gate("old")("feat/alpha-pr-a", undefined)?.reason).toContain("this session no longer has phase 1 of alpha");
  expect([gate("old")("main", undefined), gate("new")("feat/alpha-pr-a", undefined)]).toEqual([undefined, undefined]);
});
