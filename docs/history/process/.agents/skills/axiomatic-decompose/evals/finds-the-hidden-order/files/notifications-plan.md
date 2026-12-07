# Notifications revamp: plan

## Requirements (agreed with product, 14 Oct)

| FR | Requirement | Acceptance |
|----|-------------|------------|
| FR1 | Render a message in the recipient's language | 12 launch languages, 0 untranslated strings in the release test set |
| FR2 | Deliver a message on the channel that the recipient chose | 99.5 % of messages on the chosen channel |
| FR3 | Show an operator what was sent to whom | every send and every suppressed send is listed within 5 minutes |
| FR4 | Let a product team define a message without a deploy | a new message goes live in under 1 hour |
| FR5 | Stop sending to a recipient who opted out | no send later than 1 minute after the opt-out |
| FR6 | Send a message at the time that it was scheduled for | within 30 seconds of the scheduled time |

## Components and owners

| DP | Component | Team |
|----|-----------|------|
| DP1 | Localisation service | Babel |
| DP2 | Channel router | Courier |
| DP3 | Delivery log | Ledger |
| DP4 | Template store | Forge |
| DP5 | Preference gate | Consent |
| DP6 | Scheduler | Tempo |

## Impact table

The six leads filled this in together. An X means: a change to that component can break that requirement.

|     | DP1 | DP2 | DP3 | DP4 | DP5 | DP6 |
|-----|-----|-----|-----|-----|-----|-----|
| FR1 | X   | 0   | 0   | X   | 0   | 0   |
| FR2 | X   | X   | 0   | 0   | 0   | X   |
| FR3 | 0   | 0   | X   | X   | X   | 0   |
| FR4 | 0   | 0   | 0   | X   | 0   | 0   |
| FR5 | X   | X   | 0   | 0   | X   | 0   |
| FR6 | 0   | 0   | 0   | X   | 0   | X   |

## Open point

Courier and Consent say that the table shows a tangle (marks on both sides of the diagonal) and propose to merge the six teams into two. Forge disagrees.
