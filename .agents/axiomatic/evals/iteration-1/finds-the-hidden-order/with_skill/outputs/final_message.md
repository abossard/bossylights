**The design is not coupled.** On the leads' table, every effect between components runs one way. Six teams can build it, as long as the components are settled in this order:

1. Template store (Forge)
2. Localisation service (Babel) and Scheduler (Tempo), in either order or side by side
3. Channel router (Courier)
4. Preference gate (Consent)
5. Delivery log (Ledger)

The table looks tangled only because of the order it is numbered in. With the rows and columns listed in the order above, every mark sits on or below the diagonal, so there is no loop. The classifier from the skill's toolkit and a check by hand both give this result. Nothing in the table calls for a merger: merging teams would not remove a single mark.

Two things to know before you close the open point:

- **It is buildable in order, not side by side.** Five of the six components form one chain, and only the Scheduler sits beside it. The template store can break four of the six requirements, so a late change there costs the most.
- **The verdict depends on the zeros.** The plan gives no reason for any mark, and 14 of the 22 zeros would each make the design coupled if they were wrong. The one to check first is (FR2, DP5). If the preference gate holds the recipient's channel choice, the channel router and the preference gate form a real loop, and those are the two teams that report a tangle.

Questions for you:

1. Can the leads confirm three zeros with a yes or a no and a reason?
   - (FR2, DP5): can the preference gate break delivery on the chosen channel?
   - (FR6, DP2) and (FR6, DP5): do the 30 seconds end when the scheduler releases the message, or when the message leaves on its channel?
   - (FR4, DP1): does a new message need its translations before it goes live?
2. Should I write the class, the order and a reason line for each off-diagonal mark into the plan? I left `notifications-plan.md` unchanged.

Files:

- /tmp/claude-0/-home-user/71edb29e-c92d-5604-8c35-544a5e20d011/scratchpad/evalruns/iteration-1/finds-the-hidden-order/with_skill/work/answer.md holds the full answer: the reordered table, what each team waits for, what a later change means re-checking, and the lines to paste into the plan.
- /tmp/claude-0/-home-user/71edb29e-c92d-5604-8c35-544a5e20d011/scratchpad/evalruns/iteration-1/finds-the-hidden-order/with_skill/work/teams-matrix.md is the ownership table written as a matrix. I added it to check the team picture.
