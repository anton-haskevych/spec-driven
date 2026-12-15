import { expect, test } from "bun:test";
import { workerHelper } from "./support/runtime/codex/worker-helper";
import { dispatchRecord } from "./support/runtime/codex/worker-intent";
import { delegationFixture } from "./worker-delegation-fixture";
import { offer, unwrap } from "./crew-tick-fixture";
import { runtimeSession } from "./runtime-claim-factories";

const actor = offer("alpha").request;
const parent = { source: actor.source, id: "owner" };
const child = { source: actor.source, id: "delegate" };

test("a direct reviewer is not an independent execution, continuation or foreign session", () => {
  const row = runtimeSession(child, { parent, cwd: actor.cwd });
  expect(workerHelper(row, parent, actor.cwd)).toBeTrue();
  for (const change of [{ parent: child }, { name: "other execute 3" }, { continuation: parent }, { cwd: "/other" },
    { ref: { ...child, source: { ...actor.source, key: "foreign" } } }]) {
    expect(workerHelper({ ...row, ...change }, parent, actor.cwd)).toBeFalse();
  }
});

test("one verified result survives transient shortages but not a contradiction or recycled version", () => {
  const support = delegationFixture();
  const pin = unwrap(support.delegation.check(actor));
  support.state = "busy";
  expect(unwrap(support.delegation.check({ ...actor, cwd: "/another" })).proof).toBe(pin.proof);
  expect(pin.current()).toBeTrue();
  expect(support.reads).toBe(1);
  support.state = "contradicted";
  expect(pin.current()).toBeFalse();
  support.state = "ready";
  expect(support.delegation.check(actor).ok).toBeFalse();
  support.profile.generation = "fresh";
  expect(support.delegation.check(actor).ok).toBeFalse();
  support.receipt.profile = structuredClone(support.profile);
  expect(support.delegation.check(actor).ok).toBeTrue();
  expect(pin.current()).toBeFalse();
});

test.each(["model", "reasoningEffort", "approvalPolicy", "sandbox", "generation", "tools", "launcher",
  "rootSource", "revision", "user", "source", "machine", "cliVersion", "appServerVersion"])(
  "a change in %s invalidates the prior proof", field => {
    const support = delegationFixture();
    const pin = unwrap(support.delegation.check(actor));
    Object.assign(support.profile, { [field]: field === "sandbox" ? { type: "workspaceWrite" } : "other" });
    expect(pin.current()).toBeFalse();
    expect(support.delegation.check(actor).ok).toBeFalse();
  });

test.each(["independentReadOnly", "inheritedSettings", "completed", "turn", "owner", "child"])(
  "incomplete prior evidence for %s cannot grant support", field => {
    const support = delegationFixture();
    Object.assign(support.receipt, { [field]: field === "child" ? support.receipt.owner : false });
    expect(support.delegation.check(actor).ok).toBeFalse();
  });

test("legacy records decode strictly without enabling mixed formats", () => {
  const reservation = { ...actor, slot: 1, repository: "/repo", generation: "original", run: "run", launchKey: "key" };
  const binding = { reservation, session: parent, sample: "nonce", input: [
    { type: "text", text: "initial" }, { type: "skill", name: "spec", path: "/plugin" },
  ] } satisfies Parameters<typeof dispatchRecord>[1];
  const old = { binding, availableReviewers: 3, inheritedSettings: true, independentReadOnly: true } as const;
  expect(dispatchRecord(old, binding)).toEqual(old);
  for (const change of [{ availableReviewers: 2 }, { availableReviewers: 3.5 }, { schema: 2 },
    { proof: "a".repeat(64) }, { inheritedSettings: false }, { binding: { ...binding, sample: "other" } }]) {
    expect(dispatchRecord({ ...old, ...change }, binding)).toBeUndefined();
  }
});

test.each(["unobserved", "nested", "other-source", "other-parent", "continuation"])(
  "reject %s prior delegation evidence", fault => {
    const support = delegationFixture();
    const receipt = support.receipt;
    if (fault === "unobserved") receipt.outcome.state = "unverified";
    if (fault === "nested") receipt.owner.parent = parent;
    if (fault === "other-source") receipt.child.ref.source = { ...actor.source, key: "other" };
    if (fault === "other-parent") receipt.child.parent = parent;
    if (fault === "continuation") receipt.child.continuation = parent;
    expect(support.delegation.check(actor).ok).toBeFalse();
  });
