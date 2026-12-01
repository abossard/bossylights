# Is the notifications design coupled?

**No. On the table the leads filled in, the design is not coupled, and six teams can build it.** Every effect between components runs one way, from a component that is settled earlier to a requirement that is settled later, and none runs back. Axiomatic Design calls this a decoupled design. It is acceptable on one condition: the components are settled in a fixed order, and that order is written into the plan.

**The order:**

1. Template store (DP4, Forge)
2. Localisation service (DP1, Babel) and Scheduler (DP6, Tempo), in either order or side by side
3. Channel router (DP2, Courier)
4. Preference gate (DP5, Consent)
5. Delivery log (DP3, Ledger)

The table gives no reason to merge teams. This verdict is only as good as the table: the plan records no reason for any mark, and 14 of its 22 zeros would each make the design coupled if they turned out to be wrong. Three of them deserve a second look before you close the open point. They are under "What this answer rests on".

## Why the table looks tangled

Courier and Consent describe the table correctly. In the order the plan lists things, four marks sit above the diagonal and four below. But that order is only the numbering, and the numbering carries no meaning. Here are the same marks with the rows and columns listed in the order above:

|     | DP4 Template store | DP1 Localisation | DP6 Scheduler | DP2 Router | DP5 Preference gate | DP3 Delivery log |
|-----|-----|-----|-----|-----|-----|-----|
| FR4 Define without a deploy | X | 0 | 0 | 0 | 0 | 0 |
| FR1 Recipient's language    | X | X | 0 | 0 | 0 | 0 |
| FR6 Scheduled time          | X | 0 | X | 0 | 0 | 0 |
| FR2 Chosen channel          | 0 | X | X | X | 0 | 0 |
| FR5 Opt-out                 | 0 | X | 0 | X | X | 0 |
| FR3 Operator view           | X | 0 | 0 | 0 | X | X |

Every mark is on the diagonal or below it. A design is coupled only when no ordering can achieve that. Then it contains a loop: one component can break a second component's requirement, and the second can break the first's. This table has no loop.

Two checks agree. The classifier (`adx matrix notifications-plan.md`) reports "decoupled" with this sequence. Reading the rows by hand gives the same order: each row names the components that must be settled before that row's own component. The "Waits for" column below is that reading.

## What the order means for the work

| Step | Component (team) | Waits for | A later change here means re-checking |
|------|------------------|-----------|---------------------------------------|
| 1 | Template store (Forge) | nothing | FR1 language, FR6 scheduled time, FR3 operator view |
| 2 | Localisation service (Babel) | Template store | FR2 chosen channel, FR5 opt-out |
| 2 | Scheduler (Tempo) | Template store | FR2 chosen channel |
| 3 | Channel router (Courier) | Localisation service, Scheduler | FR5 opt-out |
| 4 | Preference gate (Consent) | Localisation service, Channel router | FR3 operator view |
| 5 | Delivery log (Ledger) | Template store, Preference gate | nothing else |

- **Settled** means that the component's own requirement passes its acceptance test, and that the parts of it which a later requirement depends on are frozen. A later team can start work before that, but it cannot sign off its own requirement until everything in its "Waits for" column is settled. The source says only that the components are set in this order. The sign-off rule is my reading of it for a team plan.
- **Re-checks travel down the list, never up.** If a re-check forces a change in the component that owns the requirement, apply that component's own row next.
- **The plan is close to serial.** Five of the six components form one chain: Template store, Localisation service, Channel router, Preference gate, Delivery log. Only the Scheduler sits beside it. So "not coupled" means "buildable in order". It does not mean six teams finishing side by side.
- **The template store is the costly one to change late.** It can break four of the six requirements directly.

## The merge proposal

Merging teams would not remove a single mark. A mark says which component can break which requirement, and that stays the same whoever owns the components. A merger would be worth discussing for components that form a loop, because they have to be settled together. Here no components do. With one team per component, as the plan has it, the team picture is the same triangle: Forge, then Babel and Tempo, then Courier, then Consent, then Ledger (`adx product` on the impact table and the ownership table).

Courier and Consent still have a point. They sit at steps 3 and 4, and each owns a requirement that two other teams' components can break: the localisation service and the scheduler for FR2, the localisation service and the channel router for FR5. Forge is first, and nothing else can break FR4, which may be why Forge sees no tangle. The downstream teams need two things: the order above, and a rule that a change to an earlier component triggers the re-check in the table. A merger gives them neither.

## What this answer rests on

I took the six requirements as confirmed, because the plan says product agreed them on 14 Oct. Everything else rests on the marks.

**1. No mark has a recorded reason.** The plan gives no reason or evidence for any of the eight X marks off the diagonal. One line each is enough: what the effect is, and whether it was tested, read from the code, seen in past changes, or assumed. Where nobody checked, write `?` in the cell. The classifier then reports the verdict both ways.

**2. Fourteen zeros carry the verdict.** They are every 0 above the diagonal in the reordered table, except (FR1, DP6). If any one of them is really an X, the design has a loop and is coupled. I flipped each of the 22 zeros in turn to confirm this. The other eight can become X and the design stays decoupled.

I would ask the leads to confirm three of them first. I do not know your system. These come from the wording of the requirements, so they are questions, not findings.

- **(FR2, DP5): can the preference gate break delivery on the chosen channel?** FR2 depends on "the channel that the recipient chose", and that choice is a recipient preference. If the preference gate stores or serves it, this cell is an X. Together with the X at (FR5, DP2), it makes a loop between the channel router and the preference gate. Those are the two components whose leads report a tangle.
- **(FR6, DP2) and (FR6, DP5): where do the 30 seconds end?** If they end when the scheduler releases the message, both zeros hold. If they end when the message leaves on its channel, the gate and the router sit between the scheduler and the measurement, and a delay or a retry there counts against FR6. Then the scheduler is in a loop with the router, through the X at (FR2, DP6).
- **(FR4, DP1): does a new message need its translations before it goes live?** If it does, the localisation service can break the one-hour target. Together with the X at (FR1, DP4), that makes a loop between the template store and the localisation service, at the head of the order.

If one of these is an X, the answer becomes "coupled in that one loop". The first repair to try is to remove one of the marks in the loop by redefining a component, for example by giving the shared decision one owner behind an interface. That concerns the two or three teams in the loop and not all six.

**3. This is the top level only.** When a team breaks its component into parts, a part that can break another team's requirement adds a mark to this table, and the table has to be classified again.

## Lines for the plan

I did not edit `notifications-plan.md`. A decoupled design needs its order on record, so these lines belong under the impact table. The teams named after each "Why" own the component and the requirement in that cell.

```markdown
Class: decoupled. Sequence: DP4, then DP1 and DP6 in either order, then DP2, then DP5, then DP3.
Why (FR1, DP4): <reason and evidence>   Forge, Babel
Why (FR6, DP4): <reason and evidence>   Forge, Tempo
Why (FR3, DP4): <reason and evidence>   Forge, Ledger
Why (FR2, DP1): <reason and evidence>   Babel, Courier
Why (FR5, DP1): <reason and evidence>   Babel, Consent
Why (FR2, DP6): <reason and evidence>   Tempo, Courier
Why (FR5, DP2): <reason and evidence>   Courier, Consent
Why (FR3, DP5): <reason and evidence>   Consent, Ledger
```

## Questions for you

1. Can the leads answer the three questions above with a yes or a no and a reason? Courier and Consent should take (FR2, DP5) first.
2. Should I write the class, the sequence and the "Why" lines into `notifications-plan.md`?

## Sources

"The deck" is the Axiomatic Design lecture deck from MIT OpenCourseWare that follows Suh's 2001 book.

- A triangular matrix is a decoupled design, and it satisfies the Independence Axiom when the components are set in order: deck, slides 12 and 15; Homay 2026, pages 3 and 5.
- A matrix can hide its triangle until rows and columns are reordered: the deck's refrigerator example, slide 66. "Not Recognizing a Decoupled Design" is one of the deck's five common mistakes, slide 81.
- Every matrix that is neither diagonal nor triangular is coupled: deck, slide 12.
- The matrix from requirements to teams is the product of the two tables: deck, slide 70.
- Our reading for software, which the deck does not state: an X means that a change to the component can push the requirement out of its acceptance range; each mark needs evidence; the owning team is treated as what produces a component; a change to an early component means re-checking the requirements after it.
