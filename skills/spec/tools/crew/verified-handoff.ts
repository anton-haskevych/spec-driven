import type { Git } from "../core/git";
import { NETWORK } from "../core/remote-push";
import { defaultBranch, type Runner } from "../core/run";
import { locateSpecFile } from "../core/spec-folders";
import { recordedCommit } from "../plan/docs/task-evidence";
import type { PlanSource } from "../plan/read-plans";
import { phaseDocDone } from "../plan/state-source";
import { loadSettings } from "../playbook/settings";
import { summarizeChecks } from "../pr/checks/checks";
import { ghClient, prLookup } from "../pr/gh";
import { handoffDocsProblem } from "../publish/handoff-docs";
import { pinDefault } from "../publish/snapshot";
import { aboutOf } from "../questions/question-doc";
import { sameSession } from "../runtime/identity";
import type { Agent } from "../sessions/agents";
import type { CloseOut, Publication } from "./close-out";
import type { LaneTarget } from "./lane-close-out";
import { reservationOf, type ReservedWorker } from "./reservations-document";
import type { LaunchedEntry } from "./run-state";
import { requestsContinuation } from "./pickup-evidence";
import { recoverableClaim } from "./claim-recovery";
import { phaseProgress, publicationProblem, recoveryProblem } from "./worker-progress";

interface Inspection {
  git: Git;
  runner: Runner;
  plans: PlanSource;
  row: ReservedWorker;
  agent: Agent;
  lane?: LaneTarget;
  entry: LaunchedEntry;
  lastTurn: string;
  recoverClaims?: boolean;
}

function workSinceLaunch({ git, row, entry, plans }: Inspection, head: string) {
  const { target: { spec, id }, checkout } = reservationOf(row);
  const session = "handle" in row ? row.handle.session : row.session;
  if (!checkout || !session) return false;
  const plan = plans.joined(spec);
  const phase = plan?.phases.find(p => p.id === id);
  if (!phase) {
    const files = git.out(["diff", "--name-only", "-z", checkout.head, head]);
    return !plan && files.ok && files.value.split("\0").some(path => {
      const file = locateSpecFile("/" + path);
      return file?.spec.name === spec && (file.pathInSpec === "in-flight/phase-" + id + ".md"
        || file.pathInSpec.startsWith("phases/phase-" + id + "-"));
    });
  }
  if (checkout.progress === phaseProgress(plans, spec, id)) return false;
  const recent = (at?: string) => !!at && Date.parse(at) >= Date.parse(entry.at);
  const note = phase.handoff;
  if (note && recent(note.at) && (note.actor ? sameSession(note.actor.ref, session) : note.by === session.id)) return true;
  if (plan?.questions?.some(q => aboutOf(q.about)?.phase === id && recent(q.askedAt) && !q.answer)) return true;
  return phase.tasks.some(t => t.done && recent(t.doneAt) && !!t.evidence && t.doneBySession
    && sameSession(t.doneBySession.ref, session) && (t.gate || !phase.code || !!recordedCommit([t])));
}

type PublicationCheck = Pick<Inspection, "git" | "runner" | "row" | "lane" | "plans"> & { cwd: string };

function docsProblem({ git, runner, row, cwd }: PublicationCheck, pin: Publication) {
  const { target, checkout } = reservationOf(row);
  if (loadSettings(cwd, runner).docs !== "main") return;
  const branch = defaultBranch(cwd, runner);
  const main = branch && pinDefault(git, branch, NETWORK);
  if (!main || !main.ok) return "cannot verify documentation on the default branch";
  pin.main = main.value;
  return checkout ? handoffDocsProblem(git, target.spec, checkout.head, pin.head, main.value) : "missing initial checkout";
}

function publishedHead({ git, lane, row, plans }: PublicationCheck, pin: Publication) {
  const { head } = pin;
  const { checkout, target } = reservationOf(row);
  if (!checkout) return "missing initial checkout";
  const branch = pinDefault(git, checkout.branch, NETWORK);
  if (!branch.ok || branch.value !== head) return "checkout HEAD differs from published " + checkout.branch;
  const phase = plans.joined(target.spec)?.phases.find(p => p.id === target.id);
  const commit = recordedCommit(phase?.tasks ?? []);
  if (commit && git.run(["--no-replace-objects", "merge-base", "--is-ancestor", commit, head]).code !== 0)
    return "recorded work missing from " + checkout.branch;
  if (!lane) return;
  const destination = pinDefault(git, lane.specBranch, NETWORK);
  if (!destination.ok || git.run(["--no-replace-objects", "merge-base", "--is-ancestor", head, destination.value]).code !== 0)
    return "commits not merged back → merge-back " + target.spec + " --push";
  pin.integration = destination.value;
}

function checkProblem({ plans, runner, row, lane, cwd }: PublicationCheck, head: string) {
  const { target, checkout } = reservationOf(row);
  const branch = lane?.specBranch ?? checkout?.branch;
  const doc = plans.prs(target.spec)?.find(p => p.branch === branch);
  if (!branch || !doc?.number || !["open", "draft", "green"].includes(doc.state)) return;
  const lookup = prLookup(ghClient(cwd, runner), branch);
  if (lookup.kind !== "found" || lookup.view.number !== doc.number || lookup.view.headRefName !== branch) return "cannot verify checks for PR #" + doc.number;
  if (lookup.view.headRefOid !== head) return "PR head changed for #" + doc.number;
  const checks = summarizeChecks(lookup.view.checks, loadSettings(cwd, runner).checks.external);
  if (checks.verdict.kind === "red") return "failed required checks: " + checks.failing.map(c => c.name).join(", ");
  if (checks.verdict.kind === "cancelled") return "cancelled required checks on " + head;
  if (checks.verdict.kind !== "green") return "required checks unverified on " + head;
}

export function verifyPublication(input: PublicationCheck, publication: Publication) {
  return [publishedHead(input, publication), docsProblem(input, publication), checkProblem(input, publication.head)]
    .filter(s => s !== undefined);
}

export function verifiedHandoff(input: Inspection): CloseOut {
  const { git, row, agent, plans, lane, lastTurn } = input;
  const r = reservationOf(row);
  const ownership = recoveryProblem(git, r, plans, false);
  const head = git.out(["rev-parse", "HEAD"]);
  if (!head.ok) return { kind: "missing", missing: [head.reason] };
  const status = git.out(["status", "--porcelain"]);
  const phase = plans.joined(r.target.spec)?.phases.find(p => p.id === r.target.id);
  const partial = phase && !phaseDocDone(phase);
  const publication: Publication = { head: head.value };
  const plan = plans.joined(r.target.spec);
  const open = plan?.questions?.some(q => aboutOf(q.about)?.phase === r.target.id && !q.answer);
  if (ownership && input.recoverClaims && phase && !partial && !open)
    publication.claim = recoverableClaim(git, row, head.value);
  const problem = publication.claim ? publicationProblem(plans, git, r) : ownership;
  const missing = [problem, !status.ok || status.value ? "uncommitted changes in " + r.cwd : undefined,
    ...verifyPublication({ ...input, cwd: r.cwd }, publication),
    workSinceLaunch(input, head.value) ? undefined : agent.startupFollowUp
      ? "Stopped before claim with follow-up instructions. Check the chat for a stop request before using crew message --resume on this worker."
      : "no published work for this assignment"].filter(s => s !== undefined);
  if (missing.length) return { kind: "missing", missing };
  const report = [agent.state === "failed" && "worker failed or interrupted", partial ? "partial handoff" : "handoff verified",
    lastTurn.trim().replace(/\s+/g, " ")].filter(Boolean).join(" · ");
  const repeat = partial !== false && requestsContinuation(r, head.value);
  return { kind: "ok", report, repeat, publication, ...(lane && { lane: true }) };
}
