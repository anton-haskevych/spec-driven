# Concurrent reviews and dependent cloud work

December 28, 2026. Read-only investigation of spec-driven 2.118.6 and the local CRM hub. This records observations before the redesign. Recheck current callers when implementing.

## Incidents and scale

- In the Studio Rentals review, eight reports were complete. A fresh checkout had shown a live board plan, then join hit the ten-second limit. A separate fetch reached its tracking ref after about 22 seconds. The board had 19,896 commits and about 155,000 objects occupying roughly 18 MB packed. An unrelated task advanced the board around the retry. The advertised successor was absent from the review clone. The raw Git answers were not retained, so that particular race remains a likely explanation. The separate fetch and listing in record/ref.ts can observe different snapshots.
- Across the retained CRM sample, 94 cloud assignment rows included 73 finished phases, 19 withdrawn attempts and two still marked started. Three withdrawals named workspace timeouts. A name at deadline expiry cannot by itself identify the slow folder. Six assignments across four specs showed overlapping commit activity. That is separate from the simulated three-plus-two case.
- Of 283 non-gate tasks with matching worker commit evidence and unique ordered local-save and board-change events, 249 spent longer before local save. Median intervals were 30.4 seconds from commit to save, 8.7 seconds from save to observation and 44 seconds overall. The 90th percentile overall was 120.3 seconds. The last 24 hours ending 03:14 Pacific yielded 22 matches and a 43.7-second overall median. In 71 chronologically consistent worker endings the median interval from the start of the round observing the final tip to recorded closure was 46.2 seconds. Samples span versions since December 24 and omit unmatched events. Clocks may differ. They do not isolate network cost or establish a target.

## Caller and simulator findings

- In an isolated planCommand fixture, the only preview difference after an independent task finished was the other phase document version. Apply refused. Recomputing the same request preserved the completion. A normal successful apply performed three board reads and two claim listings. Reordering object keys prevented recognition of a successful replay. With a dropped reply and a later revision of the same plan, even the identical earlier preview was refused while both edits remained intact.
- An unrelated held tick blocked preview and apply. A stale clone could repeat a completed task after another clone flushed its local change. The default shared-read fake also updates clone tracking. Separate the observations to expose this failure. A simulated cold origin timeout lost a known release hold at the decision boundary. No live unauthorized push was attempted.
- A crew with five workers took five passes and 15 branch reads in the delivery fixture. Two crews split three and two took three paired passes and nine reads. All ten task ticks landed in the first pass. A lost first delivery reply gave six attempts and five distinct deliveries. The fixture assumes independent destinations and omits real branch divergence. Separately, a shared branch that advanced while containing an already delivered commit was reported as moved.
- Five admissions consumed no local slots and the duplicate target was refused. A simulated bound worker withdrawn before provider dispatch remained held. A whole-spec wait for deployment passed on abandoned status alone. An explicit phase deployment wait did not. No matching open whole-spec deployment incident was established in the CRM sample.

## Structural review

The Bun import scan on the earlier source found 1,033 production TypeScript modules, 5,365 static internal edges and one 16-file circular group. Separating preferredGroups and newTasks broke the cycle in the graph model. Separating worker folder lookup, observation and source identity reduced the modeled dependencies of specific readers. Dispatcher reach grew from 978 to 982 files. Reachability is not runtime cost.

A disposable Bun 1.5 configuration caught the cycle, a clone-only read in crew logic, observation importing launch machinery, and an unscoped wait including an aliased call. The local per-edit change passed a ten-path patch, registered hook command replays and the existing verify gate. This does not prove installation or live host delivery. Recheck the actual branch before porting.

## Council and neighbors

The systems, recovery and operator reviewers agreed on protected revision as a first useful change. Separate the decision, human explanation and retry identity. Preserve ownership, approvals, exact wording, graph constraints, atomic publication and older receipts. Keep one stable name and ship independently useful results.

The earlier fast-spec-operations work introduced shared state and simulation. Fast-and-reliable-workflow improved document publication, named scans, concurrent main writes and durable close. Retain those gains. The two original overseer-recovery phases cover the late handoff and resumed group layout. The wider scope prevents upstream causes and covers remaining cross-spec failures. CRM examples are test inputs only. Keep customer-specific policy outside the plugin.
