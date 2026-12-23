import { expect, test } from "bun:test";
import { gitAt } from "../core/git";
import { approvedFieldTip } from "../runtime/codex/field-request-guard";
import { validFieldRequest } from "../runtime/codex/field-request-target";
import { strictRunner } from "./stub-runner";
import { createTree } from "./tree";

const spec = "checkout";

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

