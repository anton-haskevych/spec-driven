import type { Agent } from "./crew-fake-deps";
import { createTree } from "./tree";

export const OWN = "48777164-0d07-4950-a27e-f5187ba29739";
export const env = { CLAUDE_CODE_SESSION_ID: OWN };

export const agent = (id: string, state: Agent["state"], name?: string): Agent => ({ id, sessionId: `${id}-0`, cwd: `/trees/${id}`, kind: "background", state, ...(name ? { name } : {}) });

export const crewTree = () => createTree("crew-tick-");
