import { runtimeSession } from "./runtime-claim-factories";
import type { CapabilityOutcome } from "../runtime/capabilities";
import type { SourceRef } from "../runtime/sessions";
import { delegationSupport, type DelegationProfile } from "./support/runtime/codex/worker-qualification";

export function delegationFixture(source: SourceRef = { runtime: "codex", key: "home" }) {
  const profile: DelegationProfile = {
    source, machine: "mac", user: "anton", revision: "sha256:" + "a".repeat(64),
    cliVersion: "fixture-cli", appServerVersion: "fixture-server", launcher: "thread/start",
    rootSource: "vscode", model: "fixture-model", reasoningEffort: "high",
    approvalPolicy: "on-request", sandbox: { type: "readOnly" }, tools: "tools-v1", generation: "evidence-1",
  };
  const owner = runtimeSession({ source, id: "past-root" });
  const child = runtimeSession({ source, id: "past-child" }, { parent: owner.ref });
  const outcome: CapabilityOutcome = { source, capability: "delegation", state: "observed", reason: "recorded independent report" };
  const receipt = { profile: structuredClone(profile), outcome, owner, child, turn: "past-turn",
    inheritedSettings: true, independentReadOnly: true, completed: true };
  const fixture = {
    profile, receipt, reads: 0,
    state: "ready" as "ready" | "busy" | "unsupported" | "contradicted" | "unavailable",
    current() { return { profile, state: this.state }; },
    evidence() { fixture.reads++; return receipt; },
  };
  return Object.assign(fixture, { delegation: delegationSupport(fixture) });
}
