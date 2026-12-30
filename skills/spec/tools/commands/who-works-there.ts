import type { Env } from "../core/env";
import type { Git } from "../core/git";
import { isPlainObject } from "../record/document";
import { readAssignments, type Assignment } from "../plan/revision/assignments";
import { sameSession } from "../runtime/identity";
import { ownSession, ownSessionId } from "../sessions/own";

// What the author of a saved plan change reads about those who work on the phases it changed. Sessions hear of it as news by
// themselves. Only for the ones news can't reach there is something to do.
export function whoWorksThere(git: Git, { affected, sources }: Record<string, unknown>, env: Env = {}): string[] {
  const { rows, warnings } = readAssignments(git), own = ownSession(env);
  const lines = objects(affected).flatMap(({ spec, phase }) => {
    const there = rows.filter(row => row.spec === spec && row.phase.toLowerCase() === String(phase).toLowerCase() && !(own && row.ref && sameSession(row.ref, own)));
    const isOnBoard = objects(sources).some(({ name, source }) => name === spec && source === "board");
    const one = there.toSorted((a, b) => rank(a) - rank(b))[0];
    return one ? [lineFor(one, isOnBoard, ownSessionId(env))] : [];
  });
  return [...lines, ...warnings.length ? ["Others may work there too, because not everybody could be read. " + warnings.join(", ")] : []];
}

const objects = (value: unknown): Record<string, unknown>[] => Array.isArray(value) ? value.filter(isPlainObject) : [];

// One worker can have a row and a claim, and the claim of one in the cloud looks like one of this computer.
const rank = ({ cloud, kind, local }: Assignment) => cloud ? kind === "worker" ? 0 : 1 : local ? kind === "worker" ? 3 : 4 : 2;

function lineFor({ spec, phase, holder, cloud }: Assignment, isOnBoard: boolean, own: string | undefined): string {
  const what = `Phase ${phase} of ${spec} is worked on by ${holder}.`;
  if (!cloud) return `${what} ${isOnBoard ? "They hear of the change as news." : "This plan is in files, so no news of it goes out. Tell them."}`;
  const { session, overseer, crew } = cloud;
  if (!overseer) return `${what} No news arrives in the cloud, and nobody directs that crew now who could pass it on.`;
  if (overseer !== own) return `${what} No news arrives in the cloud. Ask its overseer, session ${overseer}, to pass the change on.`;
  if (!session) return `${what} It is still starting, and no news arrives there. Pass the change on once it has begun.`;
  return `${what} No news arrives in the cloud. Pass it on: crew message ${session} "<what changed>"${crew === undefined ? "" : ` --spec ${crew}`}`;
}
