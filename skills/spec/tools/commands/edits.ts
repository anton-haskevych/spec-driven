import { hostname } from "node:os";
import { claimsOf } from "../claims/claim-store";
import { isHere } from "../claims/on-this-computer";
import { copiesFor } from "../context/saved-edits";
import { counted } from "../core/counted";
import { gitAt, type Git } from "../core/git";
import { systemAsyncRunner, systemRunner, type AsyncRunner, type Runner } from "../core/run";
import type { Env } from "../core/env";
import type { OwnCopy } from "../sessions/saved-copy";
import { ownSessionId } from "../sessions/own";
import { forgetAside, forgetFolder, noteSettled, phaseFolders, type PhaseFolder } from "../sessions/phase-folders";
import { leftOutNames } from "../sessions/saved-edits-rules";
import { listCopies, readCopies, type FoundCopy } from "../sync/read-copies";
import { restoreCopy } from "../sync/restore-edits";
import { forgetCopy } from "../sync/saved-edits";
import { fromHub } from "../workspaces/clone-hub";
import { folderId } from "../workspaces/folder-id";
import { canonicalPath } from "../workspaces/list";

export const EDITS_USAGE = "edits restore|discard <spec> <phase>";

export interface EditsDeps { runner: Runner; asyncRunner: AsyncRunner; env: Env; host: string }

const systemEditsDeps = (): EditsDeps => ({ runner: systemRunner, asyncRunner: systemAsyncRunner, env: process.env, host: hostname() });

// The unsaved work somebody left on a phase, for whoever has the phase now: it goes into their folder, or nobody wants it.
export async function editsCommand(projectDir: string, [action, spec, phase, ...extra]: readonly string[], { runner, asyncRunner, env, host } = systemEditsDeps()): Promise<string> {
  if ((action !== "restore" && action !== "discard") || !spec || !phase || extra.length) return `usage: ${EDITS_USAGE}`;
  const git = gitAt(projectDir, runner), top = git.out(["rev-parse", "--show-toplevel"]), session = ownSessionId(env);
  if (!top.ok) return `edits: ${top.reason}`;
  const folder = canonicalPath(top.value), isIt = (each: { spec: string; phase: string }) => each.spec === spec && each.phase === phase;
  const rows = fromHub(git, (hub, project) => {
    const claims = claimsOf(hub, project), all = phaseFolders(hub, project);
    return claims.ok && all.ok && claims.value.some((claim) => isIt(claim) && claim.session === session && isHere(claim, host)) ? all.value.filter(isIt) : [];
  }) ?? [];
  const row = rows.find((each) => each.folder === folder && each.session === session);
  if (!row) return `edits: nothing ${action === "restore" ? "restored" : "discarded"}. Take the phase in this folder first: claim take ${spec} ${phase}`;
  const listed = await listCopies(asyncRunner, projectDir, spec), read = listed.ok ? readCopies(git, listed.value.filter((each) => each.phase === phase)) : listed;
  const { copies: [copy, ...others], problem } = copiesFor(git, read, host);
  if (!copy) return `edits: ${problem ?? `nobody left unsaved work on ${spec} phase ${phase}`}`;
  return [
    ...(action === "discard" ? [discarded(git, row, rows, copy)] : restored(gitAt(folder, runner), folder, (path) => gitAt(path, runner), row, copy)),
    ...(others.length ? [`edits: ${others.length === 1 ? "an older copy is" : `${others.length} older copies are`} left. Run it again for the next one`] : []),
  ].join("\n");
}

function restored(git: Git, folder: string, gitIn: (path: string) => Git, row: PhaseFolder, copy: FoundCopy): string[] {
  const done = restoreCopy({ git, folder, gitAt: gitIn, copy });
  if (!done.ok) return [`edits: not restored: ${done.reason}. The copy is still on origin as ${copy.sha}`];
  fromHub(git, (hub) => noteSettled(hub, row, copy.sha));
  const { folder: where, files, why } = done.value;
  return [
    `edits: restored ${counted(files, "file")} of ${copy.person} into ${where}, not committed`,
    ...(why === undefined ? [] : [`edits: into a folder of its own, because ${why}. Bring over from there what you need`]),
    ...(copy.leftOut.length ? [`edits: not in it, only on ${copy.host}: ${leftOutNames(copy.leftOut)}`] : []),
  ];
}

// Only the computer that wrote a copy deletes it, and never one of a folder that is still there: that one is replaced as
// the work goes on. For anybody else it is enough that nobody is asked about it here again.
function discarded(git: Git, row: PhaseFolder, rows: readonly PhaseFolder[], { sha, person, host }: FoundCopy): string {
  const owner = rows.map((each) => ({ each, own: ownIn(each, sha) })).find(({ own }) => own), name = `${person}'s copy from ${host}`;
  if (!owner?.own) {
    fromHub(git, (hub) => noteSettled(hub, row, sha));
    return `edits: ${name} isn't offered in this folder again. It stays on origin until the phase is finished`;
  }
  const { each, own } = owner, gone = forgetCopy(git, own);
  if (gone.kind === "offline" || gone.kind === "declined") return `edits: not discarded: ${gone.reason}. Run it again later`;
  if (gone.kind === "elsewhere" && gone.sha) return "edits: not discarded: its folder sent newer work meanwhile";
  fromHub(git, (hub) => own === each.copy ? forgetFolder(hub, each) : forgetAside(hub, each, sha));
  return `edits: discarded ${name}. If a key or a password was in it, replace that: the remote can still give the commit out by its number`;
}

const ownIn = ({ folder, copy, aside }: PhaseFolder, sha: string): OwnCopy | undefined =>
  aside.find((each) => each.sha === sha) ?? (copy?.sha === sha && copy.made !== folderId(folder) ? copy : undefined);
