import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { workerCommit } from "../../commands/worker-check";
import type { WorkerHandle, WorkerReservation } from "../../../../crew/worker-ownership";

const word = /^[a-zA-Z0-9_./:-]+$/;
export function commandKind(handle: WorkerHandle, tail: readonly string[]) {
  const { spec, id } = handle.reservation.target;
  const [action, verb, name, phase, value] = tail;
  if (!tail.length || isDeepStrictEqual(tail, ["claim", "take", spec, id])) return "claim";
  if (isDeepStrictEqual(tail, ["handoff", spec, id])) return "handoff";
  if (name !== spec || phase !== id) return;
  if (action === "worker" && verb === "test" && tail.length === 4) return "test";
  if (action === "worker" && verb === "commit" && workerCommit(tail)) return "commit";
  if (action !== "phase" || tail.length !== 5 || !value) return;
  if (verb === "tick" && word.test(value)) return "tick";
  if (verb === "note" && /^[a-zA-Z0-9_.,: /-]{1,500}$/.test(value) && value.trim() === value) return "note";
}

export function workerShell(handle: WorkerHandle, root: string, tail: readonly string[], legacy: boolean) {
  if (!commandKind(handle, tail)) return;
  const text = invocation(handle.reservation, root, tail, legacy);
  return text && "/bin/zsh -c '" + text + "'";
}

function invocation(reservation: WorkerReservation, root: string, tail: readonly string[], legacy: boolean) {
  const { target: { spec, id }, revision, cwd } = reservation;
  if (![root, process.execPath, spec, id, revision, cwd].every(v => word.test(v))) return;
  const skill = join(root, "skills/spec/SKILL.md");
  const args = [process.execPath, join(root, "skills/spec/tools/codex.ts"), "--revision", revision, "--skill", skill,
    "--request", "execute " + spec + " " + id, ...(legacy ? ["--legacy-project", cwd] : []), ...(tail.length ? ["--", ...tail] : [])];
  const text = args.map(arg => word.test(arg) ? arg : '"' + arg + '"').join(" ");
  return "GIT_ALLOW_PROTOCOL=file exec " + text;
}

export function workerGuide(reservation: WorkerReservation, root: string) {
  return invocation(reservation, root, [], false);
}
