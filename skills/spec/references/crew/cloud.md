# 8. In the cloud, when the user asks

Use this guide for a cloud request or to recover inherited work and respond to events. Only the user grants cloud authority. A one-off request covers only the named work. A request for the crew lasts until they change it. No setting, full crew or slow computer replaces it, and you never bring it up.

For a new cloud request, use the directing app's cloud. Add `--cloud-provider claude` or `--cloud-provider codex` only when the user names the provider. A retry without an override keeps its saved destination and profile. Name the destination as you act. Never substitute another account, another provider or a local worker after a refusal.

**Which kinds go there:** code and checks by themselves, once the crew uses the cloud. Setup only when the user names the phase, because it often needs accounts that only this computer has. A check that waits for a release also has to be named. `cloud: false` keeps any phase here. A machine there reaches no websites unless its environment allows them, so a check that needs one gets `cloud: false`. When it finds out there, it asks, and `crew launch execute <spec> <phase>` brings it here.

“Use cloud workers” for a crew means start every eligible phase as it becomes ready, even with no free local slots. Use `--cloud` without a cap. Set a cap only when the user gives one. On continuation, takeover or a local limit change, omit all cloud options to preserve the saved provider, profile and limit. A fresh request chooses again. A count saved before provider choice stays on Claude.

A cloud worker does one phase on a machine of its own. It takes none of the six local slots. Both providers count toward the same cloud cap. Changing the policy affects future starts. Report the new destination and any workers finishing elsewhere. Name the place with every count: `4 of 6 slots busy · 9 in the cloud`. It can only push its own branch. Each tick reads that, ticks its tasks, frees the phase at the end and prints what needs you.

For a lane, the launch brings in its published work, the shared branch and the default branch before writing the assignment. Only a finished lane that passes delivery checks updates the shared branch. If the launch withdrew before sending, keep the lane and its history. Resolve any reported conflict in that lane or have its owner settle local edits. For a named assignment, retry through the same launch when requested. If a start is uncertain, let the ticks look for its first push. Never launch a second copy to check.

| They say | Do |
|---|---|
| "run 9.2 in the cloud" | `crew launch execute <spec> <phase> --cloud [--note <text>]…` |
| "move 9.2 to Codex Cloud" | `crew launch execute <spec> <phase> --cloud --cloud-provider codex` |
| "use Claude Cloud for 9.2" | `crew launch execute <spec> <phase> --cloud --cloud-provider claude` |
| "use cloud workers", "keep the crew in Codex Cloud" | `crew start [--spec <spec>] --cloud`, adding `--cloud-provider codex` for the second request |
| "use up to ten in the cloud", "keep two going in the cloud" | `crew start [--spec <spec>] --cloud-workers <n>`, on a new crew or one that runs. This caps automatic starts. Include the provider override when named |
| "put two in the cloud" | Take the first two eligible phases once on the requested cloud. Leave refills unchanged. When it could mean "always two", ask |
| "my Mac is struggling, move this to the cloud" | The same command for the phase that runs here. When it prints a `SendMessage` line, send that text word for word. That worker saves and hands off, and a tick starts the phase there, never here. When "this" could be several, ask which |
| "bring it back here" | `crew launch execute <spec> <phase>` without `--cloud`. It has five minutes for a last push, then the phase goes on here from everything that was pushed, once a slot is free. Only when they say so: the same command would call back any phase that runs there |
| "stop it" | `crew give-up execute <spec> <phase>`. It gets five minutes for a last push, then a tick closes it, up to five minutes later when that push can't land. In a crew without an overseer it is closed at once. What it pushed stays, and nobody starts the phase again until the user says so |
| "no more cloud today" | `crew start [--spec <spec>] --cloud-workers 0`, and launch none there. Running workers finish. Report outstanding moves from `crew overseer`. They stay scheduled until cancelled with the local phase command |
| "how is it doing?" | `crew overseer`: the lines with ☁, with tasks done and the last push |

- **A crew with refills enabled** sends ready phases to the cloud first and gives the rest to its workers here. The user's own launches and moves count toward an explicit cap and can exceed it.
  - **By itself it doesn't send** a setup phase, a check that waits for a release, a phase whose file says `cloud: false`, one that was begun here, one that only has to be merged back, and one that came back, went quiet or never arrived there. `Waits for a worker here, because …` names those that find no place: nothing to do. `Needs you: this crew has no workers here, …` comes when nobody here could take them: ask the user for a worker here, or launch one with `--cloud` when they want that.
  - **`… did not start in the cloud: <reason> …`:** ordinary overflow can go on here. A failed bound assignment stays held for a deliberate retry or return. If the profile is unavailable, report it and keep the saved choice. The same reason for several phases: tell the user what is wrong there.
  - **`… never began in the cloud (<link>), so its machine may not come up …`:** open that session. Mostly its environment belongs to another project or its setup script fails (*Which environment* below). Tell the user what you found. Work goes on with the workers here, and the crew tries the cloud again by itself, one at a time.
  - **`90% or more of the weekly Claude limit is used …`:** say it once. When nobody knows the limit, the plugin asks Claude for it. If it stays `not known`, the crew goes on. What the user names themselves still goes there. The number stays, and the filling goes on when the week is over.
  - **Rows to skip** ([board startup](start.md) step 6): enable refills only after the questions are saved, because `--workers 0` holds nothing back there.
- **Started** · Give the destination, verified link or thread ID and usage information the command prints. Keep the synthetic claim ID separate. Say “Account unconfirmed” if account identity is unavailable.
- **Provider approval** · Show the verified reference. Only the provider session can resolve its approval. Keep the assignment and wait. Board questions follow §5.
- **Which environment:** Claude takes the account's default one. For another, the person's own id goes into `.claude/settings.local.json` in the project's main folder, as `{ "remote": { "defaultEnvironmentId": "<id>" } }`. Every cloud worker of the clone is started from that folder. The id belongs to one account, so never commit it.
- **`Open sessions here with an older plugin can't use the board any more …`** can appear when a newer plugin first saves a cloud request or starts a worker. Tell the user both steps: restart each, then load `/spec` again.
- **Unconfirmed start** · Don't launch it again. Its first push shows that it runs. Only Claude Cloud closes an unconfirmed start after 15 minutes.
- **Refused:** say the reason in one line. The project gets its setup with `cloud: { ready: <file> }` in its settings, once a machine there can build it. `This project has no cloud setup yet, so nothing was started there. Start it here instead?` is their choice. `its file says cloud: false` means that the phase needs something a machine there lacks: say what, and start it here if they want. Never start it here by yourself.
- **Its question** is on the board like any other: §5. Record the answer there, wherever they gave it, and the tick sends it. Never answer through `crew message`: the question would stay open. An approval has to quote the person, with `--their-words`. What it asks after its last task comes as a question of the crew, answered with `crew answer`.
- **A word to it:** `crew message <id> "<text>"`, once. `not sent` means that an earlier message is still open: try again after a later tick. SendMessage, `claude attach` and `Hand off now` don't reach it.
- **It never began:** Claude says "started" before the machine's setup runs, and one that comes up pushes within a minute or two. Without a first push the ticks tell it after 15 minutes to begin, which can wake it, and close it 15 minutes later.
- **Codex Cloud** · After about 20 quiet minutes, pass the notice and chat link to the user once. A disconnected client can miss an approval. Never infer a specific approval, send another turn, release the claim, move the work or replace the worker from silence. The next sign clears the alert. If the launch has no verified link yet, say so. Keep watching until a handoff, a confirmed end or the user's instruction.
- **Claude Cloud** · After 45 minutes without a push the ticks write to it once, and 30 minutes later they close tracking. A named assignment waits for a deliberate retry or return. Tell the user when that happens. While its question is open it isn't quiet, and while the weekly limit is known to be used up nobody is closed.
- **A moved phase whose cloud start came to nothing** starts nowhere by itself. Ask the user: there again, or here.
- **A stop can't be proven.** Say that its launch is closed and that later pushes stay on its own branch, not that it has ended.

## Cloud events

Use these responses before the [ordinary tick rows](../../oversee-crew.md#3-wait-and-act).

| Line | Do |
|---|---|
| `Needs you: … has been quiet … It may need you.` | Send the user this notice with its Codex Cloud chat link once. Leave the assignment in place |
| `Stopped: <spec> <phase> · …` | A cloud worker that the user stopped. Say it. Nobody starts the phase again until they say so |
| `Back from the cloud: …`, `… went quiet in the cloud, so …`, `… never began in the cloud, so …` | Tell the user where the phase goes on. `it isn't started here by itself` means two tries without progress: read the last words first |
| `Needs you: <spec> <phase> runs nowhere …`, `Needs you: … was moved to the cloud and can't start there: <reason> …` | *Needs you*, with the reason and both commands. The ticks try the second one again by themselves |
| `Needs you: The cloud worker on … · When they answered: crew answer …` | *Needs you*, once. Their answer goes in with that command, and the next tick sends it. `question <n> is not open` means that the worker has left: pass the answer on with `--note` at the next launch |
| `<title> · nothing was pushed for 45 minutes, so it was asked whether it is still there` | Nothing. Repeat a message only when the line says that one was never confirmed and it still matters |
| `Nobody looked for <time>. In the cloud since then: …` | It comes first, after the computer slept. Tick again while a line says that another worker is delivered by the next tick, then give the user one message with all of it |
| `<title> came to nothing: nothing came from the cloud …` | Report that the attempt closed. A named assignment waits for a deliberate retry or return. Keep independent work going |
| `Waiting: … cannot be judged … The ticks settle it` | A cloud worker. Nothing, however often it comes |
