import { realpathSync } from "node:fs";
import { gitAt } from "../../core/git";
import { systemAsyncRunner, systemRunner } from "../../core/run";
import { githubHeldPrReader, githubRepository } from "../../launch/held-pr-reader";
import { parseHeldRequest } from "../../launch/interactive-hold";
import type { RestartCatalogs } from "./installed-restart";
import { runInteractiveController } from "./interactive-controller-run";
import { heldStatus, verifiedHeldStatus } from "./held-status";
import { privateHost, type PrivatePrPorts } from "../../launch/private-pr";
import { heldRecord } from "../../launch/held-record";
import { matchesDelivery } from "./interactive-receiver-history";

async function privateStatus(ports: PrivatePrPorts) {
  const pending = { ok: false, status: "pending", reason: "Verify the original held receiver." } as const;
  const { request, thread } = ports.capture();
  const host = privateHost(ports, request);
  if (!host || !thread) return pending;
  const { common, own, cwd } = host.snapshot;
  const receipt = heldRecord(common, own, cwd);
  if (!receipt || request !== "babysit " + receipt.target.spec + " " + receipt.target.group + " hold"
    || !matchesDelivery(receipt.attempt, receipt.context.receiver, thread) || !await host.valid()) return pending;
  return verifiedHeldStatus(host, receipt, ports.board.asyncRunner);
}

export async function runHeldController(argv: readonly string[], catalogs?: RestartCatalogs, ports?: PrivatePrPorts) {
  if (Array.isArray(argv) && argv.length === 1 && argv[0] === "status") return ports ? privateStatus(ports) : heldStatus(catalogs);
  const request = parseHeldRequest(argv);
  if (!request) return { ok: false, status: "blocked", reason: "Explicit held PR launch required." } as const;
  const cwd = ports?.cwd ?? realpathSync(process.cwd());
  const origin = gitAt(cwd, ports?.workspace.runner ?? systemRunner).out(["remote", "get-url", "--all", "origin"]);
  if (!origin.ok || !githubRepository(origin.value))
    return { ok: false, status: request.stage === "question" ? "blocked" : "pending",
      reason: "A single verified GitHub.com origin is required. Preserve any pending launch." } as const;
  if (ports) return runInteractiveController(argv, catalogs, undefined, ports);
  const reader = githubHeldPrReader(cwd, systemAsyncRunner);
  return runInteractiveController(argv, catalogs, { async read(input, signal) {
    return input.origin === origin.value ? reader.read(input, signal) : { ok: false, reason: "Origin changed." };
  } });
}

if (import.meta.main) {
  const result = await runHeldController(Bun.argv.slice(2)).catch(() => ({
    ok: false, status: "pending", reason: "Unable to verify the held PR launch. Preserve any reservation and do not relaunch.",
  }));
  console.log(JSON.stringify(result));
  if (!result.ok) process.exitCode = 1;
}
