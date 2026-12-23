import { expect, test } from "bun:test";
import { hostname } from "node:os";
import { heldElsewhere, remoteHeldClaims } from "../claims/held";
import { gitAt } from "../core/git";
import { claim } from "./factories";
import { strictRunner } from "./stub-runner";

test("only the claims of other computers are held elsewhere, also by a session with the same id", () => {
  const on = (host: string, phase: string) => ({ claim: claim({ phase, sessionId: "same" }), holder: { user: "anton", host }, sha: "c" });
  const held = heldElsewhere({ ok: true, value: [on(hostname(), "4"), on("desktop", "5")] });
  expect(held).toMatchObject({ ok: true, value: [{ claim: { phase: "5" }, status: "remote", holder: { host: "desktop" } }] });
});

test("offline origin retains legacy local behavior, but unreadable advertised claims block action", () => {
  const remote = [["git", "remote", "get-url", "origin"], { stdout: "remote" }] as const;
  const listing = ["git", "ls-remote", "--refs", "origin", "refs/spec-claims/*"];
  const offline = { code: 1, stderr: "unreachable" };
  const read = (runner: ReturnType<typeof strictRunner>) => remoteHeldClaims(gitAt("/repo", runner));
  expect(read(strictRunner([[remote[0], offline]]))).toEqual({ ok: true, value: [] });
  expect(read(strictRunner([remote, [listing, offline]]))).toEqual({ ok: true, value: [], unchecked: expect.stringContaining("unreachable") });
  expect(read(strictRunner([remote, [listing, { stdout: "bad advertisement" }]]))).toMatchObject({ ok: false });
});
