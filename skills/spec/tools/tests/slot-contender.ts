import { withCrewHost } from "../runtime/crew-host";
import { LOCAL_CODEX } from "../runtime/sessions";
import { nativeCrew } from "../runtime/codex/native-crew";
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
const deps = fastCrewDeps(root, { env: folder === "first" ? env : { CODEX_THREAD_ID: "controller" }, machine: { host: "mac", automatic: true, directory: () => base } });
const store = runFileStore(root, deps.runner, spec);
if (!store.ok) throw Error(store.reason);
const target = { kind: "execute", spec, id } as const;
const repo = join(root, ".git");
const enter = () => withPreparationWriter(repo, () => legacyEffect(root, deps.runner,
  () => admitBackground(store.value, deps, store.value.read()!, target), { scope: () => preparationScope(repo, target) }));
const contend = async () => {
  const prepared = await enter();
  if (!prepared.ok) throw Error(prepared.reason);
  const result = prepared.value;
  if (result.ok) {
    if (!await result.value.bind(join(root, spec + id))) throw Error("lost placement");
    const start = Bun.spawnSync([process.execPath, "-e",
      "require('node:fs').appendFileSync(process.argv[1], process.argv[2]+'\\n')", join(base, "starts"), spec + id]);
    if (start.exitCode) throw Error(start.stderr.toString());
  } else if (!result.reason.includes("capacity reached")) throw Error(result.reason);
};
if (folder === "first") await contend();
else await withCrewHost(nativeCrew({
  own: { source: LOCAL_CODEX, id: "controller" }, cwd: root, root, revision: "sha256:" + "c".repeat(64),
  rpc: { close() {}, async request(method) { throw Error(method); } }, workers: () => [],
}), contend);
