# Start a new board crew

Continue [§1](../../oversee-crew.md#1-start) after checking the main checkout and briefing. Return to the common guide for §3 and §8.

3. **Read** `crew board --for me --json`, `claim list` and `settings`.
4. **Plan the slots.** Limits come from settings `crew:`, else 3 workers and 2 babysitters. Read the standing ship mode from live `context status <spec>`. It includes project fallback. Only an unset mode is open.
5. **One message.** Ask only what settings leave open.
   ```
   Crew for <repo>: <workers> workers, <babysitters> babysitters (settings).
   Ready now, in order:
     1. <spec> <phase>        <title>
     2. …
   Ship modes: <spec> <mode> (spec) · <spec> <mode> (settings) · …
   Workers pass gates themselves: <self-approve kinds, or none>
   Needs your answer: <spec>, auto or hold-for-review?
   ```
   Nothing open → end it with `Starting.` and go on at once: typing `/spec oversee-crew` was the go. Something open → end it with `Go?` and wait. Their changes (limits, rows to skip, ship modes) apply before the launch, at any time.
6. **`crew start`**, with `--workers <n>` or `--babysitters <n>` only for a limit they changed (use `--cloud` or `--cloud-workers` only as §8 says). The same command changes a limit later. Slots fill as soon as it returns, so with rows to skip start with `--workers 0` and defer the cloud request, save each as `crew ask "Skipped until <name> says go" --about <spec> --phase <phase>`, then `crew start --workers <n>` with any requested cloud options. Such a phase, and what needs it, waits for `crew answer`. It answers `Crew: started for <name> · …`, the git `user.name` whose work it takes. `can't tell who you are` → *Needs you*, and launch nothing. Record each ship answer with `crew direct ship <spec> <mode>`. Then §3.
