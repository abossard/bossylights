---
name: verify-working-software
description: Use when you verify Bossylights or a crew command as a person uses it, with evidence from outside the code.
---

# Verify working software

| Step | Evidence |
|---|---|
| 1. Identify the run | Name the exact commit, the user steps and the expected result. Get the expected result from the issue, approved catalog, fixture file, manual or protocol. Do not use the implementation as the answer. |
| 2. Use the product | Start one real stack in `engine-slot` from a clean copy. Use the browser at desktop and phone widths, or the public input that the controller or window sends. For a crew command, run that command with valid and deliberately broken inputs. For a design, try its written scenarios. |
| 3. Observe | Receive output outside the product. Keep raw bytes and clock samples. Capture and look at each screenshot. Do not read the product source or diff during verification. |
| 4. Repeat | Report planned attempts, passes, failures and missing evidence. Keep failed runs. Timing is a measurement, not a limit. Do not add artificial load or run hardware actions on the owner's behalf. |
| 5. Report | Link the real evidence. State exactly what you did not check. End the report with `Kit changes` and identify what will improve in a separate pull request. |

The current command and its scope are in [Verify one song](../../../docs/agents/verification-night.md). This kit has one automated pad and Blackout journey. It does not certify a whole night. A missing route, missing screenshot review or a test that did not reach its witness is not a pass.

Use the hand table and planted breaks to check the kit itself. Count any later failure that reaches the owner against the kit. The owner's rig uses QLC+ fixture files only. Do not open a QLC+ workspace or require Bossylights to match QLC+.

Remove only the temporary worktree that you created. First stop your own processes and save the report, screenshots and captures outside that worktree. If it has unexpected files or edits, keep it and report its path. Never remove the builder's checkout or the main checkout.
