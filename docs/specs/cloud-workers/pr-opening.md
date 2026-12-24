# PR Opening: Cloud Workers

## Spec state

Suggested split: A = the crew's own rules (1) · B = one worker in the cloud, when asked (2 to 5) · C = a crew fills cloud workers by
itself (7) · D = two shared skills (8). A changes the everyday crew, so it ships before anything that can start a cloud worker. Phase 6
opens no PR and needs B released: `crew start --spec cloud-workers --ship-alone A,B`.

## Pre-PR checks

- [ ] gate: pre-pr
- [ ] PR A and PR B: the existing launch, start, tick and brief tests pass without an edit
