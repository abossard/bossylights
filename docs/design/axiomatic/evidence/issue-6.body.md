The operator needs the following functions:

- Create reusable visual content.
- Edit reusable visual content.
- Choose one value for each light setting.
- Start visual content at a selected musical time.
- End selected visual content.

Requirements and ranges

Requirement 1
Create reusable visual content.
Range: unconfirmed
Create one approved kind of reusable visual content. Keep the content in the selected show.

Requirement 2
Edit reusable visual content.
Range: unconfirmed
Change one selected setting of reusable visual content. Keep the edited content everywhere the show uses that content.

Requirement 3
Choose one value for each light setting.
Range: unconfirmed
Set one value for each selected light setting when zero, one, or several controls request a value.

Requirement 4
Start visual content at a selected musical time.
Range: unconfirmed
Start one item of visual content now, at the next beat, or at the next bar, as the operator selects.

Requirement 5
End selected visual content.
Range: unconfirmed
End the selected visual content. Show the next value that the active rule allows. A late action to end old content does not change the current value.

This request does not include recording or following music. It does not include automatic show actions, cue lists, or selection of a music source.

Known user symptoms

Trigger: The operator starts a timing action while BossyLights uses a different musical clock.
Effect: The beat position can move. The previous musical clock can lose control.
Expected: Only a selected operator action changes the active musical clock.

Trigger: The operator makes visual content stay active. The operator ends the active content.
Effect: The display can hide active content. An end action can leave old content active. A late end action can stop newer content.
Expected: The display lists each active item. The selected end action shows the next allowed value. A late end action changes nothing.

Trigger: The operator makes several valid changes to visual content quickly.
Effect: A valid change can show a misleading failure.
Expected: Each valid change produces the selected value or one clear refusal.

Trigger: Several controls request a value for one light setting.
Effect: The screen, controls, and light can use different control rules.
Expected: The screen, controls, and light use the same rule for the light value.

Trigger: BossyLights receives a request to change visual content without permission.
Effect: The request can change the active show.
Expected: The show refuses the request. The previous show state does not change.

Trigger: The operator starts valid visual content on a supported fixture.
Effect: The fixture can show the wrong color, brightness, or light function. The saved show can fail to open.
Expected: Each supported fixture shows the selected result. The complete saved show opens.
