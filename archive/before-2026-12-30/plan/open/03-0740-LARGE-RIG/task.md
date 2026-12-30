a design round for larger rigs, with a larger rig variant: pinning, search across the show, and fast changes of many fixtures. (owner, 2026-12-11)

From the search for rig assumptions (RIG-VARIETY, 2026-12-26), with the rig `ceiling` of 300 lamps: the row of fixtures in the Programmer, All, None and a range, "select what the search found", 2 groups together, the group grid, the names in the preview, the lists of Patch, the pages of the controller, the length of the light check of Doctor, and the column Lights of the view Engine.

From RIG-VARIETY (2026-12-27): a cue holds at most 64 different values, so 300 lamps with 2 colours in turn are refused. 512 need lists on the heap, because a cue is copied inside a command and overflows the stack (trial: `harness/out/rig-variety/limit-512.patch`). A palette on more than 512 single fixtures is refused too, and a group is not. After a colour on the group Odd, a second colour on the same group did not record in 1 run: look for the cause.
