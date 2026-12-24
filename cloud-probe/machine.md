# The machine

A Claude cloud session, measured on 2026-12-24.

## What was there

| Thing | Value |
| --- | --- |
| System | Ubuntu 24.04.5, Linux 6.18.44, runs as root |
| Processor | 4 cores, Intel Xeon 2.30 GHz |
| Memory | 15 GiB, no swap |
| Disk | `df` shows 60 GB available, but the session has its own allowance, so the real limit may be lower |
| Bun | 1.4.5 in `/root/.bun/bin`, linked from `/usr/local/bin/bun`. The repo needs 1.5.0 |
| Node | 22.24.0 |
| Git | 2.43.0 |
| The repo | Cloned already, with the assigned branch fetched. No `node_modules` |

## What I installed

| Step | How | Time | Result |
| --- | --- | --- | --- |
| Get the Bun installer | `curl -fsSL https://bun.sh/install` | 0.2 s | Worked |
| Bun 1.5.0 | That script with `bun-v1.5.0`, which downloads from GitHub releases | 2.0 s | Worked. It replaced 1.4.5 in place, so no `PATH` change was needed |
| Dependencies | `bun install` | 0.2 s | 31 packages, 50 MB, no change to `bun.lock` |

`bun upgrade` in 1.4.5 did not work. It answered: "This command updates Bun itself, and does not take package names."
I ran it as `bun upgrade 2>&1` and did not look into why it said that. The installer does the job.

## What the network refused

Nothing in these steps. `bun.sh`, GitHub releases and the npm registry were all reachable.

The machine is thrown away after the session, so a new session needs both installs again unless they go into the
environment's setup script.
