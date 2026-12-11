import { expect, test } from "bun:test";
import { indexBoardClaims } from "../board/claim-index";
import type { ClaimStatus } from "../claims/rules";
import { claimDocument } from "./runtime-claim-factories";

test("board target index omits only done/gone and retains original rows for every other status", () => {
  const statuses: ClaimStatus[] = ["live", "unknown", "closed", "remote", "done", "gone"];
  const rows = statuses.map((status, index) => ({ claim: claimDocument({ phase: String(index) }).claim, status }));
  const indexed = indexBoardClaims(rows);
  expect([...indexed.keys()]).toEqual(["alpha#0", "alpha#1", "alpha#2", "alpha#3"]);
  for (const row of rows.slice(0, 4)) expect(indexed.get(`alpha#${row.claim.phase}`)).toBe(row);
});

test("board index keeps target boundaries and existing last-visible-row precedence", () => {
  const remote = { claim: claimDocument().claim, status: "remote" as const };
  const local = { claim: claimDocument().claim, status: "unknown" as const };
  const other = { claim: claimDocument({ spec: "beta" }).claim, status: "live" as const };
  const done = { claim: claimDocument().claim, status: "done" as const };
  const indexed = indexBoardClaims([remote, local, other, done]);
  expect(indexed.size).toBe(2);
  expect(indexed.get("alpha#1")).toBe(local);
  expect(indexed.get("beta#1")).toBe(other);
});
