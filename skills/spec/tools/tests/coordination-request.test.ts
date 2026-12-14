import { expect, test } from "bun:test";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { boardDelivery, parseCoordinationRequest, runCoordinationRequest } from "../runtime/codex/coordination-request";
import type { RestartCatalogs } from "../runtime/codex/installed-restart";

test("writer decisions and native replies route separately without supplied approval", () => {
  for (const action of ["restart", "rebind", "rollback"] as const) {
    expect(parseCoordinationRequest([action, "writers"])).toEqual({ kind: "writers", stage: "question", action });
    expect(parseCoordinationRequest(["reply", action, "writers"])).toEqual({ kind: "writers", stage: "reply", action });
  }
  expect(parseCoordinationRequest(["reply", "board"])).toEqual({ kind: "board", stage: "reply" });
});

test("plan edits use actual task or phase titles and never consume a held phase update", () => {
  const spec = "payments";
  const task = "Keep  both discounts";
  const text = "Record the total";
  const phase = "The checkout";
  const to = "Done";
  for (const request of [
    { action: "join", spec }, { action: "edit", spec, task, text }, { action: "drop", spec, task },
    { action: "move", spec, task, to }, { action: "add", spec, phase, text }, { action: "rename", spec, phase, title: to },
    { action: "add-dependency", spec, phase, prerequisite: to }, { action: "remove-dependency", spec, phase, prerequisite: to },
  ] as const) {
    const args = request.action === "join" ? ["join", spec] : ["update", spec, request.action, ...Object.values(request).slice(2)];
    expect(parseCoordinationRequest(args)).toEqual({ kind: "board", stage: "question", request });
  }
  for (const argv of [["resume", spec, "1"], ["execute", spec, "1a"], ["reply", "resume", spec, "1"],
    ["update", spec, "1", "--task", "#2"],
    ["handoff", spec, "1", "--note", "Keep both discounts.\n"], ["reply", "handoff", spec, "1"]]) {
    expect(parseCoordinationRequest(argv)).toEqual({ kind: "phase", argv });
  }
});

test("invalid shapes and imported authority cannot trigger discovery or fallback", async () => {
  const calls: string[] = [];
  async function trap(): Promise<never> {
    calls.push("read");
    throw Error("must not run");
  }
  const readers: RestartCatalogs = { codex: { source: LOCAL_CODEX, request: trap }, claude: { run: trap } };
  for (const args of [
    [], ["writers"], ["restart"], ["reply"], ["reply", "restart"], ["rollback", "writers", "yes"],
    ["rebind", "writers", "--generation", "id"], ["reply", "restart", "writers", "Yes, activate"],
    ["reply", "rebind", "writers", "Yes, rebind"], ["reply", "reply", "rollback", "writers"], ["board"],
    ["join", "../alpha"], ["join", "alpha", "--yes"], ["reply", "join", "alpha"], ["reply", "board", "alpha"],
    ["end"], ["end", "board"], ["reply", "board", "Yes, join this spec"], ["reply", "board", "--session", "abc"],
    ["update", "alpha"], ["update", "alpha", "drop"], ["update", "alpha", "drop", "One", "Two"],
    ["update", "alpha", "move", "Task", "To", "--receipt"], ["update", "alpha", "add", "Step", " answer "],
    ["update", "alpha", "add-dependency", "Same", "Same"], ["update", "alpha", "remove-dependency", "Phase", "Other", "--yes"],
    ["update", "alpha", "edit", "One", "--approval"], ["update", "alpha", "edit", "One", "Two\n"],
    ["update", "alpha", "rename", "Phase", "\ud800"], ["update", "alpha", "add", "Phase", "é".repeat(2049)],
    ["execute", "alpha", "1", "hold"], ["reply", "update", "alpha", "drop", "Task"],
  ]) expect(await runCoordinationRequest(args, readers)).toMatchObject({ ok: false, status: "blocked" });
  expect(calls).toBeEmpty();
});

test("only edit, drop and move accept one trailing source phase", () => {
  const spec = "checkout";
  const task = "Check taxes";
  const from = "Receipts";
  const prefix = ["update", spec];
  for (const request of [
    { action: "edit", spec, task, text: "Review invoice taxes", from },
    { action: "move", spec, task, to: "Invoicing", from },
    { action: "drop", spec, task, from },
  ] as const) {
    const args = [...prefix, request.action, task, ...(request.action === "edit" ? [request.text] : request.action === "move" ? [request.to] : []),
      "--from", from];
    expect(parseCoordinationRequest(args)).toEqual({ kind: "board", stage: "question", request });
    for (const extra of [["--from", "1"], ["--approved"], ["yes"]]) expect(parseCoordinationRequest([...args, ...extra])).toBeUndefined();
  }
  for (const args of [["edit", task, "--from", from], ["drop", task, "--from"], ["drop", task, "--from", ""],
    ["drop", task, "--from", "--approve"], ["move", "--from", from, task, "Other"], ["add", from, task, "--from", from],
    ["rename", from, task, "--from", from], ["1", "--task", task, "--from", from]]) {
    expect(parseCoordinationRequest([...prefix, ...args])).toBeUndefined();
  }
});

test("task recovery derives the delivery mode and original evidence from its exact receipt", () => {
  const tick = ["phase", "tick", "alpha", "2b", "2b.1"];
  for (const prefix of [[], ["reply"]]) {
    expect(parseCoordinationRequest([...prefix, ...tick, "--recover"])).toEqual({
      kind: "recover-tick", target: { spec: "alpha", phase: "2b", task: "2b.1" }, reply: !!prefix.length,
    });
    for (const option of ["--actor", "--retry", "--reconcile", "--evidence", "--approved", "--recover"]) {
      expect(parseCoordinationRequest([...prefix, ...tick, option, "yes", "--recover"])).toBeUndefined();
      expect(parseCoordinationRequest([...prefix, ...tick, "--recover", option])).toBeUndefined();
    }
  }
});

test("phase tick uses the same exact held update and rejects replies, without caller-provided approvals", async () => {
  for (const prefix of [[], ["reply"]]) {
    for (const proof of [[], ["--evidence", "2026-12-12 tests/step.ts"]]) {
      const args = [...prefix, "phase", "tick", "alpha", "2b", "2b.1", ...proof];
      expect(parseCoordinationRequest(args)).toEqual(prefix.length ? undefined : {
        kind: "phase", argv: [...prefix, "update", "alpha", "2b", "--task", "2b.1", ...proof],
      });
    }
  }
  let reads = 0;
  const trap = async (): Promise<never> => { reads++; throw Error("unexpected writer discovery"); };
  const tick = ["phase", "tick", "alpha", "1", "1.1"];
  for (const args of [
    ["reply", ...tick], tick.slice(0, -1), [...tick, "--evidence"], [...tick, "--evidence", ""], [...tick, "--task", "1.2"],
    [...tick, "--approved", "yes"], ["reply", ...tick, "Yes, update the board"], [...tick, "--actor", "another"],
    [...tick, "--evidence", "a", "--evidence", "b"], ["phase", "tick", "../alpha", "1", "1.1"],
    ["phase", "tick", "alpha", "1", "--yes"], ["phase", "tick", "alpha", "1", "1.1\n1.2"],
  ]) expect(await runCoordinationRequest(args, { codex: { source: LOCAL_CODEX, request: trap }, claude: { run: trap } }))
    .toMatchObject({ ok: false, status: "blocked" });
  expect(reads).toBe(0);
});

test("only a second verified commit by the original actor closes a published change", () => {
  const actor = { host: "machine", ref: { source: LOCAL_CODEX, id: "original" } };
  const board = "b".repeat(40);
  const ended = "c".repeat(40);
  const result = { ok: true as const, value: { kind: "landed" as const, sha: board, notes: [] }, attemptedBy: actor, mayEnd: true };
  const close = { ok: true as const, value: { kind: "ended" as const, actor, sha: ended } };
  const published = { change: "landed", board } as const;
  expect(boardDelivery(result, close)).toEqual({ ok: true, value: { kind: "board-ended", published, ended } });
  const pending = { ok: false, status: "pending-end", published };
  expect(boardDelivery(result)).toMatchObject(pending);
  expect(boardDelivery({ ...result, mayEnd: false }, close)).toMatchObject(pending);
  expect(boardDelivery(result, { ok: false, reason: "writer changed" })).toMatchObject(pending);
  expect(boardDelivery(result, { ...close, value: { ...close.value, sha: board } })).toMatchObject(pending);
  expect(boardDelivery(result, { ...close, value: { ...close.value, actor: { ...actor, host: "peer" } } })).toMatchObject(pending);
  expect(boardDelivery({ ok: false, reason: "reply lost", attemptedBy: actor }, close))
    .toEqual({ ok: false, status: "reconcile", reason: "reply lost" });
});

test("private board requests retain exact ID, optional version and separate reply channels", () => {
  const pin = "a".repeat(40);
  for (const argv of [
    ["answer", "alpha", "q1", "--if-version", pin], ["unpark", "alpha", "q1"], ["answer", "alpha", "1"],
    ["park", "alpha", "1", "Which copy?"], ["question", "list", "alpha", "--all", "--json"], ["reply", "question"],
  ]) expect(parseCoordinationRequest(argv)).toEqual({ kind: "question", argv });
  for (const argv of [
    ["card", "update", "c1", "--status", "doing", "--if-version", pin],
    ["card", "source", "c1", "--quote", "Both", "--app", "chat", "--at", "2026-12-12", "--ref", "input"],
  ]) expect(parseCoordinationRequest(argv)).toEqual({ kind: "card", argv });
  for (const args of [
    ["answer", "alpha", "q1", "yes"], ["reply", "question", "yes"], ["reply", "card-source", "yes"], ["reply", "card-source"], ["reply", "card-update"],
    ["question", "list", "alpha", "--actor", "you"], ["card", "update", "c1", "--quote", "ignored"],
    ["card", "update", "c1", "--status", "doing", "--status", "open"], ["card", "source", "c1", "--actor", "other"],
  ]) expect(parseCoordinationRequest(args)).toBeUndefined();
});

test("linked status uses its own request with no approval, target or reader overrides", () => {
  for (const argv of [["pr", "sync", "alpha"], ["pr", "sync", "alpha", "A"]])
    expect(parseCoordinationRequest(argv)).toEqual({ kind: "pr-status", argv });
  for (const argv of [["reply", "pr-sync"], ["reply", "pr-sync", "yes"], ["pr", "sync", "alpha", "--yes"], ["pr", "sync", "alpha", "--head", "abc"],
    ["pr", "sync", "../alpha"], ["pr", "sync", "alpha", "--reader", "gh"]])
    expect(parseCoordinationRequest(argv)).toBeUndefined();
});

test("an unbound status request stays closed before host discovery", async () => {
  for (const args of [["pr", "sync", "alpha"], ["reply", "pr-sync"]]) {
    expect(await runCoordinationRequest(args)).toMatchObject({ ok: false, status: "blocked" });
  }
});

test("only a bound explicit phase can request release and approvals never come from argv", async () => {
  for (const reply of [false, true]) {
    const args = [...(reply ? ["reply"] : []), "release", "alpha", "1"];
    expect(parseCoordinationRequest(args)).toEqual({ kind: "release", spec: "alpha", phase: "1", reply });
    expect((await runCoordinationRequest(args)).ok).toBeFalse();
    for (const invalid of [args.slice(0, -1), [...args, "yes"], [...args, "--force"], [...args, "Yes, release only"],
      [...args.slice(0, -1), "#1"], [...args.slice(0, -2), "../alpha", "1"]]) {
      expect(parseCoordinationRequest(invalid)).toBeUndefined();
    }
  }
});

test("explicit fields and sync never fall through to native discovery without a board reader", async () => {
  for (const argv of [["owner", "alpha", "me"], ["record", "sync"]]) {
    expect(parseCoordinationRequest(argv)).toEqual({ kind: argv[0] === "owner" ? "field" : "sync", argv });
    expect(await runCoordinationRequest(argv)).toMatchObject({ ok: false, status: "blocked" });
  }
  for (const argv of [["record", "drop", "1"], ["record", "status"], ["reply", "field"], ["reply", "sync"]])
    expect(parseCoordinationRequest(argv)).toBeUndefined();
});
