import { isDeepStrictEqual } from "node:util";
import type { RuntimeBoardInputs } from "../board/load";
import { dependencies } from "./selection-dependencies";
import type { RestartCatalogs } from "../runtime/codex/installed-restart";
import { previewSelections } from "./continuation-entry";
import { interactiveHost } from "./interactive-request-host";
import type { NumberedTurn, previewArgs } from "./numbered-choice";
import { menuForPreview } from "./numbered-menu";
import { routeContinuations, type RoutingEvidence } from "./routing";
import { pickTerminal } from "./terminal";

type Input = NonNullable<ReturnType<typeof previewArgs>>;
const changed = { ok: false, status: "blocked",
  reason: "Verify the original menu, selection, assignments and current dependencies. No sessions started." } as const;

function describe(deps: NonNullable<ReturnType<typeof dependencies>>) {
  const lines = [];
  if (deps.parents.length) lines.push("Needs specs " + JSON.stringify(deps.parents));
  if (deps.needs.length) lines.push("Needs phases " + JSON.stringify(deps.needs));
  if (deps.needsDeployed.length) lines.push("Needs deployment " + JSON.stringify(deps.needsDeployed));
  if (deps.sameFilesAs.length) lines.push("Shares files with " + JSON.stringify(deps.sameFilesAs));
  return lines.join(" · ") || "No listed dependencies";
}

type Menu = Pick<NonNullable<ReturnType<typeof menuForPreview>>, "current" | "rows"> & { turn: NumberedTurn };

export async function preflightNumbered(args: Input, menu: Menu, catalogs?: RestartCatalogs) {
  try {
    const host = await interactiveHost(menu.turn.confirmations ? "reply" : "question", args.text, catalogs, menu.turn);
    if (!host.ok || !host.capture.choiceBinding || !menu.current()) return changed;
    const env = { ...process.env };
    if (args.host === "claude" && (!pickTerminal(env) || pickTerminal(env) === "orca"))
      return { ...changed, reason: "No supported Claude terminal for this selection. No sessions started." };
    const { cwd } = host.snapshot;
    const read = (inputs: RuntimeBoardInputs & { routing: RoutingEvidence }) => {
      const latest = menu.rows(host, inputs.routing);
      if (!latest || !menu.current()) return;
      const result = routeContinuations({ reply: args.numbers.join(" "), host: args.host }, latest, inputs.routing);
      if (!result.ok) return;
      const { routes, deferred } = result.value;
      const needs = routes.map(route => dependencies(inputs, route));
      if (needs.some(row => !row)) return;
      return { routes, deferred, needs };
    };
    const observed = await host.workspace().readBoard();
    const selection = observed.ok && read(observed.value);
    if (!selection) return changed;
    const installation = host.pair.find(row => row.source.runtime === (args.host ?? "codex"));
    if (!installation) return changed;
    const plans = await previewSelections(cwd, selection.routes, installation, env, route => {
      const workspace = host.workspace(route.assignment);
      return {
        ...workspace,
        async read() {
          const fresh = await workspace.readBoard();
          return fresh.ok && isDeepStrictEqual(read(fresh.value), selection) ? fresh : changed;
        },
        async refreshSessions() {
          if (!menu.current() || !await host.valid()) return changed;
          return workspace.refreshSessions();
        },
      };
    });
    if (!plans.ok) return { ...changed, reason: plans.reason };
    const rows = plans.value.map(({ number, target }, index) => ({
      number, spec: target.spec, phase: target.phase, branch: target.branch, cwd: target.cwd, head: target.commit,
      host: target.installation.source.runtime, dependencies: selection.needs[index]!,
    }));
    const { deferred } = selection;
    return { ok: true, value: { host, rows, deferred, targets: plans.value, selection } } as const;
  } catch { return changed; }
}

export async function previewNumbered(args: Input, catalogs?: RestartCatalogs) {
  try {
    const menu = menuForPreview(args);
    if (!menu) return changed;
    const result = await preflightNumbered(args, menu, catalogs);
    if (!result.ok) return result;
    const { host, rows, deferred } = result.value;
    const finalAnswer = [
      "Next sessions preview",
      ...rows.map(row => row.number + ". " + row.spec + " phase " + row.phase + " · " + row.host + " · "
        + JSON.stringify(row.cwd) + "\n   " + row.branch + " at " + row.head + "\n   " + describe(row.dependencies)),
      ...(deferred.length ? ["Deferred because they share a checkout — " + deferred.join(", ")] : []),
      "No sessions started. This menu can launch one receiver. A second launch needs coordinated approval for both receivers.",
      "Reply with one number (" + rows.map(row => row.number).join(" or ") + ") to review its launch on "
        + (args.host ?? "codex") + ". You will be asked to approve it separately.",
    ].join("\n\n");
    if (!await host.valid() || !menu.save(host, finalAnswer)) return changed;
    return { ok: true, value: { kind: "preview", rows, deferred, finalAnswer } } as const;
  } catch { return changed; }
}
