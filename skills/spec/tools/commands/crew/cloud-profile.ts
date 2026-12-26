import { homedir } from "node:os";
import { join } from "node:path";
import type { CrewDeps } from "../../crew/deps";
import type { CloudDestination } from "../../crew/rules/cloud-destination";
import type { RuntimeId } from "../../runtime/sessions";

export function destination(host: RuntimeId, deps: CrewDeps): CloudDestination {
  switch (host) {
    case "claude": return { host, home: deps.claudeHome };
    case "codex": return { host, home: deps.env.CODEX_HOME || join(homedir(), ".codex") };
  }
}
