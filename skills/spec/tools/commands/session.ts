import { hostname } from "node:os";
import { authorName, gitAt } from "../core/git";
import { NO_DEFAULT_BRANCH } from "../mainline/default-branch";
import { isoTimestamp } from "../core/schedule";
import { inHub } from "../hub/open";
import { parseFlags } from "../phases/args";
import { boardBaseHere } from "../plan/board-base";
import { readSpecDoc } from "../plan/docs/spec-doc";
import { specDocPath } from "../plan/kinds";
import type { PhaseDeps } from "../plan/phase-writer";
import { recordWorld } from "../plan/record-send";
import { saveOrBegin } from "../plan/save-or-begin";
import { bringMainFolder } from "../publish/bring-main-folder";
import { takeSendingWhenLeft } from "../record/sending-turn";
import type { RecordPlan } from "../record/write";
import { crewId } from "../runtime/identity";
import { endLater } from "../sessions/closings";
import { boardWriter } from "../sessions/facts";
import { listenHere } from "../sessions/listen";
import { registrationOf, registrationPlan, type Registration } from "../sessions/registration";
import { SESSION_MODES, type SessionMode } from "../sessions/session-doc";
import { recordPortsOf, senderOf } from "../sync/write-ports";
import { cloneHere } from "../workspaces/clone-hub";
import { systemPhaseDeps } from "./phase/context";

export const SESSION_USAGE = 'session register <prep|create|review|execute|babysit|overseer> <spec> [--title "<text>"] | end';

const SPEC_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

// Prep, create and review take no claim, so this is how the sessions on a spec learn one is changing its plan.
export async function sessionCommand(projectDir: string, args: readonly string[], deps: PhaseDeps = systemPhaseDeps()): Promise<string> {
  const [action, ...rest] = args;
  if (action === "end" && rest.length === 0) return endSession(projectDir, deps);
  const parsed = parseFlags(rest, { title: { type: "string" } });
  const [mode, spec] = parsed?.positionals ?? [];
  if (action !== "register" || !parsed || parsed.positionals.length !== 2 || !isMode(mode) || !spec || !SPEC_NAME.test(spec)) return `usage: ${SESSION_USAGE}`;
  const title = parsed.values.title?.trim();
  // First, because whoever registers reads the specs next.
  const main = bringMainFolder(projectDir, deps.runner, deps.now());
  const registered = await register(projectDir, deps, { mode, spec, ...(title ? { title } : {}) });
  return main === undefined ? registered : `${main}\n${registered}`;
}

function isMode(value: string | undefined): value is SessionMode {
  return (SESSION_MODES as readonly (string | undefined)[]).includes(value);
}

async function register(projectDir: string, deps: PhaseDeps, said: Pick<Registration, "mode" | "spec" | "title">): Promise<string> {
  const nothing = (reason: string) => `session: nothing registered. ${reason}`;
  const world = recordWorld(projectDir, deps), { git, actor, defaultBranch: branch } = world, { mode, spec } = said;
  if (world.identityProblem) return nothing(world.identityProblem);
  const facts = world.sessionFacts();
  if (!facts || !actor) return "session: nothing registered; this session has no id";
  listenHere(git, crewId(facts.ref), { spec });
  if (!branch) return nothing(NO_DEFAULT_BRANCH.replace("nothing pushed", "nothing written"));
  const base = boardBaseHere(git, branch);
  if (!base.ok) return nothing(base.reason);
  let registration = registrationOf(facts, isoTimestamp(world.now), said);
  const plan: RecordPlan = (view) => {
    const seen = readSpecDoc(view.doc(specDocPath(spec))).doc?.planVersion;
    registration = { ...registration, ...(seen !== undefined && { planVersion: seen }) };
    return registrationPlan(registration, actor)(view);
  };
  const written = await saveOrBegin(world, "session", registration, { shown: plan, delivered: plan }, { settledArgs: () => registration });
  if (!written) return nothing("This repo has no origin; the board's record lives there.");
  switch (written.kind) {
    case "saved": case "landed": case "unchanged": return `session: ${mode} ${spec} registered (${facts.ref.id} in ${world.tree})`;
    case "offline": return nothing(`Can't reach origin (${written.reason}).`);
    case "refused": case "failed": return nothing(written.reason);
    case "invalid": return nothing(written.problems.join("; "));
    case "conflict": return nothing(`${written.path} changed meanwhile.`);
  }
}

// A finished session leaves nothing behind: its last stamp would keep claiming work the hand-off has saved. Each of its
// changes would bring the document back, so whoever sends them takes it away after them.
export async function endSession(projectDir: string, deps: PhaseDeps): Promise<string> {
  const { ref, problem } = boardWriter(deps);
  if (problem) return `session: not ended. ${problem}`;
  if (!ref) return "session: nothing to end; this session has no id";
  const git = gitAt(projectDir, deps.runner);
  if (!recordPortsOf(git, deps)) return "session: nothing to end; this repo has no origin";
  const here = cloneHere(git);
  if (!here.ok) return `session: ${ref.id} not ended. ${here.reason}`;
  const { project, commonDir } = here.value, now = deps.now().getTime();
  const turn = inHub((hub) => {
    const noted = endLater(hub, { project, commonDir, session: crewId(ref), person: authorName(git) ?? "unknown", host: hostname() }, now);
    return noted.ok ? { ok: true, value: takeSendingWhenLeft(hub, project, Date.now()) } : noted;
  });
  if (!turn.ok) return `session: ${ref.id} not ended. ${turn.reason}`;
  if (turn.value) await senderOf(deps)({ project, commonDir, turn: turn.value });
  return `session: ${ref.id} ends by itself once what it saved is on origin`;
}
