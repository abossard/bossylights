The operator needs the following functions:

- Send fixture values to the selected outputs.
- Keep light output active when the operator cannot control the show.
- Restore light output when the selected light output works again.
- Turn off selected light output on request.
- Adjust selected light levels.
- Stop light output on request.

Requirements and ranges

Requirement 1
Send fixture values to the selected outputs.
Range: unconfirmed
Send each selected fixture value to every selected output for one full evening on one real rig.

Requirement 2
Keep light output active when the operator cannot control the show.
Range: unconfirmed
Keep the selected light output active while the operator cannot control the show.

Requirement 3
Restore light output when the selected light output works again.
Range: unconfirmed
Restore the selected light output when the selected light output works again.

Requirement 4
Turn off selected light output on request.
Range: unconfirmed
Turn off every selected light output when the operator requests dark output. Restore the earlier light values when the operator ends dark output. Keep each other required light value unchanged.

Requirement 5
Adjust selected light levels.
Range: unconfirmed
A selected dimmer is at 70%. The operator sets the level control to 50%. The resulting light level is 35%. BossyLights applies the level control once.

Requirement 6
Stop light output on request.
Range: unconfirmed
Stop every active output after the operator requests Stop. BossyLights reports Stop as complete only after every output stops.

This request does not include recording or following music. It does not include automatic show actions or a later sound-output function.

Known user symptoms

Trigger: The operator sends a live action during other show work. One output does not finish a stop.
Effect: The light change can arrive late. Live control can freeze. A stop can take tens of seconds.
Expected: The light change reaches the rig before the selected time limit. The show gives a clear reason for a refusal.

Trigger: The operator opens a show that has light output. The operator changes the light output.
Effect: The selected value can reach the wrong fixture. The selected value can reach only part of the rig. A level change can alter the wrong value.
Expected: Only the selected fixture receives the selected value. A level change alters final brightness only.

Trigger: The selected light output stops working. The selected light output works again.
Effect: The display can say that the output is healthy while the rig has no output. The display can give the wrong failure reason.
Expected: The display matches the rig. BossyLights gives one clear reason when the selected light output stops working.

Trigger: The operator cancels an output change. The operator starts a second change before the first change ends.
Effect: A later supported light action can stay unavailable.
Expected: A cancellation blocks only the selected change. A later supported action remains available.

Trigger: The operator requests dark output. The operator sets the light level to zero.
Effect: A selected light output can stay on.
Expected: Every selected light output turns off.

Trigger: The operator requests Stop.
Effect: The Stop action can report done before the light output stops.
Expected: The Stop action reports done only after every selected output stops.
