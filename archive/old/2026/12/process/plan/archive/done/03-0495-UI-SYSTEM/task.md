One layout system for the whole UI, so that each view, control and message looks and acts in the same way. (owner, 2026-12-24: "harmonize layout systems, look for consitency, improve css and layout options to make the UI consistent with a rigid but composable system", and "It should implement it")

The review of 24 December measured each control in each layout and found 80 faults that stand. Its result is the system of this item: a view fills fixed slots and never places itself, only the files of the kit and of a canvas set layout, size and type, and what comes or changes moves no control. A check counts each place that breaks the system, and a count can only fall. The parts are UI-BASE, UI-PARTS, UI-FRAME and UI-EXECUTE, in this order.

The names of the views, of the groups and of the regions stay. No part changes what a control does.

Built on 2026-12-25 with its last part UI-EXECUTE.
