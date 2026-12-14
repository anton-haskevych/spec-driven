import { isDeepStrictEqual } from "node:util";
import { cardRoute, runCardRequest } from "./card-source-request";
import { fieldCommand, runFieldCommand } from "./field-command";
import type { RestartCatalogs } from "./installed-restart";
import { runRecordSync } from "./record-sync";

export function recordRoute(argv: readonly string[]) {
  if (argv[0] === "card" && cardRoute(argv)) return { kind: "card" as const, argv: [...argv] };
  if (fieldCommand(argv)) return { kind: "field" as const, argv: [...argv] };
  if (isDeepStrictEqual(argv, ["record", "sync"])) return { kind: "sync" as const, argv: [...argv] };
}

export async function runRecordRequest(input: NonNullable<ReturnType<typeof recordRoute>>, readers?: RestartCatalogs) {
  if (input.kind !== "card" && (!readers || !("board" in readers)))
    return { ok: false, status: "blocked", reason: "A verified board writer is required." } as const;
  const run = input.kind === "card" ? runCardRequest : input.kind === "field" ? runFieldCommand : runRecordSync;
  const result = await run(input.argv, readers);
  if (result.ok) return result;
  if ("status" in result) {
    if (result.status === "conflict") return result;
    return { ...result, published: { change: "landed" as const, board: result.published } };
  }
  return "uncertain" in result ? { ...result, status: "reconcile" as const } : { ...result, status: "blocked" as const };
}
