import { realpathSync } from "node:fs";
import { basename, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { gitAt, gitCommonDir, runnerName } from "../../../../core/git";
import type { Result } from "../../../../core/result";
import { machineIndex, type MachineIndex } from "../../../../crew/machine-index";
import { participants } from "../../../../crew/machine-participants";
import { crewStatusReport } from "../../crew/managed-status";
import { managedCheck, type ManagedTickContext } from "../../crew/managed-tick";
import { managedWorldReader } from "../../crew/managed-world";
import type { ManagedChoice } from "../../crew/managed-world-offers";
import { LOCAL_CODEX } from "../../../../hooks/codex-scope";
import { SPEC_NAME } from "../../../../launch/title";
import { isRecent } from "../../../../sessions/list";
import { readSessionDoc, sameActor, sessionDocPath } from "../../../../sessions/session-doc";
import type { SessionSnapshot } from "../../../../runtime/sessions";
import { sameSession, sameSource } from "../../../../runtime/identity";
import { captureRestartCodex } from "../../../../runtime/codex/active-capture";
import { inspectCandidate } from "../../../../runtime/codex/candidate";
import type { Controller, CrewEntryPorts } from "./crew-entry-control";
import { observedCapacity } from "./crew-registry-capacity";
import type { CapacityReader } from "./crew-registry-read";
import type { CodexInstallationReader } from "../../../../runtime/codex/installation";

export interface CrewStatusPorts extends Pick<CrewEntryPorts, "read" | "observers"> {
  choices: readonly ManagedChoice[];
  capacity: Omit<CapacityReader, "expected">;
}

const stale = { ok: false, reason: "Verify the current controller, board and reservations. Keep all slots held." } as const;

export async function runCrewStatus(argv: readonly string[], context: ManagedTickContext, ports: CrewStatusPorts,
  catalog?: CodexInstallationReader): Promise<Result<string>> {
  try {
    const expected = structuredClone(context.expected);
    const { spec, owner, repository } = expected;
    const cwd = realpathSync.native(process.cwd());
    if (!spec || !SPEC_NAME.test(spec) || !isDeepStrictEqual(argv, ["status", spec])
      || process.env.CODEX_HOME || context.projectDir !== cwd || !sameSource(owner.session.source, LOCAL_CODEX)
      || !expected.runner || expected.runner !== owner.user || ports.choices.some(row => row.target.spec !== spec)) return stale;
    const index = machineIndex(context.sharedMachineDir);
    if (!index || !index.repositories.includes(repository) || index.machine !== owner.machine || !participants(index)) return stale;
    const git = gitAt(cwd, context.runner);
    const project = () => {
      const common = gitCommonDir(git);
      const top = git.out(["rev-parse", "--show-toplevel"]);
      const name = runnerName(git);
      return common.ok && realpathSync.native(common.value) === repository && top.ok && top.value === cwd
        && name.ok && name.value === owner.user && realpathSync.native(process.cwd()) === cwd;
    };
    const assets = inspectCandidate(realpathSync.native(join(import.meta.dir, "../../../../../../..")));
    if (!assets.ok || !project()) return stale;
    const { root, revision } = assets.value;
    const captured = await captureRestartCodex({ cwd, expectedOwn: owner.session, revision }, "question", catalog);
    if (!captured.ok || !captured.value.peerBinding) return stale;
    const { executionPath, matchesRequest, refresh } = captured.value;
    const skill = join(root, "skills/spec/SKILL.md");
    const canonical = executionPath === skill;
    if ((!canonical && executionPath !== join(root, "skills/spec-status/SKILL.md"))
      || !matchesRequest(canonical ? "status " + spec : spec)) return stale;
    const installation = { ...assets.value, skill, source: LOCAL_CODEX };
    const result = await registeredCrewStatus({ ...context, expected }, ports, index, installation);
    if (!result.ok || !(await refresh()).ok || !project()) return stale;
    return { ok: true, value: crewStatusReport(spec, result.value) };
  } catch { return stale; }
}

export function registeredCrewStatus(context: ManagedTickContext, ports: CrewStatusPorts, index: MachineIndex,
  installation: Controller["installation"]) {
  const read = statusReader(context, ports, index, installation);
  return managedCheck(context, { read, observers: ports.observers });
}

function statusReader(context: ManagedTickContext, ports: CrewStatusPorts, index: MachineIndex, installation: Controller["installation"]) {
  const { expected, projectDir: cwd } = context;
  const { owner, spec } = expected;
  let observedScope: string | undefined;
  return managedWorldReader(ports.choices, async (nonce, verify, request) => {
    if (request || !verify().ok) return stale;
    const observed = await ports.read(nonce, verify);
    if (!observed.ok || !verify().ok) return stale;
    const sample = observed.value;
    const { inputs, registry, version } = sample;
    const { record } = inputs.plans;
    const caller = inputs.snapshot.sessions.filter(row => sameSession(row.ref, owner.session));
    const [self] = caller;
    if (sample.sample !== nonce || !version || !registry?.identity || !isDeepStrictEqual(sample.controllers, [expected])
      || !isDeepStrictEqual(sample.current, expected) || !isDeepStrictEqual(sample.caller, owner)
      || record.kind !== "read" || record.view.tip.kind !== "at" || registry.tip !== record.view.tip.sha
      || inputs.currentPath !== cwd || caller.length !== 1 || !self || self.cwd !== cwd || self.status !== "busy"
      || self.parent || self.continuation || self.attention || inputs.snapshot.coverage.some(c => c.state === "unavailable")
      || !isDeepStrictEqual(sample.installations.filter(i => sameSource(i.source, LOCAL_CODEX)), [installation])) return stale;
    const registration = readSessionDoc(record.view.doc(sessionDocPath(owner.session))).doc;
    const main = inputs.worktrees.find(tree => tree.path === cwd && tree.isMain);
    const plan = spec === null ? undefined : inputs.plans.joined(spec);
    if (!registration || !main?.branch || main.locked || main.detached || main.prunable || (spec !== null && !plan)
      || (registration.spec ?? null) !== spec || registration.mode !== "overseer" || registration.who !== owner.user
      || registration.tree !== basename(cwd) || registration.branch !== main.branch
      || registration.planVersion !== plan?.spec.planVersion || !sameActor(registration, { ref: owner.session, host: owner.machine })
      || !isRecent(registration, sample.now) || Date.parse(registration.lastWriteAt) > sample.now.getTime()) return stale;
    const pin = JSON.stringify([version, registry, inputs.base.branch, inputs.base.sha, sample.installations]);
    observedScope ??= pin;
    if (pin !== observedScope) return stale;
    const observation = await ports.capacity.observe(nonce, structuredClone(index));
    const snapshot = observation.live.snapshot;
    if (sample.exclusive ? !sameObservation(snapshot, inputs.snapshot) : !isDeepStrictEqual(snapshot, inputs.snapshot)) return stale;
    const inspect = () => observedCapacity({ ...expected, capacityScope: index }, observation, {
      trees: inputs.worktrees.map(tree => tree.path), required: inputs.documents.map(d => d.claim.ref.source),
      sample: nonce, status: true, exclusive: sample.exclusive,
    }, context.runner);
    const capacity = inspect();
    if (!capacity.ok || !await ports.capacity.current() || !verify().ok || !isDeepStrictEqual(capacity, inspect())
      || machineIndex(context.sharedMachineDir)?.revision !== index.revision) return stale;
    return { ok: true, value: { ...sample, ...capacity.value } };
  });
}

// Independent daemon reads have different sampling times. Preserve changedAt,
// attention, ownership, location and source coverage on both observations.
function sameObservation(left: SessionSnapshot, right: SessionSnapshot) {
  const facts = ({ sessions, coverage }: SessionSnapshot) => ({
    sessions: sessions.map(({ observedAt, ...row }) => row), coverage,
  });
  return isDeepStrictEqual(facts(left), facts(right));
}
