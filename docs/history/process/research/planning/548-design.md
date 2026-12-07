# Floor for #548: an sACN output lists each universe that it sends, also to one address

Planner, twenty-fourth session, 3 Dec. Version 1: the facts of the standard are checked against the PDF of E1.31-2025 (an Opus checker read all 40 pages, 3 Dec, 14:10 UTC). The code facts are NOT checked: #547 and #586 change `crates/outputs/src/sacn/discovery.rs` first, so the plan reads the code again after both are on `main`. Decision D128: no text of the standard in the repo, only clause numbers and our own words. Area F, after #586 and before #536 (lead, 3 Dec, 14:15 UTC). `severity:medium` stays: the ticket stops sACN as an output kind (#211), and version 1 needs that kind.

```mermaid
flowchart LR
  M["output A: multicast,<br/>universe 1"] --> LA["list of A: 1"]
  U["output B: one address,<br/>universe 1"] --> LB["list of B: 1<br/>(today: no list)"]
  LA --> G["discovery universe 64214:<br/>239.255.250.214, port 5568"]
  LB --> G
```

## What the standard requires

| Point | In our words | Clause |
|---|---|---|
| The list | a source lists each universe on which it sends data or synchronization packets. It must (shall) | 8.5, 4.3; section 12 says that a source that complies has discovery |
| One address or the group | the text makes no difference. An exception for a universe that goes to one address is not there | 8.5; 9.1 speaks only about how to find an address |
| Order and pages | ascending over the whole list, 2 bytes for each universe, up to 512 in a packet, pages from 0, each packet names the last page | 8.5, 4.3, 8.3, 8.4, Table 4-3 |
| Interval | one full set each 10 s. One more set is permitted when the list changes | 4.3, Appendix A |
| No universe | the source may stop the discovery packets, or send one empty list | 8.4, 8.5, 12.1 |
| A universe whose stream ended | it may stay in the list, but not longer than to the second interval after the end | 12.2 |

ETC leaves a unicast-only universe out (`IS_PART_OF_UNIVERSE_DISCOVERY`, `source_state.c:45` at `92cfafcc`). That is a choice of ETC, not a rule of the standard.

## Decision

| # | Decision | Why |
|---|---|---|
| D1 | We follow the standard and differ from ETC: an output to one address lists its universes | owner order of 3 Dec (lead, mail 269): E1.31-2025 is the one source for all sACN work |
| D2 | The discovery packets of an output to one address go to the discovery group, not to that address | the standard names universe 64214 for discovery (6.2.7, 9.1.1, 9.3). A receiver that looks for sources listens there |
| D3 | A discovery packet that cannot be sent does not change the result of a data frame of the output | a network with no multicast route is the reason why a user types an address |
| D4 | No change: the interval, the order, the pages, "nothing listed, nothing sent", and the time for which a universe that ends stays listed (#546) | the standard permits each as it is |

## Rows

After #547 each sACN output has its own CID and its own list.

| # | Outputs | Expected list | Today |
|---|---|---|---|
| Q1 | A: multicast, universes 1 to 2 | A: 1, 2 | same |
| Q2 | B: one address, universes 1 to 2 | B: 1, 2, sent to the discovery group | no packet |
| Q3 | A: multicast, universe 1. B: one address, universe 1 | A: 1. B: 1 (two CIDs, each list has the universe one time) | A: 1. B: no packet |
| Q4 | B: one address, universes 1 to 2; its route gets shorter and universe 2 leaves | 2 stays while its terminated packets go out, then B: 1. Not later than the second interval after the end | no packet |
| Q5 | B: one address; the output is removed | no packet of B after its last list | same |
| Q6 | only B in the engine, and the send to the discovery group fails | the data frames of B are `Accepted` as before; the failure of the list is not a failure of the output | n/a |

Red on `main` before the fix: Q2, Q3 (the part of B), Q4. Green, they guard: Q1, Q5. Q6 is new.

## Expected answers from outside the code

| Answer | Source |
|---|---|
| the lists of Q1 to Q4 | E1.31-2025, 8.5, 4.3, 12.2 |
| the bytes of a discovery packet | E1.31-2025, Table 4-3 and the example of Appendix B; the doc `docs/design/outputs-sacn.md` matches them (checked) |
| the group address and the port | E1.31-2025, 9.3 and Appendix A: 239.255.250.214, port 5568 |
| a real packet | one capture of the lists, as the plan of #547 does |

## Files

| File | Change |
|---|---|
| `crates/outputs/src/sacn/discovery.rs` | an output to one address stores what it sends in its place, as a multicast output does (on `main`: lines 90-105; read again after #547 and #586) |
| `crates/outputs/src/sacn.rs` | where the device of an output to one address opens its place |
| `crates/outputs/tests/sacn_discovery.rs` | the rows Q1 to Q6 |
| `docs/design/outputs-sacn.md` | the rows "Listed" (line 98) and "Discovery" (line 130) and the text of line 104: the rule with its clause, and that we differ from ETC and why. These rows change in the pull request of #548; there is no docs pull request of its own (lead, 3 Dec). The row "Rate" (line 122) and one sentence of the row "Reroute" (line 128) belong to #536 |

No new crate, no new file. One slice.

## Risks

| # | Risk | What the plan does |
|---|---|---|
| R1 | An engine with only outputs to one address now sends multicast packets each 10 s. A network can refuse them | D3 and row Q6. The plan says on which interface the discovery socket sends |
| R2 | The code facts are from `main` before #547 and #586 | the plan reads `discovery.rs` again and names the lines |
| R3 | sACN is no output kind of the app today (#211), so no user can reach this defect now | the tests use the opener of a test, as #547 does |
