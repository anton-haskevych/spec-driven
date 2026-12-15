import { joinedActivity } from "../board/joined-activity";
import type { Runner } from "../core/run";
import type { ManagedWorldSample } from "./support/crew/managed-world";
import type { ManagedChoice } from "./support/crew/managed-world-offers";
import { readWorkerReservations } from "../crew/reservations";
import type { ReadAuthority } from "../crew/worker-authority";
import { notOpenedPrDoc } from "../plan/docs/pr-doc";
import { prDocPath, questionDocPath, specDocPath } from "../plan/kinds";
import { planSourceOf } from "../plan/read-plans";
import { joinedSpecState } from "../plan/state-source";
import { specLayout } from "../pr/groups";
import { viewOfTexts, viewWith } from "../record/view";
import { scheduleWorld } from "./support/runtime/codex/world-schedule";
import { legacyClaudeRef } from "../sessions/own";
import { baseRef, boardInputs, NOW, prRow, specFixture, workspaceView } from "./board-factories";
import { scheduleFixture } from "./codex-worker-start-fixture";
import { fixture, run, unwrap, world } from "./crew-tick-fixture";
import { prView } from "./pr-factories";
import { joinedDocs, phaseDoc, questionDoc, task } from "./record-factories";
import { runtimeSession } from "./runtime-claim-factories";
import type { Tree } from "./tree";

const spec = "alpha";
const group = "A";
const owner = "anton";
const defaultBase = { branch: "main", url: "/origin", head: "b".repeat(40) };

interface FixtureOptions {
  sitter?: boolean;
  checkout?: { path: string; base: typeof defaultBase; head: string };
  gate?: boolean;
  repo?: { common: string; projectDir: string; runner: Runner };
}

export function worldFixture(tree: Tree, options: FixtureOptions = {}) {
  const { sitter = false, gate, repo } = options;
  const native = scheduleFixture(tree, sitter, repo?.common ?? tree.root, options.checkout?.path);
  const { calls, session, ack, ports: { read: _read, ...codex } } = native;
  const { cwd: path, revision } = native.job.request;
  const { head = "c".repeat(40), base = defaultBase } = options.checkout ?? {};
  const doc = notOpenedPrDoc(spec, group);
  const { branch } = doc;
  const phase = phaseDoc({ pr: group, tasks: [task({ done: sitter, evidence: sitter ? "built" : undefined })] });
  const entries = {
    ...joinedDocs(spec, [phase], { layout: 4, owner, status: "active" }),
    [prDocPath(spec, group)]: sitter ? { ...doc, state: "open", number: 13, headRefOid: head } : doc,
    ...(gate ? { [questionDocPath(spec, "q1")]: questionDoc({ about: "alpha#1:1.1", kind: "gate" }) } : {}),
  };
  const texts = new Map(Object.entries(entries).map(([key, value]) => [key, JSON.stringify(value)]));
  const view = viewOfTexts(texts, { kind: "at", sha: "d".repeat(40) });
  const plans = planSourceOf({ kind: "read", view, live: true });
  const joined = plans.joined(spec)!;
  const alpha = specFixture(spec, { meta: { owner } });
  alpha.state = joinedSpecState(alpha.node.spec, () => undefined, joined);
  alpha.node.phases = plans.marks(spec)!;
  const worktrees = [{ path, branch, head, isMain: false, detached: false, locked: false, prunable: false }];
  const { sessions, claims, ownSessionId, ...inputs } = boardInputs([alpha], {
    base: baseRef({ sha: base.head }), plans,
    prs: { ok: true, value: sitter ? [prRow({ branch, number: 13, headRefOid: head })] : [] },
    prDocs: new Map([[spec, plans.prs(spec)!]]), joinedActivity: joinedActivity([joined], worktrees, plans.prs),
    workspaces: [workspaceView(path, [], { branch })], worktreePaths: [path],
  });
  const own = legacyClaudeRef("controller");
  const crew = run({ spec, runner: owner, overseer: own.id, caps: { workers: 1, babysitters: 1 } });
  const f = fixture(tree, { ...world(), run: crew }, repo?.common);
  const { ports, launched, holds } = f;
  const workspace = repo && { projectDir: repo.projectDir, runner: repo.runner };
  const input = { ...f.input, ...workspace };
  const ctx = { ...f.ctx, ...workspace };
  input.expected.owner.session = own;
  const current = structuredClone(input.expected);
  const installations = [own.source, codex.source].map(source => ({
    source: { ...source }, revision, root: "/verified", skill: "/verified/skills/spec/SKILL.md", version: "3",
  }));
  const choice: ManagedChoice = {
    target: sitter ? { kind: "babysit", spec, id: group } : { kind: "execute", spec, id: "1" },
    owner, host: "codex", hold: false, assignment: { path, branch, head, base }, number: sitter ? 13 : undefined,
  };
  const sample: ManagedWorldSample = {
    sample: "", caller: structuredClone(current.owner), current, state: "running", coverage: "complete",
    run: crew, caps: crew.caps, legacy: [], otherRuns: [], otherRepositoryReservations: [], held: [], now: NOW,
    inputs: {
      ...inputs, worktrees, baseStates: inputs.states, currentPath: input.projectDir,
      snapshot: { sessions: [runtimeSession(own, { cwd: input.projectDir })],
        coverage: installations.map(({ source }) => ({ source, state: "complete" })) },
      claims: [], claimsByPhase: new Map(), claimedWorktreePaths: new Set(), local: [], remote: [],
      documents: [], remoteDocuments: [],
    },
    projectShip: sitter ? "hold-for-review" : "auto", installations,
    checkouts: [{ assignment: structuredClone(choice.assignment), clean: true, checkout: specLayout(alpha.state),
      pr: sitter ? {
        ...prView({ number: 13, headRefName: branch, headRefOid: head }),
        origin: base.url, crossRepository: false, baseRefOid: base.head, labels: [], review: "none", deployment: "clear",
      } : undefined,
    }],
  };
  const read: ReadAuthority<ManagedWorldSample> = async (nonce, verify) => {
    const lease = verify();
    return lease.ok ? { ok: true, value: { ...sample, sample: nonce } } : lease;
  };
  const deps = { read, launch: ports.launch, codex };
  const tick = () => scheduleWorld(input, [choice], deps);
  const stored = async () => unwrap(await readWorkerReservations(ctx));
  function reassign(owner: string | undefined) {
    const text = JSON.stringify({ ...joined.spec, owner });
    const next = viewWith(view, [{ path: specDocPath(spec), text }]);
    sample.inputs.plans = planSourceOf({ kind: "read", view: next, live: true });
    alpha.node.meta.owner = owner;
  }
  return { sample, input, choice, deps, ctx, tick, stored, calls, ack, session, launched, holds, reassign };
}
