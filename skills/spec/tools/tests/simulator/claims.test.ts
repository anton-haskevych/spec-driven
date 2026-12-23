import { expect, test } from "bun:test";
import * as fc from "fast-check";
import { releaseClaim } from "../../claims/release";
import type { ClaimRow } from "../../claims/release-rules";
import type { RemotePort } from "../../claims/remote-take";
import { runAction } from "../../core/run-action";
import { fakeRemote } from "../fake-remote";
import { holdsInEveryOrder } from "./random-orders";

// Two computers and one phase. Each one knows only what origin told it.
const SESSIONS = [{ session: "a", machine: "mac" }, { session: "b", machine: "mac" }, { session: "c", machine: "tmac" }] as const;
type Who = (typeof SESSIONS)[number];

// "too late": origin has done it and the answer got lost. "never": nothing reached origin, and it answers again right after.
type Answer = "good" | "too late" | "never" | "unreachable";
interface Step { who: Who; does: "takes" | "takes over" | "releases"; answer: Answer; forgets: boolean }

const step: fc.Arbitrary<Step> = fc.record({
  who: fc.constantFrom(...SESSIONS), does: fc.constantFrom("takes", "takes over", "releases", "releases"),
  answer: fc.constantFrom<Answer>("good", "good", "too late", "never", "unreachable"), forgets: fc.boolean(),
});

test("releasing a claim deletes exactly that claim, whatever got lost, and never another one's", async () => {
  await holdsInEveryOrder(fc.array(step, { maxLength: 25, size: "max" }), async (steps) => {
    const origin = fakeRemote();
    const rows = new Map<string, ClaimRow>();
    const holder = () => [...origin.refs.values()][0]?.claim.sessionId;
    const lost = { kind: "offline", reason: "no answer" } as const;
    const forgotten = <T extends { kind: string }>(sha: string, outcome: T): T => {
      for (const [session, row] of rows) if (outcome.kind === "pushed" && row.sha === sha) rows.delete(session);
      return outcome;
    };
    const answering = (answer: Answer): RemotePort => ({
      ...origin,
      fetch: () => answer === "unreachable" ? { ok: false, reason: "no answer" } : origin.fetch(),
      push: (...given) => answer === "good" ? origin.push(...given) : answer === "too late" ? (origin.push(...given), lost) : lost,
      // Like the real one: when origin confirms it, the row goes at once.
      remove: (...given) => answer === "good" ? forgotten(given[2], origin.remove(...given)) : answer === "too late" ? (origin.remove(...given), lost) : lost,
    });
    const events = {
      take({ session, machine }: Who, answer: Answer, forgets: boolean, over: boolean) {
        if (rows.has(session)) return;
        const there = [...origin.refs.values()][0];
        if (there && !over) return;
        const pushed = answering(answer).push({ claim: { spec: "s", phase: "1", sessionId: session, workspace: "/w", claimedAt: "" }, holder: { user: "anton", host: machine } }, there ? { kind: "at", sha: there.sha } : { kind: "absent" });
        // Without an answer it doesn't know its commit. A process that dies right after the push doesn't either.
        if (pushed.kind === "refused") return;
        rows.set(session, { project: "p", spec: "s", phase: "1", session, person: "anton", machine, cwd: "/w", takenAt: "", ...(pushed.kind === "pushed" && !forgets && { sha: pushed.sha }) });
      },
      async release({ session }: Who, answer: Answer) {
        const row = rows.get(session);
        if (!row) return;
        rows.set(session, { ...row, releasing: true });
        const before = holder();
        const ran = await runAction<ClaimRow>({
          read: () => rows.get(session),
          save: (_, to) => { if (to) rows.set(session, to); else rows.delete(session); return undefined; },
        }, releaseClaim(answering(answer)));
        if (before !== session) expect(holder(), "somebody else's claim stays").toBe(before);
        if (ran.kind === "finished") expect(holder(), "what is released here is gone on origin").not.toBe(session);
        if (answer === "good") expect(ran.kind, "with origin there it is done at once").toBe("finished");
      },
    };
    for (const { who, does, answer, forgets } of steps) {
      if (does === "releases") await events.release(who, answer);
      else events.take(who, answer, forgets, does === "takes over");
    }
    for (const who of SESSIONS) await events.release(who, "good");
    expect(origin.refs.size, "nobody's claim is left behind").toBe(0);
    expect(rows.size).toBe(0);
  }, 400);
});
