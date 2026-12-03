# Phase 1, round 2: DRAFT of the answers (#519)

**Not the answer page yet.** The author stopped at the context limit of 220k. The reference has a fix for each of the 26 breaks. The answers, their scenarios and the changes of `semantics.md` are not written. The next author makes this file the answer page, in the form of `phase-1-round-1.md`.

Report: `crew/reports/519-p1-r2-astra.md`, GPT 6.2 Astra on `09f64acf`. 26 rows, counted against the verdict. Each of the 26 failed on `a604e7d3` as the report says.

## State of the code

| Check | Result |
|---|---|
| `cargo build --all-targets` in `reference/` | builds, no warning |
| `tests/old_engine_mix.rs` (20,000 cases), `old_engine_clock.rs`, `sound.rs`, `who_wins.rs`, `round1.rs` | pass |
| `tests/page.rs` | **2 fail, for a known reason.** `semantics.md`, scenario 3: `(sent (100 a) ...)` is now 5000, because the arrival of a queue stays from wake to wake (B06). `phase-1-round-1.md`, scenario 14: `(memory 2 1195742)` is now 1197930, because `let` counts 1 (B19). Scenario 5 of the page will fail next at `(prepare-refused read v4 ...)`: that check is gone (B09) |
| The 26 cases of the breaker | each one gives the corrected result, or is refused at load by the new rule. B03, B21 and B22 need the new words `(owes port value)`, `(trace ...)` and `(receipts ...)` in the scenario |

## Next

1. Correct the three scenario lines above. For a late entry in scenario 3, use a second queue.
2. Write one answer and one scenario for each break in this file. Add this file to `tests/page.rs`.
3. Add `tests/round2.rs`: 524,288 fields with an offer for the last one (B13), `machine::matches` (B23), and a generated test of L2 with no late entry.
4. Change `semantics.md`: parts B (`shown`, `let` counts 1), P (`space` first, reserved names, `raw` with `dimmed`, the field type), M (steps 2, 5, 6), F (one order, places, arrival, owed releases, patterns, the trace, `late`), S (S2 to S6, the field map, receipts, the work of a swap), C, L (L2, L7), X.
5. Change `contract.md`: K4 (an empty bundle takes one place), N1 and N5 (the order of matched methods), K5 (receipt), and the rows Q9 and Q10, which still say "open".
6. Commit, push, and mail the lead the sha.

## The design of each fix

## Machine (machine.rs), part F and S
- EVENT ORDER (B01 B02 B24): one order (time, place of queue, serial) for admissions (at arrival) and runs (at effective time).
  Scheduled bundle = 2 events: admit at arrival (typed check vs program in force then; refused -> no place), run at tag.
  Swap checks the store as it is at the swap event (held, not yet run, incl. due later in this wake). A held bundle always runs.
- B04: a bundle takes max(1, items) places, in a wake and in the store. swap bound store part: places x (2 + largest port).
- B06: arrival floor of each queue is machine state, kept across wakes.
- B07: L2 stated for no late entry. late = an entry instant with at > sent. count `late`, in trace. Not delayed (N7).
- B08: `shown` = frame time of last frame (0 before first). Program reads it; only engine program does (settle ends as tick.rs settle()). L2 exception like `wake`.
- B03: item can carry `(owes port value)`: the release the adapter will send. Machine keeps owed list (queue, port, value);
  press refused if program refuses the release; swap refused (S2) when new program refuses an owed release; an equal item of that queue discharges it.
- B12: old program's `each` runs before a swap only if it ran an instant or made a frame since installed (not `fresh`). Contract stop cond 3: no step between.
- B21: trace records for held / refused-* / late with queue, serial, stamp, tag, part. `(order)` `(sent)` stay = instants only; new `(trace (queue serial what) ...)`.
- B22: report = (receipt, token, word), receipt = serial of program queue (publish returns it).
- B23: item port may be an OSC pattern (* ? [] {}): expanded at admission vs ports of program in force, byte order of names, whole or refused; no match = refused.
- B25: reserved port names: frame swap held late refused-* + at sent wake shown.
- B20: prepare(old,to,map,token,places) gives full bound + work = bound x (1 + Z); runner prints it; LAW check.
- B09: same cell, old type not within new: value that fits is KEPT; else (convert a). Drop the textual "reads (old ..)" check.
- B10: Type::Field(F) only inside patch type `offer`. Only a number known at load (singleton int) or a field got from an offer is within it.
  Swap map part `(fields (old new|gone) ...)`; default identity when old < F_new, else must be listed. Kept cells, (old ..) reads, held items, owed: translated; gone -> offer becomes gap.
- B13: field numbers to 4,294,967,295; test 524,288 fields. mix step 5 must not be O(n^2).
## Patch / Mixer (program.rs, mix.rs), part P and M
- B11 B18: raw = (variant (free) (held (rec (channel (int 0 n-1)) (byte))) (dimmed (rec (slot (int 2 7)) (byte)))). dimmed on a control channel that is not patched does nothing. Patch text keeps (channel n+k ..).
- B14: Identify writes a channel only when EACH field that has it has the mark.
- B15: blackout true -> no Identify at all (channel-model.md: "Blackout always does" hide it).
- B16: step 5 reads a snapshot of bytes after step 4; each channel takes the result of the FIRST field (by number) that has it, also when that field follows nothing.
- B17: step 2 two stages per channel: (A) greatest rank; (B) per field: winner by (field distance if highest, order, lower source, lower offer);
  (C) across fields: (|byte - dark| of this channel if that field is highest else 0, order, lower source, lower offer). Total, order independent.
- B26: (space n) must be the first part. B19: `let` counts 1 (expr + stmt); measure peak of live named values, LAW vs work.
## Notes of breaker: contract.md Q9/Q10 rows still "open" -> closed (lead 3 Dec, A and A). semantics O4 is closed already at a604e7d3.
Severity: blocker B01 B02 B03 B04 B08 B11 B13 B14 (8); minor B25 B26 (2); major the other 16.
