import { lstatSync, readlinkSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { RuntimeBoardInputs } from "../../../../board/load";
import { gitAt } from "../../../../core/git";
import { systemAsyncRunner, systemRunner, type AsyncRunner, type Runner } from "../../../../core/run";
import { sameWorker, type WorkerHandle } from "../../../../crew/worker-ownership";
import { LOCAL_CODEX } from "../../../../hooks/codex-scope";
import { checkoutPath } from "../../../../launch/request";
import { RECORD_REF } from "../../../../record/layout";
import { defaultClaudeHome } from "../../../../sessions/live";
import { procStartDirs } from "../../../../sessions/procfs";
import { GENERATION } from "../../../../runtime/writer-contract";
import type { CrewRequest } from "./crew-entry";
import { pending } from "./crew-worker-read";
import type { CodexInstallationReader } from "../../../../runtime/codex/installation";
import type { ManagedReaderDeps } from "../../../../runtime/codex/managed";
import { readEntry } from "../../../../runtime/codex/managed-entry-intent";
import { connectProbeRpc } from "../../../../runtime/codex/probe-rpc";
import { connectReadOnly } from "../../../../runtime/codex/transport";
import type { workerTrial } from "./worker-trial";
import { socketInstance, writerInstance } from "../../../../runtime/codex/writer-instance";

export function deliveryOrigin(cwd: string, request: CrewRequest, generation: string, runner: Runner) {
  const [choice] = request.choices;
  if (!GENERATION.test(generation) || request.choices.length !== 1 || choice?.host !== "codex"
    || choice.target.kind !== "execute" || choice.target.spec !== request.spec || choice.hold !== false
    || choice.number !== undefined || (request.mode !== undefined && request.mode !== "hold")) return;
  const { base, path, branch, head } = choice.assignment;
  const root = dirname(cwd);
  const origin = base.url;
  if (![cwd, path, origin].every(p => checkoutPath(p) && dirname(p) === root && realpathSync.native(p) === p)
    || ![tmpdir(), "/tmp"].some(parent => dirname(root) === realpathSync.native(parent))) return;
  const marker = join(origin, "spec-driven-worker-trial");
  if (readEntry(marker) !== generation) return;
  const instance = writerInstance(marker);
  const git = gitAt(cwd, runner);
  const bare = gitAt(origin, runner);
  function current() {
    return readEntry(marker) === generation && isDeepStrictEqual(instance, writerInstance(marker));
  }
  function verified() {
    if (!current()) return false;
    const remote = git.out(["remote"]);
    const fetch = git.out(["remote", "get-url", "--all", "origin"]);
    const push = git.out(["remote", "get-url", "--push", "--all", "origin"]);
    const local = bare.out(["rev-parse", "--is-bare-repository", "--absolute-git-dir"]);
    const refs = bare.out(["for-each-ref", "--format=%(refname) %(objectname)"]);
    if (!remote.ok || remote.value !== "origin" || !fetch.ok || fetch.value !== origin || !push.ok || push.value !== origin
      || !local.ok || local.value !== "true\n" + origin || !refs.ok) return false;
    const main = "refs/heads/" + base.branch + " " + base.head;
    const rows = refs.value.split("\n");
    return rows.includes(main) && rows.every(row => row === main || row === "refs/heads/" + branch + " " + head
      || row.startsWith(RECORD_REF + " ")) && current();
  }
  if (verified()) return { root, instance, current, verified,
    prFixture: (runner: AsyncRunner) => localPrFixture(cwd, verified, runner) };
}

export function noPullRequests(inputs: RuntimeBoardInputs, spec: string) {
  const docs = inputs.prDocs.get(spec);
  return inputs.prs !== "local" && inputs.prs.ok && !inputs.prs.value.length && !inputs.prLinks.get(spec)?.length
    && !!docs?.length && docs.every(d => d.state === "not-opened" && d.number === undefined && d.headRefOid === undefined);
}

function localPrFixture(cwd: string, verified: () => boolean, runner: AsyncRunner): AsyncRunner {
  return { async run(argv, options) {
    if (argv[0] !== "gh") return runner.run(argv, options);
    if (options?.cwd !== cwd || argv[1] !== "pr" || argv[2] !== "list" || !verified()) {
      return { code: 1, stdout: "", stderr: "outside the local crew fixture" };
    }
    return { code: 0, stdout: "[]", stderr: "" };
  } };
}

// The Darwin app-server publishes the requested path as a link even for
// short paths. Only the socket derived from this exact trial may back it.
// socketInstance also pins both inodes across each catalog request.
export function trialCatalogSocket(root: string): boolean {
  try {
    if (realpathSync.native(root) !== root) return false;
    const endpoint = join(root, "catalog.sock");
    const link = lstatSync(endpoint);
    const uid = process.getuid?.();
    if (uid === undefined || link.uid !== uid) return false;
    if (link.isSocket()) return true;
    if (process.platform !== "darwin" || !link.isSymbolicLink()) return false;
    const dir = join("/private/tmp", "codex-daemon-" + uid);
    const target = join(dir, Bun.CryptoHasher.hash("sha256", endpoint, "hex"));
    if (readlinkSync(endpoint) !== target || realpathSync.native(dir) !== dir) return false;
    const parent = lstatSync(dir);
    const socket = lstatSync(target);
    return parent.isDirectory() && parent.uid === uid && (parent.mode & 0o077) === 0
      && socket.isSocket() && socket.uid === uid;
  } catch { return false; }
}

export async function openDelivery(request: CrewRequest, generation: string) {
  if (process.env.CODEX_HOME) return;
  const cwd = realpathSync.native(process.cwd());
  const project = deliveryOrigin(cwd, request, generation, systemRunner);
  if (!project) return;
  const home = join(project.root, "catalog");
  const endpoint = join(project.root, "catalog.sock");
  const root = realpathSync.native(join(import.meta.dir, "../../../../../../.."));
  const physical = () => trialCatalogSocket(project.root);
  if (!root.startsWith(join(home, "plugins/cache") + "/") || !physical()) return;
  const socket = socketInstance(endpoint);
  let closed = false;
  const current = () => !closed && project.current() && physical() === true && isDeepStrictEqual(socket, socketInstance(endpoint));
  const connected = await connectProbeRpc({
    url: "ws+unix://" + endpoint, expectedHome: home, timeoutMs: 3000, experimentalApi: true,
  }, () => {}, () => { closed = true; });
  if (!connected.ok) return;
  const rpc = connected.value;
  const catalog: CodexInstallationReader = {
    source: LOCAL_CODEX,
    async request(method, { cwds }, signal) {
      if (!current() || signal.aborted || cwds.length !== 1 || ![cwd, request.choices[0]!.assignment.path].includes(cwds[0])) return pending;
      const result = method === "plugin/installed" ? await rpc.request("plugin/installed", { cwds })
        : await rpc.request("skills/list", { cwds, forceReload: true });
      return current() && !signal.aborted ? result : pending;
    },
  };
  const refused = { code: 1, stdout: "", stderr: "outside the local crew fixture" };
  const readers: ManagedReaderDeps = {
    env: process.env, claudeHome: defaultClaudeHome({}), startDirs: procStartDirs(), connect: connectReadOnly,
    runner: { run: (argv, options) => argv[0] === "gh" ? refused : systemRunner.run(argv, options) },
    asyncRunner: project.prFixture(systemAsyncRunner),
  };
  const binding = Bun.CryptoHasher.hash("sha256", JSON.stringify([generation, project.instance, home, socket]), "hex");
  return { binding, catalog, readers, current, verified: project.verified, close: rpc.close };
}

export type Delivery = NonNullable<Awaited<ReturnType<typeof openDelivery>>>;

export async function readDelivery(handle: WorkerHandle, follow: ReturnType<typeof workerTrial>) {
  const deadline = AbortSignal.timeout(30_000);
  while (!deadline.aborted) {
    const observed = await follow("observe");
    if (!observed.ok || deadline.aborted) return pending;
    const { value, turn } = observed;
    if (value.capacity !== "hold" || value.worker.state !== "owned" || !sameWorker(handle, value.worker.handle)
      || !turn || !sameWorker(handle, turn.handle) || turn.newestTurn !== handle.turn) return pending;
    if (value.kind === "wait" && turn.activity === "running") {
      await Bun.sleep(500);
      continue;
    }
    if (value.kind !== "attention" || value.reason !== "process cleanup unverified" || turn.activity !== "completed"
      || !turn.singleReply || turn.actionCount !== 0 || turn.children?.yielded !== "clear"
      || turn.report !== handle.reservation.launchKey) return pending;
    return { ok: true, value: { kind: "delivered", capacity: "hold", turn } } as const;
  }
  return pending;
}
