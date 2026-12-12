import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { inspectCandidate } from "../runtime/codex/candidate";
import type { RestartCatalogs } from "../runtime/codex/installed-restart";
import { nativeRebind } from "../runtime/codex/native-rebind";

const [stage, action] = process.argv.slice(2);
if ((stage !== "question" && stage !== "reply") || action !== "rollback") throw Error("unexpected recovery fixture");
const assets = inspectCandidate(join(import.meta.dir, "../../../.."));
if (!assets.ok) throw Error(assets.reason);
const { root, version } = assets.value;
const cwd = process.cwd();
const market = "spec-driven-marketplace";
const id = "spec-driven@" + market;
const plugin = { id, name: "spec-driven", localVersion: version, enabled: true, installed: true,
  availability: "AVAILABLE", disabledReason: null };
const skill = { pluginId: id, name: "spec-driven:spec", path: join(root, "skills/spec/SKILL.md"), enabled: true };
const listing = { id, scope: "user", enabled: true, version, installPath: join(homedir(), "claude-package") };
const locked = () => existsSync(join(cwd, ".git/spec-board/workspace.lock"));
let codex = false, claude = false;
const readers: RestartCatalogs = {
  claude: { async run(argv, options) {
    if (argv.join(" ") !== "claude plugin list --json" || options?.cwd !== cwd) throw Error("unexpected catalog command");
    claude ||= locked();
    return { code: 0, stdout: JSON.stringify([listing]), stderr: "" };
  } },
  codex: { source: LOCAL_CODEX, async request(method, params) {
    if (params.cwds.length !== 1 || params.cwds[0] !== cwd) throw Error("wrong catalog cwd");
    codex ||= locked();
    return { ok: true, value: method === "plugin/installed"
      ? { marketplaces: [{ name: market, plugins: [plugin] }], marketplaceLoadErrors: [] }
      : { data: [{ cwd, skills: [skill], errors: [] }] } };
  } },
};
const result = await nativeRebind(stage, action, readers);
if (result.ok && stage === "reply" && !(codex && claude)) throw Error("missing locked catalog reads");
console.log(JSON.stringify(result));
