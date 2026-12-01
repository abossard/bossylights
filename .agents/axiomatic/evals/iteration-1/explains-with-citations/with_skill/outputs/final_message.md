You had the ranking the wrong way round on one point: uncoupled is the best class, not the bad one. Your tech lead used the words correctly. They are terms of Axiomatic Design, a design theory by Nam P. Suh.

| Class | Design matrix | Verdict |
|-------|---------------|---------|
| Uncoupled | Diagonal: each requirement has its own design choice | Best. Passes the Independence Axiom without any condition. |
| Decoupled | Triangular: dependencies run one way | Acceptable. Passes when the design choices are set in one fixed order. |
| Coupled | Anything else | Violates the axiom. Fixing one requirement disturbs another. |

(deck, slides 12 and 15; Homay 2026, pages 3 and 5)

**"So it's fine" comes with conditions:**

- The order is part of the design, so it has to be known and kept (deck, slide 22).
- A decoupled design is less robust than an uncoupled one. The deck's slide 22 is titled "Coupling decreases the design range and thus robustness!!"
- The class belongs to one written matrix, and there is a matrix on every level of the design. Ask which one he means.

**Essential FR.** It is the name that a 2026 paper by Aydin Homay gives to a first-level functional requirement. It comes straight from the needs before any solution is chosen, it names no means, and the system would be a different kind of system without it (Homay 2026, pages 3, 8 and 9). Every requirement below the first level is a derived FR, which exists because of a design choice above it. The paper's example is a flying object: lift, thrust and maneuver are essential, and landing is derived.

**What to read:**

- N. P. Suh, "The Principles of Design" (1990) and "Axiomatic Design: Advances and Applications" (2001), both Oxford University Press.
- "Chapter 10, Introduction to Axiomatic Design", an 81-slide deck on MIT OpenCourseWare. It is the short route, and the file lists which slides to open.
- Aydin Homay, "A Deep Dive into Axiomatic Design, Part I: Problem Formulation", arXiv:2605.25735v1, for essential FRs.
- In the bossycode repository, the reading paths in /home/user/bossycode/axiomatic/graph/MAP.md. Path 2 covers the three classes and Path 5 covers essential FRs.

The file also has the deck's refrigerator example, a reading of the three classes for software, and six questions to take back to your tech lead.

Three things to know about the explanation:

- I wrote it from the bossycode repository's notes on the deck and the paper, which cite a slide or a page for each statement. I did not open the PDFs or Suh's books, so check a quotation against the original before you rely on its wording.
- The notes give no web addresses, so the file has none.
- The section on software is the repository's reading, and one section on why the words mislead is my own. Both are marked.

Questions for you:

1. Do you have the requirements and design choices that his claim is about, or the matrix itself? With those I can check whether the design really is decoupled and in which order it has to be built.
2. Which level did he mean: the whole system, or one part of it?

Files are in /tmp/claude-0/-home-user/71edb29e-c92d-5604-8c35-544a5e20d011/scratchpad/evalruns/iteration-1/explains-with-citations/with_skill/work:

- explanation.md
- matrix-forms.svg
- coupling-range.svg
- essential-fr-emergence.svg
