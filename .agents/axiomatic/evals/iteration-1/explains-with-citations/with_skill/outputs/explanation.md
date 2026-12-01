# Uncoupled, decoupled, coupled, and "essential FR"

## The short answer

Uncoupled, decoupled, coupled and "essential FR" are terms of Axiomatic Design, a design theory by Nam P. Suh. The theory sorts a design into three classes, and the ranking differs from the one you remembered.

| Class | Verdict in the theory |
|-------|-----------------------|
| Uncoupled | The best class. It passes the first axiom without any condition. |
| Decoupled | Acceptable. It passes the first axiom when its design choices are set in one fixed order. |
| Coupled | The bad one. It violates the first axiom. |

So "decoupled, not coupled" is a correct use of the terms, and a decoupled design does pass. Uncoupled is not the bad one. It is one step better than decoupled. "So it's fine" holds under conditions that the sources spell out. They are listed under [Conditions that come with a decoupled design](#conditions-that-come-with-a-decoupled-design).

An essential FR is a functional requirement on the first level of a design. It comes straight from the needs, before any solution is chosen. The name is from a 2026 paper by Aydin Homay.

## How to read the citations

| Marker | Means |
|--------|-------|
| "deck, slide N" | "Chapter 10, Introduction to Axiomatic Design", an 81-slide lecture deck from MIT OpenCourseWare that draws on Suh's 2001 book. |
| "Homay 2026, page N" | Aydin Homay, "A Deep Dive into Axiomatic Design, Part I: Problem Formulation", arXiv:2605.25735v1. |
| "Our reading" | The reading of the theory for software that the bossycode repository adds. It is in neither source. |
| "My remark" | A statement of mine that is in neither source and not in the repository's notes. |

I worked from the bossycode repository's notes on the two sources, which give a slide or a page for each statement. I did not open the two PDFs or Suh's books. Check a quotation against the original before you rely on its exact wording.

The three drawings are SVG files that sit next to this file. Keep them together when you move it.

## Three terms that the classes rest on

- **Functional requirement (FR).** The deck's short form is "what we want to achieve" (slide 14). The FRs are "a minimum set of independent requirements that completely characterizes the functional needs of the product" (deck, slide 6).
- **Design parameter (DP).** The "how" by which the FRs are achieved (deck, slide 14). A DP is chosen for an FR. In the deck's trees of FRs and DPs every FR has a DP of its own (slide 57).
- **Design matrix.** The table that records which DP affects which FR (deck, slides 10 to 12). It has one row for each FR and one column for each DP. The deck writes X where the DP affects the FR and 0 where it does not (slides 15 and 66).

The first axiom, the Independence Axiom, reads: "Maintain the independence of the functional requirements (FRs)." (deck, slide 8) The FRs are independent when they are written down: "By definition, each FR is independent of every other FR at the time the FRs are established." (deck, slide 6) The axiom asks that the chosen DPs keep them independent.

The three classes are the three patterns that the matrix can have (deck, slides 12 and 15).

## The three classes

![Three design matrices with FR rows and DP columns: uncoupled, decoupled and coupled](matrix-forms.svg)

*Redrawn by the bossycode repository from slides 12, 15 and 22 of the deck. The coupled example is equation 3 of Homay 2026, page 5. The cell colours and the legend are the repository's.*

The same three matrices as tables:

**Uncoupled** (deck, slide 12, equation 1.4)

|     | DP1 | DP2 | DP3 |
|-----|-----|-----|-----|
| FR1 | X   | 0   | 0   |
| FR2 | 0   | X   | 0   |
| FR3 | 0   | 0   | X   |

**Decoupled** (deck, slide 12, equation 1.5)

|     | DP1 | DP2 | DP3 |
|-----|-----|-----|-----|
| FR1 | X   | 0   | 0   |
| FR2 | X   | X   | 0   |
| FR3 | X   | X   | X   |

**Coupled** (Homay 2026, page 5, equation 3)

|     | DP1 | DP2 | DP3 |
|-----|-----|-----|-----|
| FR1 | X   | X   | 0   |
| FR2 | X   | X   | X   |
| FR3 | 0   | X   | X   |

### Uncoupled: a diagonal matrix

Each FR is satisfied by one DP, and no DP touches a second FR (deck, slide 12). A designer can change any FR through its own DP, at any time and in any order, and no other FR moves (deck, slide 22). An uncoupled design satisfies the Independence Axiom without any condition.

### Decoupled: a triangular matrix

DP1 affects all three FRs, DP2 affects FR2 and FR3, and DP3 affects only FR3 (deck, slide 12). The FRs can still be met one at a time if the designer keeps to one order: set DP1 for FR1, then set DP2 for FR2 with DP1 held, then set DP3 for FR3 (deck, slide 22).

A decoupled design satisfies the Independence Axiom. The paper says that the axiom "ensures that the design is either uncoupled or decoupled" (Homay 2026, page 3). Either triangle counts. The deck draws the lower triangle and the paper draws the upper one (Homay 2026, page 5).

### Coupled: every other matrix

The deck defines the coupled design by exclusion: "All other design matrices" (slide 12). The paper has the same rule. A diagonal matrix is uncoupled, a triangular one is decoupled, and "otherwise, the design is coupled" (Homay 2026, page 5).

In a coupled design no order of setting the DPs meets the FRs one after another. The deck draws the result on slide 21. The adjustment that brings FR1 into its accepted range pushes FR2 out of its own.

![Two plots: fixing FR1 moves the delivered values of FR2 out of their accepted band](coupling-range.svg)

*Slide 21 of the deck, redrawn by the bossycode repository. In each plot the band is the design range, the values of the FR that are accepted, and the curve is the system range, the values that the design delivers. The deck marks the movement with arrows and does not explain them in words. The reading in the drawing is the repository's, and it agrees with the title of slide 22.*

The deck names one sure cause: "When the number of design parameters is less than the number of functional requirements, we always have a coupled design. This is stated as Theorem 1." (deck, slide 71)

The deck's example of a coupled design is the conventional electrical connector: "It violates the Independence Axiom ... It is a coupled design." (deck, slide 23) The deck does not list the FRs and DPs of the connector, so it does not show which FRs disturb each other.

## Why the words mislead (my remark)

This section is mine. Neither source discusses it.

In everyday software talk "decoupled" is praise for parts that do not affect each other, and "uncoupled" is hardly used. It is natural to take decoupled for the top class. In Suh's terms the top class is uncoupled. Decoupled is the case in which some design choices still affect requirements other than their own, but only in one direction, so that an order of work absorbs the effect.

When someone uses the word in Suh's sense, read "decoupled" as "one-way dependencies, with an order" and not as "independent".

## Conditions that come with a decoupled design

A decoupled design passes the first axiom. Five things come with that verdict.

1. **The order is part of the design** (deck, slide 22). Read it from the triangle: start with the FR whose row has a single X, then go down row by row (deck, slides 12 and 22). The matrix also shows what a later change costs. A change to DP1 can move FR2 and FR3, so DP2 and DP3 must be set again. A change to DP3 moves nothing else. A team that sets the DPs in an order that the matrix does not allow disturbs an FR that was already met. Our reading adds a rule: write the order down.

2. **It is less robust than an uncoupled design.** Slide 22 of the deck has the title "Coupling decreases the design range and thus robustness!!" and these formulas:

   ```
   Uncoupled                  Decoupled
   ΔDP1 = ΔFR1 / A11          ΔDP1 = ΔFR1 / A11
   ΔDP2 = ΔFR2 / A22          ΔDP2 = (ΔFR2 − |A21·ΔDP1|) / A22
   ΔDP3 = ΔFR3 / A33          ΔDP3 = (ΔFR3 − |A31·ΔDP1| − |A32·ΔDP2|) / A33
   ```

   The slide prints the formulas without comment. Read with the title, ΔFR is the variation that an FR allows and ΔDP is the variation that its DP may then have. In the uncoupled design the whole allowance of FR2 is available to DP2. In the decoupled design the variation of DP1 already uses up the part |A21·ΔDP1|, and DP2 gets what is left. Each X off the diagonal takes another part. Of two designs that both pass, the uncoupled one is the more robust.

3. **The class belongs to a matrix, and there is one on every level.** The paper asks the designer to write the design equation "at each level" of the decomposition, "to ensure the Independence Axiom is satisfied" (Homay 2026, page 4). The refrigerator below is uncoupled on its first level and decoupled on its second. "Our design is decoupled" is a claim about one written matrix, so ask which one.

4. **Reorder before the verdict.** The order in which FRs and DPs are written carries no meaning. A matrix that looks coupled can show a triangle after its rows and columns are moved (deck, slide 66). The deck lists "Not Recognizing a Decoupled Design" among its five common mistakes (slide 81). The check works in the other direction too. When no reordering gives a triangle, the design is coupled.

5. **The first axiom is the first test, not the last.** The second axiom reads: "Minimize the information content of the design." (deck, slide 8) It ranks the designs that pass the first. In the paper's words it "chooses the best design (i.e., the design with the highest probability of success) among candidate designs (i.e., sets of DPs)" (Homay 2026, page 3).

## The deck's worked example: a refrigerator

The example runs over slides 59 to 68 of the deck.

**First level: uncoupled** (slides 59 and 60). FR1 is to freeze food for long-term preservation, and DP1 is the freezer section. FR2 is to keep food cold for short-term preservation, and DP2 is the chiller section.

|     | DP1 | DP2 |
|-----|-----|-----|
| FR1 | X   | 0   |
| FR2 | 0   | X   |

**Second level, freezer: decoupled** (slides 61, 62 and 66). With DP1 chosen, the deck decomposes FR1 and picks one DP for each child.

| FR | DP |
|----|----|
| FR11: control the temperature of the freezer section within -18 C plus or minus 2 C | DP11: a sensor and compressor system that switches the compressor on and off |
| FR12: keep the temperature uniform throughout the freezer section | DP12: an air circulation system that blows air through the section at all times |
| FR13: control the humidity to 50 % relative humidity | DP13: a condenser that condenses moisture from the returned air |

Written in the order of the indices, the relations of slide 66 give a matrix with one X above the diagonal and one below it. It looks coupled.

|      | DP11 | DP12 | DP13 |
|------|------|------|------|
| FR11 | X    | X    | 0    |
| FR12 | 0    | X    | 0    |
| FR13 | 0    | X    | X    |

Slide 66 writes the same relations with FR12 and DP12 first. Now the matrix is a lower triangle.

|      | DP12 | DP11 | DP13 |
|------|------|------|------|
| FR12 | X    | 0    | 0    |
| FR11 | X    | X    | 0    |
| FR13 | X    | 0    | X    |

The deck concludes: "Equation (a) indicates that the design is a decoupled design." (slide 66) The fan (DP12) affects all three FRs, so it is set first. DP11 and DP13 follow in either order, because neither affects the other's FR.

The deck prints only the second matrix. The first one is the same content in the order of the indices, written out by the repository's notes.

The repository has a tool that does the reordering. I ran it on this file, and it classified each of the six matrices above as this text says. For the freezer in the order of the indices it reported "decoupled" with the sequence DP12 first, then DP11 and DP13.

```
python3 /home/user/bossycode/axiomatic/tools/adx.py matrix explanation.md
```

Run it from the folder that holds this file. It reads any Markdown table whose cells are X or 0, so it also reads a matrix that you write for your own design.

## In software (our reading)

This section is the bossycode repository's reading. It is not in the sources.

The deck defines an element of the matrix as the change in an FR for a change in a DP. Software has no such derivative to measure, so our reading turns a mark into a question about change. An X at (FRi, DPj) means: when someone changes DPj, FRi can leave its design range. The design range is the band of values within which the FR counts as satisfied (deck, slide 17).

In this reading an FR is what the software must do, seen from outside, with a range that says when it is done. A DP is the thing chosen so that the FR holds: a module, an interface, a data structure, an algorithm or a parameter.

| Class | What it means for the work |
|-------|----------------------------|
| Uncoupled | Each requirement has one owner. A change request touches one DP, and the other FRs need no new check. |
| Decoupled | There is an order. Build, tune and migrate in that order. A change to an early DP means checking every FR below it again. A change to the last DP is local. |
| Coupled | Fixing one requirement disturbs another, and fixing that one disturbs the first. Teams notice this as tuning that never settles, or as a pair of bugs that take turns. |

Signs in a codebase and its history:

- **A decoupled design that nobody recognized.** Changes work only when they ship in a certain order, and nobody wrote the order down. The remedy is to keep the design and record the order.
- **A coupled design from too few DPs.** One setting tunes two behaviours, such as a batch size that sets both throughput and latency. The remedy is to add a DP so that each FR has its own.
- **A coupled design with a loop.** A fix for one requirement breaks another, and the next fix breaks the first again.

Two cautions belong to this reading. A sign is a reason to fill in the matrix and is not yet a finding: each X needs evidence from the code, a test or the history. And a decoupled design is acceptable. Reordering work is cheaper than restructuring code, so check for a triangle before proposing a redesign.

## Essential FR

"Essential FR" is the paper's name for a first-level FR: an FR at the very top of the FR tree. The paper introduces the name "because this term better conveys their foundational role" (Homay 2026, page 3). Every other FR is a derived FR. The term is the paper's. The repository's notes cite no other source for it.

The paper gives an essential FR four properties (Homay 2026, pages 3, 7, 8 and 12):

1. **It comes from the needs.** It is translated directly from the customer needs and the constraints that come with the task, before any design decision.
2. **It is solution-neutral.** It states the functional intent "before any commitment to a physical embodiment" (page 8).
3. **It cannot be substituted.** The paper's test reads: "an essential FR is a non-substitutable system function: removing it or replacing it with an alternative can change the system's identity." (pages 8 and 9, punctuation adapted)
4. **It belongs to a minimal set.** The essential FRs are the smallest set of independent requirements that covers the needs.

A derived FR is any FR below the first level. Its existence depends on the "how" that was chosen for the FR above it (Homay 2026, page 3). The designer picks a DP for an FR and then asks what that DP must do. The answers are the FRs of the next level. Both sources call this back and forth zigzagging (deck, slide 14; Homay 2026, page 4).

![Business domain on the left, essential FRs with their derived children in the middle, DPs on the right, and seven numbered steps](essential-fr-emergence.svg)

*Figure 2 of the paper (Homay 2026, page 7), redrawn by the bossycode repository. The two lines of text under the drawing are the repository's. A thick solid border marks an essential FR and a dashed border a derived FR. A different DP would give different dashed boxes. The essential FRs would stay.*

### The paper's examples

| System | Essential FRs | What the example shows |
|--------|---------------|------------------------|
| Road vehicle (pages 8 to 10) | Go forward, go backward, stop, turn | The paper says that "omitting any of them yields an artifact that is no longer a road vehicle". The repository's notes add that none of the four names an engine, a brake or a steering wheel. |
| Phone (page 10) | Receive a call, make a call | "If a device does not satisfy both FRs, it cannot be categorized as a phone." The statement "receive a call over electromagnetic waves" is the paper's bad formulation: the medium is a design choice. |
| Flying object (pages 11 and 12) | Lift, thrust, maneuver | Landing is not on the list. It "emerges from the decomposition of 'lift' into lower-level FRs that regulate lift", so it is a derived FR. |
| Tank level (pages 9 and 10) | "FR1: Measure the tank level continuously within 10 ms to 50 ms." | A complete essential FR carries the function, the constraint from the customer (continuous) and the design range (10 ms to 50 ms). |

### Why the first level gets its own name

- **Dependence runs one way.** A change to an essential FR changes the DPs chosen for it and everything below them. A change to a DP never changes an essential FR (Homay 2026, pages 7 and 8).
- **Coupling at the top spreads.** Independence must be preserved on the first level, because "any coupling introduced here propagates irreversibly through the decomposition, increasing information content and system complexity" (Homay 2026, page 8).
- **An error at the top cannot be repaired below.** The paper cites Theorem S3 from Suh's 2005 book on complexity: if the first-level FRs are formulated incorrectly, the error cannot be rectified through lower-level design decisions (Homay 2026, page 9). The paper gives the theorem in these words, without Suh's own statement or a proof.

This ties the two halves of your question together, and the link is my remark: of all the matrices in a design, the one on the first level decides the most, because nothing below it can repair it.

### How firm this is

The paper is a position paper. It argues from Suh's three books (1990, 2001, 2005) and from examples, and it reports no experiment and no study with designers. Its claim that different designers should arrive at the same essential FRs is an argument and not a measurement.

### A test for software (our reading)

An FR survives a rewrite. If the statement would still be true after the system is rebuilt in another language with another architecture, it is an FR. If the rewrite would delete it, it is a DP or a derived FR.

## Where this comes from, and what to read

The theory is Axiomatic Design by Nam P. Suh. The deck states its goal: "To establish the science base for areas such as design and manufacturing." (slide 32) It applies to hardware, software, materials, manufacturing and organizations (deck, slide 35).

| Source | Read it for |
|--------|-------------|
| N. P. Suh, "The Principles of Design", Oxford University Press, 1990 | The first book. The deck names it as a reference (slide 34). |
| N. P. Suh, "Axiomatic Design: Advances and Applications", Oxford University Press, 2001 | The book that the deck draws on (slides 1 and 34). The deck follows the order of its first chapter, so this is the place to read the three classes in full. |
| N. P. Suh, "Complexity: Theory and Applications", 2005 | The paper cites it for Theorem S3 and for the term complexity. The notes name no publisher. |
| "Chapter 10, Introduction to Axiomatic Design", slide deck, MIT OpenCourseWare, 81 slides, no author named | The short route through the theory. The slides to open are listed below. |
| Aydin Homay (Technische Universität Dresden), "A Deep Dive into Axiomatic Design, Part I: Problem Formulation", arXiv:2605.25735v1 [cs.AI], 25 May 2026, 14 pages | Essential and derived FRs. Section 4 is on pages 7 to 10. |

The repository's notes give no web address for any of these, so I give none. Search arXiv for the paper's number and MIT OpenCourseWare for the deck's title.

**Slides of the deck for your questions**

| Slides | Topic |
|--------|-------|
| 6 to 8 | Definitions of FR and DP, and the two axioms |
| 10 to 13 | Design equation and design matrix |
| 12 and 15 | The three forms of the matrix |
| 20 to 22 | What coupling does to the ranges |
| 2 and 23 to 26 | The coupled connector and its replacement |
| 57 to 68 | Decomposition and the refrigerator |
| 71 | Theorem 1 |
| 81 | Five common mistakes |

Two limits of the deck. It is a set of notes for a talk, so much of the reasoning was spoken and is not on the page. And it has typing errors. Slide 67, for example, carries the title "Uncoupled" over the full matrix of the refrigerator, and that title fits only the first level.

**In the bossycode repository.** The notes that this explanation was written from have reading paths in `/home/user/bossycode/axiomatic/graph/MAP.md`. Path 2 is "Axiom 1 in depth" and Path 5 is "Problem formulation, the paper's subject". Every note cites its slide or page. To browse the notes instead of reading them in order, open `/home/user/bossycode/axiomatic/graph/explorer.html` in a browser.

## Questions to take back to your tech lead (my suggestions)

1. Which FRs and which DPs is the claim about, and on which level?
2. Can we see the matrix, with the evidence for each X and each 0?
3. What is the order in which the DPs must be set, and where is it written down?
4. Which DPs come first in that order? A change to one of them means checking every FR below it again.
5. Which X off the diagonal could be removed, so that the design moves toward uncoupled?
6. What are the essential FRs? Does each one come from the needs alone, name no means, and pass the test that the system would be a different kind of system without it?
