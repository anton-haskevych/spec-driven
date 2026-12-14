import { expect, test } from "bun:test";
import { parseOwnerArgs } from "../commands/owner";
import { gitAt } from "../core/git";
import { fieldCommand, runFieldCommand } from "../runtime/codex/field-command";
import { approvedFieldTip } from "../runtime/codex/field-request-guard";
import { fieldText, validFieldRequest, type FieldRequest } from "../runtime/codex/field-request-target";
import { strictRunner } from "./stub-runner";
import { createTree } from "./tree";

const spec = "checkout";
const requests: [FieldRequest, string][] = [
  [{ action: "field", intent: { spec, key: "owner", value: "Avery" } }, "owner checkout Avery"],
  [{ action: "field", intent: { spec, key: "owner", value: null } }, "owner checkout none"],
  [{ action: "field", intent: { spec, key: "ship", value: "hold-for-review" } }, "ship checkout hold-for-review"],
  [{ action: "field", intent: { spec, key: "focus", value: "must", focus: "add" } }, "focus add checkout must"],
  [{ action: "field", intent: { spec, key: "focus", value: "could", focus: "move" } }, "focus move checkout could"],
  [{ action: "field", intent: { spec, key: "focus", value: null, focus: "drop" } }, "focus drop checkout"],
  [{ action: "field", intent: { spec, key: "status", value: "paused" } }, "spec-status checkout paused"],
  [{ action: "sync" }, "record sync"],
];

test("each request has an exact native command and no caller-supplied approval or state pins", () => {
  for (const [request, command] of requests) {
    expect(validFieldRequest(request)).toBeTrue();
    expect(fieldText(request)).toBe(command);
    if (request.action === "field") expect(fieldCommand(command.split(" "))).toEqual(request);
    for (const key of ["approved", "session", "expectedTip", "generation", "prior", "receipt", "entries", "turn", "actor"]) {
      expect(validFieldRequest({ ...request, [key]: true })).toBeFalse();
    }
  }
});

test("owner me is a user shortcut only, never a stored field value", () => {
  for (const word of ["me", "Me", "ME"]) {
    const argv = ["owner", spec, word];
    expect(parseOwnerArgs(argv.slice(1))).toEqual({ spec, who: { kind: "me" } });
    const request = fieldCommand(argv);
    if (!request) throw Error("missing owner request");
    expect(fieldText(request)).toBe(argv.join(" "));
    expect(validFieldRequest(request, "preview")).toBeTrue();
    expect(validFieldRequest(request)).toBeFalse();
    expect(validFieldRequest({ ...request, approved: true }, "preview")).toBeFalse();
    expect(validFieldRequest({ ...request, intent: { ...request.intent, expected: null } }, "preview")).toBeFalse();
  }
  for (const word of [" me", "me ", "ab", "m.e", "--me", "me\n"]) expect(fieldCommand(["owner", spec, word])).toBeUndefined();
  expect(fieldCommand(["owner", spec, "Mei"])?.intent.value).toBe("Mei");
  expect(fieldCommand(["owner", spec, "none"])?.intent.value).toBeNull();
});

test("malformed fields, mixed commands and unsupported recovery actions are rejected before discovery", () => {
  const owner = { spec, key: "owner", value: "Avery" };
  for (const patch of [{ actor: "peer" }, { expected: null }, { spec: "../repo" }, { value: " me" },
    { value: "none" }, { value: "a\nb" }, { value: "a".repeat(513) }, { key: "ship" }, { key: "focus", focus: "add" },
    { key: "status", value: null }, { key: "unknown" }]) {
    expect(validFieldRequest({ action: "field", intent: { ...owner, ...patch } })).toBeFalse();
  }
  for (const action of ["drop", "sync", "plan", "end", "join"]) {
    expect(validFieldRequest({ action, intent: owner })).toBeFalse();
  }
});

test("a moved tip cannot be substituted during commit or push and a late queue blocks a new field", () => {
  const tree = createTree("field-guard-");
  try {
    const original = "a".repeat(40);
    const other = { kind: "at", sha: "b".repeat(40) } as const;
    const runner = strictRunner([[["git", "remote", "get-url", "origin"], { stdout: "fixture" }]]);
    const git = gitAt(tree.root, runner);
    const guard = approvedFieldTip(tree.root, original);
    const ports = guard.recordPorts(git);
    if (!ports) throw Error("missing field guard");
    expect(ports.port.commit(other, [], "unapproved").ok).toBeFalse();
    expect(ports.port.push(original, other).kind).toBe("failed");
    tree.write("spec-board/outbox/1.json", "pending");
    expect(ports.port.commit({ kind: "at", sha: original }, [], "late").ok).toBeFalse();
    expect(guard.recordPorts(git)).toBeUndefined();
    expect(runner.calls).toHaveLength(1);
  } finally { tree.cleanup(); }
});

test("a field change cannot authorize sync or take a caller-supplied receipt", async () => {
  expect(fieldCommand(["owner", spec, "Avery Smith"])).toEqual({
    action: "field", intent: { spec, key: "owner", value: "Avery Smith" },
  });
  for (const argv of [["record", "sync"], ["reply", "sync"], ["reply", "field", "yes"],
    ["focus", "drop", spec, "must"], ["focus", "move", spec], ["focus", "remove", spec, "must"],
    ["owner", spec, "--approved"], ["ship", spec, "anything"], ["status", spec, "paused"]]) {
    expect(fieldCommand(argv)).toBeUndefined();
    expect(await runFieldCommand(argv)).toMatchObject({ ok: false });
  }
});
