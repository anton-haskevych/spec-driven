import { SPEC_NAME } from "../launch/title";

export function expandNamedTick(args: string[]): string[] {
  const [command, action, name, ...flags] = args;
  if (command !== "crew" || action !== "tick" || !name || name.startsWith("-")) return args;
  if (!SPEC_NAME.test(name) || (flags.length && (flags.length !== 1 || flags[0] !== "--no-launch")))
    throw Error("expected crew tick <spec> [--no-launch]");
  return ["crew", "tick", "--spec", name, ...flags];
}
