import { expect, test } from "bun:test";
import { join } from "node:path";
import { eventsAfter } from "../hub/events";
import { openHub, type Hub } from "../hub/open";
import { createTree } from "./tree";

const LIMIT = 30_000;

function writer(folder: string, name: string, count?: number) {
  const args = count === undefined ? [] : [String(count)];
  return Bun.spawn([process.execPath, join(import.meta.dir, "hub-writer.ts"), folder, name, ...args], { stdout: "pipe", stderr: "pipe" });
}

function withHub(folder: string, look: (hub: Hub) => void) {
  const hub = openHub(folder);
  if (!hub.ok) throw Error(hub.reason);
  try { look(hub.value); } finally { hub.value.close(); }
}

function saved(hub: Hub) {
  const news = eventsAfter(hub, { hub: hub.id, seq: 0 });
  if (!news.ok) throw Error(news.reason);
  const counter = hub.db.query<{ remote: string }, []>("SELECT remote FROM projects WHERE id = 'counter'").get();
  expect(hub.db.query("PRAGMA quick_check").all()).toEqual([{ quick_check: "ok" }]);
  return { counter: Number(counter?.remote ?? 0), events: news.value.events };
}

test("processes that open a missing hub together and write at once lose no change", async () => {
  const tree = createTree("hub-many-");
  try {
    const children = Array.from({ length: 8 }, (_, i) => writer(tree.root, `w${i}`, 15));
    for (const child of children) expect(await child.exited, await new Response(child.stderr).text()).toBe(0);
    withHub(tree.root, (hub) => {
      const { counter, events } = saved(hub);
      expect(counter).toBe(120);
      expect(events.map((event) => event.seq)).toEqual(Array.from({ length: 120 }, (_, i) => i + 1));
      expect(new Set(events.map((event) => event.text)).size).toBe(120);
    });
  } finally { tree.cleanup(); }
}, LIMIT);

test("killed writers leave every change they reported, no half change, and a hub that takes the next one", async () => {
  const tree = createTree("hub-kill-");
  try {
    const reports = await Promise.all(Array.from({ length: 6 }, async (_, i) => {
      const child = writer(tree.root, `k${i}`);
      let text = "";
      for await (const chunk of child.stdout.pipeThrough(new TextDecoderStream())) {
        text += chunk;
        if (text.split("\n").length > 5 + i) child.kill("SIGKILL");
      }
      await child.exited;
      expect(child.signalCode).toBe("SIGKILL");
      return text.split("\n").slice(0, -1);
    }));
    withHub(tree.root, (hub) => {
      const { counter, events } = saved(hub);
      const texts = events.map((event) => event.text);
      expect(reports.flat().filter((line) => !texts.includes(line))).toEqual([]);
      expect(counter).toBe(events.length);
      expect(events.length - reports.flat().length).toBeLessThanOrEqual(reports.length);
    });
    const next = writer(tree.root, "after", 1);
    expect(await next.exited, await new Response(next.stderr).text()).toBe(0);
  } finally { tree.cleanup(); }
}, LIMIT);
