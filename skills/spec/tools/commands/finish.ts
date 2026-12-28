import { tidyAfterPublication } from "../publish/doc-queue";
import { claimsHere } from "../claims/on-this-computer";
import { alsoHere } from "../close/also-here";
import type { CloseFacts } from "../close/facts";
import { finishWork } from "../close/finish";
import { sendArgs } from "../close/points";
import { closeLine, closeSentence, folderGoes, openLines } from "../close/sentence";
import { readSessionClaims } from "../close/session-claims";
import type { Step } from "../close/step-rules";
import { gitAt, gitCommonDir, stateDir, type Git } from "../core/git";
import { systemAsyncRunner, systemRunner, type AsyncRunner } from "../core/run";
import { ownershipCheck } from "../crew/ownership-check";
import { workersOf } from "../crew/read-workers";
import { isSession } from "../crew/rules/crews";
import { firstWriteOf } from "../crew/write-command";
import { lostWorkHere } from "../plan/push-gate";
import type { PhaseDeps } from "../plan/phase-writer";
import type { Spawner } from "../trees/prune-background";
import { startLook } from "../sync/look-soon";
import { bringUpToDate } from "../sync/bring-up-to-date";
import { ownSession, ownSessionId } from "../sessions/own";
import { read } from "../hub/open";
import { fromHub } from "../workspaces/clone-hub";
import { askOriginOnce } from "../core/ask-origin-once";
import { canonicalPath } from "../workspaces/list";
import { claimCommand, systemClaimDeps } from "./claim";
import { closeRequest, readCloseFacts } from "./close-check";
import type { Dispatched } from "./crew/arriving-worker";
import type { CrewsAtHand } from "./crew/open-crews";
import { tidyLater } from "../plan/tidy-later";
import { sendLane } from "./merge-back";
import { systemPhaseDeps } from "./phase/context";
import { prepareDocs } from "./publish-docs";
import { sendBranch } from "./push";
import { endSession } from "./session";
import { specStatusCommand } from "./spec-status";
import { systemPlaceDeps, treesCommand } from "./trees";

export const FINISH_USAGE = "finish <spec-name> [--also <path>]…";

type Given = CrewsAtHand & Dispatched;
export interface FinishDeps extends PhaseDeps {
  asyncRunner: AsyncRunner;
  // Starts the cleanup in a process of its own. Absent: for real.
  spawner?: Spawner;
}

const systemFinishDeps = (): FinishDeps => ({ ...systemPhaseDeps(), asyncRunner: systemAsyncRunner });

// Ends a session's work on a spec: does what is left to do, gives the phase back and says whether the session can close.
// What only the agent can do, like the note and the commits, is named, and nothing is begun before it is there.
export async function finishCommand(projectDir: string, args: readonly string[], given: Given = {}, asked: FinishDeps = systemFinishDeps()): Promise<string> {
  const request = closeRequest(args, FINISH_USAGE);
  if (typeof request === "string") return request;
  const deps = { ...asked, runner: askOriginOnce(asked.runner) };
  const git = gitAt(projectDir, deps.runner), { spec } = request, env = deps.env ?? process.env, session = ownSessionId(env);
  const publish = prepareDocs(projectDir, args, deps.runner, session);
  if (!hasCloseEvidence(projectDir, deps.runner)) await bringUpToDate(projectDir, deps);
  const finished = await finishWork({
    async look() {
      return readCloseFacts(projectDir, request, { runner: deps.runner, now: deps.now(), env });
    },
    passedOn: (facts) => passedOn(projectDir, git, facts, { ...deps, env }),
    stillHeld() {
      const claims = readSessionClaims(git, session);
      return claims.ok ? { ok: true, value: claims.value.held.filter((claim) => claim.spec === spec).map(({ phase }) => phase) } : claims;
    },
    run: (step, facts) => runStep(step, facts, { projectDir, given, deps, publish }),
  });
  if (typeof finished === "string") return `finish: ${finished}`;
  const { facts, verdict, said } = finished;
  if (verdict.kind === "safe" && facts.remote.kind === "read" && facts.remote.statusDue === "done") void startLook(projectDir, spec);
  return [...said, ...verdict.kind === "passed-on" ? [] : alsoHere(facts), ...openLines(verdict.open), closeLine(verdict),
    ...isCrewWorker(git, session) ? [] : [closeSentence(verdict, { folderGoes: folderGoes(facts) })]].join("\n");
}

export const hasCloseEvidence = (dir: string, runner = systemRunner): boolean => fromHub(gitAt(dir, runner), (hub, project) => {
  const git = gitAt(dir, runner);
  const head = git.out(["symbolic-ref", "-q", "HEAD"]), origin = git.out(["symbolic-ref", "-q", "refs/remotes/origin/HEAD"]);
  const main = head.ok && origin.ok && origin.value === head.value.replace("refs/heads/", "refs/remotes/origin/");
  const seen = read(hub, (db) => db.query("SELECT 1 FROM synced WHERE project = ? AND record_at > 0 AND claims_at > 0 AND main_at > 0 AND (prs_at > 0 OR ?)").get(project, Number(main)) !== null);
  return seen.ok && seen.value;
}) ?? false;

interface Running { projectDir: string; given: Given; deps: FinishDeps; publish: ReturnType<typeof prepareDocs> }

async function runStep(step: Step, facts: CloseFacts, { projectDir, given, deps, publish }: Running) {
  const { spec, remote } = facts, { runner } = deps, env = deps.env ?? process.env;
  switch (step) {
    case "set-status": return specStatusCommand(projectDir, [spec, "active"], runner, { ...deps, env });
    case "send": {
      const [command] = sendArgs(facts);
      if (command === "merge-back") return sendLane(projectDir, spec, deps);
      return command === "publish-docs" ? publish() : sendBranch(projectDir, deps);
    }
    case "tidy": return remote.kind === "read" && remote.publishing && tidyAfterPublication(remote.publishing) ? "Tidying after publication" : tidyLater(projectDir, spec, runner);
    case "give-back": {
      const later = remote.kind === "read" ? { saves: remote.publishing, head: remote.unpushed.ok ? remote.unpushed.value.leaves : undefined } : {};
      return claimCommand(projectDir, ["release", spec], { ...systemClaimDeps(projectDir, given), ...deps, env, now: deps.now(), later });
    }
    case "end-session": {
      const line = await endSession(projectDir, deps, { later: true });
      await given.ended?.();
      return line;
    }
    case "clean-up": return treesCommand(projectDir, ["prune", "--auto", "--spec", spec], { ...systemPlaceDeps(), runner, asyncRunner: deps.asyncRunner, env, ...(deps.spawner && { spawner: deps.spawner }), ...(given.assignment && { assigned: given.assignment.cwd }) });
  }
}

// Whether what is in this folder is somebody else's by now. Then nothing about it is this session's to judge or send.
function passedOn(projectDir: string, git: Git, { spec, place, remote }: CloseFacts, deps: FinishDeps & { env: NonNullable<FinishDeps["env"]> }): string | undefined {
  const state = stateDir(git), session = ownSessionId(deps.env);
  const refusal = state.ok ? ownershipCheck(projectDir, firstWriteOf(["finish", spec]), ownSession(deps.env), deps)(state.value) : undefined;
  const lost = refusal ?? lostWorkHere(git, deps.env);
  if (lost !== undefined || place === "main") return lost;
  // It gave its phase back already, and the next one is here.
  const gaveBack = remote.kind === "read" && remote.worked.ok && remote.worked.value.length > 0 && !remote.worked.value.some(({ isHeld }) => isHeld);
  const top = gaveBack ? git.out(["rev-parse", "--show-toplevel"]) : undefined, claims = claimsHere(git);
  if (!top?.ok || !claims.ok) return undefined;
  const here = claims.value.filter(({ workspace }) => canonicalPath(workspace) === canonicalPath(top.value));
  return here.length > 0 && !here.some(({ sessionId }) => sessionId === session) ? "somebody else works in this folder now" : undefined;
}

// Its overseer reads the lines, and no person closes it.
function isCrewWorker(git: Git, session: string | undefined): boolean {
  const common = gitCommonDir(git), workers = common.ok && session !== undefined ? workersOf(common.value) : undefined;
  const row = workers?.ok ? workers.value.findLast((worker) => isSession(worker, session!)) : undefined;
  return row?.run !== undefined && row.kind === "execute";
}
