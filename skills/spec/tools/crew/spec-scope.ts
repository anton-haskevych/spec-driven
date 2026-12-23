import { gitAt, gitCommonDir } from "../core/git";
import { parseJson } from "../core/json";
import type { Runner } from "../core/run";
import { SPEC_NAME } from "../core/spec-folders";
import type { LeaseOverlap } from "../workspaces/coordination";
import { parseTickArgs } from "./short-command";

// Both the caller and the detached cleanup use the same unambiguous suffix.
export function autoPruneSpec(args: readonly string[]) {
  const [action, auto, ...rest] = args;
  if (action !== "prune" || auto !== "--auto") return;
  if (rest[0] === "--wait") rest.shift();
  const [flag, spec] = rest;
  if (rest.length === 2 && flag === "--spec" && spec && SPEC_NAME.test(spec)) return spec;
}

const PREFIX = "spec:";

export function otherSpec(scope: string, repository: string, spec: string, cwd?: string) {
  if (!scope.startsWith(PREFIX)) return false;
  const fields = parseJson(scope.slice(PREFIX.length));
  if (!Array.isArray(fields) || fields.length !== 3 || PREFIX + JSON.stringify(fields) !== scope) return false;
  const [common, owner, path] = fields;
  return common === repository && typeof owner === "string" && SPEC_NAME.test(owner) && owner !== spec
    && typeof path === "string" && path.startsWith("/") && path !== cwd;
}

// Long work for one named run must not exclude unrelated launch transactions.
// The controller fence and the shared reservation file's atomic writes stay in place.
export function specScope(cwd: string, args: readonly string[], runner: Runner): LeaseOverlap | undefined {
  const [command, action, ...tail] = args;
  const spec = command === "trees" ? autoPruneSpec(args.slice(1))
    : command === "crew" && action === "release" ? tail[tail.indexOf("--spec") + 1] : command === "crew" && (action === "tick" || action === "continue") ? parseTickArgs(tail)?.spec : undefined;
  if (!spec || !SPEC_NAME.test(spec)) return;
  const common = gitCommonDir(gitAt(cwd, runner));
  if (!common.ok) return;
  const scope = PREFIX + JSON.stringify([common.value, spec, cwd]);
  return { scope, permits(other) {
    const tuple = parseJson(other);
    if (!Array.isArray(tuple) || tuple.length !== 4 || JSON.stringify(tuple) !== other) return false;
    const [repository, target, id, tree] = tuple;
    return typeof target === "string" && SPEC_NAME.test(target) && typeof id === "string" && !!id
      && (tree === null || typeof tree === "string" && !!tree)
      && otherSpec(scope, repository, target, tree ?? undefined);
  } };
}
