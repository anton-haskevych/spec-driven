# Recovering a refused file handoff

On December 12, two independent disposable projects ran the same private build `b23088ef` of 2.87.0. The installation revision was `sha256:7525131aa35ad8c87823c301129d83eb1ec650fb6d876e8da4b49b9986dad562`. Each had a local bare Git origin, a feature branch, file-backed plans and documents on main. A real native Codex author used the installed package through its private test entry. The first send received an explicit rejection from the bare repository. A separate test covers [a successful send whose acknowledgement went missing](../phase-6/2026-12-12-installed-workflows.md#missing-acknowledgement-after-a-successful-branch-handoff).

## The decision

After the first handoff question the test installed a temporary receiver hook on the bare fixture. It logged proposed branch tips and rejected any transaction including the feature branch. The verified author approved the send. Both branches stayed at their original tips. The claim, session registration, local work, note and saved handoff intent survived unchanged. The controller stopped the refusal only after checking that state.

The same session requested handoff again. It saw the prior rejection, original branch commits, note and a new retry check. A separate reply authorized one more send. The receiver saw exactly two atomic attempts, each covering the same two refs. The retry reused the same feature commit. The generated documentation commit had a different ID and the same file tree as the refused proposal.

## Two outcomes

| Scenario | Feature | Main | What the receiving host observed |
|---|---|---|---|
| Final task complete | `fcf75c7` | `1adc493` | Claude refused to resume the completed phase. |
| Second task still open | `3184f57` | `5c3d305` | A fresh installed Claude process read the approved note, saw the remaining task and stopped before claiming or editing. |

Only the approved progress files and note went to main. No claim or active registration remained after publication. The receiving read left the checkout and remote refs unchanged. All owned test sessions and isolated installations were closed. These trials cover an explicit rejection of both file-backed updates with the original caller still available. An ambiguous outcome, a changed owner or a changed destination still requires reconciliation. They do not authorize public shared writing.

## The board accepted the note before Git rejected the code

A separate joined project used private commit `1475eec1` of 2.88.0 on both installed hosts, revision `sha256:a62d98091e1b32fa60972f1cc765f4a7168718ca34cc61456c57d0cb1a2a0796`. It had a local bare origin and docs on main. The native Codex author resumed a phase, checked one task and committed a sample file. The controller supplied separate fixture confirmations in the same session.

The board accepted the note at `1041ced1`. The receiver rejected the first feature push. Main and the feature stayed at `8201de46`, with the original claim and registration intact. The next question showed the existing note and the exact proposed feature change. Only the separate reply “Yes, retry the feature push” authorized the retry. The bare receiver recorded the same proposed update twice, once rejected and once accepted. Only the feature advanced to `387963cc`. The board's next commit `c50a5060` deleted only the registration. The claim was gone and the note was byte-identical.

Two assumptions in the controller test failed. Saving the note changed the registration's write time and the number of commits ahead. The verified identity and all other fields matched. The installed driver then returned a successful close with the PR verdict. The wrapper expected an additional receipt used in lost-reply recovery. We checked the saved response, actual native turns, bare branch tips, note, session deletion and claim independently without repeating a successful operation. This provides observed installed evidence. The original wrapper still needs a clean rerun on the release candidate.

Fresh Claude displayed the original note and remaining task at orientation without modifying any ref or claiming work. The controller archived both Codex sessions, closed the isolated catalog and removed the scoped installers. This trial used private adapters and controlled test approvals. It did not exercise general public dispatch.

## Corrected retry and the return trip

A new disposable project used private build `98fd2a84` of 2.88.0 on both hosts. Its revision was `sha256:62e4e9a2c8e7d9b71c0a8db9130d1405d95d0039a6dbb7d31d1309b4ec61e429`. A fresh Codex author completed the eight-turn scenario. The controller checked registration identity separately from the timestamp and ahead count. It used the direct close verdict and checked the note and branch tips against the actual bare origin.

1. Codex read the previous note, resumed after approval and checked the first task. The controller committed one sample file in the test checkout.
2. The board accepted note `39af244f`. The bare receiver rejected the feature push and kept the original claim. The author then displayed a new question limited to the feature branch.
3. The new scripted confirmation sent the same commit, `407c45a6`. Main stayed at `49f63428`. Only the session registration was removed after the note. The note stayed byte-identical. Both test callers were archived.
4. A new Claude SDK session resumed the joined phase, verified the first task and recorded the second task with its own identity. The test committed one more local file.
5. After a separate handoff approval, Claude saved the return note at `39f9aac9`. The shared entry validation then refused before the feature push. The receiver log contains only the two Codex attempts. No rejection of Claude's feature or second Claude approval occurred.

The controller retained the local commit, remote claim, registration, board and scoped package evidence in the disposable project. Do not repeat the send or infer release. The reverse test needs a more precise refusal reason and a new marked project. The passing Git fixture alone cannot certify the installed return trip.
