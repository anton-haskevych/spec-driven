import type { Env } from "../core/env";
import type { Runner } from "../core/run";
import { defaultClaudeHome, loadLiveSessions } from "./live";
import { ownSessionId } from "./own";
import { psProcStarts } from "./proc-starts";

// The Claude sessions that are open on this computer. Undefined: nobody can tell.
export type OpenSessions = () => ReadonlySet<string> | undefined;

export function openSessions({ env = {}, runner }: { env?: Env; runner: Runner }): OpenSessions {
  return () => {
    const live = loadLiveSessions(defaultClaudeHome(env), psProcStarts(runner), ownSessionId(env));
    return live.ok ? new Set(live.value.map(({ sessionId }) => sessionId)) : undefined;
  };
}
