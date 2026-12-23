import { parseArgs } from "node:util";
import { systemRunner } from "../../core/run";
import { MERGE_METHODS, type MergeMethod } from "../../playbook/settings";
import { unsealedMerge } from "../../crew/merge-sealed-release";
import { mergePr, type MergeDeps, type MergeRequest } from "../../pr/actions/merge";

export const PR_MERGE_USAGE = "pr merge [<pr> | <spec-name> [<group>]] [--now] [--method squash|merge|rebase]";

type PrMergeDeps = Omit<MergeDeps, "unsealed">;

const systemDeps: PrMergeDeps = { runner: systemRunner, now: () => new Date(), env: process.env };

export async function prMerge(projectDir: string, args: readonly string[], deps: PrMergeDeps = systemDeps): Promise<string> {
  const request = parseMergeArgs(args);
  return typeof request === "string" ? request : mergePr(projectDir, request, { ...deps, unsealed: (spec, pr) => unsealedMerge(projectDir, spec, pr, { ...deps, env: deps.env ?? {} }) });
}

function parseMergeArgs(args: readonly string[]): MergeRequest | string {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...args],
      options: { now: { type: "boolean" }, method: { type: "string" } },
      allowPositionals: true,
      strict: true,
    });
  } catch {
    return `usage: ${PR_MERGE_USAGE}`;
  }
  const { values, positionals } = parsed;
  if (positionals.length > 2) return `usage: ${PR_MERGE_USAGE}`;
  if (values.method !== undefined && !isMergeMethod(values.method)) return `pr merge: --method takes ${MERGE_METHODS.slice(0, -1).join(", ")} or ${MERGE_METHODS.at(-1)}`;
  return {
    target: positionals,
    now: values.now ?? false,
    ...(values.method ? { method: values.method } : {}),
  };
}

function isMergeMethod(value: string): value is MergeMethod {
  return MERGE_METHODS.some((method) => method === value);
}
