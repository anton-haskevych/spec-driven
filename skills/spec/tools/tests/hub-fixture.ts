import { Database } from "bun:sqlite";
import { join } from "node:path";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";
import { projectCrews, type ProjectCrews } from "../crew/project-crews";
import { change } from "../hub/change";
import type { NewEvent } from "../hub/event-kinds";
import { openHub, type Hub } from "../hub/open";
import { createTree } from "./tree";

export function valueOf<T>(result: Result<T>): T {
  if (!result.ok) throw Error(result.reason);
  return result.value;
}

// The crews of a repository that is only its common folder. Git says nothing else about it.
export function crewsAt(hub: Hub, commonDir: string): ProjectCrews {
  const runner: Runner = { run: (argv) => argv.includes("--git-common-dir") ? { code: 0, stdout: commonDir, stderr: "" } : { code: 1, stdout: "", stderr: "" } };
  return valueOf(projectCrews(hub, commonDir, runner, () => 1));
}

// Hubs in a folder of their own, all closed at the end. A save doesn't wait for the disk here: that only helps when the
// power fails, no test can show it, and on a slow disk the tests with many saves take many seconds. `asReleased` keeps it.
export function hubFolder({ asReleased = false } = {}) {
  const tree = createTree("hub-");
  const opened: Hub[] = [];
  return {
    root: tree.root,
    file: (name = "hub.sqlite") => join(tree.root, name),
    open(): Hub {
      const hub = valueOf(openHub(tree.root));
      if (!asReleased) hub.db.run("PRAGMA synchronous = OFF");
      opened.push(hub);
      return hub;
    },
    // Another process's view of the file, without the hub's rules.
    raw<T>(work: (db: Database) => T, name = "hub.sqlite"): T {
      const db = new Database(join(tree.root, name));
      try { return work(db); } finally { db.close(); }
    },
    [Symbol.dispose]() {
      for (const hub of opened) hub.close();
      tree.cleanup();
    },
  };
}

export const event = (text: string, rest: Partial<NewEvent> = {}): NewEvent => ({ project: "p", kind: "worker-started", text, ...rest });

export function say(hub: Hub, text: string, rest: Partial<NewEvent> = {}) {
  return change(hub, () => ({ ok: true, value: text, events: [event(text, rest)] }));
}
