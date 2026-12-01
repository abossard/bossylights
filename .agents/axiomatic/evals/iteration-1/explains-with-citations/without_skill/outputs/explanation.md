# Uncoupled, decoupled, coupled, and "essential FR"

## Short answer

Your tech lead is using the vocabulary of **Axiomatic Design**, a design theory developed by Nam P. Suh at MIT. It has three grades, not two, and uncoupled is not the bad one:

- **Uncoupled** is the best one.
- **Decoupled** is acceptable, on one condition.
- **Coupled** is the one to avoid.

So "decoupled, not coupled, so it's fine" is a correct use of the terms. It is also a weaker claim than it sounds. In everyday software talk "decoupled" means "nicely separated". In Axiomatic Design it means "there are still dependencies, but they all run in one direction".

An **essential FR** is a top-level functional requirement: one that comes straight from what the customer needs, before any solution has been chosen. The term is recent and is not Suh's own; see the section on it below.

Numbers in square brackets refer to the reading list at the end.

## The setup: FRs, DPs and the design matrix

Axiomatic Design describes a design with two lists.

- **Functional requirements (FRs)** are what the design must do. Suh defines them as "a minimum set of independent requirements that completely characterizes the functional needs of the product" [1, §1.7.2].
- **Design parameters (DPs)** are what you choose in order to satisfy the FRs: "DPs are the 'how's' of the design that satisfy specific FRs" [2, §2]. In software terms, a DP is the piece of the solution you would change to change that behaviour, such as a module, a schema, an algorithm or a configuration value. (That gloss is mine.)

The **design matrix** records which DP affects which FR. It has one row per FR and one column per DP, with an X wherever changing that DP changes that FR.

The theory's first axiom, the Independence Axiom, says: "Maintain the independence of the functional requirements" [1, §1.7.4]. Uncoupled, decoupled and coupled are the three possible results when you test a design against that axiom, and you read the result off the shape of the matrix.

## The three grades

```
Uncoupled (diagonal)    Decoupled (triangular)    Coupled (anything else)

      DP1 DP2 DP3             DP1 DP2 DP3               DP1 DP2 DP3
FR1    X   .   .        FR1    X   .   .          FR1    X   X   .
FR2    .   X   .        FR2    X   X   .          FR2    X   X   X
FR3    .   .   X        FR3    X   X   X          FR3    .   X   X
```

| Grade | What the matrix says | What it means when you change things | Independence Axiom |
|---|---|---|---|
| Uncoupled | Each FR is affected by exactly one DP. | Change any part, in any order, and nothing else moves. | Satisfied |
| Decoupled | Some DPs affect several FRs, but the influence runs one way only. | It works if you settle the parts in the right order. A change upstream means revisiting everything downstream of it. | Satisfied, provided the order is followed |
| Coupled | Influence runs in a loop: parts affect each other's requirements, directly or through other parts. | No order works. Fixing one requirement disturbs another, so you iterate and compromise. | Violated |

Suh's own wording [1, §1.7.4]:

> When the design matrix [A] is diagonal, each of the FRs can be satisfied independently by means of one DP. Such a design is called an uncoupled design. When the matrix is triangular, the independence of FRs can be guaranteed if and only if the DPs are changed in a proper sequence. Such a design is called a decoupled or quasi-coupled design.

And his verdict [1, §1.10]:

> Uncoupled and decoupled designs are shown to satisfy the Independence Axiom and thus, acceptable. Coupled designs do not satisfy the Independence Axiom and thus, unacceptable.

It does not matter whether the Xs sit below or above the diagonal. What counts is that the rows and columns can be ordered so that every X ends up on one side.

When several designs pass the Independence Axiom, the second axiom ("Minimize the information content of the design") picks between them: prefer the one most likely to meet its requirements [1, §1.7.4].

### Example: the tap

This is the standard teaching example [1, Homework 1.2; 3, slides 20–23]. The two requirements are flow rate and temperature.

```
Two valves, hot and cold (coupled)        One control each (uncoupled)

             hot valve  cold valve                     flow knob  temp knob
flow rate        X          X             flow rate        X          .
temperature      X          X             temperature      .          X
```

With two valves, turning either one changes both the flow and the temperature, so you fiddle back and forth. Suh: "it is a coupled design since the temperature and flow rate cannot be controlled independently" [1, Homework 1.2]. A tap with one control for flow and another for temperature is uncoupled.

### Example: a decoupled design in software

This example is mine, not from the sources.

- FR1: record orders. FR2: report revenue per day.
- DP1: the orders table schema. DP2: the revenue report query.

```
                    DP1 schema   DP2 report query
FR1 record orders       X              .
FR2 report revenue      X              X
```

Changing the schema can break the report. Changing the report query never affects how orders are recorded. The matrix is triangular, so the design is decoupled. It works as long as the schema is settled first and the query second, and every schema change means checking the query again.

Now suppose the report also writes a "reported" flag back into the orders table, and the order-recording code reads that flag. The empty top-right cell fills in, the matrix is no longer triangular, and the design is coupled: neither part can change without the other.

## What "decoupled, so it's fine" does and does not establish

It is a legitimate argument. Suh treats decoupled designs as acceptable, and he and Do describe software designed this way as providing "uncoupled or decoupled inter-relationships and arrangements among 'modules'" [2, §1]. The top level of their own software tool was decoupled: "It is a decoupled design" [2, §3].

Three conditions come with it.

1. **The order has to be known and followed.** Suh lists "Not Recognizing a Decoupled Design" among designers' common mistakes: "Although a decoupled design satisfies the Independence Axiom, one must first recognize that one has a decoupled design and change the DPs or PVs according to a proper sequence. Many designers do not know that they have a decoupled design and randomly change DPs to make things work" [1, §1.8]. (PVs are process variables, the next mapping down from DPs.)
2. **It is second best, and the downstream parts pay for it.** Theorem 7 states that "The information contents of coupled and decoupled designs depend on the sequence by which the DPs are changed to satisfy the given set of FRs", while Theorem 6 states that an uncoupled design's does not [1, Appendix]. In Suh and Do's own case study the graphical user interface sits at the end of the chain, and they call it "the most complex module in the first level because it is affected by all DPs" [2, §3].
3. **The claim is only as good as the FR list and the matrix.** One missing X is the difference between triangular and coupled, as in the "reported" flag above.

Questions worth asking your tech lead:

- What are the FRs and DPs, and can I see the matrix?
- What order does it imply, i.e. which parts are upstream of which?
- When an upstream part changes, what has to be rechecked?

## Why the words tripped you up

Everyday software vocabulary has a two-ended scale: "tightly coupled" is bad and "loosely coupled" or "decoupled" is good. "Uncoupled" is hardly used at all.

Axiomatic Design has a three-point scale and uses "decoupled" for the middle grade. So your instinct that decoupled is good holds in everyday usage. In your tech lead's vocabulary, decoupled means that one-way dependencies remain, and uncoupled is the grade above it, not the bad one. The only bad one in either vocabulary is coupled.

## "Essential FR"

FR is "functional requirement", as defined above. "Essential FR" is not one of Suh's standard terms as far as I could find. Suh's text talks about "the highest level FRs" [1, §1.7.6]. The one place I found "essential FR" defined is a 2026 paper by Aydin Homay, which introduces the term and says why [7, §1]:

> Throughout this study, functional requirements formulated at this level are referred to as essential FRs because this term better conveys their foundational role than the label "first-level FRs." All other FRs are referred to as derived FRs, since their existence depends on the chosen "how" by which the essential FRs are satisfied.

In that paper's terms:

- An **essential FR** sits at the top of the requirement tree. It comes directly from customer needs and constraints, and it is stated without reference to any solution. The test offered is that it is "a non-substitutable system function—removing it or replacing it with an alternative can change the system's identity" [7, §4.3]. The paper's example: a phone's essential FRs are "receive a call" and "make a call" [7, §4.6].
- A **derived FR** exists only because of a design choice made higher up. To continue my own example: "record orders" would be essential. "Migrate the schema without downtime" is derived, because it only becomes a requirement once you have chosen a relational database.

This matters for the coupling argument because the paper holds that coupling at the top level carries down into everything decomposed from it: "any coupling introduced here propagates irreversibly through the decomposition" [7, §4.1]. A claim that a design is decoupled carries the most weight when it is made about the essential FRs.

One caveat. I can't tell whether your tech lead has this paper in mind or is using "essential" informally, to mean a requirement the product cannot do without. The two readings are close, but it is worth asking him which he means and which of your requirements he counts as essential.

## Where this comes from: reading list

Listed in the order I would read them.

1. **Suh, N. P. "Chapter 1: Introduction to Axiomatic Design."** Draft dated 3 December 1996, hosted by MIT course 2.882. <https://web.mit.edu/2.882/www/chapter1/chapter1.htm>
   Free. Start here. It contains the two axioms, the definitions, the three matrix types, worked examples (Newcomen's and Watt's steam engines, the tap), the common mistakes, and the full list of corollaries and theorems. The section numbers cited above are this draft's and may differ in the published book.

2. **Suh, N. P., and Do, S.-H. (2000). "Axiomatic Design of Software Systems."** *CIRP Annals* 49(1), 95–100. doi:10.1016/S0007-8506(07)62904-7. Free copy: <https://www.axiomaticdesign.com/wp-content/uploads/cirp_ad_of_software.pdf>
   The software-specific paper, six pages. It maps FRs, DPs and the design matrix onto object-oriented design and walks through a real system whose top level is decoupled.

3. **Van Eikema Hommes, Q. (2010). ESD.33 Systems Engineering, Lecture 6, "Requirements Driven Systems Design."** MIT OpenCourseWare, slides dated 24 June 2010. <https://ocw.mit.edu/courses/esd-33-systems-engineering-summer-2010/93a63108bb30c1041d93b024e4cbcf35_MITESD_33SUM10_lec06.pdf>
   Free. Slide 18 shows the three matrices and slides 20–23 the tap example. The second half relates the design matrix to the Design Structure Matrix and discusses the method's limits.

4. **Suh, N. P. (2001). *Axiomatic Design: Advances and Applications*.** Oxford University Press. ISBN 0-19-513466-4.
   The standard textbook. Item 1 says it belongs to a book written to augment *The Principles of Design*, which I take to be this one; the draft does not give the book's title.

5. **Suh, N. P. (1990). *The Principles of Design*.** Oxford University Press. ISBN 0-19-504345-6.
   The original monograph.

6. **Suh, N. P., Bell, A. C., and Gossard, D. C. (1978). "On an Axiomatic Approach to Manufacturing and Manufacturing Systems."** *Journal of Engineering for Industry* 100(2), 127–130. doi:10.1115/1.3439399.
   The first publication of the approach. Of historical interest.

7. **Homay, A. (2026). "A Deep Dive into Axiomatic Design – Part I: Problem Formulation."** arXiv:2605.25735. <https://arxiv.org/abs/2605.25735>
   Free. The source of "essential FR" and "derived FR". It is a preprint; the arXiv listing says it was accepted at ICAD 2026.

8. **Suh, N. P. (2021). "How Should We Select Functional Requirements?"** In Suh, N. P., Cavique, M., and Foley, J. T. (eds.), *Design Engineering and Science*, Springer, pp. 191–208. doi:10.1007/978-3-030-49232-8_6.
   Suh's recent treatment of how to choose FRs, cited by item 7. Paywalled.

### What I checked and what I did not

Checked on 28 November 2026:

- Every quotation above was copied from the source text of items 1, 2 and 7, and the slide numbers for item 3 were read from the slides.
- Titles, authors, volumes, pages and DOIs of items 2, 6 and 8 were checked against Crossref.
- The ISBNs of items 4 and 5 come from Wikipedia's "Axiomatic design" article.

Not checked: I have not read items 4, 5, 6 or 8. I am relying on the draft chapter (item 1) to represent what the published 2001 book says.
