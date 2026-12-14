import { recordedClose, type RecordedClose } from "./crew-pr-recording";
import { realpathSync, readFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import type { ObservedPr } from "../launch/interactive-pr";
import { readOriginClaims } from "../claims/remote-read";
import type { AsyncRunner, Runner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { inspectCandidate } from "../runtime/codex/candidate";
import type { JoinedCrewPorts } from "../runtime/codex/joined-crew";
import type { SessionSnapshot } from "../runtime/sessions";
import { CLAUDE_CODE_SOURCE } from "../sessions/session-doc";
import { asyncStubRunner } from "./stub-runner";
import { delegationFixture } from "./worker-delegation-fixture";

const own = { source: LOCAL_CODEX, id: "controller" };
const holder = { host: hostname(), user: "spec-tests" };
const configured = [LOCAL_CODEX, CLAUDE_CODE_SOURCE];
export interface Input {
  cwd: string;
  common: string;
  snapshot: SessionSnapshot;
  pr?: ObservedPr;
  recording?: RecordedClose;
  writerGeneration?: string;
  groupHost?: { roster: string; member?: { group: number; pid: number; file: string } };
  daemon: { socketPath: string; cliVersion: string; appServerVersion: string; status: string };
}

export function joinedPorts({ cwd, common, snapshot, daemon, pr, recording, writerGeneration, groupHost }: Input, runner: Runner, isolatedAsyncRunner: AsyncRunner) {
  const checked = inspectCandidate(realpathSync(join(import.meta.dir, "../../../..")));
  if (!checked.ok) throw Error(checked.reason);
  const assets = checked.value;
  const delegation = delegationFixture(LOCAL_CODEX);
  Object.assign(delegation.profile, { machine: holder.host, user: holder.user, revision: assets.revision,
    cliVersion: daemon.cliVersion, appServerVersion: daemon.appServerVersion });
  Object.assign(delegation.receipt.profile, delegation.profile);
  const live = (): SessionSnapshot => groupHost ? JSON.parse(readFileSync(groupHost.roster, "utf8")) : snapshot;
  const crew: JoinedCrewPorts = {
    groups: groupHost && {
      pid: process.pid, parent: () => "verified-parent", leader: () => undefined,
      members(group) {
        const { member } = groupHost;
        if (member?.group !== group) return "empty";
        const status = readFileSync(member.file, "utf8");
        if (status === String(member.pid)) return "present";
        if (status === "finished") return "empty";
      },
    },
    writerGeneration,
    daemon: asyncStubRunner([[["codex", "app-server", "daemon", "version"], { stdout: JSON.stringify(daemon) }]]),
    machine: {
      cwd, runner, directory: join(common, "spec-board"), native: { own, holder, common }, delegation,
      enrollment: { scope: { machine: holder.host, repositories: [common], configured }, verify: () => "reconciled" },
      observation: {
        async observe(sample) {
          return { sample, machine: holder.host, complete: true, roster: "[]",
            live: { snapshot: live(), startDirs: new Map(), claudeProcesses: new Map() },
            repositories: [{ repository: common, launches: [], registrations: [LOCAL_CODEX], claims: [], jobs: [] }] };
        },
        current: async () => true,
      },
    },
    board: { runner, asyncRunner: { async run(args, opts) {
      if (args[0] === "git") return isolatedAsyncRunner.run(args, opts);
      if (args[0] === "gh" && args[1] === "pr" && args[2] === "list") return { code: 0, stdout: "[]", stderr: "" };
      throw Error("unexpected external call");
    } }, readers: snapshot.coverage.map(row => ({ source: row.source, read: async () => ({
      coverage: [row], sessions: live().sessions.filter(s => s.ref.source.runtime === row.source.runtime),
    }) })), legacySource: CLAUDE_CODE_SOURCE,
      remote: { holder, legacySource: () => CLAUDE_CODE_SOURCE, read: readOriginClaims(runner) } },
  };
  if (recording) recordedClose(crew, recording);
  if (pr) supplyPr(crew, pr);
  return { crew, delegation, assets };
}

export function supplyPr(crew: JoinedCrewPorts, pr: ObservedPr) {
  const original = crew.board.asyncRunner;
  crew.pr = { read: async () => ({ ok: true, value: structuredClone(pr) }) };
  crew.board.asyncRunner = { async run(args, opts) {
    if (args.slice(0, 4).join(" ") !== "gh pr list --state") return original.run(args, opts);
    const empty = { code: 0, stdout: "[]", stderr: "" };
    if ((args[4] === "open") !== (pr.state === "OPEN")) return empty;
    const labels = pr.labels.map(name => ({ name }));
    const statusCheckRollup = [{ name: "Backend Tests", workflowName: "CI", status: "COMPLETED", conclusion: "SUCCESS" }];
    const row = { number: pr.number, headRefName: pr.headRefName, headRefOid: pr.headRefOid, isDraft: false,
      url: pr.url, labels, statusCheckRollup, state: pr.state,
      reviewDecision: pr.review.toUpperCase().replace("-", "_"), mergeCommit: pr.mergeCommit && { oid: pr.mergeCommit } };
    return { code: 0, stdout: JSON.stringify([row]), stderr: "" };
  } };
}
