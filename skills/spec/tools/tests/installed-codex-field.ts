import { isDeepStrictEqual } from "node:util";
import { systemRunner } from "../core/run";
import { RECORD_REF } from "../record/layout";
import { listOutbox, outboxDir } from "../record/outbox";
import { bindBoardInvocation, boardWriterSelection, type BoardBinding } from "../runtime/codex/board-invocation";
import { focusMove, pendingField, runFieldRecovery } from "../runtime/codex/field-conflict";
import { fieldCommand, runFieldCommand } from "../runtime/codex/field-command";
import { runRecordSync } from "../runtime/codex/record-sync";
import { guardPublication, noPullRequests, proofCatalogs, ProofRefusal } from "./installed-file-proof-catalogs";

const blocked = { ok: false, reason: "Verify the installed Codex editor, marked pilot, original pending focus and exact approval." } as const;

function pending(bound: BoardBinding) {
  const queue = listOutbox(outboxDir(bound.common), [bound.input.expectedOwn.source]);
  const item = queue.length === 1 && queue[0] && pendingField(bound, queue[0]);
  if (item) return { ...item, pending: 1 };
}

function interruptFieldSend() {
  const run = systemRunner.run.bind(systemRunner);
  systemRunner.run = (argv, options) => {
    if (argv[0] !== "git" || argv[1] !== "push") return run(argv, options);
    if (argv.at(-2) !== "origin" || !argv.at(-1)?.endsWith(":" + RECORD_REF))
      throw new ProofRefusal("Expected only a disposable field send.");
    return run(["git", "push", "--receive-pack=false", ...argv.slice(2)], options);
  };
}

async function run(args: string[]) {
  const setup = args.slice(0, 5);
  const root = setup[4];
  const argv = args.slice(5);
  const offline = argv.at(-1) === "--offline-send";
  const status = isDeepStrictEqual(argv, ["record", "pending"]);
  const keep = argv[0] === "record" && argv[1] === "keep-published";
  const confirmKeep = isDeepStrictEqual(argv, ["reply", "keep-published"]);
  const sync = isDeepStrictEqual(argv, ["record", "sync"]);
  if (!root || !process.env.CODEX_THREAD_ID) return blocked;
  const pilot = await proofCatalogs(setup, "codex");
  if (!pilot) return blocked;
  try {
    const { catalogs, key } = pilot;
    noPullRequests();
    guardPublication(root, key, false);
    if (status || keep || confirmKeep) return await runFieldRecovery(argv, catalogs);
    if (sync) return await runRecordSync(argv, catalogs);
    if (!offline) return await runFieldCommand(argv, catalogs);
    const command = argv.slice(0, -1);
    const request = fieldCommand(command);
    const bound = await bindBoardInvocation("question", catalogs);
    if (!request || (!focusMove(request) && request.intent.key !== "owner") || !bound || !await boardWriterSelection(bound)) return blocked;
    interruptFieldSend();
    const result = await runFieldCommand(command, catalogs);
    if (!result.ok) return result;
    const queued = pending(bound);
    return result.value.kind === "queued" && queued?.kind === "queued" ? { ok: true, value: queued } : blocked;
  } finally { pilot.close(); }
}

if (import.meta.main) {
  const result = await run(Bun.argv.slice(2)).catch(error => error instanceof ProofRefusal
    ? { ...blocked, reason: error.message } : blocked);
  console.log(JSON.stringify(result));
  if (!result.ok) process.exitCode = 1;
}
