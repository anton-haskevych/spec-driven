import { runManagedStatus } from "../../commands/managed-status";
import { observationRequest } from "../../commands/observe";
import { contextCommand } from "../../context/request";
import { writerReadiness } from "../codex/writer-readiness";

// Ordinary context takes a writer lease. Explicit read-only requests must stop before it.
export async function dispatchClaude(
  cwd: string, argv: readonly string[], ordinary: () => Promise<string>, read = runManagedStatus,
): Promise<string> {
  if (argv[0] !== "context") return ordinary();
  const { mode, args } = contextCommand(argv.slice(1));
  if (args.some(arg => /^--check-hosts(?:=|$)/i.test(arg))) {
    if (mode !== "route" || args.length !== 1 || args[0] !== "--check-hosts") throw Error("use --check-hosts alone");
    const report = await writerReadiness(cwd, "claude");
    if (!report.ok) throw Error(report.reason);
    return report.value;
  }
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
