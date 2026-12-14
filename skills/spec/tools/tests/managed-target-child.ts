import { join } from "node:path";
import { homedir } from "node:os";
import { writeFileSync } from "node:fs";
import { readManagedTarget } from "../runtime/codex/managed-target-native";

const [check, ...args] = process.argv.slice(2);
const result = await readManagedTarget(args);
if (!result.ok) console.log(JSON.stringify(result));
else {
  const { request, target, current } = result.value;
  if (check === "steer") writeFileSync(join(homedir(), "steer"), "changed");
  console.log(JSON.stringify({ ok: true, request, target, current: await current() }));
}
