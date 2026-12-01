# Is the notifications design coupled?

**No.** Taking the impact table as the leads filled it in, the design is not coupled, and the table gives no reason to merge teams. It is decoupled: there are dependencies between the components, but they all run one way. Six teams can keep their six components, provided the components are settled in this order.

| Step | Component | Team | Needs settled first | If it changes after it is settled, these teams re-check |
|------|-----------|------|---------------------|---------------------------------------------------------|
| 1 | Template store (DP4) | Forge | nothing | Babel (FR1), Tempo (FR6), Ledger (FR3) |
| 2 | Localisation service (DP1) | Babel | Template store | Courier (FR2), Consent (FR5) |
| 2 | Scheduler (DP6) | Tempo | Template store | Courier (FR2) |
| 3 | Channel router (DP2) | Courier | Localisation service, Scheduler | Consent (FR5) |
| 4 | Preference gate (DP5) | Consent | Localisation service, Channel router | Ledger (FR3) |
| 5 | Delivery log (DP3) | Ledger | Template store, Preference gate | nobody |

Each component is settled against the requirement with the same number. The two step-2 components do not affect each other's requirement, so they can be settled in parallel or in either order. Apart from that, this is the only order the table allows.

By "settled" I mean that the decisions other teams depend on are fixed, not that the component is finished. The teams can work at the same time, but each can only settle after the components it needs.

## Why the table is not a tangle

Courier and Consent are right that the table as written has marks on both sides of the diagonal. That comes from the order in which the rows and columns happen to be listed, and that order is arbitrary. A design is coupled only when no ordering puts every mark on one side of the diagonal. That happens when there is a loop: one component can break a second component's requirement, and the second can break the first's, directly or through other components. This table has no loop.

Here is the same table with the rows and columns in the order above. No mark has been added or removed.

|     | DP4 | DP1 | DP6 | DP2 | DP5 | DP3 |
|-----|-----|-----|-----|-----|-----|-----|
| FR4 | X   | 0   | 0   | 0   | 0   | 0   |
| FR1 | X   | X   | 0   | 0   | 0   | 0   |
| FR6 | X   | 0   | X   | 0   | 0   | 0   |
| FR2 | 0   | X   | X   | X   | 0   | 0   |
| FR5 | 0   | X   | 0   | X   | X   | 0   |
| FR3 | X   | 0   | 0   | 0   | X   | X   |

All 14 marks are on or below the diagonal. Each component affects its own requirement and the requirements of components settled after it, never one settled before it.

## What the two leads have right

The design is not independent either. 8 of the 14 marks are off the diagonal, so the order matters. If the six teams settle their components in any other order, they will get the rework that Courier and Consent expect: a team meets its requirement, then a component that should have been settled earlier changes and breaks it.

The remedy for that is sequencing and change control, not a merge:

- Settle the components in the order above.
- When a settled component changes, the teams in the last column of the first table re-check their requirement. If a re-check makes one of those teams change its own component, the teams on its row re-check in turn.

Two consequences for the schedule:

- Forge goes first, and a late change to the Template store is the most expensive change in the plan. It can break three other teams' requirements directly, and through them it can reach every other component.
- The chain is five steps long for six components. A late decision at any step delays every step after it. Ledger settles last and waits on both Forge and Consent.

## Check this before you rely on the answer

The verdict depends on the blanks as much as on the marks. The rule is that no component may affect the requirement of a component settled before it. In the reordered table, every 0 above the diagonal has to be a real 0. (The one exception is FR1 against DP6: a mark there would only put the Scheduler ahead of the Localisation service.) A single missed mark in any of the other 14 cells creates a loop.

The blank I would question is FR2 against the Preference gate (DP5). FR2 is "deliver on the channel that the recipient chose". If the recipient's channel choice is stored or served by the Preference gate, then a change to the gate can break FR2 and that cell is an X. The table already says that the Channel router can break FR5. With both marks, the Channel router and the Preference gate form a loop, and it sits between the two teams that raised the objection. I am inferring this from the component names; the plan does not say where the channel choice lives.

If that mark belongs in the table, those two components have to be settled together, by one team or in one joint design, or the design has to change so that one of the two marks goes away. The rest of the order stands: Template store, then Localisation service and Scheduler, then Channel router with Preference gate, then Delivery log. That would be a case for joining two teams, not for merging six into two.

The question to put to Courier and Consent: which blank cell do they think should be a mark? If they can name one above the diagonal in the reordered table, the answer changes for the components in that loop. If they cannot, the table they signed says the design can be built with six teams.
