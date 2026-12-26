# Phase shapes

Recurring phase shapes, taken from how real specs ended up being built. `create` offers them while splitting work into phases, and a phase names the one it follows in its frontmatter (`shape: <name>`). They are offers, not requirements; a phase that fits none is fine. A project can add its own in `docs/specs/_playbook/archetypes.md`.

Give each step one [work kind](references/layout.md#work-kinds). Each shape lists when it fits, how its edges usually look ([Phase edges](references/layout.md#phase-edges)), and the traps that specs following it kept rediscovering.

## harness-first

**When:** the feature's correctness depends on something you can't easily provoke: an external API's failure modes, webhook redelivery, races, time.
**Shape:** phase 1 builds the tools that reproduce those failures (fault-injecting client, event replayer, race gate, clock control) with a self-test each. Later phases `needs: [1]` and prove themselves with it.
**Traps:** a harness whose tests never run in CI proves nothing, so wire it into CI in the same phase. Verify the external system's behaviour against its docs or a sandbox, not memory.

## telemetry-first

**When:** success will be judged by numbers, or later phases change a funnel.
**Shape:** ship the events and their contract first, so the baseline exists before behaviour changes. UI phases `needs:` the telemetry phase.
**Traps:** one producer per wire. Generate the event types from one schema instead of hand-copying them across languages. Check that metrics are allow-listed where the platform drops unknown names.

## guardrail-alone

**When:** a rule must become impossible to break: a lint or ArchUnit rule, a CI check, a required field, removing an escape hatch.
**Shape:** its own phase and its own `pr:` group, landing after the code it enforces is already compliant (`needs:` those phases). Often the graduation of a project lesson ([Graduation](references/ledger.md#graduation)); set the lesson's `enforced-by:` when it lands.
**Traps:** riding a feature PR hides the enforcement diff inside feature noise. A rename belongs in its own PR for the same reason.

## expand-bake-contract

**When:** a schema, enum or API shape changes while old and new code run side by side (blue/green, separately deployed frontend and backend, rollbacks).
**Shape:** expand (add the new column, value or field, with old code still correct) → `needs-deployed` → switch writers and readers → `needs-deployed` → contract (drop the old). Three code phases, two proven deployments. No timer or run count.
**Traps:** a new enum value or a rename breaks the old fleet that's still serving traffic. Migration version numbers collide across open PRs. Never edit an applied migration.

## dark-launch-to-retire

**When:** a user-facing capability rolls out gradually.
**Shape:** build behind a flag (code) → enable for named tenants (setup) → enable for everyone (setup) → remove the flag (code). Record which switch must be on before removal in `why`.
**Traps:** flags outlive their rollout when no phase owns their removal. Keep the enable switch operator-owned. Apply the [check rule](references/layout.md#when-a-check-earns-a-phase) before adding a pilot assessment.

## cutover-and-runbook

**When:** traffic moves from an old path to a new one (a new stack, a new pipeline, a replaced integration).
**Shape:** build the new path dark (code) → cut over (setup with `needs-deployed` on the build) → replay data (setup). Write the operational runbook with the code.
**Traps:** deploy order between separately deployed parts; an unsynthesised or stale infrastructure template; resource limits in a shared stack.

## design-lock

**When:** UI work follows an approved visual design.
**Shape:** a `work: design` folder with the snapshot and vocabulary, `gate: design` and a `Gate:` task for approval. UI code lists that phase in `needs`.
**Traps:** snapshot wording drifts from the domain's words, so declare overrides in the phase instead of in reviewers' heads. Verify rendered output at the widths that matter, and keep the evidence in the spec, not in `/tmp`.
