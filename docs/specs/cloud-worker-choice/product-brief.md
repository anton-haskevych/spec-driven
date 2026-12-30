# Cloud Worker Choice

## Who and what
Anton wants to ask for cloud workers in either Codex or Claude Code and know which account will do the work.

## Why
Asking for cloud workers in Codex started four Claude Code sessions and used Claude’s weekly allowance.

## What we'll build
- Keep workers on this computer unless I ask for cloud work.
- When I say “use cloud workers” in Codex, use Codex Cloud. In Claude Code, use Claude’s cloud.
- When I ask the overseer to use cloud workers for a spec, start every eligible phase as soon as it’s ready. Keep going as dependencies clear. I only give a number if I want to limit how many run at once.
- When I name a cloud, use it from either app. I can ask Claude Code to use Codex Cloud or ask Codex to use Claude’s cloud.
- Keep that choice for workers the crew starts later on the same request. Show me where each worker runs.
- If the chosen cloud can’t start a worker, tell me why. Never silently switch providers.
- From the same conversation, I can follow progress, answer questions, stop a worker and get the work back.

## The real change
I only need to name a provider when I want a different cloud from the app I’m using.

## Where it applies
Both apps, whether I send one phase to the cloud or ask the overseer to keep a crew working there.

## Out of scope
Moving the overseer into the cloud or changing how local workers are chosen.
