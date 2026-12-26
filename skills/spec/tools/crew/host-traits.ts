import { LOCAL_CODEX, type SourceRef } from "../runtime/sessions";
import type { HostKey } from "../runtime/worker-host";
import { hostKey, type Worker } from "./rules/crews";

// What the crew has to know of a host without asking it. Whoever adds a host fills this in, or nothing compiles.
interface HostTraits {
  // A person can have several of its folders, and a worker is known only to the one it was started from.
  hasFolders: boolean;
  // Its own commands take the first part of an id.
  shortIds: boolean;
  // A session that ended stays in its list, idle, until somebody removes it.
  listsEnded: boolean;
  // A worker that runs can be told something.
  hearsAtWork: boolean;
  // Its record names the commit it began with, whatever it does.
  needsHead: boolean;
  // It proves its workers by what they were assigned, and by where that came from.
  assignedBy?: SourceRef;
}

export const TRAITS: Record<HostKey, HostTraits> = {
  claude: { hasFolders: true, shortIds: true, listsEnded: true, hearsAtWork: false, needsHead: false },
  codex: { hasFolders: false, shortIds: false, listsEnded: false, hearsAtWork: true, needsHead: true, assignedBy: LOCAL_CODEX },
  "codex-cloud": { hasFolders: false, shortIds: false, listsEnded: false, hearsAtWork: true, needsHead: true },
  "claude-cloud": { hasFolders: true, shortIds: false, listsEnded: false, hearsAtWork: true, needsHead: true },
};

export const traitsOf = (worker: Pick<Worker, "host" | "cloud">): HostTraits => TRAITS[hostKey(worker)];
