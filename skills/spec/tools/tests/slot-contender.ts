import { withPreparationWriter } from "../workspaces/pass-writer";
import { join } from "node:path";
import { preparationScope } from "../crew/pickup-scope";
import { legacyEffect } from "../runtime/legacy-writer";
import { admitBackground } from "../crew/background-admission";
import { runFileStore } from "../crew/deps";
import { fastCrewDeps } from "./crew-fake-deps";
import { env } from "./crew-tick-fast";

const [base, folder, spec, id] = Bun.argv.slice(2);
if (!base || !folder || !spec || !id) throw Error("Missing contender");
const root = join(base, folder);
const deps = fastCrewDeps(root, { env, machine: { host: "mac", automatic: true, directory: () => base } });
const store = runFileStore(root, deps.runner, spec);
if (!store.ok) throw Error(store.reason);
const target = { kind: "execute", spec, id } as const;
const repo = join(root, ".git");
const prepared = await withPreparationWriter(repo, () => legacyEffect(root, deps.runner,
  () => admitBackground(store.value, deps, store.value.read()!, target), undefined, () => preparationScope(repo, target)));
if (!prepared.ok) throw Error(prepared.reason);
const result = prepared.value;
if (result.ok) {
  if (!await result.value.bind(join(root, spec + id))) throw Error("lost placement");
  const start = Bun.spawnSync([process.execPath, "-e",
    "require('node:fs').appendFileSync(process.argv[1], process.argv[2]+'\\n')", join(base, "starts"), spec + id]);
  if (start.exitCode) throw Error(start.stderr.toString());
} else if (!result.reason.includes("capacity reached")) throw Error(result.reason);
