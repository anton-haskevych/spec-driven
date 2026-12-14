import { existsSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const key = process.argv[2];
const depth = Number(process.argv[3] ?? 0);
if (!key || !/^[0-9a-f-]{36}$/.test(key) || (depth !== 0 && depth !== 1)
  || !import.meta.path.endsWith("/process-tree.ts")) throw Error("invalid trial");
const marker = { key, depth, pid: process.pid, ppid: process.ppid, at: new Date().toISOString() };
const path = join(import.meta.dir, String(depth));
writeFileSync(path + ".new", JSON.stringify(marker), { flag: "wx" });
renameSync(path + ".new", path);

if (depth === 0) {
  const deadline = setTimeout(() => process.exit(71), 9000);
  const child = Bun.spawn([process.execPath, import.meta.path, key, "1"], { stdio: ["ignore", "ignore", "inherit"] });
  process.exitCode = await child.exited;
  clearTimeout(deadline);
} else {
  const expires = performance.now() + 8000;
  while (!existsSync(join(import.meta.dir, "finish"))) {
    if (performance.now() >= expires) process.exit(70);
    await Bun.sleep(20);
  }
}
