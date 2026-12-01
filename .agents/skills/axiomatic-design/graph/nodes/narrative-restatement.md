---
id: narrative-restatement
type: pitfall
title: Pitfall: one coarse FR that repeats the customer's story
summary: Abstraction pushed too far gives a single FR that only rephrases the need. The need must be decomposed into independent functions, not restated.
sources: homay-2026 p11
skills: axiomatic-formulate
---

Abstract thinking helps problem formulation, and it can be taken too far. The paper describes the result (page 11): pushing abstraction too far in the functional domain "could hinder the decomposition of business needs into independent essential FRs and instead produce an overly coarse single FR that merely restates the business narrative or mixes the 'what' with the 'how' in terms of the business domain vs functional domain."

The paper then states what the designer is supposed to do. The goal is not to rephrase the [customer attributes](customer-attribute.md). The goal is to decompose them into independent FRs at an appropriate level and to defer the details to later stages.

**The paper's example.** The customer needs a flying object. The objective is not to restate this need in the functional domain. It is to decompose the need into a set of essential FRs such as lift, thrust and maneuver. In the paper's words, these FRs "can explain the 'how' in terms of the 'what' in the business domain". See [flying object](ex-flying-object.md).

**How to notice it.** The list of FRs has one entry, or its entries read like the sentences of the customer. This check is our wording. The paper gives the pitfall and the example and no test.

The opposite error is to be too concrete: [premature detail](premature-detail.md). The measure for both is the [right level of abstraction](abstraction-level.md).

## Links

- contrasts-with: [premature detail](premature-detail.md)
