import { change } from "../hub/change";
import { openHub } from "../hub/open";

// Raises one shared counter through the hub and prints each change once it is saved. Without a count it never stops.
const [folder, writer, count] = Bun.argv.slice(2);
if (!folder || !writer) throw Error("usage: hub-writer <folder> <writer> [count]");
const opened = openHub(folder);
if (!opened.ok) throw Error(opened.reason);
const hub = opened.value;

for (let i = 0; i < Number(count ?? Infinity); i++) {
  const saved = change(hub, (db) => {
    const row = db.query<{ remote: string }, []>("SELECT remote FROM projects WHERE id = 'counter'").get();
    db.run("INSERT INTO projects (id, remote) VALUES ('counter', ?) ON CONFLICT (id) DO UPDATE SET remote = excluded.remote", [String(Number(row?.remote ?? 0) + 1)]);
    return { ok: true, value: undefined, events: [{ project: "counter", kind: "worker-started", text: `${writer}-${i}` }] };
  });
  if (!saved.ok) throw Error(saved.reason);
  console.log(`${writer}-${i}`);
}
hub.close();
