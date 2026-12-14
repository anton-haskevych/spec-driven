import { expect, test } from "bun:test";
import { planningChange, planningIntent } from "../plan/planning-intent";

test("contextual assent leaves unrelated choices unsettled", () => {
  for (const text of ["Looks good!", "yes", "go", "ship it", "Start local research"]) {
    expect(planningIntent("research", text, "cart")).toBe("research");
  }
  expect(planningIntent("research", "Looks good, but stop after research.", "cart")).toBe("research-only");
  expect(planningIntent("create", "The flow looks good.", "cart")).toBe("create");
  expect(planningIntent("create", "Start local research", "cart")).toBeUndefined();
  expect(planningIntent("invite-review", "Create it", "cart")).toBeUndefined();
  for (const text of ["yes, but wait", "yes?", "no", "later", "maybe", "change the flow", "looks good except the price"]) {
    for (const step of ["research", "create", "invite-review"] as const)
      expect(planningIntent(step, text, "cart")).toBeUndefined();
  }
  expect(planningChange("Yes, but change the flow.")).toBeTrue();
  expect(planningChange("Change the flow later.")).toBeFalse();
});

test("managed delivery and independent review require the selected scope", () => {
  const managed = (text: string) => planningIntent("invite-review", text, "cart", true);
  for (const text of ["Yes", "go ahead", "keep it local", "review another", "do not publish", "publish later"])
    expect(managed(text)).toBeUndefined();
  for (const text of ["Publication only", "Publish without review."]) expect(managed(text)).toBe("deliver");
  for (const text of ["Publication and review", "Publish and review!", "review cart"]) expect(managed(text)).toBe("review");
  expect(planningIntent("invite-review", "Publish and review!", "cart")).toBeUndefined();
});
