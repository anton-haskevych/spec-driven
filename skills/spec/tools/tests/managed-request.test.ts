import { expect, test } from "bun:test";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { managedDelivery, parseManagedRequest, runManagedRequest } from "../runtime/codex/managed-request";
import type { RestartCatalogs } from "../runtime/codex/installed-restart";

const phase = ["cart-totals", "2b"];
const target = { spec: "cart-totals", phase: "2b" };
const task = "#2";
const evidence = "2026-12-12 tests/checkout.ts";
const note = "Keep  both discounts.\n\n## Tests\n\nPassed.\n";

test("explicit requests preserve each field and only resume and handoff accept replies", () => {
  expect(parseManagedRequest(["execute", ...phase])).toEqual({ ...target, action: "execute" });
  expect(parseManagedRequest(["handoff", ...phase, "--save-note", note])).toEqual({ ...target, action: "note", note });
  for (const prefix of [[], ["reply"]]) {
    const action = <T extends string>(mode: T) => prefix.length ? `confirm-${mode}` as const : mode;
    expect(parseManagedRequest([...prefix, "resume", ...phase])).toEqual({ ...target, action: action("resume") });
    expect(parseManagedRequest([...prefix, "handoff", ...phase])).toEqual({ ...target, action: action("handoff") });
    expect(parseManagedRequest([...prefix, "handoff", ...phase, "--note", note])).toEqual({ ...target, action: action("handoff"), note });
    expect(parseManagedRequest([...prefix, "update", ...phase, "--task", task, "--evidence", evidence]))
      .toEqual(prefix.length ? undefined : { ...target, action: "update", task, evidence });
    expect(parseManagedRequest([...prefix, "update", ...phase, "--task", "2b.4"]))
      .toEqual(prefix.length ? undefined : { ...target, action: "update", task: "2b.4" });
  }
});

test("malformed requests stop before discovery and never fall back to commands or supplied authority", async () => {
  const reads: string[] = [];
  const trap = async (): Promise<never> => {
    reads.push("catalog");
    throw Error("must remain unread");
  };
  const readers: RestartCatalogs = { codex: { source: LOCAL_CODEX, request: trap }, claude: { run: trap } };
  const resume = ["resume", ...phase];
  const update = ["update", ...phase];
  const handoff = ["handoff", ...phase];
  for (const args of [
    [], ["resume"], ["alpha", "1"], ["resume alpha 1"], ["resume", "next", "1"], ["resume", "1", "2"],
    ["resume", "phase2", "1"], ["resume", "../other", "1"], ["resume", "alpha", "phase-1"], ["resume", "alpha", "next"],
    ["resume", "alpha", "1 2"], ["resume", "alpha", "1."], ["resume", "alpha", "1", "2"], ["confirm-resume", ...phase],
    ["reply", "execute", ...phase], ["reply", "reply", ...resume], ["reply", ...resume, "Yes, resume"], [...resume, "--"],
    ...["--raw", "--confirmed", "--shared", "--yes", "--turn", "--phase", "--session-id", "--receipt", "--skill",
      "--revision", "--cwd", "--reader", "--generation", "--answer", "--catalog"].map(flag => [...resume, flag, "approved"]),
    [...resume, "--task", task], [...update, "--note", note], update, [...update, "--evidence", evidence],
    [...update, "--task", " 1"], [...update, "--task", "#1\n#2"], [...update, "--task", task, "--task", "#3"],
    [...update, "--task", task, "--evidence", ""], [...update, "--task", task, "--evidence", "a\u0000b"],
    [...update, "--task", "é".repeat(513)], [...update, "--task", task, "--evidence", "a".repeat(4097)],
    [...handoff, "--task", task], [...handoff, "--note", ""], [...handoff, "--note", "  "], [...handoff, "--note", "\ud800"],
    [...handoff, "--note", "body\n## Needs you\n- Q"], [...handoff, "--note", "a".repeat(65537)],
    [...handoff, "--save-note", note, "--note", note], ["reply", ...handoff, "--save-note", note],
  ]) {
    expect(await runManagedRequest(args, readers), args[0]).toMatchObject({ ok: false, status: "blocked" });
  }
  expect(reads).toBeEmpty();
});

test("Stage A and the final approval question are separate verbatim messages", () => {
  const pack = "<spec-pack>\nStage A\n\nOpen tasks.\n</spec-pack>\n";
  const question = "Resume?\n\nReply “Yes, resume”\n\nPickup check 001";
  expect(managedDelivery({ ok: true, value: { kind: "orientation", pack, question } })).toEqual({
    ok: true, value: { kind: "orientation", commentary: pack, finalAnswer: question },
  });
  for (const kind of ["note-question", "publication"] as const) {
    expect(managedDelivery({ ok: true, value: { kind, plan: "joined", question } })).toEqual({
      ok: true, value: { kind, plan: "joined", finalAnswer: question },
    });
  }
  expect(managedDelivery({ ok: true, value: { kind: "release-only", plan: "files", question } })).toEqual({
    ok: true, value: { kind: "release-only", plan: "files", finalAnswer: question },
  });
});

test("reorientation, held work, local edits, closure and uncertainty retain their exact native status", () => {
  for (const value of [
    { kind: "reorient", head: "a".repeat(40), message: "Start again." },
    { kind: "working", pack: "The current pack.", plan: "joined" },
    { kind: "updated", task, evidence, plan: "files", message: "Local only." },
    { kind: "note-saved", message: "Commit the note separately." },
    { kind: "closed", verdict: { kind: "pr", branch: "work", pr: 123 } },
  ] as const) expect(managedDelivery({ ok: true, value })).toEqual({ ok: true, value });
  for (const status of ["blocked", "reconcile", "pending-note"] as const) {
    const failure = { ok: false, status, reason: "Keep the claim." } as const;
    expect(managedDelivery(failure)).toEqual(failure);
  }
});

test("resolution drafts stay private, exact and separate from publication or note requests", async () => {
  const draft = ["handoff", ...phase, "--resolution", "both\n"];
  for (const prefix of [[], ["reply"]]) {
    const args = [...prefix, ...draft];
    expect(parseManagedRequest(args)).toEqual({
      ...target, action: prefix.length ? "confirm-handoff" : "handoff", resolution: "both\n",
    });
    expect(await runManagedRequest(args)).toMatchObject({ ok: false, status: "blocked" });
  }
  for (const args of [
    [...draft, "--note", "separate"], [...draft, "--save-note", "separate"], [...draft, "--resolution", "different"],
    ["execute", ...phase, "--resolution", "both"], ["handoff", ...phase, "--resolution", "x".repeat(65537)],
    [...draft, "--approved"], [...draft, "--answer", "Yes, resolve locally"],
  ]) expect(parseManagedRequest(args)).toBeUndefined();
});
