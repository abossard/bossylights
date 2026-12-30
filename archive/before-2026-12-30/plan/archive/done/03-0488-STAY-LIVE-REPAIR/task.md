Repair the smaller faults of STAY-LIVE. (one work item)

Use `@STAY-LIVE-REPAIR` on each test. The source is a review that only read the code, so check each point first. (D3, lead 24, 2026-12-23)

- Presses while the page loads again and again set the count of faults back (`ui/src/stay.ts`), so the button that stops the loop never comes. Count a press only after the desk has a picture, and no repeat of a held key.
- Execute can stay without a function after "Show view again", because its page and its tool stay. End the tool. If it fails again directly after that press, show Page 1.
- The lock file of the engine is in `/tmp` and follows a link of another user, and the engine then empties the file behind it (`crates/engine-server/src/main.rs`). Put it into a fixed folder of the user.
- The layout jumps back when the operator already pressed another layout.
- The text "The output continues." can be false when the engine is gone too.
- A test proves that a press sets the count back, and that a chase continues while no page is there.

`@COVERED-WINDOW` macOS gives a window that is fully covered almost no processor time (A 219). Measure in the real app how long the desk needs to be current after VirtualDJ covered it, at high load too. If the operator sees an old state or waits, repair it.
