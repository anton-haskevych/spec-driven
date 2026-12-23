import { realpathSync } from "node:fs";
import type { Runner } from "../core/run";
import { machineIndex, registerMachine } from "../crew/machine-index";
import { LOCAL_CODEX, type SourceRef } from "../runtime/sessions";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { gitStub } from "./stub-runner";

export const commonRunner: Runner = {
  run(argv, options) {
    if (!options?.cwd) throw Error("unbound fixture");
    return gitStub({ commonDir: options.cwd }).run(argv, options);
  },
};

export function enrolled(root: string, repositories: string[], configured: SourceRef[] = [LOCAL_CODEX, CLAUDE_CODE_SOURCE], machine = "mac", claudeHome?: string) {
  const directory = realpathSync(root);
  const prior = machineIndex(directory);
  const scope = { machine, configured, repositories: [...new Set([...(prior?.repositories ?? []), ...repositories.map(p => realpathSync(p))])], ...(claudeHome && { claudeHome }) };
  const result = registerMachine(directory, { scope, runner: commonRunner, verify: () => "reconciled" });
  if (!result.ok) throw Error(result.reason);
  return result.value;
}
