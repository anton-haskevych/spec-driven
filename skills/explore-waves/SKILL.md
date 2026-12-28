---
name: explore-waves
description: "Structured wave-based codebase exploration using parallel read-only explorer subagents. Default 3 waves x 2 agents, sequential between waves with synthesis at the parent level. Use when mapping an unfamiliar system, tracing a bug across components, or checking the blast radius of a change. Also used by spec-driven during prep and code execution."
argument-hint: '<focus area, optional wave and agent counts such as "5 waves of 3">'
allowed-tools: Agent, Read, Glob, Grep, Bash, AskUserQuestion
---

# Explore Waves

Use parallel read-only explorers to answer a focused question. The parent checks the evidence after each wave and uses the gaps to choose the next assignments. Keep all work read-only. Return the synthesis to the caller, who owns any later writes.

## Entry and scope

- **General exploration** — Choose Explore Waves when parallel investigations can inform the next round of questions. Users can also request it by name or via `/spec-driven:explore-waves`, `$spec-driven:explore-waves`, `/explore-waves` or `$explore-waves`. Infer the focus from the request and recent conversation. Default to **3 waves of 2 agents**. Honor explicit overrides in the request or `$ARGUMENTS`, including wave count, width and agent type.
- **[Prep Stage 0](../spec/prep.md#stage-0--frame-the-ask)** — use `spec-prep` for one wave of 1–2 explorers. Return just enough evidence to frame the ask. Leave implementation and craft research to prep after brief confirmation.
- **[Execute §2](../spec/execute.md#2-recon-the-phase-seam--before-any-decomposition)** — use `phase-exec` for the selected code chunk, including after confirmed resume. Use up to three waves of two. Stop after one if Stage B and the first wave settle the scope, reuse and testing questions. Always return the testing estimate. Execute saves the note and runs preflight.

Preserve the calling workflow's permissions and project guidance. A lens describes how to investigate once invoked.

## Running a wave

Give each explorer one distinct question, starting paths or symbols, and the relevant findings from earlier waves. Keep prompts short. Require read-only work, no further delegation, no proposed fixes, and findings under 6000 tokens with `file:line` references.

- **Claude Code** — launch the wave together in one message using `Agent` with `subagent_type: "Explore"` and `model: "opus"` unless the user overrides them.
- **Codex** — use `spawn_agent` for each read-only explorer. Select `agent_type: "explorer"` when supported. Otherwise give a built-in agent the same explicit read-only assignment. Inherit the configured model, reasoning effort, service tier and permissions unless the user explicitly overrides them.

Launch the wave's assignments before waiting. Respect host capacity and report gaps if an agent fails or cannot run. Never treat missing reports as evidence. Only the parent synthesizes across assignments and waves.

## Choosing questions

Use the caller’s lens when given. Otherwise infer the main question silently and cover relevant secondary concerns in the findings. Ask for clarification only if conflicting instructions would change the work.

| Lens | First wave | Return |
|---|---|---|
| **blast-radius** | Trace callers, consumers and exposed contracts | Affected consumers, contracts at risk, migration steps and untested assumptions |
| **system-map** | Locate entry points, types and data flow | A short mental model, key symbols, control flow and open questions |
| **debug-context** | Trace the symptom to possible sources | Ranked causes, recent changes and verification steps |
| **spec-prep** | Find existing behavior, patterns and constraints | Reuse options, constraints and open decisions |
| **phase-exec** | Map the exact change sites and existing tests, fixtures and reuse options | Files, functions and callers to touch, patterns to mirror, mechanisms to extend, and testing obstacles including missing fixtures, files near 250 lines, logic coupled to I/O and code smells |
| **review-context** | Check callers, assumptions and local conventions | Surrounding assumptions, applicable conventions and risks for reviewers |

## Between waves

1. **Map the area.** Split the first wave across complementary angles, such as callers and contracts for one explorer and tests and fixtures for the other.
2. **Investigate gaps.** Check what the reports confirmed, what surprised you and what remains uncertain. Aim the next wave at the highest-impact unknowns. Pass along verified findings to avoid repeating work.
3. **Verify.** Use the final wave to test remaining assumptions against edge cases, failure paths, cleanup or cross-cutting behavior. For longer runs, repeat the gap step before verification.

Scale this sequence to the requested counts. Always synthesize before launching another wave. Finish with one concise answer grounded in `file:line` evidence. Identify remaining uncertainties and keep the report under 400 lines.
