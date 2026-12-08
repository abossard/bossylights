The operator needs the following functions:

- Find a fixture definition.
- Select a fixture mode.
- Identify the physical fixture.
- Place a fixture in a free output slot.
- Group fixtures.
- Order fixtures in a group.

Requirements and ranges

Requirement 1
Find a fixture definition.
Range: unconfirmed
Show the supported definition for the selected fixture.

Requirement 2
Select a fixture mode.
Range: unconfirmed
Select one mode from the chosen fixture definition. If BossyLights refuses the mode change, keep the current fixture and mode.

Requirement 3
Identify the physical fixture.
Range: unconfirmed
Identify the selected physical fixture when a working output is available.

Requirement 4
Place a fixture in a free output slot.
Range: unconfirmed
Place one supported fixture in one selected mode in a free output slot.

Requirement 5
Group fixtures.
Range: unconfirmed
Create a fixture group. Add each selected fixture to the group. Move a selected fixture to a different group. Treat one group change as one operator action.

Requirement 6
Order fixtures in a group.
Range: unconfirmed
Set the order of the fixtures in a selected group. Keep the order after BossyLights restarts. Use the saved order when BossyLights runs a show look.

Known user symptoms

Trigger: The operator selects invalid fixture data or an invalid mode.
Effect: The bad data can enter the active show. The mode list can disappear. The saved show can fail to open.
Expected: The show refuses the bad data. The active show does not change.

Trigger: The operator searches for a fixture definition.
Effect: The search can show no useful match, a surprising match, or a slow result.
Expected: The search shows the valid definition that the operator selects.

Trigger: The operator asks BossyLights to identify a fixture while the operator adds the fixture.
Effect: BossyLights can try to identify the fixture before the fixture is ready.
Expected: BossyLights identifies the selected physical fixture.

Trigger: The operator places a fixture with a valid mode in a free output slot. The operator starts valid visual content.
Effect: The fixture can show the wrong color, brightness, or light function. The saved show can fail to open.
Expected: Each selected function reaches the selected fixture. The complete saved show opens.
