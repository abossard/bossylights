# Worked example: reviewing a retry policy

A made-up review, in the shape that `axiomatic-review` returns. The complaint: "every time we tune the retries for checkout, something else breaks."

<!-- adx matrix: coupled, decoupled -->

## 1. FRs and DPs

The client that calls the inventory service has two settings, `MAX_RETRIES = 5` and `BACKOFF_BASE_MS = 200` (`client/retry.py:8-9`).

| FR | Found in | DP that people change |
|----|----------|-----------------------|
| FR1 Give the caller an answer or an error (within 2 s) | stated: `docs/slo.md:12` | both settings |
| FR2 Add little load to a failing inventory service (at most 20 % extra requests) | stated: postmortem `docs/incidents/2026-03.md:40` | both settings |
| FR3 Hide a transient failure from the caller (99 % of calls succeed while 5 % of attempts fail) | inferred from `tests/test_retry.py:31` | both settings |

## 2. The matrix as found

|     | MAX_RETRIES | BACKOFF_BASE_MS |
|-----|-------------|-----------------|
| FR1 | X           | X               |
| FR2 | X           | X               |
| FR3 | X           | X               |

Evidence, all `read` from `client/retry.py:22-41`: the loop sleeps `BACKOFF_BASE_MS * 2**attempt` up to `MAX_RETRIES` times, so the total wait (FR1), the number of extra requests (FR2) and the chance that one attempt succeeds (FR3) each depend on both settings. `history`: four commits in a year changed one of the two settings, and each names a different FR as its reason.

```
Matrix 1: 2. The matrix as found, 3 FRs x 2 DPs
  class     coupled (violates the Independence Axiom)
  why       2 DPs for 3 FRs. Fewer DPs than FRs always gives a coupled design (Theorem 1).
```

## 3. Mistakes that apply

- Too few DPs: three FRs, two settings. No tuning of two numbers can set three requirements.
- Symptom treated, cause left: each past commit moved one number to cure the latest incident. FR2 was first written down in a postmortem.

## 4. Proposed repair

Give each FR a DP of its own, chosen so that it speaks the FR's language.

| FR | New DP |
|----|--------|
| FR1 | DP1 Deadline for the whole call: stop and return an error at 2 s, however many attempts were made |
| FR2 | DP2 Retry budget: retries may be at most 20 % of the requests sent in the last 10 s |
| FR3 | DP3 Backoff schedule with jitter, used inside the deadline and the budget |

|     | DP1 | DP2 | DP3 |
|-----|-----|-----|-----|
| FR1 | X   | 0   | 0   |
| FR2 | 0   | X   | 0   |
| FR3 | X   | X   | X   |

```
Matrix 2: 4. Proposed repair, 3 FRs x 3 DPs
  class     decoupled (satisfies the Independence Axiom when the DPs are set in sequence)
  sequence  1. DP1, DP2   2. DP3
```

The deadline alone decides FR1, and the budget alone decides FR2. The backoff schedule is tuned last, inside the other two, and changing it can no longer break them. The two old settings disappear into DP3.

Handed over: the budget is state that every call shares, so `simplicity-review` should look at who owns it and how concurrent calls update it.

## 5. What stays uncertain

- FR3 and its range are inferred from one test. The owner of the checkout should confirm them.
- Whether 20 % is the right bound for FR2 comes from one postmortem.
- The other callers of the inventory service were not examined.
