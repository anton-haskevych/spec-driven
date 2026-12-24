import { authorName, gitAt } from "../core/git";
import { recordPortsOf } from "../core/git-seams";
import { NO_DEFAULT_BRANCH, defaultBranch } from "../core/run";
import { boardBase } from "../plan/board-base";
import { validateRecordDoc } from "../plan/kinds";
import { bringMainFolder } from "../publish/bring-main-folder";
import type { PhaseDeps } from "../plan/phase-writer";
import { writeRecord, type RecordPlan } from "../record/write";
import { sessionFactsOf, treeFolder } from "../sessions/facts";
import { sendFirst } from "../plan/send-first";
import { crewId, sameSession } from "../runtime/identity";
import { listenHere } from "../sessions/listen";
import { boardWriter } from "../sessions/facts";
import { sessionDocPath, SESSION_MODES, type SessionMode } from "../sessions/session-doc";
import { canStamp, STAMP_CONFLICT, stampSession, type SessionChange } from "../sessions/stamp";
import { hostname } from "node:os";
import { parseFlags } from "../phases/args";
import { systemPhaseDeps } from "./phase/context";

export const SESSION_USAGE = 'session register <prep|create|review|execute|babysit|overseer> <spec> [--title "<text>"] | end';

const SPEC_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

// Prep, create and review take no claim, so this is how the sessions on a spec learn one is changing its plan.
// Never queued: a registration is only worth showing while it is true.
export async function sessionCommand(projectDir: string, args: readonly string[], deps: PhaseDeps = systemPhaseDeps()): Promise<string> {
  const [action, ...rest] = args;
  if (action === "end" && rest.length === 0) return endSession(projectDir, deps);
  const parsed = parseFlags(rest, { title: { type: "string" } });
  const [mode, spec] = parsed?.positionals ?? [];
  if (action !== "register" || !parsed || parsed.positionals.length !== 2 || !isMode(mode) || !spec || !SPEC_NAME.test(spec)) return `usage: ${SESSION_USAGE}`;
  const title = parsed.values.title?.trim();
  // First, because whoever registers reads the specs next.
  const main = bringMainFolder(projectDir, deps.runner);
  const registered = await register(projectDir, deps, { mode, spec, ...(title ? { title } : {}) });
  return main === undefined ? registered : `${main}\n${registered}`;
}

function isMode(value: string | undefined): value is SessionMode {
  return (SESSION_MODES as readonly (string | undefined)[]).includes(value);
}

async function register(projectDir: string, deps: PhaseDeps, change: Required<Pick<SessionChange, "mode" | "spec">> & SessionChange): Promise<string> {
  const git = gitAt(projectDir, deps.runner);
  const tree = treeFolder(git, projectDir);
  const { ref, problem } = boardWriter(deps);
  if (problem) return `session: nothing registered. ${problem}`;
  const facts = sessionFactsOf(git, ref, tree, hostname());
  if (!facts) return "session: nothing registered; this session has no id";
  listenHere(git, crewId(facts.ref), { spec: change.spec });
  const branch = defaultBranch(projectDir, deps.runner);
  if (!branch) return `session: nothing registered. ${NO_DEFAULT_BRANCH.replace("nothing pushed", "nothing written")}`;
  const port = recordPortsOf(git, deps)?.port;
  if (!port) return "session: nothing registered. This repo has no origin; the board's record lives there.";
  const base = boardBase(git, branch, "a registration");
  if (!base.ok) return `session: nothing registered. ${base.reason}`;
  const now = deps.now();
  const plan: RecordPlan = (view) => {
    const ops = stampSession(view, facts, now, change);
    return ops.length ? { ops, message: `record: ${change.mode} session on ${change.spec}` } : { refused: STAMP_CONFLICT };
  };
  const written = await writeRecord(port, plan, { validate: validateRecordDoc });
  if (written.kind === "landed") return `session: ${change.mode} ${change.spec} registered (${facts.ref.id} in ${tree})`;
  if (written.kind === "offline") return `session: nothing registered. Can't reach origin (${written.reason}).`;
  return `session: nothing registered. ${written.kind === "refused" || written.kind === "failed" ? written.reason : written.kind}`;
}

// A finished session leaves nothing behind: its last stamp would keep claiming work the hand-off has saved.
export async function endSession(projectDir: string, deps: PhaseDeps): Promise<string> {
  const { ref, problem } = boardWriter(deps);
  if (problem) return `session: not ended. ${problem}`;
  if (!ref) return "session: nothing to end; this session has no id";
  const git = gitAt(projectDir, deps.runner);
  const port = recordPortsOf(git, deps)?.port;
  if (!port) return "session: nothing to end; this repo has no origin";
  // Each of its changes would bring the document back.
  await sendFirst(git, deps, ({ actor }) => !!actor && sameSession(actor.ref, ref));
  const path = sessionDocPath(ref);
  const facts = { ref, host: hostname(), who: authorName(git) ?? "unknown" };
  const now = deps.now();
  let version: string | undefined;
  const plan: RecordPlan = (view) => {
    const current = view.version(path);
    if (current === undefined) return { unchanged: true };
    if (!canStamp(view, facts, now) || (version && version !== current)) return { refused: STAMP_CONFLICT };
    version = current;
    return { ops: [{ op: "delete", path, ifVersion: current }], message: "record: session ended" };
  };
  const written = await writeRecord(port, plan, { validate: validateRecordDoc });
  if (written.kind === "landed") return `session: ${ref.id} ended; its document is removed`;
  if (written.kind === "unchanged") return `session: ${ref.id} has no document to remove`;
  return `session: ${ref.id} not ended. ${written.kind === "offline" ? `Can't reach origin (${written.reason}).` : written.kind === "refused" || written.kind === "failed" ? written.reason : written.kind}`;
}
