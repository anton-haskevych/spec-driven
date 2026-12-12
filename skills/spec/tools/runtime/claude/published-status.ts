import { runManagedStatus } from "../../commands/managed-status";
import { observationRequest } from "../../commands/observe";
import { contextCommand } from "../../context/request";

// Ordinary context takes a writer lease, so a published read must never fall back to it.
export async function dispatchClaude(
  cwd: string, argv: readonly string[], ordinary: () => Promise<string>, read = runManagedStatus,
): Promise<string> {
  if (argv[0] !== "context") return ordinary();
  const { mode, args } = contextCommand(argv.slice(1));
  if (!args.some((arg) => /^--published(?:=|$)/i.test(arg))) return ordinary();
  if (mode !== "status") throw Error("--published requires non-local named status");
  const parsed = observationRequest([mode, ...args]);
  if (!parsed.ok) throw Error(parsed.reason);
  if (parsed.value.kind !== "published-status") throw Error("use status <spec> [phase] --published");
  const { spec, phase } = parsed.value;
  const result = await read(cwd, "claude", { spec, phase });
  if (!result.ok) throw Error("published status refused: " + result.reason);
  return result.value;
}
