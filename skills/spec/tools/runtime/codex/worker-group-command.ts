import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { workerCommit } from "../../commands/worker-check";
import type { WorkerHandle, WorkerReservation } from "../../crew/worker-ownership";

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
  const args = [process.execPath, join(root, "skills/spec/tools/codex.ts"), ...(legacy ? [] : ["--trial-crew"]), "--revision", revision, "--skill", skill,
    "--request", "execute " + spec + " " + id, ...(legacy ? ["--legacy-project", cwd] : []), ...(tail.length ? ["--", ...tail] : [])];
  const text = args.map(arg => word.test(arg) ? arg : '"' + arg + '"').join(" ");
  return "GIT_ALLOW_PROTOCOL=file exec " + text;
}

export function workerGuide(reservation: WorkerReservation, root: string) {
  const base = invocation(reservation, root, [], false);
  if (!base) return;
  const target = reservation.target.spec + " " + reservation.target.id;
  return [
    "Use only the following bounded operations. They replace the generic shell examples and include asset verification, claim, merge-back, tests and release.",
    "First operation, exactly as written in the assigned checkout (login:false, tty:false, no chaining, wait for completion):",
    base,
    "No separate asset check or shell reads. The first command supplies the project material. Stop on refusal or missing scope.",
    "Run independent recon, personal preflight and 3–5 independent code reviews. Send each direct read-only helper complete material inline.",
    "Helpers use no tools, return one final report. Keep the same settings. Use spawn_agent and wait_agent only for delegation.",
    "Record the verdicts in the conversation before coding. Use apply_patch directly. No background activity or arbitrary commands.",
    "Use one root-level TypeScript module and its matching .test.ts file. Write a failing assertion with a compiling stub, then fix it.",
    "Start the filename with a letter. Use only letters, digits, underscores and hyphens in the stem. Import only bun:test and local root modules.",
    "Use literal Unicode characters for test data. Unicode escape sequences and process or runtime APIs are outside this gate.",
    "For each step repeat the first command with exactly one suffix. Replace placeholders. Test at red and green.",
    "Double-quote multiword notes. Use plain letters, numbers, spaces, underscores, commas, colons, periods, slashes and hyphens.",
    "-- worker test " + target,
    "-- worker commit " + target + " <module.ts> <module.test.ts> <say-if-wrong-count> <next-phase-id-or-nothing>",
    "-- phase tick " + target + " <task-id>",
    "-- phase note " + target + ' "<short note>"',
    "-- handoff " + target,
    "Use the real choices and task ID. Keep the tested commit unchanged. Return the handoff result including the exact Crew line.",
  ].join("\n");
}
