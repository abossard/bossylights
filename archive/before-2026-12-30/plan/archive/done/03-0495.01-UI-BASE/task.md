One base for the text, the sizes and the spaces, and the check that counts the faults. (one work item)

Use `@UI-BASE` on each test. Add the tag of each part that the test covers.

`@UI-BASE` Each text of the desk shows in one of the 2 fonts of the desk and in one of 4 sizes. Fields and buttons have one box model and one height. A fader gets shorter before it leaves its cell. Text on a filled control can be read. The browser test reads the font and the size of each text in each layout of the desk, and compares them with the tokens. The DMX output stays the same. The source check `check-ui` runs in `npm run test:checks`: it counts the places that break the system, with one number for each rule, and fails when a number rises. Its own test plants one fault for each rule.
