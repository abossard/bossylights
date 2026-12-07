---
id: solution-neutral
type: heuristic
title: Solution-neutral
summary: State an FR as what must be achieved, with no hint of how. The paper holds that full neutrality is reachable only for the essential FRs.
sources: suh-ch10 s28; homay-2026 p1 p8 p9 p10
skills: axiomatic-formulate
---

Slide 28 asks: "What are the FRs of a face seal that must isolate the lubricated section from the abrasives of the external environment?" It answers: "There are many FRs. They must be defined in a solution neutral environment." The case is in [the face seal example](ex-face-seal.md).

An FR is solution-neutral when it says what the design must achieve and names no means. The paper puts it this way: essential FRs "should describe what the system must achieve, not how it will be realized. Violating this principle introduces premature design decisions and undermines the axiomatic design process from the outset." (page 8) On page 1 it calls a solution-neutral environment for the formulation "a must".

**Check.** Read the FR and ask whether two quite different designs could both satisfy it. If the statement names a technology, a component or a medium, that part is a design choice. Move it to the [design parameters](design-parameter.md).

The paper's own example of failing the check is "receive a call over electromagnetic waves" (page 10). The transmission medium is a design choice, and the FR is "receive a call". See [how in what](how-in-what.md) and [the phone example](ex-phone.md).

**Limit.** The paper notes that Suh asks for solution-neutral FRs at all levels, and then argues that complete neutrality "is feasible only for the essential FRs" (page 9). Once [zigzagging](zigzagging.md) begins, each [derived FR](derived-fr.md) is conditioned by the DPs chosen above it and by the [system constraints](system-constraint.md) that those DPs bring.

The paper allows one exception: the design stays effectively uncoupled across levels, or the DPs chosen at the higher level do not constrain or alter the FRs below (page 9).

## Links

- fixes: [how in what](how-in-what.md), [premature detail](premature-detail.md)
- requires: [functional requirement](functional-requirement.md)
- part-of: [problem formulation](problem-formulation.md)
