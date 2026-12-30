---
kind: decision
applies-to: [phase 6a+]
created: 2026-12-29T22:47:06-08:00
---

# A new plan that finds no place takes everything saved for its spec with it

Two computers can write the same new spec. The second plan is refused and kept whole in `displaced_changes`, and so is each later change that names the spec (`bringsPlan`, `lostPlans` in `record/next-group.ts`). By name and not by path: a refused edit touches no path, so `taken` would miss it.

- **"Exists" is a refusal in this planner.** Whether it is our own plan is known by the marker. `newSpecPlan` keeps `unchanged` for joins.
- **The card gets its number only on delivery** (`deliveryPlanners`). Nobody can then edit a number that somebody else takes. `newPlansIn` keeps the doctor from calling it missing until then.
- **Waits are checked when it is saved, not on the way.**
- **A registration is about no spec** (`about: "session"`), though its arguments name one. Older versions need the name to place the row. Ask `namedSpecs(change)`, never `args.spec`.
- **The first thing on a project's board is still written live** (`plan/save-or-begin.ts`), because there is nothing to save it on.
- `register` in the main folder asks origin for main only when nobody looked for ten minutes. The council wanted never. Then the first session of a day would read old specs.

See the [council](../research/phase-6a/2026-12-29-new-plans-and-fast-reads-council-plan.md).
