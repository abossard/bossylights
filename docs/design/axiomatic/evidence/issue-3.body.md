The operator needs the following functions:

- Change one light after the application starts.
- Show the current show state.
- Show the reason for each refusal.
- Create a new show.
- Open a selected show.
- Save a copy of the current show in a selected location.
- Name the current show.
- Save show changes automatically.
- Restore the saved show after a restart.
- Undo the latest show change.
- Redo the latest undone show change.

Requirements and ranges

Requirement 1
Change one light after the application starts.
Range: unconfirmed
The operator causes the first light change less than 60 seconds after the application starts. A simulated result or a preview result does not count.

Requirement 2
Show the current show state.
Range: unconfirmed
Show the name of the open show. Show whether the light output is active. Show each running show look. Show each running pattern. Show the current Master level. Show each held control. Show the connection state. Show each output fault.

Requirement 3
Show the reason for each refusal.
Range: unconfirmed
Show one reason for each refused action. Name the failed action. Keep the active show unchanged.

Requirement 4
Create a new show.
Range: unconfirmed
Create one empty show. Make the new show active. Put the lights in the selected starting state for the new show.

Requirement 5
Open a selected show.
Range: unconfirmed
Open one selected valid and complete show. Restore the saved fixture patch. Restore the saved show looks. Restore the output settings. If BossyLights refuses the open, keep the previous complete show active.

Requirement 6
Save a copy of the current show in a selected location.
Range: unconfirmed
Save a complete copy of the current show in the selected location. Make the saved copy active. If the save fails, keep the active show unchanged. Keep the selected location unchanged.

Requirement 7
Name the current show.
Range: unconfirmed
Use a valid name with one or more characters. Refuse an invalid name. Do not change any light value when the name changes.

Requirement 8
Save show changes automatically.
Range: unconfirmed
Save each show change that BossyLights accepts. The operator does not need to select Save.

Requirement 9
Restore the saved show after a restart.
Range: unconfirmed
After BossyLights restarts, restore each running show look. Restore each held control. Restore the selected Master level. Restore the Blackout state. Restore the timing position.

Requirement 10
Undo the latest show change.
Range: unconfirmed
Undo the latest change with an available Undo action. Treat one complete operator action as one Undo item.

Requirement 11
Redo the latest undone show change.
Range: unconfirmed
Redo the latest change with an available Redo action.

This request does not include recording or following music. It does not include automatic show actions or extra show views.

Known user symptoms

Trigger: The operator makes the first supported show action.
Effect: The rig can show no light change.
Expected: The action changes one light. A refused action shows one clear reason.

Trigger: The operator starts the show. The operator changes the light output. The light output stops.
Effect: The display can differ from the rig. The show can give the wrong reason for a failure.
Expected: The display matches the rig. BossyLights gives one clear reason for each failure.

Trigger: BossyLights receives a change request without permission. The operator makes a live change while another show action runs. The operator enters invalid input.
Effect: The active show can change. A valid action can remain unfinished. A refusal can give the wrong reason.
Expected: BossyLights refuses invalid requests. BossyLights refuses requests without permission. The active show does not change.

Trigger: The operator opens a show. The operator changes a saved show.
Effect: Part of the show can change while the rest of the show stays unchanged. The saved show can fail to open again.
Expected: The complete show opens as one state. A failed change keeps the previous complete show.
