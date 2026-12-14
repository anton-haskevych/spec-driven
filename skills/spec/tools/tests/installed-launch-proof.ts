import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { parseInteractiveRequest } from "../launch/interactive-request";
import { delivered } from "../launch/interactive-request-approval";
import { loadSettings } from "../playbook/settings";
import { runCoordinationRequest } from "../runtime/codex/coordination-request";
import { confirmedController } from "../runtime/codex/interactive-controller-run";
import { parseManagedRequest, runManagedRequest } from "../runtime/codex/managed-request";
import { resolveIdentity } from "../runtime/resolve-identity";
import { guardPublication, noPullRequests, proofCatalogs, ProofRefusal } from "./installed-file-proof-catalogs";
import { checkLaunchProject } from "./installed-launch-project";

const blocked = { ok: false, status: "blocked", reason: "Verify the marked launch trial, paired installations and exact active request." } as const;

async function run(args: string[]) {
  const setup = args.slice(0, 5);
  const root = setup[4];
  const stop = args[5] === "--stop-after-acceptance";
  const argv = args.slice(stop ? 6 : 5);
  if (!process.env.CODEX_THREAD_ID || !root) return blocked;
  const { cwd, pilot, target, key } = checkLaunchProject(root);
  const launch = parseInteractiveRequest(argv);
  const restart = isDeepStrictEqual(argv, ["restart", "writers"]) || isDeepStrictEqual(argv, ["reply", "restart", "writers"]);
  const receive = isDeepStrictEqual(argv, ["receive"]);
  const phase = parseManagedRequest(argv);
  const sender = restart || (launch && launch.host !== "claude" && launch.spec === "alpha" && launch.phase === "1");
  const receiver = receive || (phase && phase.spec === "alpha" && phase.phase === "1"
    && ["update", "confirm-update", "note", "handoff", "confirm-handoff"].includes(phase.action));
  if (!(cwd === pilot ? sender : cwd === target && receiver)
    || (stop && (phase?.action !== "confirm-handoff" || loadSettings(cwd).docs !== "main"))) return blocked;
  if (phase) {
    const own = resolveIdentity({ env: process.env, sources: [LOCAL_CODEX] });
    const original = own.ok && delivered(join(pilot, ".git"), cwd, own.value);
    if (!original || original.target.spec !== phase.spec || original.target.phase !== phase.phase) return blocked;
  }
  const bound = await proofCatalogs(setup, "launch");
  if (!bound) return blocked;
  try {
    if (bound.key !== key || checkLaunchProject(root).key !== key) return blocked;
    noPullRequests();
    guardPublication(root, key, stop, true);
    if (restart) return await runCoordinationRequest(argv, bound.catalogs);
    if (phase) return await runManagedRequest(argv, bound.catalogs);
    return await confirmedController(argv, bound.catalogs);
  } finally { bound.close(); }
}

export async function serveLaunchProof(args: string[]): Promise<never> {
  const result = await run(args).catch(error => error instanceof ProofRefusal
    ? { ...blocked, reason: error.message } : blocked);
  console.log(JSON.stringify(result));
  process.exit(result.ok ? 0 : 1);
}

if (import.meta.main) await serveLaunchProof(Bun.argv.slice(2));
