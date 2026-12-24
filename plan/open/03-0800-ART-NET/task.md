Send a universe over Art-Net. **It has no place in the order yet.** (owner, 2026-12-24: "artnet and laser output should go into the plan, not prioritized yet")

Use `@ART-NET` on each test. Add the tag of each part that the test covers.

`@ART-NET` The operator adds an Art-Net output in Outputs, as a DDP output today, and selects its universe. A press on a cue stack gives the DMX values of this universe in the Art-Net packets. The output has its lamp, its fault text, its delay and its place in Undo, as each output has. Art-Net 4, ArtDmx to one node. (D3: to one node and not to all nodes of the network, because Art-Net 4 says so)

`@ART-NET-FIND` The desk searches the network for nodes with ArtPoll and shows each node that answers with its name. The operator selects one with a press and types no address. A node that does not answer can still be added with its address. (D3, from the need "very easy and flexibel to setup", owner, 2026-12-23)

What the first receiver, a laser application of the owner, needs (its lead, 2026-12-24, from its tests on one Mac): protocol version 14 or higher, ArtDmx and ArtPoll, one universe, and a packet at least each second, also with no change. After 2.5 seconds with no packet it goes dark. Two programs on one Mac cannot both use UDP port 6454, so the desk sends its search from a free port.

The end-to-end test starts the desk with a test node on this computer, finds it in the real UI, presses a cue stack and compares the values in the packets before and after. sACN is not in this item.
