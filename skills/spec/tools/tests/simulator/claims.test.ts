import { expect, test } from "bun:test";
import * as fc from "fast-check";
import { releaseOnRemote } from "../../claims/release";
import type { ClaimRow } from "../../claims/claim-row";
import type { RemotePort } from "../../claims/remote";
import { fakeRemote, pushTo } from "../fake-remote";
import { holdsInEveryOrder } from "./random-orders";

// Two computers and one phase. Each one knows only what origin told it.
const SESSIONS = [{ session: "a", machine: "mac" }, { session: "b", machine: "mac" }, { session: "c", machine: "tmac" }] as const;
type Who = (typeof SESSIONS)[number];

// "too late": origin has done it and the answer got lost. "never": nothing reached origin, and it answers again right after.
type Answer = "good" | "too late" | "never" | "unreachable";
interface Step { who: Who; does: "takes" | "takes over" | "releases"; answer: Answer }

const step: fc.Arbitrary<Step> = fc.record({
  who: fc.constantFrom(...SESSIONS), does: fc.constantFrom("takes", "takes over", "releases", "releases"),
  answer: fc.constantFrom<Answer>("good", "good", "too late", "never", "unreachable"),
});

test("releasing a claim deletes exactly that claim, whatever got lost, and never another one's", async () => {
  await holdsInEveryOrder(fc.array(step, { maxLength: 25, size: "max" }), (steps) => {
    const origin = fakeRemote();
    const rows = new Map<string, ClaimRow>();
    const holder = () => [...origin.refs.values()][0]?.claim.sessionId;
    const lost = { kind: "offline", reason: "no answer" } as const;
    const answering = (answer: Answer): RemotePort => ({
      ...origin,
      fetch: () => answer === "unreachable" ? { ok: false, reason: "no answer" } : origin.fetch(),
      push: (...given) => answer === "good" ? origin.push(...given) : answer === "too late" ? (origin.push(...given), lost) : lost,
      remove: (...given) => answer === "good" ? origin.remove(...given) : answer === "too late" ? (origin.remove(...given), lost) : lost,
    });
    const events = {
      take({ session, machine }: Who, answer: Answer, over: boolean) {
        if (rows.has(session)) return;
        const there = [...origin.refs.values()][0];
        if (there && !over) return;
        const pushed = pushTo(answering(answer), { claim: { spec: "s", phase: "1", sessionId: session, workspace: "/w", claimedAt: "" }, holder: { user: "anton", host: machine } }, there ? { kind: "at", sha: there.sha } : { kind: "absent" });
        // Without an answer claims/take-claim.ts looks it up, and only what is there becomes a row.
        if (pushed.kind !== "pushed" && holder() !== session) return;
        rows.set(session, { project: "p", spec: "s", phase: "1", session, person: "anton", machine, cwd: "/w", takenAt: "", sha: [...origin.refs.values()][0]!.sha });
      },
      release({ session }: Who, answer: Answer) {
        const row = rows.get(session);
        if (!row) return;
        const before = holder();
        const released = releaseOnRemote(answering(answer), row);
        if (released.kind === "gone") rows.delete(session);
        if (before !== session) expect(holder(), "somebody else's claim stays").toBe(before);
        if (released.kind === "gone") expect(holder(), "what is released here is gone on origin").not.toBe(session);
        if (answer === "good") expect(released.kind, "with origin there it is done at once").toBe("gone");
      },
    };
    for (const { who, does, answer } of steps) {
      if (does === "releases") events.release(who, answer);
      else events.take(who, answer, does === "takes over");
    }
    for (const who of SESSIONS) events.release(who, "good");
    expect(origin.refs.size, "nobody's claim is left behind").toBe(0);
    expect(rows.size).toBe(0);
  }, 400);
});
