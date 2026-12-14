import { existsSync, readdirSync, realpathSync } from "node:fs";
import { hostname } from "node:os";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { readHolder } from "../../claims/remote";
import { readOriginClaims } from "../../claims/remote-read";
import { isRecord } from "../../core/frontmatter";
import { gitAt, gitCommonDir, stateDirIn } from "../../core/git";
import { parseJson } from "../../core/json";
import type { Result } from "../../core/result";
import { systemAsyncRunner, systemRunner, type Runner } from "../../core/run";
import { unhostedCrew } from "../../crew/local-origin";
import { reservationDocument } from "../../crew/reservations-document";
import { participant } from "../../crew/machine-participants";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { SPEC_NAME } from "../../launch/title";
import { sameSession } from "../identity";
import type { SessionRef } from "../sessions";
import { GENERATION } from "../writer-contract";
import type { CodexEntryRequest } from "./entry";
import type { InstalledMachine } from "./crew-registry";
import { installedMachine } from "./installed-machine";
import type { JoinedCrewPorts } from "./joined-crew";
import { readEntry } from "./managed-entry-intent";
import { localDaemon } from "./probe";
import { codexSessionReader } from "./sessions";
import { attributedStart } from "./worker-dispatch";
import { connectReadOnly } from "./transport";

const denied = { code: 1, stdout: "", stderr: "Command outside the local crew assignment" };
const gitOnly: Runner = { run: (argv, opts) => argv[0] === "git" ? systemRunner.run(argv, opts) : denied };
const unverified = { ok: false, reason: "Crew held. Paired Codex and Claude writer participation is unverified and no exclusive project was established." } as const;

// Locate the controller, never impersonate it. Capture and enrollment compare
// the actual current turn, effective writer and the complete saved run.
function controllerFor(input: CodexEntryRequest, own: SessionRef, common: string) {
  if (input.request.mode === "oversee-crew") return input.cwd === dirname(common) ? own : undefined;
  const rows = participant(common)?.workers;
  const row = rows?.[0];
  if (input.request.mode !== "execute" || rows?.length !== 1 || row?.state !== "owned") return;
  const { session, reservation: r } = row.handle;
  if (!sameSession(session, own) || r.cwd !== input.cwd || r.repository !== common || r.revision !== input.revision
    || !isDeepStrictEqual(r.target, { kind: "execute", spec: input.request.name, id: input.request.hint })
    || r.run !== r.target.spec || !/^[a-f0-9]{64}\.[a-f0-9]{64}$/.test(r.generation)) return;
  const saved = parseJson(readEntry(stateDirIn(common, "crew-request-" + r.generation + ".json")) ?? "");
  if (!isRecord(saved) || !isRecord(saved.run) || saved.run.repository !== common || saved.run.spec !== r.target.spec
    || saved.run.generation !== r.generation || !isRecord(saved.run.owner)) return;
  const { owner } = saved.run;
  const ref = owner.session;
  if (owner.machine === r.machine && owner.user === r.user && isRecord(ref) && isDeepStrictEqual(ref.source, LOCAL_CODEX)
    && typeof ref.id === "string" && ref.id && ref.id !== own.id) return { source: LOCAL_CODEX, id: ref.id };
}

// turn/start can reach the worker before the sender saves the acknowledged
// turn. Only wait for that exact dispatch, never acquire or retry a claim here.
async function awaitDispatch(input: CodexEntryRequest, actor: SessionRef, common: string) {
  const folder = stateDirIn(common);
  const file = join(folder, "crew", "reservations.json");
  // A lost acknowledgement also needs a full controller recovery before admission.
  const deadline = Date.now() + 120_000;
  let launch: string | undefined;
  do {
    const rows = reservationDocument(readEntry(file) ?? "", common);
    const row = rows?.[0];
    if (!row || rows?.length !== 1 || (row.state !== "owned" && row.state !== "outcome-unknown")) return false;
    const { session, reservation } = row.state === "owned" ? row.handle : row;
    if (!session || !sameSession(session, actor) || reservation.cwd !== input.cwd || reservation.revision !== input.revision
      || reservation.target.spec !== input.request.name || reservation.target.id !== input.request.hint) return false;
    launch ??= reservation.launchKey;
    if (launch !== reservation.launchKey) return false;
    if (row.state === "owned" && !existsSync(join(folder, "workspace.lock")) && readdirSync(folder).some(name =>
      /^crew-confirm-[a-f0-9]{64}\.json\.worker$/.test(name) && attributedStart(join(folder, name.slice(0, -7)), row.handle))) return true;
    await Bun.sleep(100);
  } while (Date.now() < deadline);
  return false;
}

function daemonReader() {
  let path: string | undefined;
  return codexSessionReader(LOCAL_CODEX, async () => {
    const daemon = await localDaemon(systemAsyncRunner);
    if (!daemon.ok) return daemon;
    path ??= daemon.value.socketPath;
    if (path !== daemon.value.socketPath) return { ok: false, reason: "Configured crew endpoint changed" };
    return connectReadOnly({ url: "ws+unix://" + path, timeoutMs: 3000 });
  });
}

function workerAt(cwd: string) {
  const commands = new Map([["bun test passes", ["bun", "test"]]]);
  const runner: Runner = { run(argv, opts) {
    if (opts?.cwd === cwd && (isDeepStrictEqual(argv, commands.get("bun test passes"))
      || isDeepStrictEqual(argv, [process.execPath, "test"]))) return systemRunner.run([process.execPath, "test"], opts);
    return gitOnly.run(argv, opts);
  } };
  return { commands, runner };
}

export async function installedCrew(input: CodexEntryRequest, actor: SessionRef): Promise<Result<JoinedCrewPorts>> {
  try {
    const { name: spec, mode } = input.request;
    if (input.legacyProjectDir || !input.skill || !spec || !SPEC_NAME.test(spec) || process.env.GIT_ALLOW_PROTOCOL !== "file"
      || realpathSync.native(process.cwd()) !== input.cwd || process.env.CODEX_HOME) return unverified;
    const git = gitAt(input.cwd, gitOnly);
    const dir = gitCommonDir(git);
    if (!dir.ok || realpathSync.native(dir.value) !== dir.value) return unverified;
    const common = dir.value;
    const cwd = dirname(common);
    if (mode === "execute" && !input.command && !await awaitDispatch(input, actor, common))
      return { ok: false, reason: "Crew held. The exact worker turn has no verified dispatch receipt." };
    const own = controllerFor(input, actor, common);
    const remote = git.out(["remote", "get-url", "--all", "origin"]);
    if (!own || !remote.ok || dirname(remote.value) !== dirname(cwd)) return unverified;
    const origin = remote.value;
    const generation = readEntry(join(origin, "spec-driven-worker-trial"));
    if (!generation || !GENERATION.test(generation)) return unverified;
    const crewOrigin = { path: origin, generation, spec };
    if (!unhostedCrew(input.cwd, crewOrigin, gitOnly)) return unverified;
    const holder = readHolder(gitAt(cwd, gitOnly), hostname());
    const reader = daemonReader();
    const machine = installedMachine({ cwd, native: { common, own, holder }, spec, origin, generation, runner: gitOnly, reader });
    if (!machine) return { ok: false, reason: "Crew held. Cannot verify the installed machine census and original controller." };
    return { ok: true, value: {
      machine, writerGeneration: generation, daemon: systemAsyncRunner,
      board: { runner: gitOnly, readers: [reader], crewOrigin,
        asyncRunner: { async run(argv, opts) { return argv[0] === "git" ? systemAsyncRunner.run(argv, opts) : denied; } },
        remote: { holder, legacySource: () => undefined, read: readOriginClaims(gitOnly) } },
      ...(mode === "execute" && { worker: workerAt(input.cwd) }),
    } };
  } catch { return unverified; }
}

// A lost turn reply permits one observation of this reserved target only.
// The check route cannot register, allocate or start another worker.
export function interruptedDispatch(machine: InstalledMachine, spec: string) {
  try {
    const rows = participant(machine.native.common)?.workers;
    const row = rows?.[0];
    if (rows?.length !== 1 || row?.state !== "outcome-unknown" || !row.session) return;
    const { target } = row.reservation;
    if (target.kind === "execute" && target.spec === spec) return ["crew", "check", spec, target.id];
  } catch { return; }
}
