# Index

Built by `python3 ../tools/adx.py graph build` from `nodes/`. 100 nodes, 334 typed links.
Reading paths for a person: [MAP.md](MAP.md). Format: [SCHEMA.md](SCHEMA.md).

## source (2)

- [Source: Homay, "A Deep Dive into Axiomatic Design, Part I: Problem Formulation" (2026)](nodes/homay-2026.md): A 14-page paper on the first step of Axiomatic Design. It names the first-level FRs essential FRs and argues that they are solution-neutral, the same for every designer, and hard for LLMs to find.
- [Source: "Chapter 10, Introduction to Axiomatic Design" (slide deck)](nodes/suh-ch10.md): An 81-slide lecture deck from MIT OpenCourseWare that follows Suh's 2001 book: domains, definitions, the two axioms, the design matrix, decomposition, information content and worked examples.

## axiom (2)

- [Independence Axiom (Axiom 1)](nodes/independence-axiom.md): Maintain the independence of the functional requirements. A design is acceptable when each FR can be met by adjusting its own DP without pushing another FR out of range.
- [Information Axiom (Axiom 2)](nodes/information-axiom.md): Minimize the information content of the design. Among the designs that satisfy the Independence Axiom, the best one has the highest probability of meeting its FRs.

## concept (31)

- [Axiom, corollary and theorem](nodes/axiom-corollary-theorem.md): An axiom is a fundamental truth with no counterexample that cannot be derived from other principles. Corollaries and theorems are the statements that follow from the axioms.
- [Axiomatic Design](nodes/axiomatic-design.md): A design theory by Nam P. Suh that judges every design decision against two axioms. Its goal is a science base for design, and it applies to hardware, software, materials, manufacturing and organizations.
- [Bias and variance](nodes/bias-and-variance.md): Two ways a system range misses its design range: its mean sits away from the target (bias), or it spreads too wide (variance). The deck's remedy is to eliminate the first and reduce the second.
- [Bidirectional design process](nodes/bidirectional-design.md): Designers analyze the what and synthesize the how together. Where the what points to one known best how, design is mostly synthesis; elsewhere both are found step by step.
- [Common range](nodes/common-range.md): The part of the system range that lies inside the design range. Its share of the system range is the probability that the design satisfies the FR.
- [Complexity](nodes/complexity.md): How hard it is to satisfy the FRs with the desired certainty. The deck ties it to the relationship between the FRs. The paper adds that coupling at the top level raises it for the whole design.
- [Concurrent engineering matrix](nodes/concurrent-engineering-matrix.md): [C] = [A][B] carries the FRs straight to the process variables. Product and process fit together only when both matrices are diagonal or both are triangular of the same kind.
- [Constraint (C)](nodes/constraint.md): A bound on the acceptable solutions. Constraints come in two kinds, input and system, and unlike FRs they do not have to be independent.
- [Coupled design](nodes/coupled-design.md): Any design whose matrix is neither diagonal nor triangular. Changing a DP to fix one FR disturbs another FR, so the design violates the Independence Axiom.
- [Customer attribute (CA)](nodes/customer-attribute.md): What the customer wants from the design, stated in the customer's terms. CAs fill the first domain and are translated into functional requirements.
- [Decoupled design](nodes/decoupled-design.md): A design whose matrix is triangular. The FRs stay independent when the DPs are set in the order that the triangle gives.
- [Derived FR](nodes/derived-fr.md): Every FR below the first level. It exists because of the DP chosen above it, so it is shaped by the solution and by the system constraints that the solution brings.
- [Design](nodes/design.md): Design is the interplay between what we want to achieve and how we want to achieve it. The definition covers anyone who maps goals to means, not only engineers.
- [Design matrix](nodes/design-matrix.md): The matrix [A] that records which DP affects which FR. Its pattern of X and 0 sorts a design into uncoupled, decoupled or coupled.
- [Design parameter (DP)](nodes/design-parameter.md): How an FR is achieved. DPs are the key variables in the physical domain that characterize the design that satisfies the specified FRs.
- [Design range](nodes/design-range.md): The band of values within which an FR counts as satisfied. It belongs to the requirement and is stated before any solution is chosen.
- [Equivalent and identical designs](nodes/equivalent-and-identical-designs.md): Two designs are equivalent when they satisfy the same top-level FRs with different hierarchies, and identical when they satisfy the same FRs with the same architecture.
- [Essential FR](nodes/essential-fr.md): The paper's name for a first-level FR: minimal, non-substitutable and solution-neutral. It comes from the needs alone and stays the same whatever design is chosen.
- [Four domains of the design world](nodes/four-domains.md): Customer, functional, physical and process domain. Each holds a vector (CAs, FRs, DPs, PVs), and each neighbouring pair stands as what to how.
- [FR and DP hierarchy](nodes/fr-dp-hierarchy.md): The two trees that zigzagging builds: FRs in the functional domain and DPs in the physical domain, with one DP for each FR at every level.
- [Functional requirement (FR)](nodes/functional-requirement.md): What the design must achieve. The FRs are a minimum set of independent requirements that completely characterizes the functional needs of the design.
- [Ideal design](nodes/ideal-design.md): A design with as many DPs as FRs that also satisfies the Independence Axiom. Equal numbers alone are not enough.
- [Imaginary complexity](nodes/imaginary-complexity.md): Uncertainty that is not real. It arises because the designer does not yet know or understand the design, and going into details too early can bring it in.
- [Deductive, inductive and abductive inference](nodes/inference-modes.md): Evaluating a design with the axioms is deduction. Formulating the first FRs from needs is induction and abduction, which give far less certainty.
- [Input constraint](nodes/input-constraint.md): A constraint that comes with the design specifications. Every proposed design must satisfy it, and the paper asks that the essential FRs absorb it during problem formulation.
- [Process variable (PV)](nodes/process-variable.md): How a DP is produced. PVs are the key variables in the process domain that characterize the process that can generate the specified DPs.
- [Redundant design](nodes/redundant-design.md): A design with more DPs than FRs. It may or may not violate the Independence Axiom, and the deck lists having more DPs than FRs as a common mistake.
- [Robust design](nodes/robust-design.md): A design whose FRs stay in range although its DPs vary. The deck's route is to eliminate bias and reduce variance, and in the van seat case to make the variation of the FR zero.
- [System constraint](nodes/system-constraint.md): A constraint imposed by the system in which the solution must function. It results from DPs that were already chosen and narrows the FRs at the next level down.
- [System range](nodes/system-range.md): The spread of values that a chosen design actually delivers for an FR, drawn as a probability density. It belongs to the solution, not to the requirement.
- [Uncoupled design](nodes/uncoupled-design.md): A design whose matrix is diagonal. Each FR depends on exactly one DP, so every DP can be set on its own and in any order.

## equation (4)

- [Design equation](nodes/design-equation.md): {FR} = [A]{DP}. The vector of FRs equals the design matrix times the vector of DPs. Element Aij says how much FRi changes when DPj changes.
- [Design knowledge: KW, KH and KD](nodes/design-knowledge.md): Knowledge of the what joined with knowledge of the how gives the design knowledge. Each chosen DP adds system constraints that narrow the what of the next level.
- [Information content](nodes/information-content.md): I = log2(1/P), where P is the probability that the design satisfies an FR. It is counted in bits, adds up over the FRs of an uncoupled design, and is infinite when P is zero.
- [Process design equation](nodes/process-design-equation.md): {DP} = [B]{PV}. The matrix [B] relates the DPs to the process variables that produce them and has the same form as the design matrix [A].

## theorem (2)

- [Theorem 1: too few DPs give a coupled design](nodes/theorem-1-insufficient-dps.md): When a design has fewer DPs than FRs, it is always coupled. The deck lists this as the first common mistake of designers.
- [Theorem S3: a wrong first level cannot be repaired below](nodes/theorem-s3.md): If the first-level FRs are formulated incorrectly, no design decision at a lower level can rectify the error.

## method (7)

- [Design process](nodes/design-process.md): Five steps: know the customers' needs, define the problem, conceptualize a solution by synthesis, analyze to optimize it, and check the result against the original needs.
- [DP sequence](nodes/dp-sequence.md): In a decoupled design, set the DPs in the order of the triangular matrix: start with the FR whose row has a single X, then go down row by row.
- [Acceptance of essential FRs](nodes/fr-acceptance.md): An essential FR is complete when it states the what together with its input constraints and its design range. Capture both during formulation and not later.
- [Mapping](nodes/mapping.md): The step from one domain to the next: for each what in the left domain, the designer chooses a how in the right domain. Each mapping can be written as an equation with a matrix.
- [Problem formulation](nodes/problem-formulation.md): Translate customer needs and input constraints into a minimum set of independent first-level FRs. It is done when each FR has its design range and its constraints.
- [V-model of system design and development](nodes/v-model.md): Go down the left arm from customer needs to an FR and DP hierarchy, define modules at the bottom, then go up the right arm and integrate physical parts into the detailed system.
- [Zigzagging](nodes/zigzagging.md): Decompose by alternating between domains: choose the DP for an FR, then go back and write the child FRs that this DP needs. The chosen how shapes the next what.

## heuristic (3)

- [The right level of abstraction](nodes/abstraction-level.md): Formulate at the level that yields independent essential FRs. One level too concrete freezes a solution into the FRs; one level too coarse only repeats the customer's story.
- [Non-substitutability test](nodes/non-substitutability-test.md): An essential FR is a function that cannot be removed or swapped for another without changing what kind of system it is. Remove each candidate in turn and ask whether the identity survives.
- [Solution-neutral](nodes/solution-neutral.md): State an FR as what must be achieved, with no hint of how. The paper holds that full neutrality is reachable only for the essential FRs.

## pitfall (10)

- [Common mistakes made by designers](nodes/common-mistakes.md): The deck's closing list of five: too few DPs, a decoupled design that is not recognized, more DPs than FRs, no robust design, and work on symptoms instead of the FRs.
- [Pitfall: more than one FR in one statement](nodes/compound-fr.md): A statement that holds two requirements at once cannot be independent of itself. The paper names it as one effect of writing a design choice into an FR.
- [Pitfall: FRs taken from user requirements of the system](nodes/frs-from-user-requirements.md): The paper names one way to formulate badly: to write the FRs from user requirements of the system instead of from the business needs.
- [Pitfall: a design choice inside an FR](nodes/how-in-what.md): An FR such as "receive a call over electromagnetic waves" carries a chosen means. It narrows the solution space too early and hides the general FR behind it.
- [Mistake iii: more DPs than FRs](nodes/mistake-excess-dps.md): The design carries more DPs than it has FRs. It is then a redundant design, which may or may not keep the FRs independent.
- [Mistake iv: no robust design](nodes/mistake-not-robust.md): The designer accepts a design without minimizing its information content. The deck's remedy is to eliminate bias and reduce variance.
- [Mistake v: symptoms instead of cause](nodes/mistake-symptoms-not-cause.md): The designer treats what goes wrong with a design instead of asking which FR it should satisfy. The deck's answer is to establish the FRs and keep attention on them.
- [Mistake ii: not recognizing a decoupled design](nodes/mistake-unrecognized-decoupled.md): A design looks coupled because its matrix is written in an unlucky order. Reordering rows and columns shows a triangle and the order in which to set the DPs.
- [Pitfall: one coarse FR that repeats the customer's story](nodes/narrative-restatement.md): Abstraction pushed too far gives a single FR that only rephrases the need. The need must be decomposed into independent functions, not restated.
- [Pitfall: too much detail too early](nodes/premature-detail.md): Detailed requirements at the start hide what is still uncertain, freeze design decisions before they are due, and give a false sense that the problem is understood.

## claim (5)

- [Coupling shrinks the design range](nodes/coupling-shrinks-design-range.md): The deck claims that coupling decreases the design range and thus robustness: every element off the diagonal uses up part of the variation that an FR allows.
- [Creativity and Axiomatic Design](nodes/creativity.md): The deck claims that the axioms raise creativity by removing bad ideas early. The paper adds that a creative step can bring a truly new essential FR and so change the problem.
- [Essential FRs do not depend on the designer](nodes/designer-invariance.md): The paper argues that designers should arrive at the same essential FRs when they start from the same needs and constraints. Their designs may differ; the problem may not.
- [What language models can and cannot do in problem formulation](nodes/llm-limits.md): The paper claims that LLMs do induction well and deduction increasingly well but struggle with abduction. They can help with DPs and derived FRs and often fail at essential FRs.
- [Ontological asymmetry in design decomposition](nodes/ontological-asymmetry.md): A change to an essential FR changes the DPs and everything below them. A change to a DP never changes an essential FR. So an error or a coupling at the first level runs through the whole design.

## example (16)

- [Example: beverage can](nodes/ex-beverage-can.md): The deck asks how many FRs, parts and DPs an aluminum beverage can has and gives no answer. The book's answer is that a can of three pieces carries about twelve FRs and DPs.
- [Example: buying a house](nodes/ex-buying-a-house.md): A family compares three towns against four FRs with ranges. Town B wins with 1.32 bits, town C needs 5.0 bits, and town A cannot satisfy one FR at all.
- [Example: electrical connector](nodes/ex-electrical-connector.md): The deck calls the conventional pin connector a coupled design and shows a woven connector as the solution, with twice the power density and under 5 % of the insertion force.
- [Example: face seal](nodes/ex-face-seal.md): The deck asks for the FRs of a face seal and answers only that there are many and that they must be defined in a solution-neutral environment.
- [Example: flying object](nodes/ex-flying-object.md): The need for a flying object decomposes into lift, thrust and maneuver. Landing is not essential: it appears one level down, when lift is decomposed for a chosen design.
- [Example: knob on a shaft](nodes/ex-knob-shaft.md): The deck shows a slotted injection molded knob on a shaft with a milled flat, in two variants, and asks which is the better design. It gives no answer.
- [Example: medical imaging](nodes/ex-medical-imaging.md): Computed tomography, magnetic resonance imaging and positron emission tomography share nearly the same essential FRs. They differ in their constraints and in their derived FRs.
- [Example: phone and mobile phone](nodes/ex-phone.md): A phone has two essential FRs, receive a call and make a call. Mobility is a third that a new technology added. Writing the medium into the FRs is the paper's model of a bad formulation.
- [Example: refrigerator design](nodes/ex-refrigerator.md): Two FRs, freeze and chill, map to two sections without coupling. Each section is then decomposed, and reordering its matrix shows a triangle: the design is decoupled when the fan is set first.
- [Example: refrigerator door](nodes/ex-refrigerator-door.md): The deck shows only a drawing of a vertically hung refrigerator door. In the book the case asks whether access to food and low energy loss stay independent with such a door.
- [Example: road vehicle](nodes/ex-road-vehicle.md): A road vehicle must go forward, go backward, stop and turn. Leave one out and it is no longer a road vehicle. Going backward became a need only after the wheel.
- [Example: tank level](nodes/ex-tank-level.md): A need to always know a tank level becomes one essential FR that carries the function, the input constraint and the design range: measure the level continuously within 10 to 50 ms.
- [Example: treat cancer](nodes/ex-treat-cancer.md): Liu reads biology, drug design and a public health campaign as three different problems. The paper reads them as three DPs for one first-level FR, treat cancer.
- [Example: shaping of hydraulic tubes](nodes/ex-tube-bending.md): A tube bending machine has two FRs, bend to a prescribed curvature and keep the cross-section circular, and so needs two DPs: differential roller rotation and the groove profile.
- [Example: van seat assembly](nodes/ex-van-seat.md): One FR depends on ten linkage lengths: a 340 mm span between front leg and rear latch. The deck sets the usual sensitivity analysis against a robust design that makes the variation of the span zero.
- [Example: xerography machine and machine cluster](nodes/ex-xerography-cluster.md): Three slides introduce system design with a modular machine, a cluster of two machines that are physically coupled, and a schematic of a xerography printing machine. No FRs are given.

## figure (11)

- [Table: the concurrent engineering matrix [C] = [A][B]](nodes/fig-concurrent-engineering-table.md): Six combinations of a product design matrix [A] and a process design matrix [B], and the form of their product [C]. Only three combinations keep [C] diagonal or triangular.
- [Figure: one change moves two system ranges](nodes/fig-coupling-shrinks-range.md): Two density plots. When a change moves the system range of FR1 into its design range, it also moves the system range of FR2 out of its own.
- [Table: what the four domains hold in six fields](nodes/fig-domain-table.md): The deck's table of what CAs, FRs, DPs and PVs are in manufacturing, materials, software, organizations, systems and business.
- [Figure: how essential FRs emerge and are decomposed](nodes/fig-essential-fr-emergence.md): The business domain feeds the essential FRs (step 1). Each essential FR gets a DP (steps 2, 4, 6), and each DP leads back to derived child FRs (steps 3, 5, 7).
- [Figure: the four domains](nodes/fig-four-domains.md): Customer, functional, physical and process domain in a row, with the three mappings between them and the what and how of each neighbouring pair.
- [Figure: three towns against four design ranges](nodes/fig-house-ranges.md): For each of the four FRs of the house example, the design range as a band and the system ranges of towns A, B and C as bars, with the information content of each in bits.
- [Figure: how design knowledge grows from level to level](nodes/fig-knowledge-growth.md): At each level the knowledge of what is wanted joins the knowledge of how to do it. The chosen DPs add system constraints, which narrow what can be wanted at the next level.
- [Figure: three forms of the design matrix](nodes/fig-matrix-forms.md): Three 3 by 3 design matrices side by side: diagonal (uncoupled), triangular (decoupled) and any other form (coupled), with what each means for the order of setting DPs.
- [Figure: design range, system range and common range](nodes/fig-ranges.md): One FR on the horizontal axis. A band marks the values that are accepted, a density curve shows what the design delivers, and the curve's area inside the band is the common range.
- [Figure: system design and development as a V](nodes/fig-v-model.md): Ten stations on a V: down the left arm the FR and DP hierarchy is built top-down, at the bottom modules are defined, and up the right arm the physical entities are integrated bottom-up.
- [Figure: zigzagging between the FR tree and the DP tree](nodes/fig-zigzag.md): An FR tree and a DP tree side by side. Numbered arrows show the order: map the FRs of a level to DPs (zig), then write the child FRs from the chosen DP (zag).

## bridge (7)

- [The human gate at the essential FRs](nodes/human-gate.md): Our rule for agents. An agent proposes essential FRs and a person confirms them before any decomposition, because the paper argues that this step needs abduction and that its errors cannot be repaired below.
- [Constraints in a software project](nodes/sw-constraints.md): Our reading for software. Budgets, deadlines, mandated platforms and compliance are input constraints. Each earlier design choice adds system constraints for the levels below it.
- [Signs of coupling in code](nodes/sw-coupling-signals.md): Our reading for software. Symptoms that suggest a coupled design, the matrix pattern behind each, and the kind of change that removes it. A sign is a reason to fill in the matrix, not a finding.
- [Reading a design matrix for software](nodes/sw-design-matrix.md): Our reading for software. An X at (FR, DP) means that a change to that DP can push that FR out of its range. Each X needs evidence from the code, a test or the history.
- [The four domains in a software project](nodes/sw-domains.md): Our reading for software. A CA is a need in the customer's words, an FR is behaviour with a range, a DP is the thing we choose to build, a PV is what produces and runs it.
- [Information content for software choices](nodes/sw-information-content.md): Our reading for software. A service level objective is a design range and a measured distribution is a system range, so options can be compared by their bits.
- [How Axiomatic Design works with the other review skills](nodes/sw-related-lenses.md): Our reading. The design matrix shows where requirements disturb each other. Ousterhout's information hiding and Grokking Simplicity's actions and calculations explain how an X got there and how to remove it.
