import { contextCommand } from "../context/request";
import type { CrewDeps } from "../crew/deps";
import { SPEC_NAME } from "../launch/title";
import { appOf } from "../runtime/identity";
import { ownSessionId } from "../sessions/own";
import { namedStatus } from "./named-status";
import { readOriginStatus } from "./origin-status";
import { writerReadiness } from "./writer-readiness";

// `--published` and `--check-hosts` only read. Everything else is an ordinary command, which may change something.
export async function publishedOr(
  cwd: string, argv: readonly string[], ordinary: () => Promise<string>, deps: CrewDeps, read = readOriginStatus,
): Promise<string> {
  if (argv[0] !== "context") return ordinary();
  const { mode, args } = contextCommand(argv.slice(1));
  if (args.some(arg => /^--check-hosts(?:=|$)/i.test(arg))) {
    if (mode !== "route" || args.length !== 1 || args[0] !== "--check-hosts") throw Error("use --check-hosts alone");
    const report = await writerReadiness(cwd, appOf(ownSessionId(deps.env) ?? ""));
    if (!report.ok) throw Error(report.reason);
    return report.value;
  }
  if (!args.some((arg) => /^--published(?:=|$)/i.test(arg))) return ordinary();
  if (mode !== "status" || args.includes("--local")) throw Error("--published requires non-local named status");
  const request = namedStatus(args, "--published");
  if (!request.ok) throw Error(request.reason);
  if (!SPEC_NAME.test(request.value.spec)) throw Error("no spec can be named " + request.value.spec);
  const result = await read(cwd, request.value, deps);
  if (!result.ok) throw Error("published status refused: " + result.reason);
  return result.value;
}
