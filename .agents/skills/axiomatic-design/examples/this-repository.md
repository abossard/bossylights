# Worked example: the axiomatic skills themselves

The method applied to the part of this repository that it describes. The matrix also tells a maintainer in which order to change things.

<!-- adx matrix: decoupled -->

# Design: axiomatic skillset

| FR | DP |
|----|----|
| FR1 Give an agent as much of the theory as one question needs (a term is answered from at most 3 notes, each with its source) | DP1 Knowledge graph: one cited note per idea in `graph/nodes/` |
| FR2 Compute what can be computed the same way every time (matrix class, sequence, bits) | DP2 The `adx` tool |
| FR3 Lead an agent in each kind of design task (all 5 kinds have steps that end on a test for done: formulate, decompose, select, review, explain) | DP3 The five skills in `skills/axiomatic-*` |
| FR4 Show whether a skill changes what an agent produces (a pass rate for every case, with the skill and without it) | DP4 Eval cases in each skill's `evals/` |
| FR5 Show a person the ideas (every main idea has a drawing and a reading path) | DP5 Drawings, `MAP.md` and the explorer page |

|     | DP1 | DP2 | DP3 | DP4 | DP5 |
|-----|-----|-----|-----|-----|-----|
| FR1 | X   | 0   | 0   | 0   | 0   |
| FR2 | 0   | X   | 0   | 0   | 0   |
| FR3 | X   | X   | X   | 0   | 0   |
| FR4 | 0   | X   | X   | X   | 0   |
| FR5 | X   | 0   | 0   | 0   | X   |

Class: decoupled. Sequence: the graph and the tool in either order, then the skills and the drawings, then the eval cases.

Why each mark off the diagonal is there:

- (FR3, DP1): the skills point at nodes by file name. Renaming or splitting a node can leave a skill with a dead pointer.
- (FR3, DP2): the skills tell the agent to run the tool and to read its output. A changed command or output format changes what the agent does.
- (FR4, DP2): several graders compare an answer with what the tool computes.
- (FR4, DP3): the eval cases describe what a skill's output must contain. A changed record format can fail a grader.
- (FR5, DP1): the explorer and the index are built from the nodes.

What follows for maintenance: after a change to a node, check the skills that name it and rebuild the graph. After a change to the tool, check the skills and run the eval cases again. A change to an eval case or to a drawing disturbs nothing else.

Input constraint: the tool uses only the Python standard library, so a skill can run it wherever Python is present.
