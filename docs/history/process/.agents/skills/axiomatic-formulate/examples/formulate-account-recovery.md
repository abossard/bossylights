# Worked example: formulating account recovery

A made-up request, taken through the five steps of `axiomatic-formulate`. It shows what gets parked and why the record ends with questions.

<!-- adx frlint: compound, how, range, vague -->

## The request

> Support says that 30 % of our tickets are people who are locked out of their account. As a user I want a "Forgot password" link that emails me a magic link, so that I can get back into my account myself. It has to work with our existing SendGrid account. Links should expire quickly. We cannot have another account takeover like last year.

## Step 1: sort the input

| Sentence | Tag |
|----------|-----|
| "30 % of our tickets are people who are locked out" | need: owners regain access without support |
| "a 'Forgot password' link that emails me a magic link" | means |
| "so that I can get back into my account myself" | need |
| "has to work with our existing SendGrid account" | unknown: a mandate or a habit? |
| "Links should expire quickly" | means (links) with a need behind it: the proof of ownership must not stay valid |
| "We cannot have another account takeover" | need |

## Step 2: a first draft, kept here to show what the tests catch

FR1: Let users reset their password via an emailed magic link
FR2: Expire links quickly and limit attempts

## Step 3: the tests

| Draft | Test that fails | Why |
|-------|-----------------|-----|
| FR1 | Neutral | "via an emailed magic link" is a means. A passkey or a support call could also restore access. |
| FR1 | Level | Resetting a password is itself a means. The need is to get back into the account. |
| FR2 | Single | Expiry and attempt limits are two things. |
| FR2 | Level | Both exist only because links were assumed. They are derived. |
| FR2 | Bounded | "quickly" has no range. |

`adx frlint` asks about the same lines: `how` for "via an emailed magic link", `compound` for "and", `vague` for "quickly", and `range` for the missing bounds.

## Steps 4 and 5: the record

# Problem: account recovery

## Needs
- CA1: "30 % of our tickets are people who are locked out of their account."
- CA2: "so that I can get back into my account myself"
- CA3: "We cannot have another account takeover like last year."

## Essential FRs
Status: proposed

| FR  | Statement | Design range | From | Basis |
|-----|-----------|--------------|------|-------|
| FR1 | Restore access to an account for its owner | 95 % of owners are back in within 5 minutes without contacting support | CA1, CA2 | need stated, range guessed |
| FR2 | Keep everyone but the owner out during recovery | 0 takeovers in the abuse test set; a proof of ownership is valid for at most 15 minutes | CA3 | need stated, range guessed |

Both pass the six tests. Without FR1 nothing is recovered. Without FR2 the feature is a way to take over accounts. Each can be met while the other fails, so they are independent as requirements.

## Constraints
- C1 (input, to confirm): mail goes out through the existing SendGrid account.

## Parked means
- "Forgot password" link: candidate DP for FR1 (how recovery starts).
- Emailed magic link: candidate DP for FR1. Passkeys and one-time codes are other candidates.
- Link expiry, attempt limits: derived FRs under FR2 once a DP for FR1 is chosen.

## Open questions
1. Is SendGrid required, or was it named because it is there? It decides whether C1 exists.
2. Which share of locked-out owners must succeed without support, and how fast? FR1's range is a guess.
3. Does an owner who has also lost access to their mailbox belong in scope? It would add a need that FR1 does not cover.
4. For how long may a proof of ownership stay valid? FR2's range is a guess.

The work stops here until a person confirms or corrects the two FRs.
