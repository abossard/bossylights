# Desk evidence: ChamSys MagicQ

| Field | Value |
|---|---|
| Desk | ChamSys MagicQ (MagicQ PC and MQ consoles) |
| Manual read | MagicQ manual 1.9.9.x. We read it on 2026-12-08. |
| Base URL | `https://docs.chamsys.co.uk/magicq/1.9.9.x/manual/` (short form `M/` below) |
| Change notes | `https://docs.chamsys.co.uk/magicq-change-notes/stable/` (short form `CN/` below) |
| Old URL | `secure.chamsys.co.uk/help/documentation/magicq/` now redirects to `uk.chamsyslighting.com`. The manual moved to the base URL above. |
| Forum | `secure.chamsys.co.uk/forum/` also redirects to the home page. We could not read a forum page. |
| Quotes | The quotes are copies of the manual text. We keep the spelling errors of the manual. |

## Numbers for design ranges

| Topic | MagicQ value | Source page |
|---|---|---|
| Network output rate | 39 frames a second, 1 frame a second when no data changes | `M/settings.html` Reduced Rate Output |
| Changed data | MagicQ sends it 3 times, then 1 time per second | `M/settings.html` Reduced Rate Output |
| Direct DMX timing, Maximum | break 100 µs, mab 12 µs, slot 50 µs | `M/settings.html` DMX Frame Timing |
| Auto backup | up to 60 s after a change (default "On Changes"), or every 60 s ("Always") | `M/settings.html` Auto Backup |
| Unsaved warning | after 10 minutes | `M/system_management.html` |
| Backup archive | one file for each quarter hour, one file for each day of the week | `M/system_management.html` |
| Undo | 4 programmer steps, then actions. A show load or a restart resets the history | `M/buttons.html` |
| Blackout | DBO. The default is "DBO Momentary". "DBO toggle" is an option. Only HTP channels | `M/settings.html`, `M/playback.html` |
| Grand Master | scales only HTP channels. It does not change LTP channels | `M/playback.html` |
| Fader pick-up | the fader must match the level before it takes control (faders without motors, Fader Mode "Combined") | `M/settings.html` Fader Mode |
| Activation threshold | default 0 | `M/cue_stack_settings.html` |
| MIDI map | 1000 Automations. MIDI controls PB1 to PB34 (console) and PB1 to PB10 (PC) | `M/automation.html`, `M/MIDI.html` |
| Soft reset | show runs again in about 2 to 3 seconds | `M/introduction.html` |
| Hot takeover | detect 5.00 sec, fade 3.00 sec (defaults) | `M/settings.html` |
| Console battery | 5 to 15 minutes | `M/introduction.html` |
| MagicDMX Basic | 5 hours of continuous use, then DMX levels of 0 | `M/settings.html` |
| Universes | 64 for output on MagicQ PC, 400 for previsualisation | `M/magicq_pc.html` |
| Playbacks | 202 playbacks, 500 pages | `M/console_concepts.html`, `M/playback.html` |
| Execute grid | up to 40 by 40 items, item 1 to 16 boxes wide | `M/execute.html` |
| Speed Masters | 100, rate divisor from divide by 32 to multiply by 32 | `M/busking.html` |

---

## #3.R1 Change one light after the application starts

What MagicQ does
- At start, MagicQ offers a demo show or the last show. If the operator selects the last show, MagicQ loads and runs it.
- A console sends universes 1 to 4 on its rear DMX ports with no setup. MagicDMX sends universe 1 with no setup.
- "Technician Test Head" makes a show with one head at DMX address 1. The operator makes three choices for the head.

Source
- `M/quick_start.html`: "On start up you are presented with an option to load demo shows or to continue the last show. Selecting last show will load and run the last show used on the system. This option can be hidden for subsequent start ups."
- `M/quick_start.html`: "The four DMX outputs on the rear panel automatically output universes 1 to 4 unless they are configured otherwise. The DMX will be output regardless of the "Status" enabled or disabled in the Setup DMX I/O window."
- `M/settings.html`: "MagicDMX Interfaces automatically output on universe 1 when Setup, View Settings, Ports, MagicDMX mode is set to DMX Out."
- `M/magicq_pc.html`: "Simply press the TEST SHOW soft button, confirm that you wish to erase the current show from memory, and select a manufacturer, a head and a mode."
- `M/settings.html`: "Outputs must be configured and enabled before the console will output data."

Numbers
- Cold start time: we found no value in the manual. We searched for "boot", "start up", "seconds to start".
- Soft reset: "the MagicQ application will be running the show again within about 2-3 seconds." (`M/introduction.html`)
- Test show: head "patched at DMX address 1 on the first Universe", "The 48 faders show up to 48 channels of the head." (`M/magicq_pc.html`)

## #3.R2 Show the current show state

What MagicQ does
- A Status Display shows the time, ADD or SWAP, the page, and warning flags.
- The area above each playback shows the Cue Stack name, the current Cue, the next Cue and a percentage.
- The Outputs Window shows the value of each head. Up to 4 Outputs Windows can be open.

Source
- `M/console_layout.html`: "The Status Display shows the current date and time, the ADD / SWAP status of the console and other relevant status information."
- `M/playback.html`: "This includes the name of the Cue Stack that is loaded on the playback, the current Cue and the next Cue. The status of the Cue is shown as a percentage along with an indication of whether the Cue is running or paused."
- `M/troubleshooting.html`, Mode/Safety Flags: "Master=0 | The grand master or sub-master level is at zero." and "DBO | Dead Blackout button is active." and "Blind | Blind mode is on (programmer is not output from the console)."
- `M/troubleshooting.html`, Protocol/Output Conflicts: "Art Cflct | Art-Net conflict: Another device outputting the same Art-Net Universe."
- `M/troubleshooting.html`, Other: "Shift / Ctrl | The Shift or Ctrl key is currently held down."
- `M/troubleshooting.html`, Multi-Console: "NoCon | Not connected to the sync partner console"
- `M/outputs_windows.html`: "MagicQ supports up to 4 different Output Windows."

Numbers
- Master level: the Status Display shows only the flag "Master=0". We found no current level in percent there.
- Show name on screen: we found no statement. We searched for "show name", "title bar", "name of the show".
- Wing display: "The name can be up to 12 characters." (`M/playback.html`)

## #3.R3 Show the reason for each refusal

What MagicQ does
- The Input Display confirms an accepted command and shows an error message for a command that is not possible.
- Playback mode "Safe" does not allow changes.
- A user without access cannot overwrite or remove Groups or Cues that contain disallowed channels.

Source
- `M/console_layout.html`: "After a command has been entered it also confirms that the command has been accepted and shows any error messages when a command is not possible."
- `M/settings.html`: "In Safe mode, making changes is not allowed and backups are turned off to any possible interference with the running of the show."
- `M/system_management.html`: "They can not record over, merge into or remove any Groups or Cues that contain disallowed channels."

Numbers
- List of refusal texts: we found none. We searched for "error message", "not allowed", "reject", "invalid", "refus".
- MagicQ does not refuse every bad request. In #3.R5, a show with too many universes loads, and MagicQ loses data. In #8.R1, MIDI Learn replaces a map.

## #3.R4 Create a new show

What MagicQ does
- The operator presses the NEW SHOW soft button in the Setup Window. Then the operator confirms with YES and chooses a mode.
- The new show has no patch, no programming and no palettes. MagicQ keeps the console settings.

Source
- `M/quick_start.html`: "To start a new show, go to the Setup Window and press the NEW SHOW soft button. This will clear the current show from memory – shows that have been previously saved to disc will not be affected. You will be asked to confirm by selecting YES."
- `M/quick_start.html`: "Starting a show clears all patching, all programming and all palettes. It does not clear console specific options such as the configuration of the DMX outputs or the calibration of the touch screen."

Numbers
- Start modes: "There is a choice of six modes." (`M/quick_start.html`): Live (Chase), Live (Cue Stack), Theatre non- track, Theatre tracking, Hog II warp, Custom Settings.
- Light state after NEW SHOW: we found no statement. An empty patch has no heads to control.

## #3.R5 Open a selected show

What MagicQ does
- The operator presses LOAD SHOW in the Setup Window, then confirms. The load erases the current programming.
- The load restores show data and show settings. MagicQ loads console settings (DMX outputs, network) only with SHIFT and LOAD SHOW+CON.
- MagicQ loads a show with more universes than the console has, but it loses data. MagicQ does not refuse the show.

Source
- `M/system_management.html`: "If you load a new show it will erase any existing programming. The console will prompt you for confirmation."
- `M/system_management.html`: "By default when a show is loaded, only the show data and settings are loaded – the console settings are not loaded – so the console settings are not affected."
- `M/system_management.html`: "If you try to load a show with more channels used than the MagicQ console supports then it will ignore any channels above the number of supported universes and will save the show using a default show name rather than the original show name to avoid the ignored heads being removed from the original show file."
- `M/system_management.html`: "Be careful to choose which type of show file you want to load – the .shw files are the ones you saved, whilst the .sbk ones are auto backups."

Numbers
- A load removes the Undo history: "The Undo history is reset when loading a new show file, or restarting the console." (`M/buttons.html`)
- "Keep the previous show when the open fails": we found no statement. We searched for "corrupt", "fail", "invalid" in `system_management`.

## #3.R6 Save a copy of the current show in a selected location

What MagicQ does
- SAVE SHOW with a new file name writes a `.shw` file. The manual recommends different names as points that the operator can return to.
- BACKUP TO USB writes to a USB memory stick.
- A name that ends in `_001` makes the next SAVE SHOW suggest `_002`.

Source
- `M/system_management.html`: "You can chose any filename. The console will automatically set the file extension to .shw."
- `M/system_management.html`: "To backup to USB memory stick, first insert a USB memory stick into the USB slot in the front or the back of the console then press the BACKUP TO USB soft button in the Setup Window."
- `M/system_management.html`: "To start an auto incrementing show file, save a show file with the last part of the name set as _001. When you next press SAVE SHOW, MagicQ will suggest saving to _002."
- `M/shortcuts.html`: "Save show to current show file name | SHIFT + CTRL + REC"

Numbers
- Increment range: "all 3 digits must be present" and "When the number _999 is reached MagicQ will not auto increment and will request a new name." (`M/system_management.html`)
- USB stick: "formatted for a standard Windows file system (FAT32) and be 32GB or less" (`M/system_management.html`)
- Show size: "MagicQ show files are typically only a few megabytes in size" (`M/quick_start.html`)
- Behaviour when a save fails: we found no statement. We searched for "save" with "fail", "error", "disk full".

## #3.R7 Name the current show

What MagicQ does
- MagicQ has no separate function for this. The show name is the file name that the operator types at SAVE SHOW.
- The auto backup uses the same name with the extension `.sbk`.

Source
- `M/system_management.html`: "You can chose any filename. The console will automatically set the file extension to .shw."
- `M/system_management.html`: "It uses the same show name but with the file extension .sbk."
- `CN/version1-9-5/v1.9.5-change-notes.html`: "When loading shows from the demos folder MagicQ now always changes the name to use the main show folder. This ensures autosaves and subsequent saves go into the main show folder and do not affect the ChamSys provided demo show files."

Numbers
- Rules for a valid name (length, characters): we found none. We searched for "file name", "characters", "invalid".

## #3.R8 Save show changes automatically

What MagicQ does
- Auto Backup writes a `.sbk` file. It is not the operator's `.shw` file.
- The default is "On Changes": MagicQ makes a backup up to 60 seconds after a change. The Status Display shows "AutoS" while MagicQ writes the file.
- The operator can turn it off. Playback mode "Safe" turns it off.

Source
- `M/settings.html`, Auto Backup: "When this option is set to "On Changes", MagicQ will only back up your show file after changes are made. The backup is scheduled up to 60 seconds after the change." and "When this option is set to "Always", backups will be made every 60 seconds." and "Default: On Changes"
- `M/settings.html`: "When this option is set to "No", no backups will be saved. "No" is recommended during playback of very large show files to avoid slowing the response of the console."
- `M/system_management.html`: "The Setup Window indicates when the show has not been saved (or autosaved) for over 10 minutes."
- `M/system_management.html`: "By default the console stores an archive of the show files for every quarter of an hour of the day, and for every day of the week."
- `M/troubleshooting.html`: "AutoS | An automatic show file backup is currently being written."

Numbers
- Interval: up to 60 s after a change, or every 60 s.
- Warning: after more than 10 minutes without a save.
- Archive: one file for each quarter hour. MagicQ keeps it for 24 hours. MagicQ keeps the daily files for 7 days. "Archive files are overwritten every 24 hours, except for the daily files which are overwritten every 7 days." (`M/system_management.html`)
- Not in the auto save: "The show extras file is not saved during auto saves" (`M/system_management.html`)

## #3.R9 Restore the saved show after a restart

What MagicQ does
- At start, MagicQ loads the last saved file: the operator's save or the last auto backup.
- QUIT writes a backup. At the next start, MagicQ loads the state at QUIT.
- MagicQ starts the running Cue Stacks again only when "Activate Playbacks on Start" is "Last Active". The default is "None".

Source
- `M/system_management.html`: "When MagicQ starts up it loads the last show file that was saved – either a file explicitly saved by you, or the last backup file it automatically saved."
- `M/system_management.html`: "When you shut down MagicQ through the QUIT soft button in the Setup Window, it automatically saves a backup copy of your show with a .sbk extension. When you subsequently restart MagicQ this file will be re-loaded."
- `M/settings.html`, Activate Playbacks on Start: "When set to "Last active" then after a reset, MagicQ will reactivate Cue Stacks that were running when the console was powered down or reset. MagicQ will start the Cue Stacks from the step that they were previously on." and "Default: None"
- `M/playback.html`: "The playback rate is stored in the show file, so that the rate will persist over resets and power downs."
- `M/programmer.html`: "Parking persists over shutdowns and resets. Parking information is stored in the show file."
- `M/quick_start.html`: "The console remembers all windows that were open when the console was last used."

Numbers
- Restart time (soft reset): about 2 to 3 seconds (`M/introduction.html`).
- Options for Activate Playbacks on Start: PB1, Last Active, Wing PB1, Cue Stack 1, Macro 1, Lamp On all.
- Timing position: MagicQ restores the step. We found no statement about the fade position inside a step.
- Master level and Blackout after restart: we found no statement. The Grand Master is a physical fader. The DBO default is momentary.
- A held control after restart: we found no statement. We searched for "after a reset", "persist".

## #3.R10 Undo the latest show change

What MagicQ does
- UNDO first undoes programmer changes, up to 4 steps. Then it undoes actions: Record, Set, Move, Copy, Remove and Patch.
- CTRL and UNDO opens an Undo History window. The operator can move backward and forward in it.
- The operator cannot undo file functions such as a show load. The history is empty after a show load and after a restart.

Source
- `M/buttons.html`: "Pressing UNDO again will undo any programmer changes for a maximum of 4 undo steps. After this Undo will start undoing actions including Record, Set, Move, Copy, Remove and Patch operations."
- `M/buttons.html`: "MagicQ undo can be set so that all actions can be undone except for a small number of file related functions such as loading a new show file."
- `M/buttons.html`: "The Undo history is reset when loading a new show file, or restarting the console."
- `M/settings.html`, Undo Mode: "Default: Undo Programmer and Actions"
- `M/networking_consoles.html`: "UNDO will undo actions regardless of which console the original action was performed on."
- `CN/version1-9-5/v1.9.5-change-notes.html`: "MagicQ now does not support undo when selecting soft palettes as it was causing significant slow downs on bigger shows."

Numbers
- Programmer undo: 4 steps.
- Depth of the action history: we found no limit. We searched for "undo" in all pages.
- Shortcut on MagicQ PC: "Short cuts CTRL Z and CTRL Y are supported for undo and redo respectively." (`M/buttons.html`)
- Fallback: "If a major mistake is made, or undo is not enabled then you can restore to a previous version of the show file using the Backup Archives feature." (`M/buttons.html`)

## #3.R11 Redo the latest undone show change

What MagicQ does
- SHIFT and UNDO does a redo. CTRL Y does a redo on MagicQ PC.
- A new action after an undo removes the redo items.

Source
- `M/buttons.html`: "It is possible to redo any actions using SHIFT + UNDO. When some changes are undone, then once a new action is performed (e.g. recording a new Cue) it is then not possible to Redo any of the actions that were previously undone."

Numbers
- Redo uses the same history as #3.R10. We found no separate redo limit.

## #4.R1 Find a fixture definition

What MagicQ does
- In the Patch Window, CHOOSE HEAD shows a list of manufacturers and heads. The operator touches a head or moves the cursor to it.
- A filter limits the list: All, Patched, Live, Club, Film/TV, User.
- Search finds heads by channel layout from the DMX chart (dimmer on channel 1, strobe on channel 2).

Source
- `M/quick_start.html`: "Choose the fixture you wish to patch by pressing the CHOOSE HEAD soft button. The Window will change to give you a list of manufacturers and fixtures."
- `M/patching.html`: "In Patch, Choose Head it is possible to filter personalities by type, making it easier to find the personalities required. Filter options include All, Patched, Live, Club, Film/TV and User."
- ChamSys Personality Creation Guide, page 5, `https://api.chamsys.co.uk/docs/chamsys-personality-creation-guide/chamsys-personality-creation-guide-7-6mb-2026-02-12-16-27-179.pdf`: "You can search for a head file in MagicQ by going to the Patch window, selecting Choose Head and then selecting Search."
- Same guide, page 6: "The search result will at first show all manufacturers which have matching results."
- `M/head_editor.html`: "When you save your show, MagicQ writes a copy of the head into the show file, ensuring that your show will work even if it is loaded onto a console which does not have the head files for your chosen heads installed."

Numbers
- Library size: "MagicQ includes a large library of other 50,000 heads in the heads.all file in the heads folder." (`M/head_editor.html`, the word "other" is in the manual)
- Search by a typed name in Choose Head: we found none in the manual. A general text find is available: "MagicQ supports a Find function which searches the text fields in the current focused Window." (`M/console_layout.html`, CTRL F)
- Search speed: we found no value.

## #4.R2 Select a fixture mode

What MagicQ does
- After the head choice, a dialog lists all modes of that head. VIEW MODES shows the channel list of a mode.
- CHANGE MODE changes the mode of a patched head.
- A change to a head type with more channels leaves the head unpatched. MagicQ does not refuse it.

Source
- `M/patching.html`: "MagicQ shows a dialog box with all the different modes for the chosen head. When choosing a mode it is possible to see a more detailed channel list by pressing The VIEW MODES soft button."
- `M/patching.html`: "In the Patch Window, VIEW HEADS, press the CHANGE MODE soft button. MagicQ gives a list of the possible modes."
- `M/patching.html`, Morphing Heads: "If the new head types have more channels than the original head types then MagicQ morphs the heads but leaves them unpatched – the user must then repatch the heads at a suitable location."
- `M/head_editor.html`: "Note that it is not possible to reload a head where the number of channels in the head has been changed."

Numbers
- A refused mode change that keeps the old mode: we found none. We searched for "CHANGE MODE", "morph", "not possible".

## #4.R3 Identify the physical fixture

What MagicQ does
- In the Patch Window, TEST MODE locates the head under the cursor. For a dimmer, TEST MODE sets it to 100%.
- Locate sets more than intensity. It opens the shutter, sets the dimmer to 100%, and sets pan and tilt to the centre.
- For RDM devices, MagicQ sends the RDM identify message to the device at the cursor.

Source
- `M/quick_start.html`: "To test a patched head or dimmer, simply press the TEST MODE soft button (soft button encode C) and the head which the cursor is over will be tested. For heads it locates the whole head; for dimmers it sets the dimmer to 100%. Press the TEST MODE soft button again to turn test mode off."
- `M/controlling_intelligent_heads.html`: "When using Locate typically the shutter is opened, the dimmer is set to 100% (DMX value of 255) and pan and tilt are set to the centre position, (DMX value of 128)"
- `M/network_manager.html`: "The RDM identify command forces a fixture to identify itself. This is usually a flashing white light or continuous pan, tilt and colour scroll."
- `M/patching.html`, Testing Channels: "Note that for channels patched as LTP, the level of the Grand Master does not affect the channel level and after test is turned off the channel remains at the test level."

Numbers
- Dimmer test level: 100%. Channel test level: the TEST CHANS encoder, or the Grand Master level for TEST SELECT CHANS.
- A check that the output works before the test: we found none.
- MagicQ has a Test output (channel test, universe test patterns). BossyLights rule C7 does not allow it.

## #4.R4 Place a fixture in a free output slot

What MagicQ does
- PATCH IT asks for an address. ENTER uses the next free address. The title bar shows this address.
- The operator can type the address: `10@2-20` is 10 heads at universe 2, channel 20.
- When the operator moves heads to an address in use, MagicQ shows a prompt. YES moves the other heads aside. NO cancels the move.

Source
- `M/patching.html`: "Press ENTER to patch to the next free address – the title bar shows the next free address that a head of the chosen type can be patched."
- `M/patching.html`: "To patch at the first free address on a universe other than the first universe use +, e.g. for the second universe use 10@+2-1."
- `M/patching.html`: "If you try and move to a location where there are already channels patched then MagicQ will prompt whether you wish to continue and move the already patched channels aside. If you confirm YES the already patched channels will be moved to the next free locations. If you confirm NO then no move will be performed."
- `M/patching.html`, patch import: "If a head is already allocated at the required DMX address then MagicQ will not patch a new head"
- `M/quick_start.html`: "The offset entered must be higher than the number of channel of the mode selected of the head. For example if the mode of the head being patched is 29 channels, an offset of 28 would not work."

Numbers
- Unpatched head: "To patch a fixture without an address (i.e. patch it unpatched) patch @ 0." (`M/patching.html`)
- Extra addresses: "Up to 5 additional DMX channels can be set up for each Head in addition to the main DMX address." (`M/patching.html`)
- Universes: "MagicQ PC/Mac supports 400 universes for Previsualisation and 64 universes for full output." (`M/magicq_pc.html`)
- Patch takes effect at once: "Patching can be carried out at any time and has an immediate effect." (`M/patching.html`)

## #4.R5 Group fixtures

What MagicQ does
- The operator selects heads, then presses RECORD and a Group item.
- MagicQ makes an "All" Group for each head type at patch time.
- A head can be in many Groups. MagicQ has no "move to a different group" action. The operator removes the head from one Group and records it in the other.

Source
- `M/selecting.html`: "Press RECORD and then select the Group you wish to record either by pressing the touch screen or by using the cursor keys and then pressing ENTER."
- `M/selecting.html`: "MagicQ automatically creates an All Group for each different type of fixture patched in the show."
- `M/groupcues.html`: "Heads can be in multiple Groups so it is possible to create Cues with multiple Groups referencing the same Head."
- `M/selecting.html`: "Heads can be removed from the Group using REMOVE. Changes take immediate effect - there is no need to Update or Record."
- `M/buttons.html`: "After this Undo will start undoing actions including Record, Set, Move, Copy, Remove and Patch operations."

Numbers
- Maximum number of Groups: we found none. We searched for "groups" with "up to", "maximum".
- One Record is one undo action (quote above). A move between Groups is two actions.

## #4.R6 Order fixtures in a group

What MagicQ does
- The Group keeps the selection order of the heads at record time.
- In the Group Window, VIEW HEADS, filter "Sel Group", MOVE changes the order of the heads in the Group. No Record is necessary.
- Fades and FX use the order that the Group holds.

Source
- `M/selecting.html`: "When filtering to Sel Group Heads can be moved around in the Group changing their selection order. Heads can be removed from the Group using REMOVE. Changes take immediate effect - there is no need to Update or Record."
- `M/selecting.html`: "The Group itself stores information regarding the chosen Selection Order, Odd/Even, Segments, Chunks, Pair or Col Tag."
- `M/selecting.html`: "Group Cues and Group FX use the Element selection stored in the Group to determine the elements to apply the Cue to and the order for any fades / FX."
- `M/selecting.html`: "MagicQ sets the size of the Group Grid sufficient to fit all the Heads from the Group and automatically inserts into the Group Grid using the order of the Heads in the Group."
- `M/FX_engine.html`: "Rnd uses a random order for the FX. Note that for Group FX the random order will change each time the Cue is loaded into the Cue Engine - for example when reloading the show file / restarting the console."

Numbers
- Order after a restart: the order is in the Group. The Group is in the show file. Only the "Rnd" FX order changes at each load (quote above).

## #5.R1 Send fixture values to the selected outputs for one full evening on one real rig

What MagicQ does
- Each universe has an output type and a status in Setup, View DMX I/O: direct DMX, Art-Net, sACN, Pathport, ShowNet.
- Network output is 39 frames a second. With the default "Changes only", MagicQ sends unchanged data once per second.
- The low cost MagicDMX Basic interface stops after 5 hours of continuous use.

Source
- `M/settings.html`, Reduced Rate Output: "This means that when data is not changing it reduces the output data from 39 frames a second down to 1 frame. When data changes MagicQ will send the data 3 times before reducing the rate of sending to 1 per second." and "Default: Changes only"
- `M/settings.html`: "When set to "Reduced" MagicQ outputs at half the normal frame rate. This option does not affect the DMX frame rate of direct DMX ports or of external DMX nodes."
- `M/settings.html`, DMX Frame Timing: "When set to "Maximum (default)" the console will output direct DMX512 data at its fastest speed. The break will be 100 μs, the mark after break (mab) will be 12 μs, and the slot time will be 50 μs giving an inter-byte time of 6 μs."
- `M/settings.html`: "Note that the MagicDMX Basic version is limited to 5 hours of continuous use. When the time is close to expiring warnings will be shown. On expiry the MagicDMX will send out DMX levels of 0."
- `M/quick_start.html`: "Note that if you have a large show file you may wish to turn auto backups off during playback."

Numbers
- Network rate: 39 frames a second, half of that in "Reduced", 1 frame a second for unchanged data.
- Direct DMX frame time, which we calculated from the quoted timing for 513 slots (this is not a value from the manual): Maximum 25.76 ms (38.8 Hz), Fast 27.39 ms (36.5 Hz), Slow 29.08 ms (34.4 Hz).
- "Fast": break 150 µs, mab 50 µs, slot 53 µs. "Slow": break 250 µs, mab 100 µs, slot 56 µs (`M/settings.html`).
- Art-Net unicast: "MagicQ will still broadcast that universe once per second" (`M/settings.html`)
- MagicDMX Basic: 5 hours.
- RDM load: "Background RDM checking requires a lot of RDM traffic, particularly on larger lighting rigs or with complex fixtures, which may slow down DMX refresh rates." (`M/network_manager.html`)
- Channel damping: "between 0 and 5 seconds in 0.33 second intervals" (`M/patching.html`)

## #5.R2 Keep light output active when the operator cannot control the show

What MagicQ does
- A lock mode stops all operator input. The manual describes it as a protection for the output.
- A second console takes over the universes when the first console stops (hot takeover).
- Consoles have a battery for short power losses.

Source
- `M/settings.html`: "The console supports a simple locking mode to avoid accidental button presses affecting the output or programmed data." and "The console will not accept any button presses, fader moves, encoder moves or touch presses while it is locked."
- `M/multi_console.html`: "Whenever there is no received DMX traffic on the network for a particular universe, the back-up console starts sending data for that universe."
- `M/multi_console.html`: "When set to manual the output is frozen until the operator decides what new look to change to."
- `M/introduction.html`: "The battery when fully charged will support the console for between 5 and 15 minutes."
- `M/troubleshooting.html`: "If all 10 S buttons are flashing blue this indicates that the console front panel is not communicating with the console main processor."

Numbers
- Hot Takeover Detect Time: "Default: 5.00 sec" (`M/settings.html`)
- Hot Takeover Fade Time: "Default: 3.00 sec" (`M/settings.html`)
- Battery: 5 to 15 minutes. Fast power fail option: "the console will only wait 10 seconds for a user cancel before auto shutting down" (`M/system_management.html`)
- An engine process that continues after the window closes: MagicQ has no equivalent. MagicQ is one application. We searched for "process", "background", "window closed".
- Output state while the front panel has no link to the main processor: we found no statement.

## #5.R3 Restore light output when the selected light output works again

What MagicQ does
- With hot takeover in "Preferred mode", the back-up console stops when the main console sends data again.
- After a network break between two consoles, the console with the lower IP address becomes Master.
- After its time limit, MagicDMX Basic does not start again by itself. The operator must unplug it and restart MagicQ.

Source
- `M/multi_console.html`: "As soon as data reappears, the back-up console stops sending data."
- `M/multi_console.html`: "When the network between the consoles is reconnected then both consoles will detect the other consoles at the same instance. The console with the lower IP address will become the Master."
- `M/settings.html`: "The MagicDMX Basic interface must then be unplugged and MagicQ software restarted to use the device again."
- `M/settings.html`: "When connected the interface should be shown under Setup, View Status, Interfaces, USB Port Type as "En"."

Numbers
- Behaviour when the operator disconnects a USB DMX interface or a wing during a show and connects it again: we found no statement. We searched for "reconnect", "unplug", "disconnected", "connection lost".
- Output fault display: MagicQ shows only conflict flags (`Art Cflct`, `sACN Cflct`, `Out Cflct`, `Net Dis`, `Inv Net`). We found no "no output device" flag.

## #5.R4 Turn off selected light output on request (Blackout)

What MagicQ does
- The DBO button sets all HTP channels (intensity) to zero. When the operator releases the button, MagicQ restores the earlier levels.
- LTP channels (position, colour, beam) do not change.
- A Cue Stack with "Ignore Masters" stays on. Patch minimum levels stay on.

Source
- `M/playback.html`: "Pressing this button causes all HTP values to be set to zero, thus generating a black out. Releasing the button causes the original HTP levels to be restored. LTP channels are not affected by the DBO button."
- `M/settings.html`, DBO Function: ""DBO Momentary" and "DBO toggle" cause all intensity channels on the output to be set to 0%." and "Default: DBO Momentary"
- `M/advanced_cue_stacks.html`: "Cue Stacks set with this option are not affected by grand master, sub master, DBO button."
- `M/patching.html`: "The minimum and maximum levels have absolute over-ride over all other playback and programming. Master faders and the DBO button do not affect the minimum and maximum levels."
- `M/OSC.html`: "/dbo | 0 turns on non-zero turns off | Blackout"

Numbers
- Default: momentary (dark only while the operator holds the button). Toggle is an option.
- Fade time for DBO: we found none. The quotes give "set to zero" and "set to 0%".
- Status flag: "DBO | Dead Blackout button is active." (`M/troubleshooting.html`)
- RGB heads without an intensity channel go dark too: "Red, Green, Blue channels in fixtures that do not have an Intensity channel are patched as HTP." (`M/console_concepts.html`)

## #5.R5 Dimmer 70%, level control 50%, result 35%, applied once

What MagicQ does
- The Grand Master controls the HTP output level of the console. A fader scales levels in proportion.
- The manual has no worked number such as 70% and 50% gives 35%.
- More than one master can scale the same channel: playback fader, Sub Master, Grand Master, Group Masters.

Source
- `M/playback.html`: "the Grand Master, which controls the overall HTP output level of the console, and the Sub Master, which controls the HTP output level of the playbacks."
- `M/cue_stack_settings.html`: "The fader controls the levels proportionately from 0% to 100% through the length of the fader."
- `M/cue_stack_settings.html`: "The overall intensity level of HTP channels is also affected by the Grand Master and the Sub Master and any active Group Masters."
- `M/cue_stack_settings.html`: "It is possible to have multiple Intensity Masters that control the same channel which work proportionately."

Numbers
- Result value for 70% and 50%: we found no number. "Proportionately" gives 35% as the product.
- Masters in the chain for one playback channel: up to 4 kinds (playback fader, Sub Master, Grand Master, Group Masters). MagicQ applies each one.

## #5.R5f Scale the final intensity of the selected lights by the level control (Master)

What MagicQ does
- Grand Master: all HTP channels from playbacks and programmer. Sub Master: HTP channels of playbacks.
- A Cue Stack can be an Intensity Master for one Group of channels. At 100% it has no effect.
- LTP channels do not follow a master. "Ignore Masters" removes a Cue Stack from the control of the masters.

Source
- `M/settings.html`, Grand Master Function: "By default the Grand Master controls levels of channels from both the Playbacks and the Programmer."
- `M/playback.html`: "LTP channels are not affected by the master faders."
- `M/cue_stack_settings.html`: "When the fader is at 100% then the Intensity Master has no effect. As the fader is lowered then all the channels under control have their intensity reduced."
- `M/cue_stack_settings.html`: "The Group Id settings specifies the group of channels that are under control of the Intensity Master."
- `M/cue_stack_settings.html`: "When set to Yes, then the levels of HTP channels ignore Grand Master and Sub Master faders and FX Size Masters. They also ignore DBO."

Numbers
- Range: 0% to 100%.
- Status flag at zero: "Master=0 | The grand master or sub-master level is at zero." (`M/troubleshooting.html`)
- First troubleshooting question for no output: "Are the Grand Master and Playback Master faders up?" (`M/troubleshooting.html`)
- Protection against sudden changes for an Intensity Master: "In order to avoid sudden changes in output level the fader should be raised to 100% before activating or releasing." (`M/cue_stack_settings.html`)

## #5.R6 Stop light output on request

What MagicQ does
- MagicQ has no equivalent as one Stop command with a "complete" report.
- The operator can disable each universe in Setup, View DMX I/O. The direct rear ports send data and ignore that status.
- "Inhibit Outputs" stops DMX from every console of the system. QUIT ends the application.

Source
- `M/settings.html`: "To use Art-Net simply configure the Output Universe type to Art-Net, set the 'Out Uni' field to the desired Art-Net universe and set the 'status' for the universe to enabled."
- `M/quick_start.html`: "The DMX will be output regardless of the "Status" enabled or disabled in the Setup DMX I/O window."
- `M/settings.html`, Hot Takeover Mode: ""Inhibit Outputs" – Prevents any console in the system, master or slave, from outputting DMX."
- `M/system_management.html`: "To shut MagicQ down, press the QUIT soft button in the Setup Window. When asked for confirmation, select yes."
- `M/troubleshooting.html`: "Inhibit | Hot Takeover is in inhibit mode."

Numbers
- Time to stop, and a report after each output stops: we found none. We searched for "stop output", "disable", "inhibit", "QUIT".
- Output state of the DMX line after QUIT: we found no statement.

## #6.R1 Create reusable visual content

What MagicQ does
- Kinds: Palette (intensity, position, colour, beam), Cue, Cue Stack, FX, Group.
- The operator sets the look in the Programmer, presses RECORD, then selects a Palette item or the S button of a Playback.
- A Cue on a Playback becomes a Cue Stack with one Cue.

Source
- `M/quick_start.html`: "To record a look onto a Cue, first set up the look, then press RECORD and press the S button of the Playback to record the Cue onto."
- `M/quick_start.html`: "Note that recording a Cue onto a Playback, generates a Cue Stack with a single Cue."
- `M/quick_start.html`: "Then press RECORD and select the palette entry you wish to record. By default only selected heads get recorded into a palette"
- `M/console_concepts.html`: "All recording of show data is carried out using the Programmer."
- `M/console_concepts.html`: "If the channel level was set using a Palette, then a reference to the Palette is also stored so that the Cue can keep track of changes to the Palette."

Numbers
- Playbacks: "The console supports 202 Playbacks" (`M/console_concepts.html`). Pages: "MagicQ supports 500 pages of playbacks" (`M/playback.html`).
- Maximum number of Cues, Cue Stacks or Palettes: we found none.
- Content that MagicQ makes at patch time: "typically the 10 basic colours" as Palettes (`M/patching.html`).

## #6.R2 Edit reusable visual content

What MagicQ does
- Include and Update: INCLUDE loads the Cue into the Programmer, the operator changes values, UPDATE writes them back.
- When the operator records a Palette again, MagicQ changes every Cue and Cue Stack that uses it.
- UPDATE without Include lists the Palettes and Cues that the Programmer overrides. The operator chooses which ones to change.

Source
- `M/editing_cues.html`: "First, clear the Programmer, then include the required Cue back into the Programmer. Modify the required values in the Programmer and then use Update to re-record the Cue."
- `M/palletes.html`: "When you record a palette entry that has already been used in programming of Cues and Cue Stacks then the Cues and Cue Stacks will be updated to reflect the changes."
- `M/editing_cues.html`: "When you press Update (when not in Include Mode) a list of all the Palettes and Cues that have been overridden is shown."
- `M/execute.html`: "The Execute Window links to those items in the other windows - it does not create new items."

Numbers
- Time until an edit is live: we found no value. Group order edit: "Changes take immediate effect" (`M/selecting.html`).
- Undo covers the edit: "UNDO can be used to restore the Cue to its previous channel values" (`M/motorisation.html`).

## #6.R3 Choose one value for each light setting

What MagicQ does
- Each channel is HTP or LTP, from the head personality. HTP: the highest value wins. LTP: the last active playback wins.
- The Programmer has priority over all playbacks.
- Zero sources: an LTP channel keeps its value. With one setting, it goes to its default. An HTP channel goes to 0.

Source
- `M/console_concepts.html`: "For HTP channels the value that is output is the highest value of that channel on all of the active playbacks and the programmer."
- `M/console_concepts.html`: "For LTP channels the value output is the value from the last active playback unless that channel is active in the programmer in which case the value output is the value stored in the programmer."
- `M/console_concepts.html`: "The last active playback is the last playback to be raised above zero, which is still above zero. Playbacks that are bumped in using ADD or SWAP buttons automatically become the last active playback until the button is released."
- `M/console_concepts.html`: "Intensity channels should always be patched as HTP. In addition Red, Green, Blue channels in fixtures that do not have an Intensity channel are patched as HTP. All other channels are patched as LTP."
- `M/settings.html`, Programmer Overrides HTP: "When set to "All Playbacks" any HTP channels on Playbacks are overridden by their levels in the programmer." and "Default: All Playbacks"
- `M/settings.html`, Unused Chans Return to Defaults: "When set to "Yes, all heads" this forces all LTP channels to return to their defaults when not controlled by a playback or in the programmer."

Numbers
- Table from `M/console_concepts.html`: Patch HTP: mixing HTP, release to 0 Yes, fader controls level Yes, GM/DBO controls level Yes. Patch LTP: mixing LTP, release to 0 No, fader No, GM/DBO No.
- Options per Cue Stack that change the rule: "All chans controlled LTP", Playback Priority "Above Programmer", "Ignore Masters".
- The rule is in several places (patch, Cue Stack options, Setup). BossyLights rule C2 puts it in one Mixer table.

## #6.R4 Start visual content at a selected musical time

What MagicQ does
- MagicQ has no equivalent for "start at the next beat" or "start at the next bar". A playback starts when the operator presses it.
- MagicQ has tempo functions. Tap to Time on a Speed Master sets the speed. It also aligns the phase of chases and FX to the taps.
- A beat from audio input, a DJ system or MIDI Beat Clock can step a chase or an FX.

Source
- `M/busking.html`: "When Tap to Time is used to set the speed of a Speed Master, all controlled chases and FX will be phase synced to the Taps as well as setting the speed."
- `M/busking.html`: "A "No Tap Sync" can be set for each Speed Master, so that Tap to Time on that Speed Master will only set the tempo, it will not phase sync the FX and chases."
- `CN/version1-9-4/v1.9.4-change-notes.html`: "There is a new Speed Master Exec Item "Resync Beat". This resyncs to the beat rather than resyncing to the start of the FX."
- `M/audio.html`: ""Audio bumps GO/FX" causes the Cue Stack to bump to the next step every time a peak in the audio is detected on the specified channel."
- `M/MIDI.html`: "Set Remote Trigger Type to "MIDI Beat" to get a remote trigger every MIDI beat or "MIDI Beat Half" or "MIDI Beat Qtr" to get triggers for half and quarter notes."

Numbers
- Speed Masters: "any of the 100 Speed Masters" (`M/busking.html`)
- Rate divisor: "Maximum range is divide by 32 to multiply by 32." (`M/busking.html`)
- Speed Master on a fader: "fader at full is 200%, fader at half is 100%" (`M/playback.html`)
- Audio beat loop: "By default the loop length will loop on every 4 beats", options 8 or 16 (`CN/version1-9-2/v1.9.2-change-notes.html`)
- Internal timecode: "runs at 100 frames per second" (`M/timecode.html`)
- We searched for a quantised start: "quantis", "quantiz", "next beat", "next bar", "on the beat". We found no match.

## #6.R5 End selected visual content

What MagicQ does
- RELEASE ends the selected playback. A fader at zero or a released flash button also ends it (default options).
- HTP channels go to 0, with a release time when one is set. LTP channels go to the next active playback, or stay, or go to the default.
- The winner of an LTP channel is the last active playback. The release of an older playback does not change that channel (this comes from the LTP rule, not from a separate statement).

Source
- `M/playback.html`: "By default the Cue Stack on a playback is activated when the fader is raised above zero and released when it is returned to zero."
- `M/playback.html`: "At any time a playback can be released with time by pressing the SELECT button of the playback, typing a time and pressing the RELEASE button."
- `M/cue_stack_settings.html`, Release Time: "The exact behaviour depends upon whether channels are active on other Playbacks. Intensity channels not used by other channels will fade out using the release time."
- `M/playback.html`: "Pressing S + FLASH reasserts the Cue Stack to be the latest touched - this has the effect of reasserting channels that have been overridden by other Playbacks."
- `M/playback.html`: "Pressing SHIFT + RELEASE releases all playbacks simultaneously."

Numbers
- Activation threshold of a fader: "The activation threshold defaults to 0." (`M/cue_stack_settings.html`)
- Release time: a value for each Cue Stack. We found no default value.
- Display of each active item: the playback area and button lights. "GO | Green | Cue Stack is running" (`M/playback.html`)

## #8.R1 Map a physical control to a show action

What MagicQ does
- MIDI Learn: in the Execute Window, a received MIDI Note or CC message is assigned to the selected execute box.
- The Automation Window maps events (MIDI note, DMX input, serial, OSC, remote input) to functions on a Playback, Cue Stack, Cue, Page, Macro or Layout.
- A text file `miditable.txt` maps MIDI bytes to remote commands.

Source
- `M/MIDI.html`: "When this mode is enabled, any MIDI Note or CC message received will be assigned to trigger the currently selected execute box (use the cursor keys to change the selected box). This adds or replaces entries in the MACRO → VIEW AUTOM window."
- `M/automation.html`: "Each event then triggers a particular MagicQ function – this can be a function on a Playback, a Cue Stack, a Cue, a Page, a Macro or a Layout."
- `M/MIDI.html`: "If any Autom events are set to respond to MIDI then the MIDI mapping file is ignored."
- `M/MIDI.html`: "Note that for security reasons MagicQ limits the number of playbacks that can be controlled using MIDI and the remote protocols. On MagicQ consoles PB1 to PB34 can be controlled. On MagicQ PC, playbacks PB1 to PB10 can be controlled."
- `M/automation.html`: "Keyboard macros can be assigned to any button on the console (including to a SHIFT+button and CTRL+button) or to buttons on an external keyboard."

Numbers
- "MagicQ supports up to 1000 Automations." (`M/automation.html`)
- Default map: `144,36"1t" 128,36"1u"`: Note On 36 tests Playback 1. Note Off 36 ends the test. The file covers PB1 to PB34.
- Event filter: "Each event can have up to four parameters (P1,P2,P3,P4)" (`M/automation.html`)
- Conflict: MIDI Learn "adds or replaces" an entry. We found no refusal that keeps the current map.
- Licence limit: "On MagicQ PC Systems MIDI is only supported when fully unlocked." (`M/MIDI.html`)
- Named controllers (Akai APC, Launchpad, Behringer, Korg): the manual has no profile. We searched for those names.

## #8.R2 Remove a physical control map

What MagicQ does
- A map is a row in Macro, View Autom. The operator can disable one Automation or all of them.
- DEASSIGN MACRO removes a keyboard macro from a button.
- The manual does not give the step to delete one Autom row.

Source
- `M/automation.html`: "Automations, including scheduled events can be disabled (for example when Programming) on an individual basis or from the global Macro enable option in Setup."
- `M/automation.html`: "A macro assignment can be removed by holding SHIFT and pressing the ASSIGN MACRO soft button, which is then labelled DEASSIGN MACRO."
- `M/settings.html`: "Use this setting to disable all Automs. When disabled, the Autom window indicates Automs are disabled in the title bar."

Numbers
- We found none. We searched for "remove", "delete" in `automation` and `MIDI`.

## #8.R3 Choose controls for the show

What MagicQ does
- The Execute Window is a grid that the operator fills with Groups, Palettes, Macros, Cues, Cue Stacks and special functions.
- An item is a link to the item in its own window. An item type can be Button, Button (Flash), Button (Solo), Fader or Enc.
- MagicQ has no equivalent of a check that keeps every show action available from a control.

Source
- `M/execute.html`: "This layout of the window is configurable by the user and can contain Groups, Palettes, Macros, Cues and Cue Stacks and other special items."
- `M/execute.html`: "Items can be copied from the Group, Palette, FX, Macro, Cue Store, Stack Store, Playbacks, Media and Setup windows."
- `M/execute.html`: "the choices are Button, Button (Flash), Button (Solo), Fader and Enc"
- `M/execute.html`: "By default buttons in the Execute Window are set to toggle their function on and off each time the button is pressed."
- `M/settings.html`, Run in Execute Window: "This forces the Execute window into full screen mode when the system starts up."

Numbers
- Execute Windows: 4 ("Press 2 and Exec, 3 and Exec or 4 and Exec to open additional Execute Windows." `M/execute.html`)
- Start grid choice: "Cur Grid" or Grid 2 to 10 (`M/settings.html`).
- Special functions on a grid item include Blind, Clear, Locate, Release, Add, Swap, DBO, Tap Active, Key Lock (`M/execute.html`).
- We searched for a protection on removed controls: "at least one", "still available", "reachable". We found no match.

## #8.R4 Arrange the selected controls

What MagicQ does
- View Design: the operator sets the grid size, places items, and sets the width and height of each item.
- Items that overlap block each other. MagicQ allows the overlap. The manual tells the operator to avoid it.
- The operator can record whole window layouts on Layout buttons.

Source
- `M/execute.html`: "Use View Design to design the grid size and to place items in the grid. Use View Execute for playback, or View Max for full screen playback."
- `M/execute.html`: "In View Design mode, use encoders and soft buttons X and Y to set the item width and height from 1 to 16 boxes wide . The default is 1 box wide and 1 box high."
- `M/execute.html`: "Items that overlay other items will block the other items so overlapping items should be avoided."
- `M/quick_start.html`: "To record a Window layout first close all windows (SHIFT + CLOSE). Then open the required Windows and size them appropriately. Press RECORD and then press a Layout button or hold down CTRL and select one of the top soft buttons."

Numbers
- Grid: "The overall grid size can be set to up to 40 by 40 items" (`M/execute.html`)
- Item size: 1 to 16 boxes, default 1 by 1.
- Full screen size: "this defaults to 1024 by 768 for MagicQ PC/Mac and full screen for MagicQ consoles" (`M/execute.html`)
- Window layouts: "Layouts 1 to 12" (`M/quick_start.html`)
- Faders show only during use: "Faders are only shown in Execute View and Max View, not in Design View." (`M/execute.html`)

## #8.R5 Pick up a show value with a physical control

What MagicQ does
- With Fader Mode "Combined" on a console without motors, the fader must match the level before it takes control.
- The manual crossfader shows "pickup" until its level matches the fade position, then "manual".
- Consoles with motorised faders move the fader to the level. On these consoles, pick-up is not necessary.

Source
- `M/settings.html`, Fader Mode: "On non motorised systems the fader level must be matched by moving the fader before it can take control." and "Default: Original"
- `M/playback.html`: "The display window will show "pickup" until the crossfader level matches the current position in the fade - it will then change to "manual"."
- `M/troubleshooting.html`: "Pickup-^ / Pickup-v | A playback fader is in "pickup" mode, waiting for the physical fader to move up/down to match the programmed level before taking control."
- `M/settings.html`: "When set to Auto Motor Moves the automations and Execute will combine the faders and cause the physical faders to move to the level of the automations."
- `CN/version1-9-0/v1.9.0-change-notes.html`: "When the crossfader is set to manual, the manual pickup has now been improved. #0018407"

Numbers
- Pick-up window (how near the fader must be): we found no value. We searched for "pickup", "pick up", "match".
- The default Fader Mode is "Original". Physical levels and levels from automations stay separate. Thus, by default, there is no pick-up.
- Page change on a Compact console: "the Playbacks when changing page the Playbacks do not change level to the level last used" (`M/settings.html`, Compact Playback Levels)
- Pick-up for a MIDI fader (CC): we found none.
