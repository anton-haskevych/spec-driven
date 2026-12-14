// Run from the verified QA source. Installed revisions deliberately exclude tests/.
// Controller setup: bun "$TESTS/fixtures/author-preview.ts" --disposable   (prints a new private root Q)
// Native input arrays: bun "$QA" --input "$ROOT" idea   then   bun "$QA" --input "$ROOT" prep
// In Q/pilot, with the configured native identity and CODEX_HOME unset, run
// bun "$QA" "$Q" "$ROOT" "$INSTALLER" "$SOCKET" "$REV" idea|prep|preview
// Stop on refusal. Return prep stdout verbatim. Only the fixture controller can
// supply the research reply on the next turn, as text alone. End at preview.
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../core/frontmatter";
import { systemAsyncRunner } from "../core/run";
import { inspectCandidate, type CandidateAssets } from "../runtime/codex/candidate";
import { ideaPaths } from "../runtime/codex/planning-entry-local";
import { matchesMessage } from "../runtime/codex/terminal-proof";
import { authorInput, isolatedGit, markedAuthor } from "./installed-author-fixture";
import { completePlan } from "./planning-complete";
import { quote, slug } from "./planning-fixture";
import type { LiveStep } from "./planning-live";

const refusal = "Stop. Verify the marked origin-free fixture, installed candidate and native author turn.";

// Capture would write a receipt and a subsequent promotion would commit. Instead,
// inspect the already promoted fixture through the installed idea context.
async function selection(assets: CandidateAssets, args: string[], mode: "idea" | "prep" | "preview") {
  const { root, revision } = assets;
  const runtime = join(root, "skills/spec/tools/runtime/codex");
  const { planningRefusal }: typeof import("../runtime/planning") = await import(join(runtime, "../planning.ts"));
  const { withPlanningHost }: typeof import("../runtime/codex/planning-host") = await import(join(runtime, "planning-host.ts"));
  const { captureRestartCodex }: typeof import("../runtime/codex/active-capture") = await import(join(runtime, "active-capture.ts"));
  const { codexIdentity, runCodexEntry }: typeof import("../runtime/codex/entry") = await import(join(runtime, "entry.ts"));
  return withPlanningHost(args, location => location, async (location, host) => {
    const deps = { ...host, assets, checkPlanning: planningRefusal };
    const own = codexIdentity(revision, deps);
    if (!own.ok) return;
    const input = authorInput(root, mode === "idea" ? "idea" : "prep");
    const selected = await captureRestartCodex({ cwd: location.cwd, revision, expectedOwn: own.value },
      mode === "preview" ? "reply" : "question", host.catalog,
      undefined, thread => {
        if (!Array.isArray(thread.turns)) return false;
        const prior = thread.turns.at(mode === "preview" ? -3 : -2);
        const message = prior?.items?.[0];
        return mode === "idea" || (prior?.status === "completed" && isRecord(message) && message.type === "userMessage"
          && matchesMessage(message.content, authorInput(root, "idea")));
      });
    if (!selected.ok || selected.value.executionPath !== input[1].path || !selected.value.matchesRequest(input[0].text)) return;
    if (mode !== "idea") return true;
    const read = (command?: string[]) => runCodexEntry({ ...location, request: { mode, name: slug }, skill: input[1].path, command }, deps);
    const context = await read();
    const path = ideaPaths(slug).closed;
    if (!context.ok || !context.value.includes("Already closed at " + path)) return;
    const overlap = await read(["graph", "files", "src/cart.ts"]);
    if (!overlap.ok || !overlap.value.includes("shipping (open): src/cart.ts") || !(await selected.value.refresh()).ok) return;
    const saved = await Bun.file(join(location.cwd, path)).text();
    if (saved.endsWith("\n" + quote + "\n")) return [path, saved, overlap.value, "Stop. Continue with prep in this same fixture thread."].join("\n");
  });
}

async function run(argv: string[]) {
  if (argv[0] === "--input") {
    const [, root, mode] = argv;
    if (argv.length === 3 && root && (mode === "idea" || mode === "prep")) return JSON.stringify(authorInput(root, mode));
    return;
  }
  const [qa, root, installer, socket, revision, mode] = argv;
  isolatedGit();
  if (argv.length !== 6 || !qa || !root || !installer || !socket || !revision
    || (mode !== "idea" && mode !== "prep" && mode !== "preview") || !process.env.CODEX_THREAD_ID || process.env.CODEX_HOME) return;
  const pilot = markedAuthor(qa);
  if (!pilot || !root.startsWith(installer + "/")) return;
  const installed = inspectCandidate(root);
  if (!installed.ok || installed.value.root !== root || installed.value.revision !== revision) return;
  const args = [installer, socket, revision, pilot.original, slug];
  const unchanged = () => isDeepStrictEqual(pilot, markedAuthor(qa));
  const selected = await selection(installed.value, args, mode);
  if (!selected || !unchanged()) return;
  if (typeof selected === "string") return selected;
  const cli = join(root, "skills/spec/tools/runtime/codex/planning-request.ts");
  async function request(step: LiveStep & ({ action: "prep"; brief?: never } | { action: "research" } | { action: "propose" })) {
    const result = await systemAsyncRunner.run([process.execPath, cli, ...args], { stdin: JSON.stringify(step), timeoutMs: 60_000 });
    if (result.code || result.stderr || !unchanged()) throw Error(refusal);
    return result.stdout.trimEnd();
  }
  if (mode === "prep") return request({ action: "prep" });
  const research = await request({ action: "research" });
  if (!research.includes("Both research lenses are present.")) return;
  const proposal = await request({ action: "propose", files: completePlan("propose").files });
  const end = proposal.lastIndexOf("\n\nDoes this design, flow");
  if (end > 0 && proposal.startsWith("Plan for " + slug) && proposal.includes("Gate: owner approval"))
    return proposal.slice(0, end) + "\n\nStop at the preview. No creation, review or publication.";
}

if (import.meta.main) {
  const result = await run(Bun.argv.slice(2)).catch(() => undefined);
  if (result) console.log(result);
  else {
    console.error(refusal);
    process.exitCode = 1;
  }
}
