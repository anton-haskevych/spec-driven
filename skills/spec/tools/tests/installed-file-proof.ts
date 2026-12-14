import { existsSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { gitAt } from "../core/git";
import { systemRunner } from "../core/run";
import { loadSettings } from "../playbook/settings";
import { parseCoordinationRequest, runCoordinationRequest } from "../runtime/codex/coordination-request";
import { parseManagedRequest, runManagedRequest } from "../runtime/codex/managed-request";
import { guardPublication, noPullRequests, proofCatalogs, ProofRefusal } from "./installed-file-proof-catalogs";
import { fileTarget, joinedTarget, loseJoinedNoteReply } from "./installed-joined-target";
import { interruptFeature } from "./installed-feature-interruption";

const blocked = { ok: false, status: "blocked", reason: "Check the approved disposable pilot, local origin, installed revision and exact file request." } as const;

async function run(args: string[]) {
  const setup = args.slice(0, 5);
  const root = setup[4];
  const stop = args[5] === "--stop-after-acceptance";
  const feature = args[5] === "--stop-after-feature";
  const joined = args[5] === "--joined";
  const loseJoined = joined && args[6] === "--lose-feature-reply";
  const argv = args.slice(loseJoined ? 7 : stop || joined || feature ? 6 : 5);
  const action = parseCoordinationRequest(argv);
  const writers = action?.kind === "writers";
  const request = parseManagedRequest(argv);
  if (loseJoined && (request?.action !== "confirm-handoff" || !request.note || process.env.PROOF_LOSE_JOINED_NOTE_REPLY)) return blocked;
  if (joined && (!request || request.action === "note" || request.action === "execute"
    || ((request.action === "handoff" || request.action === "confirm-handoff") && !request.note))) return blocked;
  if (!process.env.CODEX_THREAD_ID || !root || (!writers && !request) || (!joined && request?.note !== undefined && request.action !== "note")
    || ((stop || feature) && request?.action !== "confirm-handoff")) throw new ProofRefusal("Use native Codex with a file phase or restart request.");
  const mode = process.env.PROOF_FIRST_START === "1" ? "first-start" : process.env.PROOF_PARALLEL === "1" ? "parallel" : undefined;
  if (mode === "first-start" && (!writers || action.action !== "restart")) return blocked;
  const bound = await proofCatalogs(setup, "codex", mode);
  if (!bound) return blocked;
  try {
    const { cwd, key, origin, catalogs } = bound;
    if (bound.peers && (writers ? action.action !== "restart" : !joined || cwd !== bound.peers[1]
      || request?.spec !== "alpha" || request.phase !== "2" || loseJoined || process.env.PROOF_LOSE_JOINED_NOTE_REPLY)) return blocked;
    const bare = gitAt(origin, systemRunner);
    const head = bare.out(["symbolic-ref", "HEAD"]);
    if (!head.ok || head.value !== "refs/heads/main") throw new ProofRefusal("Expected a bare main checkout.");
    if (writers && action.action === "restart" && existsSync(join(cwd, ".git/spec-board/writer-floor.json"))) throw new ProofRefusal("Already activated.");
    if (stop && loadSettings(cwd).docs !== "main") return blocked;
    const published = joined && request && joinedTarget(bound, request);
    if (joined) {
      if (!published) return blocked;
    } else if (request && !fileTarget(origin, request.spec)) return blocked;
    noPullRequests();
    guardPublication(root, key, stop, mode);
    const interrupted = (feature || loseJoined) && request && interruptFeature(root, key, request.spec, request.phase,
      loseJoined && request.note ? { note: request.note } : undefined);
    if ((feature || loseJoined) && !interrupted) return blocked;
    if (process.env.PROOF_LOSE_JOINED_NOTE_REPLY === "1" && (!published || request?.action !== "confirm-handoff"
      || !request.note || !loseJoinedNoteReply(bound, request, request.note))) return blocked;
    // This earlier installation trial explicitly previews each step and injects faults at confirmation.
    const result = writers ? await runCoordinationRequest(argv, catalogs) : await runManagedRequest(argv, catalogs, undefined, "staged");
    if (interrupted && loseJoined && result.ok && result.value.kind === "closed") {
      const accepted = interrupted();
      return accepted ? { ...result, value: { ...result.value, accepted } } : blocked;
    }
    if (interrupted && feature && !result.ok && result.status === "reconcile") {
      const accepted = interrupted();
      if (accepted) {
        process.exitCode = 86;
        return { ...result, accepted, reason: "Controlled stop after verified feature publication. The claim is still held." };
      }
    }
    if (!published || request?.action !== "resume" || !result.ok || result.value.kind !== "orientation") return result;
    if (!isDeepStrictEqual(published, joinedTarget(bound, request))) return blocked;
    return { ok: true, value: { ...result.value, published } } as const;
  } finally { bound.close(); }
}

if (import.meta.main) {
  const result = await run(Bun.argv.slice(2)).catch(error => error instanceof ProofRefusal
    ? { ...blocked, reason: error.message } : blocked);
  console.log(JSON.stringify(result));
  if (!result.ok && !process.exitCode) process.exitCode = 1;
}
