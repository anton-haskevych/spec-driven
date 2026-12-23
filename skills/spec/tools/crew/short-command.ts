import { parseArgs } from "node:util";
import { SPEC_NAME } from "../launch/title";

export const CREW_TICK_USAGE = "crew tick [<spec> | --spec <spec>] [--no-launch] [--inspected <code>] [--controller <value>]";

export function parseTickArgs(args: readonly string[]) {
  try {
    const { values, tokens } = parseArgs({ args: [...args], tokens: true, options: {
      controller: { type: "string" }, spec: { type: "string" }, "no-launch": { type: "boolean" }, inspected: { type: "string" },
    } });
    if (tokens.length !== Object.keys(values).length || values.controller === "") return;
    return { controller: values.controller, spec: values.spec, noLaunch: values["no-launch"] === true, inspected: values.inspected };
  } catch { return; }
}

export function expandNamedTick(args: string[]): string[] {
  const [command, action, name, ...flags] = args;
  if (command !== "crew" || action !== "tick" || !name || name.startsWith("-")) return args;
  const expanded = ["--spec", name, ...flags];
  if (!SPEC_NAME.test(name) || !parseTickArgs(expanded)) throw Error("expected " + CREW_TICK_USAGE);
  return [command, action, ...expanded];
}
