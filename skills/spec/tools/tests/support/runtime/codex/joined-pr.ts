import { isDeepStrictEqual } from "node:util";
import type { RuntimeBoardInputs } from "../../../../board/load";
import { gitAt, type Git } from "../../../../core/git";
import type { Runner } from "../../../../core/run";
import type { ManagedChoice } from "../../crew/managed-world-offers";
import { requirePrDependencies } from "../../../../launch/held-pr-reader";
import { completedGroup } from "../../../../launch/interactive-pr";
import { currentCheckout } from "../../../../launch/managed";
import { readPr, type HeldPrReader } from "../../../../launch/pr-inspection";
import { prPolicy } from "../../../../launch/pr-policy";
import { launchLayout } from "../../../../launch/published";
import { checkoutPath } from "../../../../launch/request";
import { prBranch } from "../../../../plan/docs/pr-doc";
import { summarizeChecks } from "../../../../pr/checks/checks";
import { specLayout } from "../../../../pr/groups";
import type { Controller } from "./crew-entry-control";

interface PrContext {
  controller: Controller;
  runner: Runner;
  pr?: HeldPrReader;
  observing?: true;
}

function currentRefs(git: Git, { branch, head, base }: ManagedChoice["assignment"]) {
  const origin = git.out(["remote", "get-url", "--all", "origin"]);
  if (!origin.ok || origin.value !== base.url || !checkoutPath(base.url)) return false;
  const ref = "refs/heads/" + branch;
  const main = "refs/heads/" + base.branch;
  const remote = git.run(["ls-remote", "--symref", "origin", "HEAD", main, ref],
    { env: { GIT_ALLOW_PROTOCOL: "file" }, timeoutMs: 1500 });
  return !remote.code && !remote.stderr && isDeepStrictEqual(remote.stdout.trimEnd().split("\n").sort(),
    ["ref: " + main + "\tHEAD", base.head + "\tHEAD", base.head + "\t" + main, head + "\t" + ref].sort());
}

function listedPr({ target, assignment, number }: ManagedChoice, inputs: RuntimeBoardInputs, merged: boolean) {
  const { spec, id } = target;
  const { branch, head, base } = assignment;
  const { prs, plans } = inputs;
  if (prs === "local" || !prs.ok || !plans.isJoined(spec) || branch !== prBranch(spec, id)
    || base.branch !== inputs.base.branch || (!merged && base.head !== inputs.base.sha)) return;
  for (const docs of [plans.prs(spec), inputs.prDocs.get(spec)]) {
    const matching = docs?.filter(d => d.group === id || d.branch === branch || d.number === number);
    const doc = matching?.[0];
    if (matching?.length !== 1 || !doc || doc.group !== id || doc.branch !== branch || doc.number !== number
      || doc.headRefOid !== head || (doc.state !== "open" && doc.state !== "green" && !(merged && doc.state === "merged"))) return;
  }
  const rows = prs.value.filter(row => row.number === number || (row.state === "OPEN" && row.branch === branch));
  const [row] = rows;
  if (rows.length === 1 && row && row.number === number && row.state === (merged ? "MERGED" : "OPEN") && row.draft === false
    && row.url && row.branch === branch && row.headRefOid === head && (merged ? row.mergeCommit === inputs.base.sha : row.checks)) return row;
}

export async function joinedPrCheckout(choice: ManagedChoice, inputs: RuntimeBoardInputs, context: PrContext) {
  const { controller, runner, pr: reader } = context;
  const { target: { spec, id: group }, assignment, number } = choice;
  const { path: cwd, head, branch, base } = assignment;
  if (!reader || !number || choice.host !== "codex" || choice.target.kind !== "babysit"
    || !controller.admissionCurrent || base.url !== controller.originUrl || cwd === controller.cwd) return;
  const merged = !!context.observing && !choice.hold && inputs.base.sha !== base.head;
  const listed = listedPr(choice, inputs, merged);
  const published = inputs.states.get(spec);
  const layout = launchLayout(cwd, inputs.plans, spec, { group });
  if (!listed || !published || !layout.ok || !completedGroup({ spec, group }, {
    published: specLayout(published, inputs.plans.joined(spec)?.spec.specBranch), checkout: layout.value.layout,
  }, branch)) return;
  const git = gitAt(cwd, runner);
  const policy = prPolicy(git, base.head, head);
  if (!policy) return;
  const auto = choice.hold ? undefined : policy.method;
  if (!choice.hold && ((inputs.plans.joined(spec)?.spec.ship ?? policy.ship) !== "auto"
    || (auto !== "merge" && auto !== "squash"))) return;
  const query = { origin: base.url, branch, head, number, base: { branch: base.branch, head: base.head },
    spec, group, published, checkout: layout.value.state, nodes: inputs.nodes, duplicates: inputs.counts.duplicates };
  try { requirePrDependencies(query); } catch { return; }
  const pr = await readPr(reader, structuredClone(query));
  if (!pr || pr.origin !== base.url || pr.number !== number || pr.state !== listed.state || pr.isDraft !== false
    || pr.crossRepository !== false || pr.url !== listed.url || pr.headRefName !== branch || pr.headRefOid !== head
    || pr.baseRefName !== base.branch || pr.baseRefOid !== inputs.base.sha || pr.checksHead !== head || pr.deployment !== "clear"
    || (merged ? pr.mergeCommit !== listed.mergeCommit : !sameOpenPr(listed, pr, policy.external) || !currentRefs(git, assignment))) return;
  const clean = currentCheckout(controller.cwd, { cwd, branch, commit: head, installation: controller.installation,
    mode: "babysit", spec, phase: group, group, prNumber: number, hold: choice.hold }, runner);
  const live = merged ? { ...assignment, base: { ...base, head: inputs.base.sha } } : assignment;
  if (clean) return { assignment: live, clean, ...(auto && { auto }), checkout: layout.value.layout,
    pr: { ...pr, external: policy.external }, deployGate: policy.deployGate };
}

function sameOpenPr(listed: NonNullable<ReturnType<typeof listedPr>>, pr: NonNullable<Awaited<ReturnType<typeof readPr>>>, external: string[]) {
  return pr.review === (listed.review ?? "none") && (pr.review !== "approved" || pr.reviewedHead === pr.headRefOid)
    && isDeepStrictEqual(listed.labels ?? [], pr.labels)
    && isDeepStrictEqual(listed.checks, summarizeChecks(pr.checks, external));
}
