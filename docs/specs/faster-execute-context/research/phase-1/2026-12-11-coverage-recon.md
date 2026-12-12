# Phase 1 coverage recon

One read-only wave traced selection and record composition against 15f211f3. Paths start at skills/spec/tools/.

## Where delivery changes

- context/packs.ts:130–153 loses priority at the string cut. context/ledger-scope.ts:20–48 owns filtering and ordering. core/ledger-index.ts:9–23 misses link bullets before tag parsing. Keep its array API for doctor/ledger.ts:42 and lessons/add.ts:83.
- context/references.ts:10–19 drops absent names. context/code-map.ts:8–15 misses second paths. docs/specs/fast-tests/code-map.md:23 has a real example. context/text.ts:6 clips raw characters.
- plan/state-source.ts:73–121 combines file prose with tasks from the overlaid view in plan/read-plans.ts:63–81. plan/phase-notes.ts:12–40 drops the locator on merge. context/in-flight.ts:7–35 fits whole notes for both stages. context/packs.ts:109–115 also quotes the latest park separately.
- commands/context.ts:119–145,185–191 already has the effective phase, settings and selected playbooks. doctor/playbooks.ts:44 checks exact membership. playbook/render.ts:4 and context/packs.ts:126 apply two limits. Standalone output has its own consumers.

## Testability

The seam is pure after loading. No infrastructure extraction needed. Reuse tests/context-rendering.test.ts:8–40 for five reads and typed inputs, tests/record-overlay.test.ts:10–29 and tests/record-queue-safety.test.ts:16–35 for real intent planners on fake views. Missing fixtures include mixed overflow, absent prose, combined limits and merged effective notes. Start with the 100 phase-only rows from wave 1 in the rendering suite. The omitted count should retain phase priority and index recovery.

Keep focused siblings for growth. commands/context.ts has 197 lines, tests/context-command.test.ts 192 and tests/plan-state-source.test.ts 176. Preserve the original heavy test at tests/context-command.test.ts:145–171 and the Git tripwire. No tests ran during recon.
