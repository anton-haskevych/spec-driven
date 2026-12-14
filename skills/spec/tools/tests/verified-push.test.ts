import { expect, test } from "bun:test";
import { pushVerifiedRecord } from "../record/verified-push";
import { fakeRecord, seedRecord } from "./fake-record";

test("only exact remote readback can retire a managed send", () => {
  for (const fault of ["none", "moved", "offline", "refused"]) {
    const port = fakeRecord();
    const sha = seedRecord(port, {});
    const lease = { kind: "at", sha } as const;
    const child = port.commit(lease, [{ path: "note", text: "edited" }], "edit");
    if (!child.ok) throw Error(child.reason);
    const examined = { ...port, fetchTip: () => fault === "offline" ? { kind: "offline" as const, reason: "lost" }
      : fault === "moved" ? lease : port.fetchTip() };
    const result = pushVerifiedRecord(examined, child.value, fault === "refused" ? { kind: "absent" } : lease);
    expect(result.kind).toBe(fault === "none" ? "pushed" : fault === "refused" ? "failed" : "offline");
  }
});
