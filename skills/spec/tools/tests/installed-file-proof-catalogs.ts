import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { claimOriginKey } from "../claims/managed-store";
import { fullCommit } from "../core/commit";
import type { Env } from "../core/env";
import { gitAt } from "../core/git";
import { systemAsyncRunner, systemRunner, type Runner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { checkoutPath } from "../launch/request";
import { readClaudeInstallation } from "../runtime/claude/installation";
import { inspectCandidate } from "../runtime/codex/candidate";
import { readCodexInstallation } from "../runtime/codex/installation";
import type { RestartCatalogs } from "../runtime/codex/installed-restart";
import { connectProbeRpc } from "../runtime/codex/probe-rpc";
import { cannedGh, routeGh, stubRunner } from "./stub-runner";

export const marker = "spec-driven private file proof v1\n";
export const parallelMarker = "spec-driven private parallel proof v1\n";
export const firstStartMarker = "spec-driven private first-start proof v1\n";
type PairMode = "parallel" | "first-start";
export class ProofRefusal extends Error {}

function directory(path: string) {
  return checkoutPath(path) && realpathSync(path) === path && lstatSync(path).isDirectory();
}

function isolated(path: string, configured: string) {
  const home = existsSync(configured) ? realpathSync(configured) : configured;
  return directory(path) && path !== home && !path.startsWith(home + "/") && !home.startsWith(path + "/");
}

// Discovery only. The workspace gate independently checks the actual
// linked tree, branch and fresh allocation receipt for this generation.
export function launchFixtureTarget(root: string) {
  const trees = join(root, "trees");
  if (!directory(trees)) throw new ProofRefusal("Use the physical launch fixture directory.");
  const names = readdirSync(trees);
  const [name] = names;
  if (names.length !== 1 || !name || !/^alpha(?:-fresh-[0-9a-f]{64})?$/.test(name)
    || !directory(join(trees, name))) throw new ProofRefusal("Expected a single assigned launch checkout.");
  return join(trees, name);
}

function pairedCheckouts(root: string, origin: string, key: string, runner: Runner, mode: PairMode) {
  const paths = [join(root, "pilot"), join(root, "peer")];
  const flag = join(root, ".spec-driven-" + mode + "-proof");
  const info = lstatSync(flag);
  const expected = mode === "parallel" ? parallelMarker : firstStartMarker;
  if (!info.isFile() || info.nlink !== 1 || readFileSync(flag, "utf8") !== expected) throw new ProofRefusal("Missing " + mode + " proof marker.");
  for (const cwd of paths) {
    const common = join(cwd, ".git");
    if (!directory(cwd) || !directory(common)) throw new ProofRefusal("Use two independent physical clones.");
    const git = gitAt(cwd, runner);
    const top = git.out(["rev-parse", "--show-toplevel"]);
    const area = git.out(["rev-parse", "--path-format=absolute", "--git-common-dir"]);
    const remote = git.out(["remote"]);
    const fetch = git.out(["remote", "get-url", "--all", "origin"]);
    const push = git.out(["remote", "get-url", "--push", "--all", "origin"]);
    const identity = claimOriginKey(git);
    if (!top.ok || top.value !== cwd || !area.ok || area.value !== common || !remote.ok || remote.value !== "origin"
      || !identity.ok || identity.value !== key || !fetch.ok || !push.ok
      || ![fetch.value, push.value].every(url => checkoutPath(url) && realpathSync(url) === origin))
      throw new ProofRefusal("Both parallel clones must use only the same disposable file origin.");
  }
  return paths;
}

export function markedProject(root: string, launch = false) {
  const flag = join(root, launch ? ".spec-driven-launch-proof" : ".spec-driven-file-proof");
  const expected = launch ? "spec-driven private launch proof v1\n" : marker;
  return lstatSync(flag, { throwIfNoEntry: false })?.isFile() && readFileSync(flag, "utf8") === expected;
}

export function project(root: string, mode: boolean | PairMode = false) {
  return proofProjectAt(root, realpathSync(process.cwd()), process.env, systemRunner, mode);
}

export function proofProjectAt(root: string, cwd: string, env: Env, runner: Runner, mode: boolean | PairMode = false) {
  if (env.GIT_CONFIG_GLOBAL !== "/dev/null" || env.GIT_CONFIG_NOSYSTEM !== "1" || env.GIT_ALLOW_PROTOCOL !== "file"
    || env.GIT_CONFIG_COUNT || env.GIT_CONFIG_PARAMETERS || env.GIT_DIR || env.GIT_COMMON_DIR || env.GIT_WORK_TREE
    || env.GIT_INDEX_FILE || env.GIT_OBJECT_DIRECTORY || env.GIT_ALTERNATE_OBJECT_DIRECTORIES)
    throw new ProofRefusal("Use isolated Git settings and file-only transport.");
  const origin = join(root, "origin.git");
  const pilot = join(root, "pilot");
  const parallel = mode === "parallel";
  const launch = mode === true;
  if (env.PROOF_PARALLEL !== (parallel ? "1" : undefined)) throw new ProofRefusal("Invalid parallel proof request.");
  const first = mode === "first-start";
  if (env.PROOF_FIRST_START !== (first ? "1" : undefined) || (first && cwd !== join(root, "peer")))
    throw new ProofRefusal("Use the marked first-start receiver clone.");
  if (!directory(root) || root === "/" || root === homedir() || (cwd !== pilot
    && !((parallel || first) && cwd === join(root, "peer")) && (!launch || cwd !== launchFixtureTarget(root)))
    || !directory(join(pilot, ".git")) || !directory(origin)
    || !markedProject(root, launch))
    throw new ProofRefusal("Use the marked disposable root with sibling pilot and origin.git.");
  const git = gitAt(cwd, runner);
  const url = git.out(["remote", "get-url", "origin"]);
  const names = git.out(["remote"]);
  const key = claimOriginKey(git);
  const bare = gitAt(origin, runner).out(["rev-parse", "--is-bare-repository"]);
  const top = git.out(["rev-parse", "--show-toplevel"]);
  if (!key.ok || !key.value || !url.ok || !checkoutPath(url.value) || realpathSync(url.value) !== origin
    || !names.ok || names.value !== "origin" || !bare.ok || bare.value !== "true" || !top.ok || top.value !== cwd)
    throw new ProofRefusal("Use a canonical pilot with only its matching bare file origin.");
  const paths = typeof mode === "string" ? pairedCheckouts(root, origin, key.value, runner, mode) : undefined;
  const peers = parallel ? paths : undefined;
  return { git, cwd, origin, key: key.value, peers };
}

export async function proofCatalogs(args: string[], runtime: "codex" | "claude" | "launch" | "launch-claude", mode?: PairMode) {
  const [installer, socket, claudeHome, revision, root] = args;
  if (args.length !== 5 || !installer || !socket || !claudeHome || !revision || !root
    || process.env.CODEX_HOME || process.env.CLAUDE_CONFIG_DIR
    || !isolated(installer, join(homedir(), ".codex")) || !isolated(claudeHome, join(homedir(), ".claude"))
    || installer === claudeHome || !checkoutPath(socket) || /[:?#%\\]/.test(socket)
    || !lstatSync(socket).isSocket() || !directory(dirname(socket)))
    throw new ProofRefusal("Verify both isolated installer homes and the catalog socket.");
  const launch = runtime === "launch" || runtime === "launch-claude";
  const receiver = runtime === "claude" || runtime === "launch-claude";
  if (launch && (installer !== join(root, "home") || claudeHome !== join(root, "peer-git-home")))
    throw new ProofRefusal("Expected the marked launch trial's installer roots.");
  if (launch && mode) throw new ProofRefusal("Launch uses a separate trial root.");
  const sandbox = project(root, mode ?? launch);
  if (!sandbox) return;
  const { cwd } = sandbox;
  const assets = inspectCandidate(join(import.meta.dir, "../../../.."));
  if (!assets.ok || assets.value.revision !== revision || !assets.value.root.startsWith((receiver ? claudeHome : installer) + "/"))
    throw new ProofRefusal("Verify the revision and path of the executing installation.");
  const connected = await connectProbeRpc({ url: "ws+unix://" + socket, expectedHome: installer, timeoutMs: 3000, experimentalApi: true }, () => {});
  if (!connected.ok) throw new ProofRefusal("Unable to verify the isolated Codex catalog endpoint.");
  const rpc = connected.value;
  const allowed = launch ? [join(root, "pilot"), launchFixtureTarget(root)] : sandbox.peers ?? [cwd];
  const catalogs: RestartCatalogs = {
    codex: { source: LOCAL_CODEX, async request(method, params, signal) {
      if (signal.aborted || !["plugin/installed", "skills/list"].includes(method)
        || params.cwds.length !== 1 || !allowed.includes(params.cwds[0])) return { ok: false, reason: "outside the isolated catalog" };
      return rpc.request(method, params);
    } },
    claude: { async run(argv, options) {
      if (argv.join(" ") !== "claude plugin list --json" || !options?.cwd || !allowed.includes(options.cwd))
        throw Error("unexpected installer command");
      return systemAsyncRunner.run(["claude", "plugin", "list", "--json"], { ...options,
        env: { CLAUDE_CONFIG_DIR: claudeHome, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" } });
    } },
  };
  let verified = false;
  try {
    const codex = await readCodexInstallation({ cwd, revision, source: LOCAL_CODEX }, catalogs.codex);
    const claude = await readClaudeInstallation(cwd, catalogs.claude, AbortSignal.timeout(5000));
    if (!codex.ok) throw new ProofRefusal("Verify the selected Codex installation in the isolated catalog.");
    if (!claude.ok) throw new ProofRefusal("Verify the isolated Claude plugin listing.");
    if (!codex.value.root.startsWith(installer + "/")
      || !claude.value.root.startsWith(claudeHome + "/") || claude.value.revision !== revision
      || (receiver ? claude : codex).value.root !== assets.value.root)
      throw new ProofRefusal("Installed roots or package bytes do not match the approval.");
    verified = true;
    return { ...sandbox, catalogs, close: () => rpc.close() };
  } finally { if (!verified) rpc.close(); }
}

export function noPullRequests() {
  const commands = routeGh(stubRunner([[["gh", "pr", "view"], { code: 1, stderr: "no pull requests found" }]]), { ...systemRunner });
  const queries = cannedGh({ ...systemAsyncRunner }, [[["gh", "pr", "list"], { stdout: "[]" }]]);
  systemRunner.run = commands.run;
  systemAsyncRunner.run = queries.run;
}

export function guardPublication(root: string, key: string, stop: boolean, mode: boolean | PairMode = false) {
  const run = systemRunner.run.bind(systemRunner);
  systemRunner.run = (argv, options) => {
    if (argv[0] !== "git" || argv[1] !== "push") return run(argv, options);
    const checked = project(root, mode);
    if (checked.key !== key || options?.cwd !== checked.cwd || (!argv.includes("origin") && !argv.includes(checked.origin)))
      throw Error("publication outside the disposable project");
    const result = run(argv, options);
    if (stop && argv.includes("--atomic") && !result.code) {
      const specs = argv.slice(argv.indexOf("origin") + 1);
      if (specs.length === 2 && specs[1]?.endsWith(":refs/heads/main") && specs.every(spec => {
        const [sha, ref] = spec.split(":");
        return !!sha && fullCommit(sha) && ref?.startsWith("refs/heads/")
          && argv.some(arg => arg.startsWith("--force-with-lease=" + ref + ":"))
          && result.stdout.split("\n").some(line => line.startsWith(" \t" + spec + "\t"));
      })) process.exit(86);
    }
    return result;
  };
}
