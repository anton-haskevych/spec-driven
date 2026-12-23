import { join } from "node:path";
import { systemJoinDeps, type JoinDeps } from "../commands/join";
import { systemPhaseDeps } from "../commands/phase/context";
import { systemRecordDeps, type RecordDeps } from "../commands/record";
import { systemFieldDeps, type FieldWriteDeps } from "../commands/spec-field-write";
import type { GitSeams } from "../core/git-seams";
import type { AsyncRunner, Runner } from "../core/run";
import type { PhaseDoc } from "../plan/docs/phase-doc";
import type { PhaseDeps } from "../plan/phase-writer";
import { META_PATH, RECORD_LAYOUT } from "../record/layout";
import { fakeRecord, fakeRecordReadPort, seedRecord, type FakeRecord } from "./fake-record";
import { ALPHA_PHASES, joinedDocs } from "./record-factories";
import { joinedFiles, withSettings, type Tree } from "./tree";
import { gitStub, notARepoRunner, type GitStubOptions } from "./stub-runner";

// A checkout with no repo behind it: gitStub answers what it says about itself, the fake record is origin's.
export interface FakeCheckout {
  runner: Runner & { calls: string[][] };
  seams: Partial<GitSeams>;
  record: FakeRecord;
}

export function fakeCheckout(options: GitStubOptions & { record?: FakeRecord }): FakeCheckout {
  const { record = fakeRecord(), ...stub } = options;
  return { runner: gitStub(stub), seams: { recordPorts: () => ({ port: record, read: fakeRecordReadPort(record) }) }, record };
}

export function joinedCheckout(tree: Tree, phases: readonly PhaseDoc[] = ALPHA_PHASES) {
  withSettings(tree);
  joinedFiles(tree, phases);
  const checkout = fakeCheckout({ commonDir: join(tree.root, ".git") });
  seedRecord(checkout.record, { [META_PATH]: { layout: RECORD_LAYOUT }, ...joinedDocs("alpha", phases, { layout: RECORD_LAYOUT }) });
  return checkout;
}

// Each builder starts outside any repo (git answers "not a repository") with no session in the env and no memory of
// the plans the real session saw; pass a FakeCheckout's runner and seams to run a command against the fakes.
export function phaseDeps(overrides: Partial<PhaseDeps> = {}): PhaseDeps {
  return { ...systemPhaseDeps(), runner: notARepoRunner, memory: undefined, ...overrides };
}

export function joinDeps(overrides: Partial<JoinDeps> = {}): JoinDeps {
  const runner = overrides.runner ?? notARepoRunner;
  return { ...systemJoinDeps(), runner, asyncRunner: asyncOf(runner), env: {}, ...overrides };
}

export function recordDeps(overrides: Partial<RecordDeps> = {}): RecordDeps {
  return { ...systemRecordDeps(), runner: notARepoRunner, env: {}, ...overrides };
}

export function fieldWriteDeps(overrides: Partial<FieldWriteDeps> = {}): FieldWriteDeps {
  return { ...systemFieldDeps(notARepoRunner), env: {}, ...overrides };
}

function asyncOf(runner: Runner): AsyncRunner {
  return { run: async (argv, options) => runner.run(argv, options) };
}
