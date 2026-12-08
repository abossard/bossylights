The operator needs the following functions:

- Map a physical control to a show action.
- Remove a physical control map.
- Choose controls for the show.
- Arrange the selected controls.
- Pick up a show value with a physical control.

Requirements and ranges

Requirement 1
Map a physical control to a show action.
Range: unconfirmed
Map each approved physical control to one supported show action. For an invalid or conflicting new map, keep the current map.

Requirement 2
Remove a physical control map.
Range: unconfirmed
Remove one selected control map. The physical control no longer starts the mapped action.

Requirement 3
Choose controls for the show.
Range: unconfirmed
Add a selected supported type of control to the show. Remove a selected type of control from the show. Keep every approved show action available from at least one control.

Requirement 4
Arrange the selected controls.
Range: unconfirmed
Set the position and size of each selected control in the approved control area.

Requirement 5
Pick up a show value with a physical control.
Range: unconfirmed
A physical control can move without changing the show value. After the operator picks up the value, the show value follows the physical control.

This request does not include another application that reads the show. It does not include another application that controls the show.

Known user symptoms

Trigger: The operator maps a physical control. The operator uses a physical control that already has a map.
Effect: The control can start the wrong show action. BossyLights can replace an existing map without a clear refusal.
Expected: The show applies the selected map only. A conflict leaves the current map unchanged.

Trigger: The operator uses a mouse, touch input, or a keyboard in the selected control area.
Effect: The operator cannot see the selected control. The operator cannot reach the control. The operator cannot operate the control with the selected input.
Expected: The operator sees each selected control. The operator reaches each selected control. The operator operates each selected control with every selected input.

Trigger: A physical control is at one value. The operator opens a show that has a different value. The operator then moves the physical control.
Effect: The light value can jump before the operator picks up the show value.
Expected: The show value follows the physical control only after the operator picks up the value.
