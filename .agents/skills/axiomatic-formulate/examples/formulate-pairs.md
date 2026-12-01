# Weak and better FR statements

Pairs for the six tests of `axiomatic-formulate`. Rows marked "paper" restate an example of Homay 2026 and link to its node. The other rows are made up for software.

The test suite runs `adx frlint` over the first three tables: every weak statement must draw the question of its table, and no better statement may.

## Neutral: a means inside the FR

| Weak | Better | Where the means goes | Source |
|------|--------|----------------------|--------|
| Receive a call over electromagnetic waves | Receive a call | Transmission medium: a DP | paper, [phone](https://github.com/abossard/bossycode/blob/main/skills/axiomatic-design/graph/nodes/ex-phone.md) |
| Store user sessions in Redis | Keep a user signed in across requests for 30 days | Redis: candidate DP | ours |
| Add a CSV export button to the orders page | Give finance the month's orders in a form that their ledger imports | Button and CSV: candidate DPs | ours |
| Send a Slack message when the build fails | Tell the author of a failing build within 2 minutes | Slack: candidate DP | ours |
| Use Kubernetes autoscaling for peak load | Serve the peak of 2,000 requests per second with p95 under 300 ms | Autoscaling: candidate DP | ours |

## Single: two FRs in one statement

| Weak | Better | Source |
|------|--------|--------|
| Make and receive calls | FR1 Receive a call. FR2 Make a call. | paper, [phone](https://github.com/abossard/bossycode/blob/main/skills/axiomatic-design/graph/nodes/ex-phone.md) |
| Go forward and backward | FR1 Go forward. FR2 Go backward. | paper, [road vehicle](https://github.com/abossard/bossycode/blob/main/skills/axiomatic-design/graph/nodes/ex-road-vehicle.md) |
| Validate and store the uploaded file | FR1 Reject a file that the importer cannot read. FR2 Keep an accepted file until it is processed. | ours |
| Bend a titanium tube while keeping its cross-section round | FR1 Bend the tube to prescribed curvatures. FR2 Maintain the circular cross-section. | deck, [tube bending](https://github.com/abossard/bossycode/blob/main/skills/axiomatic-design/graph/nodes/ex-tube-bending.md) |

## Level: too coarse or too fine

| Weak | Why | Better | Source |
|------|-----|--------|--------|
| Fly | Repeats the need. Nothing can be mapped to one DP. | Lift, thrust, maneuver | paper, [flying object](https://github.com/abossard/bossycode/blob/main/skills/axiomatic-design/graph/nodes/ex-flying-object.md) |
| Land safely (as a first-level FR) | Follows from how lift is regulated, so it is derived. | Appears below "lift" once its DP is chosen | paper, [flying object](https://github.com/abossard/bossycode/blob/main/skills/axiomatic-design/graph/nodes/ex-flying-object.md) |
| Provide a great checkout experience | Repeats the business story. | FR1 Take payment for the items in the basket. FR2 Tell the buyer what was ordered and when it arrives. | ours |
| Rotate the refresh token on each use | Exists only because tokens were chosen. | Appears below "keep everyone but the owner out" once tokens are the DP | ours |

## Bounded: no design range

| Weak | Better | Source |
|------|--------|--------|
| Measure the tank level | Measure the tank level continuously within 10 ms to 50 ms | paper, [tank level](https://github.com/abossard/bossycode/blob/main/skills/axiomatic-design/graph/nodes/ex-tank-level.md) |
| Control the temperature of the freezer | Control the temperature of the freezer section within -18 C plus or minus 2 C | deck, [refrigerator](https://github.com/abossard/bossycode/blob/main/skills/axiomatic-design/graph/nodes/ex-refrigerator.md) |
| Search should be fast | Return the results of a query with p95 under 200 ms | ours |
| The house must be affordable | The price is below $650,000 | deck, [buying a house](https://github.com/abossard/bossycode/blob/main/skills/axiomatic-design/graph/nodes/ex-buying-a-house.md) |

## Identity: not essential

| Candidate | Result of removing it | Verdict | Source |
|-----------|-----------------------|---------|--------|
| "Stop", for a road vehicle | No longer a road vehicle | Essential | paper, [road vehicle](https://github.com/abossard/bossycode/blob/main/skills/axiomatic-design/graph/nodes/ex-road-vehicle.md) |
| "Mobility", for a phone | Still a phone, no longer a mobile phone | Essential for a mobile phone only | paper, [phone](https://github.com/abossard/bossycode/blob/main/skills/axiomatic-design/graph/nodes/ex-phone.md) |
| "Show a dark theme", for an invoicing tool | Still an invoicing tool | A need of its own or out of scope: ask | ours |

## Independent, and constraints that pose as FRs

| Statement | Problem | Better | Source |
|-----------|---------|--------|--------|
| FR1 Respond quickly. FR2 Keep p95 latency under 200 ms. | The same requirement twice. | One FR with the range | ours |
| Keep the monthly cloud bill under $500 | No single DP delivers it and every DP adds to it. | An input constraint | ours, [constraints in software](https://github.com/abossard/bossycode/blob/main/skills/axiomatic-design/graph/nodes/sw-constraints.md) |
| Must be written in Go | Bounds the solutions and does nothing for the customer. | An input constraint, after asking whether it is a mandate | ours |
