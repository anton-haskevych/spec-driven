import type { WorkerHost } from "../worker-host";

const NOBODY_CAN_TELL = "this version of the plugin can't reach Claude's cloud";

// Claude's cloud, until this plugin can start a worker there. It starts nobody, and it never says that one is over: a
// newer version may have started it.
export const cloudHost: WorkerHost = {
  name: "claude-cloud",
  start: async () => ({ kind: "not-started", reason: NOBODY_CAN_TELL }),
  find: async () => ({ kind: "unknown", reason: NOBODY_CAN_TELL }),
  list: async (known) => known.map(({ id }) => ({ id, facts: { runtime: "claude-cloud", pushes: { unread: NOBODY_CAN_TELL } } })),
  send: async () => ({ kind: "not-delivered", reason: NOBODY_CAN_TELL }),
  findSend: async () => ({ kind: "unknown", reason: NOBODY_CAN_TELL }),
  stop: async () => ({ ok: true, value: true }),
  lastWords: async () => undefined,
  conversation: async () => undefined,
};
