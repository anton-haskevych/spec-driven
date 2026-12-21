import { fullCommit } from "../core/commit";
import { parseArgs } from "node:util";
import { SPEC_NAME } from "../launch/title";

export const CREW_TICK_USAGE = "crew tick [<spec> | --spec <spec>] [--no-launch] [--controller <value>] [--verified-prune <job>@<head>]";

export function parseTickArgs(args: readonly string[]) {
  try {
    const { values, tokens } = parseArgs({ args: [...args], tokens: true, options: {
      "verified-prune": { type: "string" }, controller: { type: "string" }, spec: { type: "string" }, "no-launch": { type: "boolean" },
    } });
    if (tokens.length !== Object.keys(values).length || values.controller === "") return;
    const flags = { prune: undefined, controller: values.controller, spec: values.spec, noLaunch: values["no-launch"] === true };
    if (values["verified-prune"] === undefined) return flags;
    const [job, head, ...extra] = values["verified-prune"].split("@");
    if (!flags.spec || !flags.controller || !flags.noLaunch || !job?.startsWith("codex-") || !head || !fullCommit(head) || extra.length) return;
    return { ...flags, prune: { job, head } };
  } catch { return; }
}

export function expandNamedTick(args: string[]): string[] {
  const [command, action, name, ...flags] = args;
  if (command !== "crew" || action !== "tick" || !name || name.startsWith("-")) return args;
  const expanded = ["--spec", name, ...flags];
  if (!SPEC_NAME.test(name) || !parseTickArgs(expanded)) throw Error("expected " + CREW_TICK_USAGE);
  return [command, action, ...expanded];
}
