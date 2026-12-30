The operator has a fader or a button for each light attribute of a fixture. (one work item)

Today these attributes have only DMX values: amber, lime, UV and indigo beside a colour mix, hue and saturation, warm and cold white, focus, iris, frost and prism. A scan found 738 of 5,233 modes of the library with an extra emitter beside a colour mix. The owner said on 2026-12-26: "Yes, do it with scout and product description, end to end verification and visual verification. Go!"

After RIG-VARIETY. The scouts, the product description and the simulation are in `harness/out/all-faders/`, and the brief is `harness/out/packages/ALL-FADERS-brief.md`. The end-to-end test goes from a press in the real UI to the DMX values on several rigs. The visual check compares pictures of each screen with the simulation, and the light in the Visualizer with the attribute.

The type of a fader is not hard coded: it is part of the configuration of the engine (owner, 2026-12-26: "The fader type should not be hard coded, but part of the configuration or paramtrization of the engine"). A control is data: what it acts on, its kind, range, unit, named steps and place. The window draws it by its kind and knows no attribute by name. The owner also said: "Later we might use the same concept to allow other convencienxe and richer widgets as well". So the form has room for other kinds, and this package builds only those that it needs. A test adds a control by configuration only, and goes from its fader to the DMX value.

Done, 2026-12-27: each light attribute has a fader or a button from 1 line of the fixture controls, and the operator can add a line. The open points are in SMALL-REST, `@FADER-REST`.

Proof: `e2e/workflows/all-faders.spec.ts` on the rigs mobile, rental and hire, and `crates/rig/tests/library.rs`.
