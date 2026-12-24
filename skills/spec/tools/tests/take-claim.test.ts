import { expect, test } from "bun:test";
import { attemptsOf } from "../claims/claim-attempts";
import { claimsOf, storeClaims, storeTaken } from "../claims/claim-store";
import { takeOnRemote } from "../claims/take-claim";
import type { Lease, RemotePort } from "../claims/remote";
import type { ReadClaim } from "../claims/claim-store";
import type { Answer } from "../crew/rules/release-hold";
import { bookkeeping } from "../hub/change";
import { newestEvent } from "../hub/events";
import { settleAttempts } from "../sync/settle-attempts";
import { claim as claimOf } from "./factories";
import { fakeRemote } from "./fake-remote";
import { hubFolder, valueOf } from "./hub-fixture";

const PROJECT = "p", ME = { user: "anton", host: "mac" };
const MINUTE = 60_000;

// "lost": origin has it and nobody hears. "late": it arrives when `arrive` is called.
type Push = "lost" | "late" | "answered";

function computer(origin = fakeRemote()) {
  const home = hubFolder(), hub = home.open();
  let now = 1_000_000, next: Push = "answered", canRead = true, canDelete = true;
  const onItsWay: [ReadClaim, Lease][] = [], silent = { kind: "offline", reason: "no answer" } as const;
  const remote: RemotePort = { ...origin,
    fetch: () => canRead ? origin.fetch() : { ok: false, reason: "no answer" },
    remove: (...claim) => canDelete ? origin.remove(...claim) : silent,
    push(claim, lease) {
      const how = next;
      next = "answered";
      if (how === "late") onItsWay.push([claim, lease]);
      if (how === "lost") origin.push(claim, lease);
      return how === "answered" ? origin.push(claim, lease) : silent;
    } };
  return {
    origin, hub, [Symbol.dispose]: () => home[Symbol.dispose](),
    // `pid`: a process that is gone unless the caller says so.
    take(session: string, how: { push?: Push; canRead?: boolean; replaces?: ReadClaim } = {}) {
      ({ push: next = "answered", canRead = true } = how);
      const claim = claimOf({ phase: "4", sessionId: session, claimedAt: `at ${now}` });
      const taken = takeOnRemote({ hub, project: PROJECT, remote, pid: process.pid, now: () => now }, { claim, holder: ME }, how.replaces);
      canRead = true;
      return taken;
    },
    keep: (taken: ReturnType<typeof takeOnRemote>) => taken.kind === "taken" && valueOf(storeTaken(hub, PROJECT, taken.claim, taken.since, taken.isOwn)),
    arrive: () => { for (const [claim, lease] of onItsWay.splice(0)) origin.push(claim, lease); },
    settle(mayKeep: Answer = "yes", { isDeleted = true } = {}) {
      canDelete = isDeleted;
      return settleAttempts({ hub, project: PROJECT, remote, mayKeep: () => mayKeep, now: () => now });
    },
    wait: (ms: number) => { now += ms; },
    round() {
      const lease = valueOf(bookkeeping.takeLease(hub, "sync", crypto.randomUUID(), now, 1))!;
      const read = [...origin.refs.values()].map((each) => ({ ...each, body: "" }));
      valueOf(storeClaims(hub, PROJECT, { shas: new Map(read.map(({ claim, sha }) => [`${claim.spec}#${claim.phase}`, sha])), read }, valueOf(newestEvent(hub)), lease));
      now += 2;
    },
    here: () => valueOf(claimsOf(hub, PROJECT)).map(({ session }) => session),
    there: () => [...origin.refs.values()].map(({ claim }) => claim.sessionId),
    open: () => valueOf(attemptsOf(hub, PROJECT, now)).length,
  };
}

test("a claim is on origin first and in the hub after it was allowed", () => {
  using mac = computer();
  const taken = mac.take("a");
  expect([mac.there(), mac.here()]).toEqual([["a"], []]);
  mac.round();
  expect(mac.here(), "a round leaves it to whoever takes it").toEqual([]);
  expect(mac.keep(taken)).toBe(true);
  expect([mac.here(), mac.open()]).toEqual([["a"], 0]);
  expect(mac.take("b")).toMatchObject({ kind: "held", by: { claim: { sessionId: "a" } } });
  expect(mac.open()).toBe(0);
});

test("without an answer the ref is looked up: there, it is taken, and not there, nothing was", () => {
  using mac = computer();
  expect(mac.keep(mac.take("a", { push: "lost" }))).toBe(true);
  using other = computer();
  expect(other.take("a", { push: "late" })).toEqual({ kind: "nothing", reason: "no answer" });
  other.arrive();
  other.round();
  expect(other.here(), "what arrives late is no claim").toEqual([]);
  expect(other.settle()).toBeUndefined();
  expect([other.there(), other.open()]).toEqual([[], 0]);
});

test("when origin can't be read either, the sender finds out later and keeps it, unless a release came first", () => {
  for (const [answer, holds] of [["yes", ["a"]], [{ reason: "it waits for PR #7" }, []]] as const) {
    using mac = computer();
    expect(mac.take("a", { push: "lost", canRead: false }).kind).toBe("unknown");
    expect(mac.settle(answer)).toBeUndefined();
    expect([mac.there(), mac.here(), mac.open()]).toEqual([[...holds], [...holds], 0]);
  }
});

test("an attempt that never arrives is given up only when it can't arrive any more", () => {
  using mac = computer();
  mac.take("a", { push: "late", canRead: false });
  expect(mac.settle()).toBeDefined();
  mac.wait(3 * MINUTE);
  expect(mac.settle()).toBeUndefined();
  expect(mac.open()).toBe(0);
});

test("a claim that nobody wants stays an attempt until origin says that it is gone", () => {
  using mac = computer();
  mac.take("a", { push: "late" });
  mac.arrive();
  expect(mac.settle("yes", { isDeleted: false })).toBeDefined();
  expect([mac.there(), mac.open()]).toEqual([["a"], 1]);
  expect(mac.settle()).toBeUndefined();
  expect([mac.there(), mac.open()]).toEqual([[], 0]);
});

test("a session that tries again replaces its own attempt that arrived meanwhile, and that one is never deleted with it", () => {
  using mac = computer();
  mac.take("a", { push: "late" });
  mac.arrive();
  mac.wait(1_000);
  expect(mac.keep(mac.take("a"))).toBe(true);
  expect(mac.settle()).toBeDefined();
  mac.wait(3 * MINUTE);
  expect(mac.settle()).toBeUndefined();
  expect([mac.there(), mac.here()]).toEqual([["a"], ["a"]]);
});

test("a take-over replaces exactly whom it was meant for", () => {
  using mac = computer();
  const first = mac.take("a");
  mac.keep(first);
  if (first.kind !== "taken") throw Error();
  const second = mac.take("b", { replaces: first.claim });
  expect(second).toMatchObject({ kind: "taken", from: { claim: { sessionId: "a" } }, claim: { claim: { takenFrom: "a" } } });
  mac.keep(second);
  expect(mac.take("c", { replaces: first.claim })).toMatchObject({ kind: "held", by: { claim: { sessionId: "b" } } });
  expect([mac.there(), mac.here()]).toEqual([["b"], ["b"]]);
});

test("a take-over that arrives late counts, because undoing it would leave whoever had the phase without a claim", () => {
  using mac = computer();
  const first = mac.take("a");
  mac.keep(first);
  if (first.kind !== "taken") throw Error();
  expect(mac.take("b", { push: "late", replaces: first.claim }).kind).toBe("unknown");
  mac.arrive();
  expect(mac.settle()).toBeUndefined();
  expect([mac.there(), mac.here(), mac.open()]).toEqual([["b"], ["b"], 0]);
});
