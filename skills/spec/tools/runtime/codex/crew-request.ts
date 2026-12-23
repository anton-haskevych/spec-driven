import { parsePrNumber } from "../../pr/resolve";
import type { OrdinaryRequest } from "./invocation";
import { launchRequest } from "../../launch/request";
import { SPEC_NAME } from "../../launch/title";

export const invalid = "Crew command does not match the selected skill and assignment";
const common = new Set(["doctor", "lessons", "graph", "gates", "settings", "playbooks", "ready", "context",
  "board", "list", "claim", "phase", "question", "session", "record", "pr", "close-check", "spec-status"]);
// The plan files an overseer corrects are committed on its own checkout, which crew start leaves behind origin.
const overseer = new Set(["crew", "ship", "sync-main"]);
const worker = new Set(["join", "trees", "push", "merge-back", "publish-docs", "sync-main", "resolve-docs"]);

export function crewRequest({ alias, mode, words, revision, positionals }: OrdinaryRequest) {
  if (alias && alias !== "oversee-crew") throw Error(invalid);
  const [spec, target] = words;
  const controller = mode === "oversee-crew";
  if (spec && !SPEC_NAME.test(spec)) throw Error(invalid);
  if (controller) {
    if (words.length > 1) throw Error(invalid);
  } else if ((mode !== "execute" && mode !== "babysit") || !target || !launchRequest([mode, ...words]).ok) throw Error(invalid);
  const status = mode === "execute" && positionals.length === 3 && positionals[0] === "context"
    && positionals[1] === "status" && positionals[2] === spec;
  const args = positionals.length && !status ? positionals : controller ?
    ["crew", "overseer", ...(spec ? ["--spec", spec] : [])] : ["context", mode, spec!, target!];
  const [command, action, name, phase] = args;
  if (controller && command === "plan") throw Error("Use crew direct with the observed controller for plan corrections, or --before-start when no run exists");
  if (!command || (!common.has(command) && !(controller ? overseer : worker).has(command))) throw Error(invalid);
  const hold = mode === "babysit" && words[2] === "hold";
  if (command === "crew") {
    const i = args.indexOf("--spec");
    if (["start", "continue", "release", "overseer", "tick", "direct", "pause", "resume", "handoff"].includes(action ?? "")
      && ((i === -1 ? undefined : args[i + 1]) !== spec || i !== args.lastIndexOf("--spec")
        || args.some(a => a.startsWith("--spec=")))) throw Error(invalid);
    if (action === "launch" && spec && phase !== spec) throw Error(invalid);
  }
  if (controller && command === "board") return { spec, target, mode, args: ["crew", ...args], hold, revision, controller };
  if (controller && (command === "phase" || command === "ship" || command === "spec-status"
    || (command === "question" && action !== "list"))) throw Error("Use crew direct with the observed controller for crew decisions");
  if (command === "claim" && action !== "list") {
    const key = mode === "execute" ? target! : "pr-" + target;
    if (controller || name !== spec || args.includes("--take-over")) throw Error(invalid);
    if (action === "release" && args.length === 3) args.push(key);
    else if (phase !== key) throw Error(invalid);
  }
  if (command === "record" && action !== "status" && action !== "sync") throw Error(invalid);
  if (command === "question" && action !== "list" && (!controller || (spec && name !== spec))) throw Error(invalid);
  if (command === "phase" && !controller && !["tick", "note", "park", "unpark"].includes(action ?? "")) throw Error(invalid);
  if (command === "phase" && spec && (name !== spec || (!controller && phase !== target))) throw Error(invalid);
  if (command === "context" && (action !== mode || name !== spec || phase !== target)) throw Error(invalid);
  if (command === "trees") {
    if (action === "prune" && name === "--auto" && spec && (args.length === 3 || (args.length === 5 && phase === "--spec" && args[4] === spec))) {
      // Keep the fresh native inventory through deletion. The detached
      // Claude entry cannot authenticate a Codex worker.
      args.splice(3, args.length - 3, "--wait", "--spec", spec);
    } else if (mode !== "execute" || action !== "place" || name !== spec || phase !== target || args.length !== 4) throw Error(invalid);
  }
  if (command === "join" && (name && name !== "--tidy" || args.length > 3)) throw Error(invalid);
  if (command !== "trees" && worker.has(command) && args[1] && !args[1].startsWith("--") && args[1] !== spec) throw Error(invalid);
  if (command === "session" && action === "register" && (name !== (controller ? "overseer" : mode) || phase !== spec)) throw Error(invalid);
  if (command === "ship" && spec && action !== spec) throw Error(invalid);
  if (command === "pr" && (mode === "execute" || (action === "merge" && (hold || controller || args.includes("--now")))
    || (action === "open" && (mode !== "babysit" || name !== spec || phase !== target))
    || (controller && !["status", "log", "wait"].includes(action ?? ""))
    || (!controller && action !== "open" && name && parsePrNumber(name) === undefined && (name !== spec || phase !== target)))) throw Error(invalid);
  return { spec, target, mode, args, hold, revision, controller };
}
