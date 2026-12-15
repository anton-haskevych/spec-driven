// Record the OS boundary only. Every CLI process is a real child of the
// same Bun test. The harness removes a group only after that process exits.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { nativeWorkerGroups } from "../../support/runtime/codex/worker-groups";

const file = (pid: number) => join(homedir(), "group-" + pid);
const parent = String(process.ppid);
writeFileSync(file(process.pid), JSON.stringify({
  pid: process.pid, group: process.pid, start: String(Date.now()), parent, executable: process.execPath,
}), { flag: "wx" });
nativeWorkerGroups.parent = () => parent;
nativeWorkerGroups.leader = pid => existsSync(file(pid)) ? JSON.parse(readFileSync(file(pid), "utf8")) : undefined;
nativeWorkerGroups.members = pid => {
  if (existsSync(file(pid))) return "present";
  if (existsSync(file(pid) + ".exited")) return "empty";
};
