import { gitAt } from "../core/git";
import { systemRunner } from "../core/run";
import { confirmInterruptedEnd, prepareInterruptedEnd } from "../runtime/codex/board-end";
import { confirmBoardInvocation, endBoardInvocation, prepareBoardInvocation } from "../runtime/codex/board-invocation";
import { boardDelivery, parseCoordinationRequest } from "../runtime/codex/coordination-request";
import { guardPublication, noPullRequests, proofCatalogs, ProofRefusal } from "./installed-file-proof-catalogs";

const blocked = { ok: false, reason: "Verify the isolated pilot, completed Claude join and current Codex edit turn." } as const;

async function run(args: string[]) {
  const setup = args.slice(0, 5);
  const root = setup[4];
  const argv = args.slice(5);
  const end = argv.length === 2 && argv[0] === "end" && argv[1] === "board";
  const recovery = argv.length === 3 && argv[0] === "end" && argv[1] === "board" ? argv[2] : undefined;
  const confirm = argv.length === 3 && argv[0] === "reply" && argv[1] === "end" && argv[2] === "board";
  const input = parseCoordinationRequest(argv);
  if (!process.env.CODEX_THREAD_ID || !root || (!end && !recovery && !confirm && input?.kind !== "board")) return blocked;
  const bound = await proofCatalogs(setup, "codex");
  if (!bound) return blocked;
  try {
    const { catalogs, key, origin } = bound;
    const head = gitAt(origin, systemRunner).out(["symbolic-ref", "HEAD"]);
    if (!head.ok || head.value !== "refs/heads/main") return blocked;
    noPullRequests();
    guardPublication(root, key, false);
    if (recovery) {
      const result = await prepareInterruptedEnd(recovery, catalogs);
      return result.ok ? { ok: true, value: { kind: "question", finalAnswer: result.value } } : result;
    }
    if (end || confirm) {
      const result = confirm ? await confirmInterruptedEnd(catalogs) : await endBoardInvocation(catalogs, true);
      if (!result.ok) return result;
      return result.value.kind === "ended" ? { ok: true, value: { kind: "ended", sha: result.value.sha } } : blocked;
    }
    if (input?.kind !== "board") return blocked;
    if (input.stage === "reply") {
      const result = await confirmBoardInvocation(catalogs, true);
      if (!result.ok || result.value.kind !== "landed" || !result.mayEnd || !result.attemptedBy) return boardDelivery(result);
      return { ok: true, value: { kind: "landed", sha: result.value.sha, pendingEnd: true } };
    }
    if (input.request.action !== "edit") return blocked;
    const result = await prepareBoardInvocation(input.request, catalogs, true);
    return result.ok ? { ok: true, value: { kind: "question", finalAnswer: result.value } } : result;
  } finally { bound.close(); }
}

if (import.meta.main) {
  const result = await run(Bun.argv.slice(2)).catch(error => error instanceof ProofRefusal
    ? { ...blocked, reason: error.message } : blocked);
  console.log(JSON.stringify(result));
  if (!result.ok) process.exitCode = 1;
}
