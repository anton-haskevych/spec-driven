// Import from the installed private candidate, in the selected "oversee-crew
// alpha" turn. This creates only the initial board of a fresh local fixture.
// The installed delivery entry still owns the question and its immediate reply.
import { realpathSync } from "node:fs";
import { basename } from "node:path";
import { gitAt } from "../../../core/git";
import type { Result } from "../../../core/result";
import { systemAsyncRunner, systemRunner, type Runner } from "../../../core/run";
import { serializeDoc } from "../../../record/document";
import { gitRecordPort } from "../../../record/ref";
import { openDelivery } from "../../support/runtime/codex/crew-delivery";
import { installedCrewRegistry } from "../../support/runtime/codex/crew-registry";
import { readRestartHost } from "../../../runtime/codex/host-restart";
import { sameSession } from "../../../runtime/identity";
import { sessionFactsOf } from "../../../sessions/facts";
import { stampSession } from "../../../sessions/stamp";
import { withWorkspaceLease } from "../../../workspaces/coordination";
import { checkCrewSeed, type CrewSeed } from "./crew-setup";

const refused = { ok: false, reason: "Verify the fresh crew fixture and selected native controller." } as const;
const uncertain = { ok: false, reason: "Check the trial board and native registration before continuing. Do not retry publication." } as const;
const local: Runner = { run(argv, options) {
  return systemRunner.run(argv, { ...options, env: { ...options?.env, GIT_ALLOW_PROTOCOL: "file" } });
} };

export async function registerCrewTrial(input: CrewSeed): Promise<Result<string>> {
  let attempted = false;
  try {
    const seed = structuredClone(input);
    const { cwd, request, generation, plan } = seed;
    if (realpathSync.native(process.cwd()) !== cwd) return refused;
    const { common, owner, project, view } = checkCrewSeed(seed);
    const delivery = await openDelivery(request, generation);
    if (!delivery) return refused;
    try {
      const host = await readRestartHost("question", { codex: delivery.catalog, claude: systemAsyncRunner });
      if (!host.ok) return host;
      const { capture, holder, input: { expectedOwn } } = host;
      if (!capture.peerBinding || !capture.matchesRequest("oversee-crew " + request.spec)
        || host.common !== common || holder.user !== owner) return refused;
      const registry = await installedCrewRegistry(request, delivery.catalog);
      if (!registry.ok) return refused;
      const current = () => host.unchanged() && project.current() && delivery.current() && delivery.verified();
      return await withWorkspaceLease<string>(cwd, local, async verify => {
        if (!current() || !verify().ok) return refused;
        const git = gitAt(cwd, local);
        const port = gitRecordPort(git);
        const facts = sessionFactsOf(git, expectedOwn, basename(cwd), holder.host);
        if (!port || facts?.branch !== "main" || facts.who !== owner) return refused;
        const [stamp] = stampSession(view, facts, new Date(), { spec: request.spec, mode: "overseer" });
        if (stamp?.op !== "replace") return refused;
        const commit = port.commit({ kind: "at", sha: plan }, [{ path: stamp.path, text: serializeDoc(stamp.doc) }],
          "Register the native trial controller");
        if (!commit.ok || !(await capture.refresh()).ok || !current() || !verify().ok) return refused;
        checkCrewSeed(seed);
        if (!current() || !verify().ok) return refused;
        attempted = true;
        if (port.push(commit.value, { kind: "absent" }).kind !== "pushed") return uncertain;
        const read = await registry.value.read(crypto.randomUUID(), verify);
        if (!read.ok || read.value.registry.tip !== commit.value || !current() || !verify().ok) return uncertain;
        const controller = read.value.controllers[0];
        if (!controller || !sameSession(controller.owner.session, expectedOwn) || controller.owner.machine !== holder.host
          || controller.owner.user !== owner) return uncertain;
        return commit;
      });
    } finally { delivery.close(); }
  } catch { return attempted ? uncertain : refused; }
}
