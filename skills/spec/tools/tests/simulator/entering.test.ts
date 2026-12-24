import { expect, test } from "bun:test";
import { claimed, enter, givesBack, type Entrant } from "../../crew/rules/entering";
import type { Crews, CrewRun, Worker } from "../../crew/rules/crews";
import { openTab } from "../../crew/rules/slots";

// What `claim take` may do with the row it finds. The random orders play the same with tabs and people's own sessions.

const NOW = 1_000_000_000;
const RUN: CrewRun = { id: "crew-alpha", project: "crm", commonDir: "/crm/.git", spec: "alpha", overseer: "o1", runner: "anton", state: "running", workers: 3, babysitters: 1, startedAt: 0 };
const ME: Entrant = { id: "mine", project: "crm", host: "claude", kind: "execute", spec: "alpha", target: "1", title: "alpha execute 1", session: "c0ffee12-full", cwd: "/trees/a" };
const row = (more: Partial<Worker>): Worker => ({ id: "w1", project: "crm", run: RUN.id, host: "claude", kind: "execute", spec: "alpha", target: "1", title: "alpha execute 1", madeAt: 0, state: "started", slot: 1, cwd: "/trees/a", ...more });
const crews = (...workers: Worker[]): Crews => ({ runs: [RUN], workers, claims: [], queue: { places: [] }, rotations: [] });
const entered = (before: Crews, by: Entrant = ME) => {
  const admission = enter(before, by, NOW);
  return admission.kind === "admitted" ? admission.worker : admission.reason;
};

test("a crew's worker finds its own row, under its short id or before its start was answered", () => {
  expect(entered(crews(row({ session: "c0ffee12" })))).toMatchObject({ id: "w1", state: "started", session: ME.session, enteredAt: NOW });
  const unanswered = row({ state: "uncertain", sentAt: NOW });
  expect(entered(crews(unanswered), { ...ME, listedAs: "alpha execute 1" })).toMatchObject({ id: "w1", state: "started", session: ME.session });
  for (const stranger of [ME, { ...ME, listedAs: "a talk" }, { ...ME, listedAs: "alpha execute 1", cwd: "/elsewhere" }])
    expect(entered(crews(unanswered), stranger)).toBe("phase 1 of alpha has a worker already");
  const old = row({ id: "w0", state: "ended", session: "c0ffee12", slot: undefined, closing: {} });
  expect(entered(crews(old, unanswered), { ...ME, listedAs: "alpha execute 1" })).toBe("phase 1 of alpha has a worker already");
  expect(entered(crews(row({ session: "someone-else" })))).toBe("phase 1 of alpha has a worker already");
  expect(entered(crews(row({ session: "c0ffee12" })), { ...ME, cwd: "/elsewhere" })).toBe("phase 1 of alpha belongs in /trees/a");
});

test("a tab's row becomes the session's own, wherever the person went on, but never in a folder somebody works in", () => {
  const { id, project, host, kind, spec, target, title } = ME;
  const opened = openTab(crews(row({ id: "w2", target: "2", cwd: "/trees/b", session: "x" })), { id, project, host, kind, spec, target, title, cwd: "/trees/a" }, NOW);
  if (opened.kind !== "admitted") throw Error(opened.kind);
  expect(opened.worker).toMatchObject({ state: "starting", slot: 2 });
  expect(entered(opened.crews, { ...ME, cwd: "/trees/c" })).toMatchObject({ id: "mine", state: "started", slot: 2, cwd: "/trees/c", session: ME.session });
  expect(entered(opened.crews, { ...ME, cwd: "/trees/b" })).toBe("the worker on phase 2 of alpha is in /trees/b");
});

test("a session resumed by hand gets its row back, or hears that its place is gone", () => {
  const left = row({ state: "ended", session: ME.session, leftAt: NOW, closing: {} });
  const { slot: _, ...freed } = left;
  expect(entered(crews(freed))).toMatchObject({ id: "w1", state: "started", slot: 1 });
  expect(entered(crews(freed, row({ id: "w3", target: "3", session: "x" })))).toBe("phase 1 of alpha is not yours any more: its place was taken after you stopped");
});

test("a claim of somebody else stops a new session, unless it was judged to be free", () => {
  const claims = [{ project: "crm", spec: "alpha", phase: "1", session: "old", person: "anton", machine: "mac", cwd: "/trees/a", takenAt: "" }];
  const held = { ...crews(), claims };
  expect(entered(held)).toBe("phase 1 of alpha is claimed by session old in /trees/a");
  const taken = enter(held, { ...ME, claimIsFree: true }, NOW);
  expect(taken).toMatchObject({ kind: "admitted", worker: { id: "mine", slot: 1, enteredAt: NOW } });
  // The store never saves claims, so the rule has to hand them back untouched.
  expect(taken.kind === "admitted" && taken.crews.claims).toBe(claims);
});

test("a phase given back frees its slot and folder at once, and the first claim counts", () => {
  expect(givesBack(row({ run: undefined }), NOW)).toMatchObject({ ok: true, value: { state: "released", leftAt: NOW } });
  expect(givesBack(row({ run: undefined, state: "ended" }), NOW)).toMatchObject({ ok: false });
  // A crew's worker that hands off still runs.
  expect(givesBack(row({}), NOW)).toMatchObject({ ok: false });
  expect(claimed(claimed(row({}), 5), 9).claimedAt).toBe(5);
});
