// Disposable QA only. No shell, detach, network or unbounded wait.
import { renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const key = process.argv[2];
const depth = Number(process.argv[3] ?? 0);
if (!key || !/^[0-9a-f-]{36}$/.test(key) || ![0, 1, 2].includes(depth)
  || !import.meta.path.endsWith("/process-tree.ts")) throw Error("invalid trial");
const file = join(import.meta.dir, "pid-" + depth + ".json");
const marker = { key, depth, pid: process.pid, ppid: process.ppid, at: new Date().toISOString() };
writeFileSync(file + ".new", JSON.stringify(marker), { flag: "wx" });
renameSync(file + ".new", file);
if (depth < 2) {
  const timeout = setTimeout(() => process.exit(70), 8000 - depth * 1000);
  const child = Bun.spawn([process.execPath, import.meta.path, key, String(depth + 1)],
    { stdio: ["ignore", "ignore", "inherit"] });
  process.exitCode = await child.exited;
  clearTimeout(timeout);
} else await Bun.sleep(4000);
