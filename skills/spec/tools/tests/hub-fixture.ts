import { Database } from "bun:sqlite";
import { join } from "node:path";
import type { Result } from "../core/result";
import { change } from "../hub/change";
import type { NewEvent } from "../hub/event-kinds";
import { openHub, type Hub } from "../hub/open";
import { createTree } from "./tree";

export function valueOf<T>(result: Result<T>): T {
  if (!result.ok) throw Error(result.reason);
  return result.value;
}

// Hubs in a folder of their own, all closed at the end.
export function hubFolder() {
  const tree = createTree("hub-");
  const opened: Hub[] = [];
  return {
    root: tree.root,
    file: (name = "hub.sqlite") => join(tree.root, name),
    open(): Hub {
      const hub = valueOf(openHub(tree.root));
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
