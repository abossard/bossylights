# grandMA3 onPC: what the desk does for each item


## Numbers for design ranges

| Fact | grandMA3 value | Page |
|---|---|---|
| DMX refresh rate | max 30 Hz, min 1 Hz, default 30 Hz, full universe each frame | `dmx.html` |
| XLR port, mode Out | constant 30 Hz | `dmx_port_config.html` |
| XLR port, mode RDM | variable, 1 Hz to 30 Hz | `dmx_port_config.html` |
| Art-Net and sACN rate | same rules as DMX. Can decrease to 1 Hz on a universe with no changes | `dmx.html` |
| Real-time data budget | 33 ms per refresh, sync latency max 2 ms | `network_design.html` |
| Art-Net and sACN output delay | 0 ms to 30 ms | `dmx_ethernet_artnet.html` |
| sACN priority | 0 to 200, default 100 | `dmx_ethernet_sacn.html` |
| Output hold after a crash (Failure Mode) | 7 timeouts from 10 s to 1 h, or Hold. Default 10 s | `key_rn_v2_2.html` |
| Session timeout | 5 s | `network_session.html` |
| Oops (Undo) depth | not stated. A patch change and a show load clear the list | `ws_oops_overlay.html` |
| Redo | none for show changes | search, see #3.R11 |
| Autosave | interval timer: Off or a fixed interval. Manual example 15 Minutes. Forum user: 30 minutes | `sfh_save.html` |
| Backups per show | up to 10. Each save makes one | `sfh_backup.html` |
| Show name | max 31 characters, 12 forbidden characters | `sfh_save.html` |
| Startup time | not in the manual. Forum: "load about 5sec" (onPC, 2020) | forum 4663 |
| Grand Master | scales intensity. Default 100%. A status icon shows when it is not at full | `do_control_grand.html` |
| Master scaling example | 50% x 50% = 25%. Two scaling masters: 100% x 60% x 80% = 48% | `group_master.html` |
| Blackout | no Blackout key or keyword. "Black" holds a master at zero while the key is pressed | `keyword_black.html` |
| Fader pick-up | none. MA faders are motorized. Remote faders follow the input signal | see #8.R5 |
| MIDI remote | 16 channels, 4 MIDI types, thresholds 1 to 127 | `remote_inputs_midi.html` |
| DMX remote | 8, 16 or 24 bit | `remote_inputs_dmx.html` |
| Executors | 376 per page, up to 9 999 pages | `executor.html` |
| onPC limit | 4 096 parameters, 1 024 universes. No output without MA hardware | `qsg_output_dmx.html` |
| Speed masters | 16, range 0 to 225 BPM | `masters_speed.html` |
| Command Line History | 2 048 lines | `ws_ui_command_line.html` |
| Message notification | 5 seconds, or permanent | `messages.html` |

## Sources and method

- Desk: grandMA3 onPC. Manual: grandMA3 User Manual 2.5, fetched 2026-12-08 from `https://help.malighting.com/grandMA3/2.5/HTML/`.
- The release notes are in the same tree.
- This file uses MA forum posts only where the manual gives no data. Each forum post has its author and date.
- A script compared each quote with the fetched page text.
- The searches examined all 1 576 pages of the 2.5 tree.
- Some pages in the 2.5 tree have the header "Version 2.4" (`dmx.html`, `remote_inputs_midi.html`, `ts_panic_macro.html`).


## #3.R1 Change one light after the application starts

Kind: acceptance_test

What grandMA3 does:
- The software opens the last loaded show.
- onPC gives no DMX output until MA hardware unlocks parameters (DMX-key, node, wing).
- Select a patched fixture. Type `At 5 0 Please`. The programmer value goes to the output.

Source:
- https://help.malighting.com/grandMA3/2.5/HTML/qsg_new_show_setup.html: "There might be a running show when you open the onPC or console. It always boots up with the last loaded show."
- https://help.malighting.com/grandMA3/2.5/HTML/qsg_output_dmx.html: "We are not permitted to output anything from the grandMA3 onPC software unless we have some grandMA3 hardware that unlocks parameters/attributes for us."
- https://help.malighting.com/grandMA3/2.5/HTML/qsg_control_fixtures.html: "A value can also be typed using the numeric keys. Type this: At 5 0 Please."
- https://help.malighting.com/grandMA3/2.5/HTML/patch_add_fixtures.html: "The fixtures need to be assigned a DMX universe and address before being able to create any output."

Numbers:
- Startup time: the manual gives no value (search words "boot", "startup", "seconds").
- Forum, onPC on Windows, user Jogi, 2020-11-25. Source: https://forum.malighting.com/forum/thread/4663-ma3-onpc-doesnt-boot-anymore/: "Last time about a week ago everything just worked fine (load about 5sec)."
- Forum, compact XT console v1.7.2.2, user Kev.zim, 2022-07-11. Source: https://forum.malighting.com/forum/thread/7933-boot-grandma3-compact-xt/: "about 2 minutes against a few seconds before."
- The faders were not stable in the first minute. This was a bug, and version 2.4 corrected it. Source: https://help.malighting.com/grandMA3/2.5/HTML/rn_bugfixes-2-4.html: "For the first 60 seconds after startup, the faders on the grandMA3 devices responded at different speeds when all were assigned to the same sequence."
- The first patch in a new show has 9 listed steps. 2 of them are optional (`patch_add_fixtures.html`, "Quick Steps in a new show").
- onPC limit. Source: https://help.malighting.com/grandMA3/2.5/HTML/qsg_output_dmx.html: "If we use an onPC solution, the limit is 4 096 parameters."

## #3.R2 Show the current show state

Kind: requirement

What grandMA3 does:
- There is no single state view. The state is in several places.
- The OS window title bar shows the show name. The session icon in the command line shows the connection.
- A status icon shows the master level when the Grand Master is not at full. The Masters window also shows it.
- The Running Playbacks window shows the running content. The Off menu also shows it (press Off two times).
- Red marks show output faults in the universe pool, the Art-Net rows and the Output Configuration menu.

Source:
- https://help.malighting.com/grandMA3/2.5/HTML/qsg_first_view.html: "It shows the display number, the software version, and the name of the show file."
- https://help.malighting.com/grandMA3/2.5/HTML/executor_running_playbacks.html: "This window can show different types of objects: Sequences, Macros, Timecodes, Presets, Timers, and Sound."
- https://help.malighting.com/grandMA3/2.5/HTML/statuses.html: "Grand master is not at full. Tap the icon to open the temporary masters window in the master controls tab."
- https://help.malighting.com/grandMA3/2.5/HTML/ws_ui_command_line.html: "An indicator of network session status appears on the right side of the command line."
- https://help.malighting.com/grandMA3/2.5/HTML/patch_dmx_universe.html: "This is green if the universe is requested and granted. It is red if it is not granted. It flashes bright green when the DMX data is output."
- https://help.malighting.com/grandMA3/2.5/HTML/dmx_ethernet_artnet.html: "The text on the entire row is red if the row is not valid or not enabled."
- https://help.malighting.com/grandMA3/2.5/HTML/dmx_port_config.html: "If a device is missing, the number is red, and the expected number is in parentheses next to the actual number of devices."
- https://help.malighting.com/grandMA3/2.5/HTML/do_control_grand.html: "The Output layer and the DMX layer in both the Fixture Sheet and the Layout view as well as the DMX Sheet and the 3D window all display values as adjusted by the Grand Master"

Numbers:
- Session states: 5 (Standalone, Startup, IdleMaster, GlobalMaster, Connected), `ws_ui_command_line.html`.
- Running Playbacks object types: 6.
- The desk shows Overload. Source: https://help.malighting.com/grandMA3/2.5/HTML/statuses.html: "If the system is in overload and the DMX output refresh rate is slowing down, Overload is displayed below the icon."
- Held control: a Black that the command line sets has no indicator. MA forum, user Andreas, 2020-11-07. Source: https://forum.malighting.com/forum/thread/4613-grandmaster-knob-clic-setup/: "there is currently no indication that the Black function has been enabled in its pressed state via commandline"

No equivalent:
- There is no list of held controls. Search words: "held", "pressed", "Running Playbacks".

## #3.R3 Show the reason for each refusal

Kind: requirement

What grandMA3 does:
- A failed command shows an error in the command line. The Command Line History and the System Monitor keep it.
- The Message Center collects system messages by category and priority. New messages can show as notifications.
- Some refusals give only a colour signal. For example, a red flash shows when an executor cannot move or change its size.

Source:
- https://help.malighting.com/grandMA3/2.5/HTML/ws_ui_command_line.html: "The main purpose of the command line is to display active command syntax as it is entered and to display any errors generated by failed syntax."
- https://help.malighting.com/grandMA3/2.5/HTML/si_system_monitor.html: "It shows what is happening at the station. This includes feedback on user commands."
- https://help.malighting.com/grandMA3/2.5/HTML/messages.html: "Error (brown): Information on invalid actions and malfunctions in the software."
- https://forum.malighting.com/forum/thread/69265-failed-oops-oops-not-working-correctly/ (forum, user FMMedia, 2025-08-06): "I have a command line message saying Failed:Oops"
- https://help.malighting.com/grandMA3/2.5/HTML/executor_assign.html: "Depending on whether the resizing or moving of an executor was successful or not, the border of the executor will shortly flash green or red."

Numbers:
- History length. Source: https://help.malighting.com/grandMA3/2.5/HTML/ws_ui_command_line.html: "The Command Line History can display up to 2 048 lines."
- Notification time. Source: https://help.malighting.com/grandMA3/2.5/HTML/messages.html: "Timed: Notifications are displayed for 5 seconds."
- Message priorities: 4 (Information, Warning, Error, Alert). Categories: 6 (System, Command Line, Power, MA-Net, USB, Chat).
- The forum case shows the form of a refusal text: "Failed:" plus the command name. The cause (Create Oops was off) is not in the text.

## #3.R4 Create a new show

Kind: requirement

What grandMA3 does:
- Open Menu, Backup, New Show. Type a name, or keep the name that the desk makes. Select the segments to clear. Tap New Show.
- If the loaded show has changes that are not saved, a pop-up gives Save, Do not Save and Cancel.
- Command line: `NewShow "Name"`. Segments that the operator does not clear keep the data of the old show (for example the output setup).

Source:
- https://help.malighting.com/grandMA3/2.5/HTML/sfh_new.html: "Clear Show Data: Clears the show-relevant data from the show file. Includes the patch, pool objects, user, and user profiles. This checkbox is marked as default."
- https://help.malighting.com/grandMA3/2.5/HTML/sfh_new.html: "Tap Save to store the currently loaded show. This might not be the right option. Tap Do not Save to not make any changes to the loaded show file. Tap Cancel to cancel the creation of a new show."
- https://help.malighting.com/grandMA3/2.5/HTML/sfh_new.html: "Make sure to select at least one checkbox to enable New Show."

Numbers:
- Segments: 4 (Show Data, Local Settings, Output Stations, DMX Protocols).
- Name limit: 31 characters (see #3.R7).
- The manual does not give the start state of the lights in a new show. The patch is empty, so there is no fixture to control.

## #3.R5 Open a selected show

Kind: requirement

What grandMA3 does:
- Open Menu, Backup, Load. A search field filters the list. Select a file, then tap Load.
- Four checkboxes select the segments to load. A segment without a check mark keeps the current settings. Thus the operator can select a partial load.
- `LoadShow` with a name that does not exist makes a new show. A damaged file gives an error message. The manual does not say that the old show stays active.

Source:
- https://help.malighting.com/grandMA3/2.5/HTML/sfh_load.html: "If a segment is not checked, the currently loaded settings are kept for that segment."
- https://help.malighting.com/grandMA3/2.5/HTML/sfh_load.html: "Use the search field to filter for specific show files."
- https://help.malighting.com/grandMA3/2.5/HTML/keyword_loadshow.html: "To create a new show file with the name "Henrietta", type:"
- https://help.malighting.com/grandMA3/2.5/HTML/messages.html: "The data in your show file is likely corrupted. Please try to load the show file again. If the show file does not load, load a backup version of the show file."
- https://help.malighting.com/grandMA3/2.5/HTML/show_file_management.html: "The software version of a show file can only be moved forward."

Numbers:
- Segments: 4 (Show Data, Local Settings, Output Stations, DMX Protocols).
- Size limit. Source: https://help.malighting.com/grandMA3/2.5/HTML/show_file_management.html: "Show files are limited to 10GB."
- A load clears the Undo list. Source: https://help.malighting.com/grandMA3/2.5/HTML/ws_oops_overlay.html: "All Oops entries are cleared when changing the Patch or loading a show file."

## #3.R6 Save a copy of the current show in a selected location

Kind: requirement

What grandMA3 does:
- Open Menu, Backup, Save as. Type a new name, tap Save, then confirm. The manual does not tell which file is the open show after that.
- The operator selects the drive in the Backup menu (Internal or a USB drive). A save to an external drive also saves to the internal drive.
- A full disk gives a warning pop-up. A second pop-up tells that the desk saved only a part of the show file. A save with a name that exists already writes over that file.

Source:
- https://help.malighting.com/grandMA3/2.5/HTML/sfh_save.html: "Type a new name for the show file in the name field. Tap Save and confirm the pop-up window with OK. The show file is saved by its new name."
- https://help.malighting.com/grandMA3/2.5/HTML/sfh_save.html: "Saving a show file to an external drive automatically saves it to the internal drive."
- https://help.malighting.com/grandMA3/2.5/HTML/sfh_save.html: "If the show file cannot be saved due to a full disk, a warning pop-up appears:"
- https://help.malighting.com/grandMA3/2.5/HTML/sfh_save.html: "To indicate that the show file is partially saved, a pop-up appears:"
- https://help.malighting.com/grandMA3/2.5/HTML/keyword_saveshow.html: "If there is already a show file with the same show name, the console overwrites the existing show file."

Numbers:
- Disk warning, orange. Source: https://help.malighting.com/grandMA3/2.5/HTML/show_file_management.html: "An Orange pulsating text indicates that the free disk space is less than 15 GB."
- Disk warning, red. Source: https://help.malighting.com/grandMA3/2.5/HTML/show_file_management.html: "A Red pulsating text indicates that the free disk space is less than 5 GB."
- Backups. Source: https://help.malighting.com/grandMA3/2.5/HTML/sfh_backup.html: "Up to 10 backup files can be stored from the same show file. A backup is automatically generated when a show file is saved."

## #3.R7 Name the current show

Kind: requirement

What grandMA3 does:
- The show name is the file name. The operator gives a new name with Save as, or at New Show.
- The manual gives a length limit and a list of forbidden characters. The name can contain local letters.
- The manual links no playback effect to a save or to a name.

Source:
- https://help.malighting.com/grandMA3/2.5/HTML/sfh_save.html: "The show file name is limited to a maximum of 31 characters."
- https://help.malighting.com/grandMA3/2.5/HTML/sfh_save.html: "The show file name must not contain the following characters: \ " $ * ? ^ | / : < > `"
- https://help.malighting.com/grandMA3/2.5/HTML/sfh_new.html: "It is possible to use local letters in the filename, like æ, õ, and ä."

Numbers:
- Max length: 31 characters. Forbidden characters: 12.
- Auto number on a description change: 3 digits. Source: https://help.malighting.com/grandMA3/2.5/HTML/ok_enumerate.html: "The number is a three-digit number."

No equivalent:
- The operator cannot change the name of the open show in place. Search words in the show file pages: "rename", "show name".

## #3.R8 Save show changes automatically

Kind: requirement

What grandMA3 does:
- Autosave is an interval timer. The operator sets it in the Backup menu. Off is one option. The manual does not give the default.
- A countdown to the next autosave shows in the title bar of the Backup menu. Each save makes a backup file.
- Without autosave, a shutdown with changes that are not saved asks Save, Do not save or Cancel.

Source:
- https://help.malighting.com/grandMA3/2.5/HTML/sfh_save.html: "Select the desired Auto Save Interval, for example, 15 Minutes."
- https://help.malighting.com/grandMA3/2.5/HTML/sfh_save.html: "Auto save is enabled, and a countdown to the next auto save will be displayed in the title bar of the Backup menu."
- https://help.malighting.com/grandMA3/2.5/HTML/key_rn_v1_3.html: "Switching AutoSaveTimeout from Off to any of the predefined intervals activates this feature."
- https://help.malighting.com/grandMA3/2.5/HTML/sfh_save.html: "If an attempt is made to shut down before saving the show file, a Warning pop-up appears:"

Numbers:
- Interval list: not in the manual text. Manual example: 15 Minutes.
- A 30 minute interval exists. Forum, user MHumann, 2021-02-11, v1.4. Source: https://forum.malighting.com/forum/thread/4931-bootup-macro-or-output-nothing-at-boot/: "Because we use autosave every 30 minutes"
- Backups kept: 10. Source: https://help.malighting.com/grandMA3/2.5/HTML/sfh_backup.html: "Up to 10 backup files can be stored from the same show file."
- Consoles with a battery save the show when the power fails. Source: https://help.malighting.com/grandMA3/2.5/HTML/do_ups_battery.html: "When the progress bar reaches 100%, the show file will be saved automatically, and the show will shut down."

No equivalent:
- There is no save after each accepted change. A crash causes the loss of all changes after the last save. Search words: "autosave", "auto save", "unsaved".

## #3.R9 Restore the saved show after a restart

Kind: requirement

What grandMA3 does:
- The software starts with the last loaded show.
- The manual does not say which live state returns (running sequences, master levels, Black). A forum user tells that the saved output state returns at startup.
- Known exceptions: a running timer loads in a paused state. The desk stops a running timecode generator. There is no startup macro (forum, 2021).

Source:
- https://help.malighting.com/grandMA3/2.5/HTML/qsg_new_show_setup.html: "It always boots up with the last loaded show."
- https://forum.malighting.com/forum/thread/4931-bootup-macro-or-output-nothing-at-boot/ (forum, user MHumann, 2021-02-11, v1.4): "Because we use autosave every 30 minutes we constantly start the console with 100% instant at our houselight"
- https://forum.malighting.com/forum/thread/4931-bootup-macro-or-output-nothing-at-boot/ (same post): "On gma2 I used to work with startup macro, but as I found out gma3 currently does not seem to support that."
- https://help.malighting.com/grandMA3/2.5/HTML/timers.html: "The running state of the timer is not saved with the showfile. The time on the timer will be saved, and the timer will be on the saved time in a paused state when the showfile is reloaded."
- https://help.malighting.com/grandMA3/2.5/HTML/key_rn_v1_1.html: "Running timecode generators will be stopped when loading a show file."

Numbers:
- The search found no number.
- DMX remotes can trigger their target at startup. Source: https://help.malighting.com/grandMA3/2.5/HTML/remote_inputs_dmx.html: "This includes, for example, the startup of a console or adding a processing unit to the session."
- The restored state is the state at the last save, not the state at the moment of the stop.

## #3.R10 Undo the latest show change

Kind: requirement

What grandMA3 does:
- The Oops key or the `Oops` command (synonym `Undo`) cancels the last action.
- Press and hold Oops to open the Oops menu. This menu is a list of completed actions, with the newest at the bottom.
- The operator can undo the last action, or a series of actions that includes the last action.
- One list entry is one executed command or action. The operator can keep views, programmer changes and selections out of the list.

Source:
- https://help.malighting.com/grandMA3/2.5/HTML/ws_oops_overlay.html: "Only the last action or a coherent amount of actions can be Oopsed. A selection of actions always include the latest one."
- https://help.malighting.com/grandMA3/2.5/HTML/ws_oops_overlay.html: "Name: Shows the executed command or the action that has been done."
- https://help.malighting.com/grandMA3/2.5/HTML/ws_oops_overlay.html: "All Oops entries are cleared when changing the Patch or loading a show file."
- https://help.malighting.com/grandMA3/2.5/HTML/ws_oops_overlay.html: "Oops could fail while changes to the show file are being made via another station."
- https://help.malighting.com/grandMA3/2.5/HTML/keyword_oops.html: "Use Undo as a synonym of the Oops keyword."

Numbers:
- Oops depth: the manual and the release notes do not give it (search words: "oops" with "limit", "maximum", "entries").
- Oops filters: 4 (Create Oops, Oops Views, Oops Programmer, Oops Selection).
- Confirmation setting: Always, Main, Never. Source: https://help.malighting.com/grandMA3/2.5/HTML/ws_oops_overlay.html: "Never: No confirmation is needed. Oops Configuration is set to Never by default."
- A patch change or a show load clears the list.

## #3.R11 Redo the latest undone show change

Kind: requirement

What grandMA3 does:
- grandMA3 has no Redo for show changes. An undone action leaves the Oops list.

Source:
- https://help.malighting.com/grandMA3/2.5/HTML/ws_oops_overlay.html: "The latest action is undone and is vanished."
- https://help.malighting.com/grandMA3/2.5/HTML/notes_pool_objects.html (Redo is only in the note text editor): "Redoes the last changes."
- https://help.malighting.com/grandMA3/2.5/HTML/plugins.html (and in the plugin code editor. The typing error is in the manual): "Thie redoes undoed actions."

Numbers:
- None.

No equivalent:
- No equivalent. A search for "redo" in all 1 576 pages found 2 hits, both in text editors. There is no Redo keyword in `csk_general_keywords.html`.

## #4.R1 Find a fixture definition

Kind: requirement

What grandMA3 does:
- Open the Patch menu, then Insert New Fixture. It has two tabs: Show (types already in the show) and Library.
- Library sources: MA, User, Shares (GDTF share and grandMA3 fixture share). Shares needs a World Server connection.
- Three columns: manufacturer, fixture, mode. One search field filters all three.

Source:
- https://help.malighting.com/grandMA3/2.5/HTML/patch_add_fixtures.html: "The list can be filtered by typing a word in the Search input. The search is across manufacturers, fixtures, and modes (If a fixture has multiple modes, it will show them all, but only fixtures that include the searched mode)."
- https://help.malighting.com/grandMA3/2.5/HTML/patch_add_fixtures.html: "The fixture libraries are sorted by manufacturers in the left column. Selecting a manufacturer lists the fixtures from that manufacturer in the center column. Selecting a fixture lists the available modes in the right column."
- https://help.malighting.com/grandMA3/2.5/HTML/patch_add_fixtures.html: "The share button is only available when there is an active connection to a World Server"

Numbers:
- Sources: 3. Columns: 3. The manual gives no number for search time or library size.
- Import formats: grandMA3 fixtures, converted grandMA2 fixtures, GDTF (`ft_import.html`).

## #4.R2 Select a fixture mode

Kind: requirement

What grandMA3 does:
- The operator selects the mode with the fixture type in the same pop-up. The Mode column of the patch then shows it.
- The desk holds patch edits until the exit. At the exit, the desk asks Save and Exit, Discard and Exit or Stay in Patch.
- The desk accepts a fixture type with errors and marks it with a font colour. The desk does not refuse it.

Source:
- https://help.malighting.com/grandMA3/2.5/HTML/patch_add_fixtures.html: "Select the desired fixture and mode from the list and tap Select."
- https://help.malighting.com/grandMA3/2.5/HTML/patch_add_fixtures.html: "Tap Save and Exit to save the changes and leave the patch menu. Tap Discard and Exit to cancel any changes and leave the patch menu. Tap Stay in Patch to stay in the patch menu."
- https://help.malighting.com/grandMA3/2.5/HTML/ft_conflicts_in_fixture_types.html: "Orange font colors in the patch indicate a warning. Fixture types with an orange font color are accessible, but may not function properly."
- https://help.malighting.com/grandMA3/2.5/HTML/ft_conflicts_in_fixture_types.html: "A red font color describes an error within the fixture type."

Numbers:
- The search found no number.
- Live Patch cannot add or remove fixtures. Source: https://help.malighting.com/grandMA3/2.5/HTML/patch_live.html: "This means that fixtures/objects cannot be added or removed."
- A patch change clears the Oops list (see #3.R10).

## #4.R3 Identify the physical fixture

Kind: requirement

What grandMA3 does:
- Highlight: the selected fixtures go to their Highlight values. Next and Previous move through the selection, one fixture at a time.
- Highlight is a temporary override. It writes nothing. The output returns when Highlight is off.
- grandMA3 also has a DMX Tester (raw address output) and RDM IDENTIFY_DEVICE. BossyLights rule C7 forbids this kind of tester.

Source:
- https://help.malighting.com/grandMA3/2.5/HTML/highlight_lowlight_solo.html: "Highlight forces the selected fixtures into a bright, identifiable state."
- https://help.malighting.com/grandMA3/2.5/HTML/highlight_lowlight_solo.html: "These tools do not write values into the programmer, store values into cues, or change fixture data."
- https://help.malighting.com/grandMA3/2.5/HTML/highlight_lowlight_solo.html: "When they are toggled off, the fixtures return to their previous output."
- https://help.malighting.com/grandMA3/2.5/HTML/highlight_lowlight_solo.html: "These values are defined in the Highlight column of the FixtureTypes Editor."
- https://help.malighting.com/grandMA3/2.5/HTML/dmx_priorities.html (DMX Tester): "Overrides most console-generated output, including programmer values, playbacks, and parked values."

Numbers:
- Typical Highlight value. Source: https://help.malighting.com/grandMA3/2.5/HTML/highlight_lowlight_solo.html: "Dimmer At 100 %."
- Typical Lowlight value. Source: https://help.malighting.com/grandMA3/2.5/HTML/highlight_lowlight_solo.html: "Dimmer At 20 %."
- Highlight has its own master (Master 2.3) that scales the Highlight intensity.
- The manual gives no rule for Highlight on a fixture that has no address.

## #4.R4 Place a fixture in a free output slot

Kind: requirement

What grandMA3 does:
- The operator types the address in the Patch column as universe.address. The operator can also set it in the Edit Patch pop-up.
- The Edit Patch pop-up shows the free space in each universe.
- Help functions: Patch To Next Free Address, Patch To Next Free Universe, SkipPatched. The wizard suggests an address.
- An overlap is possible. The desk shows it under Conflicts. This is "allow and flag", the opposite of BossyLights rule C1.

Source:
- https://help.malighting.com/grandMA3/2.5/HTML/patch_add_fixtures.html: "Type the DMX universe and address separated by a dot (for example, 2.1) on the keyboard and assign the address by pressing Please."
- https://help.malighting.com/grandMA3/2.5/HTML/patch_add_fixtures.html (Patch To Next Free Address): "This gives the fixtures the next available DMX addresses."
- https://help.malighting.com/grandMA3/2.5/HTML/patch_add_fixtures.html (SkipPatched): "This will skip addresses that have patched fixtures when scrolling through the universes."
- https://help.malighting.com/grandMA3/2.5/HTML/key_rn_v1_9.html: "If the Patch window has Split View enabled and the DMX Universes tab is selected, fixtures that have a patch collision will be displayed in Conflicts."
- https://help.malighting.com/grandMA3/2.5/HTML/lua_objectfree_checkdmxcollision.html: "The CheckDMXCollision Lua function checks if a specific DMX address range is available or already used."

Numbers:
- Universes. Source: https://help.malighting.com/grandMA3/2.5/HTML/dmx_port_config.html: "Fixtures can be patched in universes 1 to 1 024."
- Addresses per universe: 1 to 512.
- onPC parameter limit. Source: https://help.malighting.com/grandMA3/2.5/HTML/qsg_output_dmx.html: "If we use an onPC solution, the limit is 4 096 parameters."
- The desk shows a universe that is not granted in red. Source: https://help.malighting.com/grandMA3/2.5/HTML/patch_add_fixtures.html: "The numbers on the right side are red if the universe is not granted."

## #4.R5 Group fixtures

Kind: requirement

What grandMA3 does:
- Select fixtures, then run `Store Group 3`. A store on a group that exists already opens a store mode pop-up.
- To add fixtures, press Edit and tap the group. Select the fixtures, press Update, then confirm.
- A group holds the selection, the order and the grid. It holds no values.
- Each Store or Update is one command. This gives one Oops entry, because the Oops menu lists executed commands (a conclusion, not a quote).

Source:
- https://help.malighting.com/grandMA3/2.5/HTML/group_create.html: "The groups store the fixture selection, the grid information, and the fixtures' selection order (this is also a grid)."
- https://help.malighting.com/grandMA3/2.5/HTML/group_create.html: "Groups do not store values! - Only the fixture selection, order, and grid."
- https://help.malighting.com/grandMA3/2.5/HTML/group_create.html: "When storing to an existing group, the store mode pop-up opens:"
- https://help.malighting.com/grandMA3/2.5/HTML/group_edit.html: "Tap OK to confirm the group update or Cancel to call off the operation."

Numbers:
- The search found no limit on the number of groups or the group size.
- Group master modes: 5 with None (None, Positive, Negative, Scaling, Additive).
- The operator can lock a group. Source: https://help.malighting.com/grandMA3/2.5/HTML/group_edit.html: "This prevents changes to the group's settings and editing the content of the group."

No equivalent:
- There is no single "move fixture to another group" action. The operator updates two groups. Searched pages: `group_create.html`, `group_edit.html`, `group_delete.html`.

## #4.R6 Order fixtures in a group

Kind: requirement

What grandMA3 does:
- The order is the selection order at the time of the store. The group saves it with the grid position.
- The operator changes the order with Edit Content on the group (selection grid), or with a new store.
- The order controls value ranges and phasers. The operator examines it with Highlight and Next.

Source:
- https://help.malighting.com/grandMA3/2.5/HTML/group_create.html: "The order and grid information are essential for ranged value input or when creating Phasers."
- https://help.malighting.com/grandMA3/2.5/HTML/group_create.html: "Please make sure the correct fixtures are selected and in the correct order."
- https://help.malighting.com/grandMA3/2.5/HTML/qsg_control_fixtures.html: "The value is spread out across the fixtures in the selection order."
- https://help.malighting.com/grandMA3/2.5/HTML/highlight_lowlight_solo.html: "To confirm group selection order, you can use this example."
- https://help.malighting.com/grandMA3/2.5/HTML/group_edit.html: "Tapping Edit Content activates the edit mode for the group. This is used to edit the selection and grid positions."

Numbers:
- The search found no number.
- The order is part of the group in the show file, so it returns with the show (see #3.R9).

## #5.R1 Send fixture values to the selected outputs for one full evening on one real rig

Kind: acceptance_test

What grandMA3 does:
- The desk sends the whole universe each time, at 30 Hz at most and 1 Hz at least.
- XLR ports in mode Out hold 30 Hz. Art-Net, sACN and RDM ports can decrease to 1 Hz on a universe with no value change.
- The manual gives no figure for a long run test. It gives a network quality scale by the number of retransmissions. It also gives an Overload status icon.

Source:
- https://help.malighting.com/grandMA3/2.5/HTML/dmx.html: "The entire DMX universe is sent each time."
- https://help.malighting.com/grandMA3/2.5/HTML/dmx.html: "The maximum DMX rate is 30 Hz."
- https://help.malighting.com/grandMA3/2.5/HTML/dmx.html: "The minimum DMX rate is 1 Hz."
- https://help.malighting.com/grandMA3/2.5/HTML/dmx.html: "The default refresh rate is 30 Hz."
- https://help.malighting.com/grandMA3/2.5/HTML/dmx.html: "Universes can have different refresh rates. For instance, a universe without any changes can be at 1 Hz, and a universe with a running phaser can be at 30 Hz."
- https://help.malighting.com/grandMA3/2.5/HTML/dmx_port_config.html (port mode Out): "DMX refresh rate is a constant at 30 Hz."
- https://help.malighting.com/grandMA3/2.5/HTML/dmx_ethernet_artnet.html: "The DMX output via Art-Net can vary in refresh rates. It follows the rules specified in DMX In and Out."
- https://help.malighting.com/grandMA3/2.5/HTML/dmx_ethernet_sacn.html: "The DMX output via sACN can vary in refresh rates. It follows the rules specified in DMX In and Out."

Numbers:
- Frame budget. Source: https://help.malighting.com/grandMA3/2.5/HTML/network_design.html: "The DMX output of MA devices needs a refresh rate of 30Hz. Therefore all “real-time” data needs to be present within 33ms."
- Sync latency. Source: https://help.malighting.com/grandMA3/2.5/HTML/network_design.html: "To avoid any visible jitter, the synchronization data packet is allowed to have a maximum latency over the whole system of 2ms."
- Stable network. Source: https://help.malighting.com/grandMA3/2.5/HTML/network_design.html: "A few Retransmissions (0 – 50) on a regular or irregular basis – The system is considered stable."
- A network that needs examination. Source: https://help.malighting.com/grandMA3/2.5/HTML/network_design.html: "Multiple Retransmissions (>100) on a regular basis – The system needs investigations!"
- Goal. Source: https://help.malighting.com/grandMA3/2.5/HTML/network_design.html: "A grandMA3 network system will be recognized as a smooth operating system if there are no data retransmissions and no DMX dropouts on any device in the session."
- Output delay for Art-Net and sACN. Source: https://help.malighting.com/grandMA3/2.5/HTML/dmx_ethernet_artnet.html: "This can set an output delay between 0ms and 30ms."
- sACN priority. Source: https://help.malighting.com/grandMA3/2.5/HTML/dmx_ethernet_sacn.html: "The allowed value is 0 to 200. The highest number has the highest priority. The default value is 100."
- Art-Net unicast to broadcast. Source: https://help.malighting.com/grandMA3/2.5/HTML/network_design_protocols.html: "In Auto-Mode, grandMA3 Art-Net will be sent as Unicast unless there are more than five receivers (default value in Broadcast Threshold) of the same DMX universe in the network."
- Old RDM idle rate, v1.1. Source: https://help.malighting.com/grandMA3/2.5/HTML/key_rn_v1_1.html: "If there are no changes of DMX values, then refresh packets will be send with a rate of 2.1Hz."

## #5.R2 Keep light output active when the operator cannot control the show

Kind: requirement

What grandMA3 does:
- Each DMX port on MA hardware has a Failure Mode. After a software crash the port holds the last output for a set time, or without limit (Hold).
- Desk lock blocks input. Faders that the operator moves do not change the playback.
- In a session, a second station can take the master role when the session loses the master.

Source:
- https://help.malighting.com/grandMA3/2.5/HTML/dmx_port_config.html: "This setting defines the failure behavior for the DMX port. A failure could be the software application crashing. A set of "Timeout" values can be chosen to select a predefined time for which the last calculated DMX output should be maintained. When the timeout runs out, then the DMX output will stop. A "Hold" value will hold the DMX output as long as there is power."
- https://help.malighting.com/grandMA3/2.5/HTML/key_rn_v2_1.html: "Faders can still be moved during desk lock, but they don't change the playback anymore. When leaving the desk lock, the faders will return to their correct levels."
- https://help.malighting.com/grandMA3/2.5/HTML/network_session_master.html: "This situation can appear if the current session master disappears. For instance, if the network connection disappears."

Numbers:
- Hold times. Source: https://help.malighting.com/grandMA3/2.5/HTML/key_rn_v2_2.html: "The user can select one of 7 timestamps of the output between 10 seconds and 1 hour and Hold. Timeout 10s is the default."
- Session timeout. Source: https://help.malighting.com/grandMA3/2.5/HTML/network_session.html: "The session timeout (before action will be taken when a station loses connection) is 5s!"
- The manual gives no Failure Mode for Art-Net or sACN rows. The hold is a function of the MA port hardware.

## #5.R3 Restore light output when the selected light output works again

Kind: requirement

What grandMA3 does:
- The session invites MA devices that lost the session again when they return. This occurs if the show lists them and Invite is on.
- The onPC DMX-key shows a lost link with an LED that blinks fast. The DMX-key can hold DMX during that time.
- The Output Configuration menu shows a missing device with a red count. The manual gives no recovery rule for third-party Art-Net or sACN receivers.

Source:
- https://help.malighting.com/grandMA3/2.5/HTML/network_session.html: "Devices that lost the connection to their session will be auto-invited when coming back online - if stated in the network list of the show file and the Invite button is activated."
- https://help.malighting.com/grandMA3/2.5/HTML/key_dmx_key_quick_start.html: "Connection to grandMA3 onPC was previously established but is now lost. DMX-Hold may be active if configured."
- https://help.malighting.com/grandMA3/2.5/HTML/dmx_port_config.html: "If a device is missing, the number is red, and the expected number is in parentheses next to the actual number of devices."

Numbers:
- Loss detection. Source: https://help.malighting.com/grandMA3/2.5/HTML/network_session.html: "The session timeout (before action will be taken when a station loses connection) is 5s!"
- Merge pop-up at a rejoin. Source: https://help.malighting.com/grandMA3/2.5/HTML/network_session_join.html: "The Session Data Merge pop-up is visible for a set amount of time (default is 60 seconds)."
- The manual gives no reconnect time.

## #5.R4 Turn off selected light output on request (Blackout)

Kind: requirement

What grandMA3 does:
- grandMA3 has no Blackout key and no Blackout keyword. The function is "Black" on a master. It holds the master level at zero while the operator pushes the key.
- On the Grand Master, assign Black as the key function, or run `Black Toggle Master "Grand"."Master"`. When the operator releases the key, the earlier level returns.
- Black acts on intensity only. The Grand Master excludes fixtures with Master React set to None.

Source:
- https://help.malighting.com/grandMA3/2.5/HTML/keyword_black.html: "Black is a playback keyword that is used to temporarily override the master level to zero on executing objects."
- https://help.malighting.com/grandMA3/2.5/HTML/executor_assign.html: "This turns off the intensity of the executor as long as the button is pressed."
- https://forum.malighting.com/forum/thread/4613-grandmaster-knob-clic-setup/ (forum, user Andreas, 2020-11-07): "If you want to toggle a blackout you could also use regular commandline and utilize the Black function"
- https://forum.malighting.com/forum/thread/4613-grandmaster-knob-clic-setup/ (same post): "Black Toggle Master "Grand"."Master""
- https://help.malighting.com/grandMA3/2.5/HTML/do_control_grand.html: "Fixtures can be excluded from the grand master, for example, by setting Master React to None in the patch menu."

Numbers:
- By design, Black is a press and hold function. A toggle needs a command or a macro.
- There is no indicator for a Black from the command line (2020). Source: https://forum.malighting.com/forum/thread/4613-grandmaster-knob-clic-setup/: "there is currently no indication that the Black function has been enabled in its pressed state via commandline"
- Master React options: 3. Source: https://help.malighting.com/grandMA3/2.5/HTML/patch_add_fixtures.html: "This setting has three options: None, Group, and Grand."
- The manual describes no change of the DMX stream during Black.

No equivalent:
- There is no dedicated Blackout. A search for "blackout", "black out", "B.O." in all pages found only cue examples and one v1.8 bug note. `keyword_blackout.html` does not exist.

## #5.R5 Dimmer 70%, level control 50%, result 35%, applied once

Kind: acceptance_test

What grandMA3 does:
- Scaling masters multiply. The manual example: fixture 50%, master 50%, output 25%. By the same rule 70% x 50% = 35% (my calculation, not a manual quote).
- grandMA3 does not apply one master only. Sequence master, playback master, group masters, world master and Grand Master all act. Two scaling group masters multiply: 100% x 60% x 80% = 48%.
- The desk applies the Grand Master after the value calculation and before the DMX output.

Source:
- https://help.malighting.com/grandMA3/2.5/HTML/group_master.html: "For example, if the fixture is at 50% and the group master is at 50%, then the output is 25%."
- https://help.malighting.com/grandMA3/2.5/HTML/group_master.html: "If both groups are switched to Scaling, the output will be 48% since the fixture output of 100% is multiplied by 60% and 80% of the second group master."
- https://help.malighting.com/grandMA3/2.5/HTML/dmx_priorities.html: "Global intensity limiter across the show. Grand Master values are applied after data is calculated but before DMX output."
- https://help.malighting.com/grandMA3/2.5/HTML/key_rn_v1_8.html: "The resulting DMX output after the masters (sequence master, group master, playback master, grand master, etc.) can also be stored by using Output as Data Source."

Numbers:
- Test points in the manual: 50% x 50% = 25%. 100% x 60% x 80% = 48%.
- Positive and Negative group masters limit the value. They do not multiply: 100% with 80% and 60% gives 60% (`group_master.html`).
- Output modifier order in `dmx_priorities.html`: 1 Grand Master, 2 World Masters, 3 Group Masters.

## #5.R5f Scale the final intensity of the selected lights by the level control (Master)

Kind: requirement

What grandMA3 does:
- The Grand Master (Master 2.1) limits the intensity of all patched fixtures. It is a knob on the hardware and a fader on screen.
- It has three modes: Toggle, Always On, Disabled. Disabled means 100%.
- Scope: a World master acts on the fixtures of one world. A Group master acts on one group. Master React can exclude a fixture.

Source:
- https://help.malighting.com/grandMA3/2.5/HTML/do_control_grand.html: "The Grand Master is used to limit the output of the intensity of all the fixtures patched in the show."
- https://help.malighting.com/grandMA3/2.5/HTML/masters.html: "The master is off and its fader value internally uses its default value. For example, the grand master uses 100% and the program time uses 0s."
- https://help.malighting.com/grandMA3/2.5/HTML/masters_grand.html: "Functions like a grand master but only for fixtures included in the selected world."
- https://help.malighting.com/grandMA3/2.5/HTML/do_control_grand.html: "The Output layer and the DMX layer in both the Fixture Sheet and the Layout view as well as the DMX Sheet and the 3D window all display values as adjusted by the Grand Master"
- https://help.malighting.com/grandMA3/2.5/HTML/statuses.html: "Grand master is not at full. Tap the icon to open the temporary masters window in the master controls tab."

Numbers:
- Grand masters: 14. Source: https://help.malighting.com/grandMA3/2.5/HTML/masters_grand.html: "The Grand Masters are a selection of 14 different masters that can be assigned to executors and special executors."
- Master modes: 3. Master React options: 3 (None, Group, Grand).
- World 1 master equals the Grand Master. Source: https://help.malighting.com/grandMA3/2.5/HTML/rn_otherenhancements-2-5.html: "The world master for world 1 is linked to the grand master and the two always have the same value, as world 1 contains all fixtures in the show file."
- Additive groups and the Grand Master: a bug that version 2.4 corrected. Source: https://help.malighting.com/grandMA3/2.5/HTML/rn_bugfixes-2-4.html: "The output of a group with the mode set to Additive was unaffected by the Grand Master."

## #5.R6 Stop light output on request

Kind: requirement

What grandMA3 does:
- grandMA3 has no single Stop command for all outputs and no "stop complete" report.
- The operator stops each path. For Art-Net and for sACN, set Enable Output to off. For a DMX port, set the port mode to Off.
- The operator can also disconnect the MA device in the software.
- After a crash, the Failure Mode timeout ends the hold. Then the DMX output stops.

Source:
- https://help.malighting.com/grandMA3/2.5/HTML/dmx_ethernet_artnet.html: "This On/Off button must be On for Art-Net to be transmitted."
- https://help.malighting.com/grandMA3/2.5/HTML/dmx_ethernet_sacn.html: "This On/Off button must be On for the master to transmit sACN."
- https://help.malighting.com/grandMA3/2.5/HTML/dmx_port_config.html: "The port is turned Off."
- https://help.malighting.com/grandMA3/2.5/HTML/key_onpc_command_wing_quick_start.html: "You can disconnect the grandMA3 onPC command wing using the grandMA3 onPC software. The DMX output will then be interrupted immediately."
- https://help.malighting.com/grandMA3/2.5/HTML/dmx_port_config.html: "When the timeout runs out, then the DMX output will stop."

Numbers:
- Stop time: only the word "immediately". No number.
- DMX port modes: 4 (Off, Out, RDM, In).
- Port colour for no output. Source: https://help.malighting.com/grandMA3/2.5/HTML/patch_dmx_universe.html: "or if it does not output DMX (black)."
- The Panic macro stops Art-Net and sACN output. It also does many other resets (`ts_panic_macro.html`).

No equivalent:
- There is no one-step Stop with a completion report. Search words: "stop output", "DMX output will", "Enable Output", "output stops".

## #6.R1 Create reusable visual content

Kind: requirement

What grandMA3 does:
- Store saves programmer values as a preset (pool object), or as a cue in a sequence.
- Store on an empty executor makes a new sequence and assigns it to that executor.
- The show file contains all of it.

Source:
- https://help.malighting.com/grandMA3/2.5/HTML/presets.html: "A preset can hold information about attribute and timing values for a selection of fixtures and may be referenced and used in cues, recipes, or in the programmer."
- https://help.malighting.com/grandMA3/2.5/HTML/cue_store.html: "If a cue is stored on an empty executor, the grandMA3 software automatically stores the cue in a new sequence and assigns this executor to control the sequence using the default settings."
- https://help.malighting.com/grandMA3/2.5/HTML/cue_store.html: "If active values are in the programmer, they are stored in the cue (with the default store settings), but programmer values are not needed to store cues."
- https://help.malighting.com/grandMA3/2.5/HTML/show_file_management.html: "The show file contains all the information that is related to the show, including:"

Numbers:
- Store options pop-up. Source: https://help.malighting.com/grandMA3/2.5/HTML/presets_create.html: "This is opened by keeping Store pressed for approximately one second."
- The search found no limit on the number of presets or cues.

## #6.R2 Edit reusable visual content

Kind: requirement

What grandMA3 does:
- Press Edit, then tap the preset. The values go into the programmer and to the output, unless Blind is on. Change them, press Update, then confirm.
- A cue holds a reference to the preset, not the value. Thus every cue that uses the preset shows the new value.
- The operator changes cues with Update from active programmer values, through the Update menu.

Source:
- https://help.malighting.com/grandMA3/2.5/HTML/presets_edit.html: "Editing a preset calls the values into the programmer, which is sent to output unless Blind mode is activated first."
- https://help.malighting.com/grandMA3/2.5/HTML/presets_use.html: "So if the value stored in the preset is changed after the cue is stored, then the cue still looks in the preset to get the value when the cue is played back, and the values in the preset will be used."
- https://help.malighting.com/grandMA3/2.5/HTML/presets_edit.html: "This opens a pop-up asking for confirmation to update the preset."
- https://help.malighting.com/grandMA3/2.5/HTML/cue_update.html: "To update the cue part with the current settings, just tap the desired cue part on the list on the right side. This immediately updates the stored values in the selected location."

Numbers:
- The search found no number.
- Delete keeps the look. Source: https://help.malighting.com/grandMA3/2.5/HTML/wvm_pool_delete.html: "For instance, deleting a preset will move the values stored in the preset into the different cues where the preset was used."

## #6.R3 Choose one value for each light setting

Kind: requirement

What grandMA3 does:
- One fixed priority order decides: outside inputs, DMX Tester, parked values, Super playbacks, programmer with Freeze, standard playback priorities, programmer without Freeze.
- In one priority level, the latest value wins (LTP). In an HTP sequence, the highest intensity wins. All other attributes use LTP.
- The priority is a property of each sequence.

Source:
- https://help.malighting.com/grandMA3/2.5/HTML/dmx_priorities.html: "The console resolves competing values based on source priority, merge behavior, playback priority, output modifiers, and selection overrides."
- https://help.malighting.com/grandMA3/2.5/HTML/cue_playback.html: "When several sequences affect the same fixture attributes, then priorities become important. The priority setting is a property of the sequence."
- https://help.malighting.com/grandMA3/2.5/HTML/cue_playback.html: "The highest intensity value will be used. Other parameters will use LTP."
- https://help.malighting.com/grandMA3/2.5/HTML/cue_playback.html: "This is the normal LTP priority. The newest attribute value is prioritized over the old value."
- https://help.malighting.com/grandMA3/2.5/HTML/cue_playback.html: "The list in the pop-up is also prioritized, where Super at the top has the absolute highest priority. This also means that HTP sequences have a higher priority than LTP sequences."

Numbers:
- Sequence priority values: 8 (Super, Swap, HTP, Highest, High, LTP, Low, Lowest).
- LTP levels: 5. Source: https://help.malighting.com/grandMA3/2.5/HTML/cue_playback.html: "There are five different levels of LTP priority to give different sequences different levels of LTP priorities."
- Data source layers in `dmx_priorities.html`: 7.
- Zero requests: the pages in this search do not give the value. There was no further search.

## #6.R4 Start visual content at a selected musical time

Kind: requirement

What grandMA3 does:
- There is no option "start at the next beat" or "start at the next bar". The manual describes no delay of a Go to a beat.
- Related functions: 16 speed masters with tap tempo (Learn), a BPM master that follows the audio input, and the cue trigger type BPM.
- ReSync moves a running phaser onto the beat gradually. FastSync moves it onto the beat at once.

Source:
- https://help.malighting.com/grandMA3/2.5/HTML/cue_sequence_sheet.html: "This will trigger the cue using the beats in the sound input. This can become useful with several cues triggered by the BPM (beats per minute)."
- https://help.malighting.com/grandMA3/2.5/HTML/masters_speed.html: "Speed master 16 is a BPM master. It is controlled by incoming audio and automatically adopts the detected beats per minute (BPM) as the master speed."
- https://help.malighting.com/grandMA3/2.5/HTML/keyword_resync.html: "The starting point of the phaser is gradually adjusted to the execution of the ReSync keyword."
- https://help.malighting.com/grandMA3/2.5/HTML/keyword_fastsync.html: "The first step of the phaser is immediately started."
- https://help.malighting.com/grandMA3/2.5/HTML/executor_assign.html (LearnSpeed): "This sets the speed. By pressing it at least two times, it automatically adjusts the speed."

Numbers:
- Speed masters: 16. Source: https://help.malighting.com/grandMA3/2.5/HTML/masters_speed.html: "There are 16 different speed masters."
- Range. Source: https://help.malighting.com/grandMA3/2.5/HTML/masters_speed.html: "Speed masters have values between 0 and 225 BPM."
- Cue trigger types: 5 (Go, Time, Follow, Sound, BPM).
- When the operator moves the BPM master by hand, it goes to the detected tempo at once. Source: https://help.malighting.com/grandMA3/2.5/HTML/masters_speed.html: "If the BPM master fader is moved, the BPM master adjusts to the nearest multiple of the detected BPM."

No equivalent:
- There is no start quantise to beat or bar. Search words in all pages: "beat", "bar", "quantiz", "next beat", "measure". "Measure" exists only as a phaser layer.

## #6.R5 End selected visual content

Kind: requirement

What grandMA3 does:
- Off ends a playback. Use the Off key plus the executor, the key function Off or Toggle, or `Off Sequence 1`.
- Press Off two times to see a list of all running playbacks.
- Each sequence has an OffCue with the timing for the off. After the off, the value of the other active source shows (manual example: the dimmer goes back to 50%).
- A sequence can stop itself when other content takes all its attributes (Off when Overridden).

Source:
- https://help.malighting.com/grandMA3/2.5/HTML/keyword_off.html: "Stop an executor"
- https://help.malighting.com/grandMA3/2.5/HTML/cue_tracking.html: "The Off cue has timing information that is used when the sequence is turned Off. Release is active for the OffCue as a default."
- https://help.malighting.com/grandMA3/2.5/HTML/cue_sequence_settings.html: "The Off when Overridden function allows a sequence to be automatically turned Off if another sequence has taken control with all the attributes in the sequence = this executor does not control any attributes."
- https://help.malighting.com/grandMA3/2.5/HTML/executor_assign.html (Flash): "When the button is released, it will return to the status before it was pressed."
- https://help.malighting.com/grandMA3/2.5/HTML/executor_running_playbacks.html: "If set to Off, objects are immediately turned off when tapped."
- https://help.malighting.com/grandMA3/2.5/HTML/cue_playback.html (Soft LTP Off example): "The dimmer value will fade down to 0% with the master, and when the sequence turns Off then the dimmer will jump to 50%"

Numbers:
- The search found no number.
- Auto Stop. Source: https://help.malighting.com/grandMA3/2.5/HTML/cue_sequence_settings.html: "The Auto Stop feature switches the playback 'Off' when the master is moved down to zero."

No equivalent:
- The manual has no statement on a late Off for content that already ended. Searched pages: `keyword_off.html`, `cue_playback.html`, `cue_sequence_settings.html`.

## #8.R1 Map a physical control to a show action

Kind: requirement

What grandMA3 does:
- MA hardware: press Assign, then select the object and the executor. Then set a function for each key, fader and encoder of that executor, or a custom command.
- Other hardware: open Menu, In & Out. There is one line for each input (DC, MIDI or DMX remote).
- Each line has a target, a Key or Fader function, thresholds and a value range.
- An assignment to a used executor replaces the object. The manual describes no refusal. Lock Executor blocks changes.

Source:
- https://help.malighting.com/grandMA3/2.5/HTML/executor.html: "The idea is that an object (for instance, a sequence) is assigned to the executor. The executor can then control the object. Several executors can control the same object."
- https://help.malighting.com/grandMA3/2.5/HTML/remote_inputs.html: "Trigger On / Trigger Off: These values define the key reaction's range."
- https://help.malighting.com/grandMA3/2.5/HTML/remote_inputs_midi.html: "The MIDI Remotes tab is used to define actions for incoming MIDI notes or MIDI Control Changes (CC)."
- https://help.malighting.com/grandMA3/2.5/HTML/executor_assign.html: "When there is already an object assigned, the executor configuration is not recalled, when assigning a different object to the executor."
- https://help.malighting.com/grandMA3/2.5/HTML/executor_assign.html: "This can be used to lock the executor from changes."

Numbers:
- MIDI thresholds. Source: https://help.malighting.com/grandMA3/2.5/HTML/remote_inputs.html: "DC Remotes and DMX Remotes thresholds are defined in percent, while MIDI Remotes thresholds are defined between 1 and 127 MIDI velocity."
- MIDI channels: 16. Source: https://help.malighting.com/grandMA3/2.5/HTML/remote_inputs_midi.html: "The MIDI channel value features 16 channels that can be controlled individually."
- MIDI types: 4 (Note, NoteAttack, NoteAttackDecay, Control).
- DMX remote resolution. Source: https://help.malighting.com/grandMA3/2.5/HTML/remote_inputs_dmx.html: "The DMX Remote can be controlled by 16 bit or 24 bit DMX channels."
- DC remote signals. Source: https://help.malighting.com/grandMA3/2.5/HTML/key_rn_v1_4.html: "The DC Remote input Signals are now assignable via their absolute number (1-64)."
- Key triggers. Source: https://help.malighting.com/grandMA3/2.5/HTML/executor_assign.html: "A key can have up to four different trigger options:"
- Object types for an executor: 13. Remote targets: 7 (World, Sequence, Macro, Group, Plugin, View, Master).
- Two remote lines on the same MIDI note: the manual does not say what occurs.

## #8.R2 Remove a physical control map

Kind: requirement

What grandMA3 does:
- Executor: `Delete Executor 205` removes the assignment and keeps the object. The Assign menu has an Empty object.
- Remote line: set Enabled to No, or delete the line. Enable Input switches the remote input of the tab on or off.
- The operator can set one key or fader to the function Empty.

Source:
- https://help.malighting.com/grandMA3/2.5/HTML/keyword_executor.html: "It does not delete the object assigned to the executor. It just deletes the assignment."
- https://help.malighting.com/grandMA3/2.5/HTML/remote_inputs.html: "Enabled: Toggle between Yes and No to enable the Input for the corresponding configuration line."
- https://help.malighting.com/grandMA3/2.5/HTML/keyword_remote.html: "You can store or delete remote input types and set parameters."
- https://help.malighting.com/grandMA3/2.5/HTML/executor_assign.html (Empty): "The key has no function."

Numbers:
- The search found no number.
- A sequence that is on stays on when its executor is no longer visible. Source: https://help.malighting.com/grandMA3/2.5/HTML/executor.html: "Executors that are active on one page are still active when the selected page is changed to another."

## #8.R3 Choose controls for the show

Kind: requirement

What grandMA3 does:
- The control set is a fixed grid of executors on each page. The operator fills it by assignment and adds pages.
- On screen, the Playback window and Playback Controls show the same controls as the hardware. A Layout can hold pool objects.
- There is no rule that each action must keep one control. The command line addresses an object without an executor, for example `Off Sequence 1`.

Source:
- https://help.malighting.com/grandMA3/2.5/HTML/executor.html: "There are 6 wings for a total of 360 (6 wings x 60 executors) executors plus the 16 from the Xkeys - the total is 376."
- https://help.malighting.com/grandMA3/2.5/HTML/executor.html: "It is possible to create up to 9 999 executor pages in each Data Pool."
- https://help.malighting.com/grandMA3/2.5/HTML/executor.html: "A window can display a minimum of 5 × 4 executors and a maximum of 15 × 4 executors or the equivalent of one wing."
- https://help.malighting.com/grandMA3/2.5/HTML/layouts.html: "Layouts are two-dimensional drafts where you can arrange fixtures, macros, groups, and other pool objects."

Numbers:
- Executors per page: 376. Pages: up to 9 999. Xkeys: 16.
- onPC command wing hardware. Source: https://www.malighting.com/product/grandma3-onpc-command-wing-4010511/: "40 separate playbacks to directly control 4 096 parameters"
- Layout size. Source: https://help.malighting.com/grandMA3/2.5/HTML/layouts.html: "The maximum number of elements per layout is 10 000."

No equivalent:
- There is no guard that keeps each show action on a control. Searched pages: `executor.html`, `executor_assign.html`.

## #8.R4 Arrange the selected controls

Kind: requirement

What grandMA3 does:
- Executors are on the fixed hardware grid. In the Assign menu, the operator moves an executor by its title bar.
- The operator changes the size of an executor by its corners. A move or a size change goes only into empty neighbour positions.
- The border flashes green for success and red for a refused move or size change.
- Layout elements have free Position X, Position Y, Width and Height. Windows are on the grid of the user-defined area. The desk stores them as views.

Source:
- https://help.malighting.com/grandMA3/2.5/HTML/executor_assign.html: "Executors can be expanded if there are empty executors next to them. Depending on whether the resizing or moving of an executor was successful or not, the border of the executor will shortly flash green or red."
- https://help.malighting.com/grandMA3/2.5/HTML/layout_elements_edit.html: "Position X and Position Y: Specify the positions along the X and Y axes in the layout."
- https://help.malighting.com/grandMA3/2.5/HTML/layout_elements_edit.html: "Width and Height: These settings adjust the dimensions of the element."
- https://help.malighting.com/grandMA3/2.5/HTML/ws_ui_user_defined_area.html: "This is the area where windows can be added and arranged to be stored and recalled as views."

Numbers:
- Wing grid: 15 columns x 4 rows. Source: https://help.malighting.com/grandMA3/2.5/HTML/executor.html: "There are 60 (15 columns x 4 rows) executors on a wing."
- Layout elements: max 10 000.
- The manual links no light value change to a move or a size change.

## #8.R5 Pick up a show value with a physical control

Kind: requirement

What grandMA3 does:
- grandMA3 has no pick-up. MA hardware uses motorized faders: the fader moves to the show value.
- A remote fader (MIDI, DMX, DC) is a direct map from input range to output range. The show value follows the input signal.
- After desk lock, the faders return to the show level. The show does not take the hand position.

Source:
- https://www.malighting.com/product/grandma3-onpc-command-wing-4010511/: "10 motorized 60 mm faders"
- https://help.malighting.com/grandMA3/2.5/HTML/key_rn_v2_1.html: "When leaving the desk lock, the faders will return to their correct levels."
- https://help.malighting.com/grandMA3/2.5/HTML/remote_inputs.html: "In From / In To: These values define the range of the input signal reaction for the defined fader."
- https://help.malighting.com/grandMA3/2.5/HTML/remote_inputs.html: "Move the fader on the remote, and the In and Out values change accordingly."
- https://help.malighting.com/grandMA3/2.5/HTML/key_rn_v1_8.html: "A fader should not work against the movement done by the user."

Numbers:
- There is no pick-up window or threshold.
- A DMX remote can set its target at startup with no hand move. Source: https://help.malighting.com/grandMA3/2.5/HTML/remote_inputs_dmx.html: "Trigger On Session Change: If set to Yes, the target is triggered every time the DMX calculation of the session changes."
- The default changed after 2.3. Source: https://help.malighting.com/grandMA3/2.5/HTML/remote_inputs_dmx.html: "In the new show files, Trigger On Session Change is disabled by default."
- A command can set a fader. Only some objects fade. The others jump. Source: https://help.malighting.com/grandMA3/2.5/HTML/keyword_fadermaster.html: "Only sequences and presets can move the master using a fade time. Other objects snap to the value."

No equivalent:
- No equivalent. A search for "pick up", "pickup", "pick-up", "catch", "takeover" in all 1 576 pages and in the release notes found 0 hits for faders.
