# Worked example: decomposing a documentation search

A made-up design, taken through the steps of `axiomatic-decompose` over two levels. It shows a decoupled level, a system constraint, and the upward check that adds a mark to the parent matrix.

<!-- adx matrix: decoupled, decoupled, decoupled -->

# Design: documentation search

Essential FRs confirmed by the docs team lead. Input constraint C1: the search runs inside the existing docs server, with no new service to operate.

## Level 1

| FR | DP |
|----|----|
| FR1 Return the pages that answer a query (the right page is in the top 5 for 90 % of the 200 test queries) | DP1 Ranking function over title, headings and body |
| FR2 Show a published change in the results (within 5 minutes) | DP2 Indexer that runs on each publish |
| FR3 Answer a query without a noticeable wait (p95 under 200 ms) | DP3 Inverted index held in memory |

|     | DP1 | DP2 | DP3 |
|-----|-----|-----|-----|
| FR1 | X   | 0   | 0   |
| FR2 | 0   | X   | 0   |
| FR3 | X   | 0   | X   |

Class: decoupled. Sequence: DP1 and DP2 in either order, then DP3.

Why (FR3, DP1): a ranking function that scores more fields takes longer for each query, so the index has to be sized after the ranking is fixed. Evidence: guess from the algorithm, to be measured.

System constraints: C2 (from DP3): the whole index fits in the memory of the docs server, 2 GB. C3 (from DP1): the index stores title, headings and body as separate fields.

FR1 and FR3 need no further design decisions at this level of detail. FR2 does.

## Level 2 under FR2 / DP2

Now that an indexer on each publish is chosen, what must it do?

| FR | DP |
|----|----|
| FR2.1 Notice a published change (within 1 minute) | DP2.1 Publish hook of the docs build |
| FR2.2 Rebuild the index entries of the changed page (within 3 minutes) | DP2.2 One index segment per page |
| FR2.3 Switch queries to the new entries (0 failed queries during a switch) | DP2.3 Atomic swap of the segment pointer |

|       | DP2.1 | DP2.2 | DP2.3 |
|-------|-------|-------|-------|
| FR2.1 | X     | 0     | 0     |
| FR2.2 | 0     | X     | 0     |
| FR2.3 | 0     | X     | X     |

Class: decoupled. Sequence: DP2.1 and DP2.2 in either order, then DP2.3.

Why (FR2.3, DP2.2): the swap replaces whole segments, so its design depends on how large a segment is.

## Check upward

DP2.2 puts one segment per page into the index. A query then reads many small segments, which affects FR3, the wait for an answer. That effect crosses from the branch of FR2 into FR3, so the level 1 matrix needs an X at (FR3, DP2).

|     | DP1 | DP2 | DP3 |
|-----|-----|-----|-----|
| FR1 | X   | 0   | 0   |
| FR2 | 0   | X   | 0   |
| FR3 | X   | X   | X   |

Class: still decoupled, with the same sequence. The record now says why DP3 comes last: both the ranking function and the segment layout must be fixed before the index is sized and measured against 200 ms.

Had the new mark been at (FR2, DP3) instead, FR2 and FR3 would form a loop, and step 5 would apply: find what causes one of the two effects and redefine a DP so that it goes away.
