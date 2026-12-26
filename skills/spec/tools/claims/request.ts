export const WORKER_CHOICE_REFUSAL = "claim refused: only a person gives a phase to somebody else. A crew's worker parks its phase and asks.";

export type ClaimChoice = "continue" | "take it over";

export function claimRequest(args: readonly string[]) {
  const word: ClaimChoice | undefined = args.includes("--take-over") ? "take it over" : args.includes("--continue") ? "continue" : undefined;
  const [action, spec, phase, ...extra] = args.filter(arg => arg !== "--continue" && arg !== "--take-over");
  if (extra.length) return;
  if (action === "list" && !spec) return { action, spec, phase, word } as const;
  if (!spec) return;
  if (action === "take" && phase) return { action, spec, phase, word } as const;
  if (action === "release" && word !== "take it over") return { action, spec, phase, word } as const;
}

export function takingPhase(args: readonly string[]) {
  const request = args[0] === "claim" ? claimRequest(args.slice(1)) : undefined;
  return request?.action === "take" ? request : undefined;
}
