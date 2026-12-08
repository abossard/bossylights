# #632: What one pad check proves

| Question | Planner review of `b49d76cf` |
|---|---|
| Can part A land before the rest of the kit? | Yes. It proves the pad and Blackout rows at two widths. It does not prove a song, all outputs or the night. Keep #632 open. |
| What already fits? | The eight state cells cover both controls while Blackout is on and off. A later release of Blackout distinguishes two states with identical wire bytes. Keep the hand answer separate from packet capture and both separate from the verdict. |
| Who checks the plan? | `ux-review-2` gives the independent explain-back in `crew/reports/632-plan-check.md` (lead, mail 63). The planner keeps the real-time core. The explain-back and the later functional report are different checks. |

## Before part A

| Gap | What the plan needs |
|---|---|
| Starting state | #275 starts with no looks. Write how to prepare the saved look, the 80 RGBW pixels, the output and the Blackout state. Use the public controls, commands or a Bossylights show. Name the source for the presses of one song, their rate, hands and devices. If no such record exists, say so: the pad row is a test journey, not a measured song. Get the missing input through the lead. |
| Timing and repeat count | A receiver can eventually see blue even if the press missed several frames. Keep the frames before and after the input and state what can be ordered on one clock. Report input to the first changed frame. Do not call eventual blue proof of the very next frame, and do not add a wall-clock limit. Set the repeat count per row and width before the run. Report passes, failures and cases with no usable evidence, without dropping a failed try on retry. |
| Who checks the witness? | A Python socket independent of the engine can keep the datagrams. If the kit's own decoder is the only reader, a mistake in its DDP interpretation can survive every run. Name a standards example or saved capture with independently known bytes to test the reader. Keep raw packets and check a sample with an independent reader. Where that is not possible, say what has not been checked. No change of capture privileges. |
| Identity of a run | Part A can run from a clean detached worktree without building part B. Save the product commit, the kit version, the show and hand-table identifiers, each width, run number and capture path. Do not let a previous run or a target build provide its own expected screenshot. |

## Before closing #632

Give every remaining issue requirement a part and evidence. In particular, name sACN and Art-Net as well as DDP and physical DMX. Keep simultaneous inputs, the six-hour run, recovery, skill discovery and update, planted bugs and later escapes. Hardware stays with the owner. The report needs `Kit changes`; a slice that did not exercise a route must not count it as passing.

No new product layer is needed. The plan matrix is decoupled: set the hand answers and external witnesses first, run the journey next, then check what bugs the kit detects. `adx.py matrix` confirms this order. This is a plan review, not a run of the kit.

## Revised plan `a616717c`

The setup, ten attempts per width, clock limits, checks of the packet reader and later parts answer the four findings. One order still hides a result: A4P and A3P both occur before Blackout is lifted. If the engine ignores both taps, the receiver still sees blue on release. The UI could show the intended states anyway.

Use the same eight steps in this order: A1P, A2B, A4P, A3B (expect zero), A1B, A3P, A4B (expect blue), A2P. Each hidden change has its own wire check. The last step returns to rest.
