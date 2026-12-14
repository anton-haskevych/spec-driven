import { expect, test } from "bun:test";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { launchCodexInteractive } from "../runtime/codex/interactive-port";
import { isolatedContinuation as fixture } from "./continuation-fixture";
import { claimant, otherCodexSource } from "./runtime-claim-factories";

async function refused(f: ReturnType<typeof fixture>) {
  const result = await f.run();
  expect(result.ok).toBeFalse();
  expect(f.git.calls).toEqual([]);
  expect(f.codex.events.connections).toBe(0);
  expect(f.terminal.calls).toEqual([]);
}

test("extra execute options including hold cannot be ignored even on an approved choice", async () => {
  for (const option of [{ hold: true }, { hold: false }, { mode: "execute" }, { extra: "option" }, { args: ["hold"] }]) {
    const f = fixture();
    Object.assign(f.choice, option);
    Object.assign(f.approval, option);
    await refused(f);
  }
});

test("invalid execute arguments fail before connecting to the native host", async () => {
  const f = fixture();
  const { root, revision, version } = f.routing.installations[0]!;
  const installation = { source: LOCAL_CODEX, candidate: { root, revision, version } };
  const target = f.routing.targets[0]!;
  const deps = { installation, workspace: f.deps.workspace, endpoint: f.codex.endpoint };
  const request = { args: ["execute", "alpha", "1"], root, revision, source: LOCAL_CODEX, cwd: target.path, commit: target.head };
  for (const extra of [{ hold: true }, { args: [...request.args, "hold"] }, { args: [...request.args, "--bg"] }]) {
    const reply = await launchCodexInteractive("/repo", { ...request, ...extra }, target, deps, f.codex.native);
    expect(reply.ok).toBeFalse();
  }
  expect(f.git.calls).toEqual([]);
  expect(f.codex.events.connections).toBe(0);
});

test("no dispatch for duplicate numbers, unavailable switches or an invalid later selection", async () => {
  for (const reply of ["1 1", "start 2 and 1 and 2", "2, 2", "1 3", "2 --bg"]) await refused(fixture(reply));
  await refused(fixture("1", "other"));
  const f = fixture("1 2");
  f.current.lanes.ready[1]!.safe = false;
  await refused(f);
});

test("multiple selections still require the same ordered approval within the three-row menu", async () => {
  for (const reply of ["1", "2", "2 1"]) {
    const f = fixture("1 2", "claude");
    f.approval.reply = reply;
    await refused(f);
  }
  const overflow = fixture("1 2");
  const rows = overflow.choice.latest.rows;
  overflow.choice.latest.rows = [...rows, { ...rows[0]!, phase: "3" }, { ...rows[1]!, phase: "4" }];
  overflow.approval.latest = structuredClone(overflow.choice.latest);
  await refused(overflow);
  const held = fixture("1 2", "claude");
  Object.assign(held.choice, { hold: true });
  Object.assign(held.approval, { hold: true });
  await refused(held);
});

test("the fresh board must still offer the approved phase, owner, checkout and caller", async () => {
  for (const change of ["phase", "owner", "tree", "offline", "session", "source", "cwd", "parent", "idle", "duplicate"]) {
    const f = fixture();
    const row = f.current.lanes.ready[0]!;
    if (change === "phase") row.phase = "3";
    if (change === "owner") row.owner = "Other";
    if (change === "tree") row.target = { workspace: "/elsewhere" };
    if (change === "offline") f.current.base.mode = "offline";
    if (change === "session") f.routing.session = { ...f.routing.session, id: "other" };
    if (change === "source") f.deps.workspace.own = { ...f.routing.session, source: otherCodexSource };
    if (change === "cwd") f.caller.cwd = "/other";
    if (change === "parent") f.caller.parent = claimant;
    if (change === "idle") f.caller.status = "idle";
    if (change === "duplicate") f.snapshot.sessions = [f.caller, f.caller];
    await refused(f);
  }
});

test("a changed native reply, displayed phase, initiating source or host is not approval", async () => {
  for (const change of ["reply", "phase", "caller", "host", "missing", "mutation"]) {
    const f = fixture();
    if (change === "reply") f.approval.reply = "2";
    if (change === "phase") f.approval.latest.rows[0]!.phase = "2";
    if (change === "caller") f.approval.latest.session.source = otherCodexSource;
    if (change === "host") f.approval.host = "claude";
    if (change === "missing") f.deps.readApprovedChoice = async () => ({ ok: false, reason: "approval unavailable" });
    if (change === "mutation") f.deps.readApprovedChoice = async () => {
      f.choice.reply = "2";
      return { ok: true, value: f.approval };
    };
    await refused(f);
  }
});
