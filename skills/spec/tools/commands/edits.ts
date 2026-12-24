import { hostname } from "node:os";
import { claimsOf } from "../claims/claim-store";
import { isHere } from "../claims/on-this-computer";
import { copiesFor } from "../context/saved-edits";
import { counted } from "../core/counted";
import { gitAt } from "../core/git";
import { systemAsyncRunner, systemRunner, type AsyncRunner, type Runner } from "../core/run";
import type { Env } from "../core/env";
import { ownSessionId } from "../sessions/own";
import { noteRestored, phaseFolders } from "../sessions/phase-folders";
import { leftOutNames } from "../sessions/saved-edits-rules";
import { listCopies } from "../sync/read-copies";
import { restoreCopy } from "../sync/restore-edits";
import { fromHub } from "../workspaces/clone-hub";
import { canonicalPath } from "../workspaces/list";

export const EDITS_USAGE = "edits restore <spec> <phase>";

export interface EditsDeps { runner: Runner; asyncRunner: AsyncRunner; env: Env; host: string }

const systemEditsDeps = (): EditsDeps => ({ runner: systemRunner, asyncRunner: systemAsyncRunner, env: process.env, host: hostname() });

// Puts the unsaved work somebody left on a phase into the folder of whoever has the phase now.
export async function editsCommand(projectDir: string, [action, spec, phase, ...extra]: readonly string[], { runner, asyncRunner, env, host } = systemEditsDeps()): Promise<string> {
  if (action !== "restore" || !spec || !phase || extra.length) return `usage: ${EDITS_USAGE}`;
  const git = gitAt(projectDir, runner), top = git.out(["rev-parse", "--show-toplevel"]), session = ownSessionId(env);
  if (!top.ok) return `edits: ${top.reason}`;
  const folder = canonicalPath(top.value);
  const row = fromHub(git, (hub, project) => {
    const claims = claimsOf(hub, project), rows = phaseFolders(hub, project), isIt = (each: { spec: string; phase: string }) => each.spec === spec && each.phase === phase;
    return claims.ok && rows.ok && claims.value.some((claim) => isIt(claim) && claim.session === session && isHere(claim, host)) ? rows.value.find((each) => isIt(each) && each.folder === folder && each.session === session) : undefined;
  });
  if (!row) return `edits: nothing restored. Take the phase in this folder first: claim take ${spec} ${phase}`;
  const { copies: [copy, ...others], problem } = copiesFor(git, [phase], await listCopies(asyncRunner, projectDir, spec), host);
  if (!copy) return `edits: ${problem ?? `nobody left unsaved work on ${spec} phase ${phase}`}`;
  const restored = restoreCopy({ git: gitAt(folder, runner), folder, gitAt: (path) => gitAt(path, runner), copy });
  if (!restored.ok) return `edits: not restored: ${restored.reason}. The copy is still on origin as ${copy.sha}`;
  fromHub(git, (hub) => noteRestored(hub, row, copy.sha));
  const { folder: where, files, why } = restored.value;
  return [
    `edits: restored ${counted(files, "file")} of ${copy.person} into ${where}, not committed`,
    ...(why === undefined ? [] : [`edits: into a folder of its own, because ${why}. Bring over from there what you need`]),
    ...(copy.leftOut.length ? [`edits: not in it, only on ${copy.host}: ${leftOutNames(copy.leftOut)}`] : []),
    ...(others.length ? [`edits: ${others.length === 1 ? "an older copy is" : `${others.length} older copies are`} left. Run it again for the next one`] : []),
  ].join("\n");
}
