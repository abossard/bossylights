Your tech lead is using the terms correctly: they come from Axiomatic Design (Nam P. Suh, MIT), which has three grades, and uncoupled is the best one, not the bad one.

- **Uncoupled:** each requirement is controlled by exactly one part of the design, so you can change anything in any order.
- **Decoupled:** some parts affect several requirements, but only in one direction. It is acceptable as long as you settle and change the parts in the right order, upstream first.
- **Coupled:** parts affect each other's requirements in a loop, so no order works. This is the one to avoid.

"Decoupled, so it's fine" is therefore a legitimate argument, but a weaker claim than it sounds. In everyday software talk "decoupled" means nicely separated; here it means one-way dependencies remain, and every upstream change has to be rechecked downstream. Suh himself lists not recognising a decoupled design, and changing things in the wrong order, as a common mistake.

**Essential FR:** FR means functional requirement, what the design must do. An essential FR is a top-level one that comes straight from customer needs, before any solution is chosen. Requirements that only exist because of a design choice are "derived FRs". This term is not Suh's own. The only definition I found is in a 2026 preprint by Aydin Homay, so I can't tell whether your tech lead means it in that sense or informally.

**Where to read up:** start with Suh's draft chapter "Introduction to Axiomatic Design" (free on MIT's site), then Suh and Do's six-page paper "Axiomatic Design of Software Systems" (2000), which is the software-specific one. The standard textbook is Suh's *Axiomatic Design: Advances and Applications* (2001).

The explanation has the matrices, a tap example, a software example, the exact quotations, and the full reading list of eight sources with links. I copied the quotations from the sources, but I have not read the two books or the two paywalled papers on the list; the file says which.

Questions for your tech lead:
- What are the requirements and design parts, and can you see the matrix?
- Which parts are upstream of which?
- Where did he get "essential FR", and which of your requirements does he count as essential?

The explanation is saved at /tmp/claude-0/-home-user/71edb29e-c92d-5604-8c35-544a5e20d011/scratchpad/evalruns/iteration-1/explains-with-citations/without_skill/work/explanation.md
