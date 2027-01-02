// Generated from crates/wire. Do not edit.
// Update: UPDATE_TS=1 cargo test -p wire

export type Request = { "Send": { command: Command, show_id?: number, step?: number, } } | { "Pressed": { ago: number, request: Request, } } | "Query" | "Subscribe" | "Alive" | "Stop" | "StopAndKeep" | "RetrySave" | "SearchNetwork" | { "RenameShow": { name: string, show_id?: number, } } | { "SaveShowAs": { path: string, show_id?: number, } } | { "NewShow": { path: string, show_id?: number, } } | { "OpenShow": { path: string, show_id?: number, } } | { "OpenExample": { path: string, show_id?: number, } } | { "RecoverCopy": { copy: number, path: string, show_id?: number, } } | { "FreeName": { folder: string, name: string, } } | "Types" | { "Fixture": { maker: string, model: string, } } | "FxScripts" | { "AddFxScript": { file: string, text: string, } } | "Bodies" | "Lights" | { "Watch": { topics: Array<{ id: number, light: { "Cue": { stack: number, cue: number, } } | { "Stack": { stack: number, } } | { "Values": Values } | { "Add": { what: { "Colour": number } | { "Position": number } | { "Gobo": { wheel: number, picture: string | null, slot: number, } } | { "Script": string } | { "Shape": "Circle" | "Eight" | "Line" | "Line2" | "Diamond" | "Square" | "SquareChoppy" | "SquareTrue" | "Leaf" } | { "Palette": number } | { "Fx": number }, name: string, 
/**
 * The group that shows it. `None`: each fixture that can.
 */
on: string | null, 
/**
 * The fixtures that show it, in place of the group: those that the operator selected.
 */
fixtures: Array<number>, 
/**
 * `None`: only the cue stack, with no new button.
 */
page: number | null, 
/**
 * `None`: the first free place of the page.
 */
cell: [column: number, row: number] | null, into?: number, } }, at: { "After": Array<number> } | "Now", } | { id: number, choices: Array<{ kind: "Stack" | "Cue" | "Fixture" | "Group" | "Input" | "Output" | "Page" | "Cell" | "Fx" | "Palette" | "Rule" | "Hand", id: number, 
/**
 * A part of a fixture: 0 is its own light, else 1 + the head, on a panel 1 + row x 1,024 + column. A
 * part of a group is its place in the order of the grid, from 1. `None`: all of it.
 */
part?: number, }>, } | { id: number, cue: number, }>, } } | "Load" | { "Engine": { 
/**
 * The `as_of` of the answer before: the incidents that did not change after it stay out.
 */
since?: number, 
/**
 * The `as_of` of an answer from before: the engine gives the answer of that time.
 */
at?: number, 
/**
 * A picked part: the answer has its values of the last 2 minutes.
 */
part?: { kind: "engine" | "window" | "controller" | "virtualdj" | "audio" | "press" | "tempo" | "playhead" | "programmer" | "cuestack" | "song" | "fx" | "frame" | "output" | "light" | "group", number: number, }, 
/**
 * Whether the answer has the text of the rules.
 */
text: boolean, } } | { "SessionLog": { "Choice": "Off" | "Metrics" | "Traces" } | { "Collector": string | null } } | { "Doctor": { "Start": { check: string, } } | { "Rehearsal": { check: string, yes: boolean, } } | "Light" | { "Answer": { place: string, value: string | Array<string> | number, } } | { "Unseen": { place: string, } } | "Nothing" | "Again" | "Never" | "End" | { "Need": { part: string, value: string, } } | { "Allow": { limit: string, value: Real, } } | { "Accept": { check: string, rule: string, part: string, } } | "Look" | { "Remember": { check: string, } } | "Keep" | { "Say": { at: number, value: string, } } | { "Facts": { on: boolean, } } } | { "MusickyFolder": { folder: string | null, } } | { "Drew": { at: number, } } | { "VisualizerDrew": { draws: "2D" | "3D", 
/**
 * `None`: the window shows nothing in this way any more.
 */
rate: { frames_per_second: number, 
/**
 * The mean time of one draw, in ns.
 */
frame_time: number, } | null, } } | { "Controls": { fixture: number, } } | { "Places": { of: NewFixture, from?: ChannelNumbers, quantity: number, } } | { "Fills": { page: number, } } | { "Sent": { output: OutputNumber, } } | "RecordName" | "UpdateSources" | { "AddFolder": { path: string, show_id?: number, } } | { "OpenSong": { song: number, show_id?: number, } } | "PlaySong" | "PauseSong" | { "StopSong": { song: number, } } | { "StopInSong": { song: number, stack: number, } } | { "JumpSong": { at: number, } } | { "SongSound": { placed: number, at: number, } } | { "SongSpeed": { speed: number, } } | { "PerformSong": { on: boolean, } } | { "RecordLive": { on: boolean, } } | { "PlayAgain": { show_id?: number, } } | { "ClosePlayAgain": { show_id?: number, } } | { "PutScreen": { screen: number | null, name: string, data: string, quiet?: boolean, show_id?: number, 
/**
 * As in `Send`.
 */
step?: number, } } | { "RemoveScreen": { screen: number, show_id?: number, 
/**
 * As in `Send`.
 */
step?: number, } } | "Things" | "Profiles" | { "ProfileControls": { input: number, } } | { "Do": { function: "Go" | "Back" | "Stop" | "StopAll" | "ReleaseAll" | "Release" | "NextPage" | "PreviousPage" | "Play" | "RecordLive" | "Record" | "Perform" | "AutoDj" | "Blackout" | { "Group": { group: string, } }, show_id?: number, } } | { "TestController": { input: number, functions_off: boolean, leds: boolean, } } | { "Change": { edits: Array<{ "Put": { new: number, is: { "Stack": Record<string, unknown> } | { "Cue": Record<string, unknown> } | { "Input": Record<string, unknown> } | { "Output": Record<string, unknown> } | { "Page": Record<string, unknown> } | { "Cell": Record<string, unknown> } | { "Fx": Record<string, unknown> } | { "Palette": Record<string, unknown> } | { "Rule": Record<string, unknown> }, } } | { "Set": { of: { kind: "Stack" | "Cue" | "Fixture" | "Group" | "Input" | "Output" | "Page" | "Cell" | "Fx" | "Palette" | "Rule" | "Hand", id: number | { New: number, }, }, to: Record<string, unknown>, } } | { "Saw": { of: { kind: "Stack" | "Cue" | "Fixture" | "Group" | "Input" | "Output" | "Page" | "Cell" | "Fx" | "Palette" | "Rule" | "Hand", id: number | { New: number, }, }, is: Record<string, unknown>, } } | { "Remove": { kind: "Stack" | "Cue" | "Fixture" | "Group" | "Input" | "Output" | "Page" | "Cell" | "Fx" | "Palette" | "Rule" | "Hand", id: number | { New: number, }, } } | { "Order": { of: { kind: "Stack" | "Cue" | "Fixture" | "Group" | "Input" | "Output" | "Page" | "Cell" | "Fx" | "Palette" | "Rule" | "Hand", id: number | { New: number, }, }, before: { kind: "Stack" | "Cue" | "Fixture" | "Group" | "Input" | "Output" | "Page" | "Cell" | "Fx" | "Palette" | "Rule" | "Hand", id: number | { New: number, }, } | null, } } | { "Do": { "Copy": { kind: "Stack" | "Cue" | "Fixture" | "Group" | "Input" | "Output" | "Page" | "Cell" | "Fx" | "Palette" | "Rule" | "Hand", id: number | { New: number, }, } } | { "Add": { what: { "Colour": number } | { "Position": number } | { "Gobo": { wheel: number, picture: string | null, slot: number, } } | { "Script": string } | { "Shape": "Circle" | "Eight" | "Line" | "Line2" | "Diamond" | "Square" | "SquareChoppy" | "SquareTrue" | "Leaf" } | { "Palette": number } | { "Fx": number }, name: string, 
/**
 * The group that shows it. `None`: each fixture that can.
 */
on: string | null, 
/**
 * The fixtures that show it, in place of the group: those that the operator selected.
 */
fixtures: Array<number>, 
/**
 * `None`: only the cue stack, with no new button.
 */
page: number | null, 
/**
 * `None`: the first free place of the page.
 */
cell: [column: number, row: number] | null, into?: number, } } | { "Fill": { page: number, } } | { "Panel": { on: { kind: "Stack" | "Cue" | "Fixture" | "Group" | "Input" | "Output" | "Page" | "Cell" | "Fx" | "Palette" | "Rule" | "Hand", id: number | { New: number, }, }, name: string, panel: Panel, } } | { "Give": { to: { kind: "Stack" | "Cue" | "Fixture" | "Group" | "Input" | "Output" | "Page" | "Cell" | "Fx" | "Palette" | "Rule" | "Hand", id: number | { New: number, }, }, values: Values, } } | { "TakeFxOut": { from: { kind: "Stack" | "Cue" | "Fixture" | "Group" | "Input" | "Output" | "Page" | "Cell" | "Fx" | "Palette" | "Rule" | "Hand", id: number | { New: number, }, }, on: Array<{ kind: "Stack" | "Cue" | "Fixture" | "Group" | "Input" | "Output" | "Page" | "Cell" | "Fx" | "Palette" | "Rule" | "Hand", id: number, 
/**
 * A part of a fixture: 0 is its own light, else 1 + the head, on a panel 1 + row x 1,024 + column. A
 * part of a group is its place in the order of the grid, from 1. `None`: all of it.
 */
part?: number, }>, } } | { "TakeOut": { from: { kind: "Stack" | "Cue" | "Fixture" | "Group" | "Input" | "Output" | "Page" | "Cell" | "Fx" | "Palette" | "Rule" | "Hand", id: number | { New: number, }, }, on: Array<{ kind: "Stack" | "Cue" | "Fixture" | "Group" | "Input" | "Output" | "Page" | "Cell" | "Fx" | "Palette" | "Rule" | "Hand", id: number, 
/**
 * A part of a fixture: 0 is its own light, else 1 + the head, on a panel 1 + row x 1,024 + column. A
 * part of a group is its place in the order of the grid, from 1. `None`: all of it.
 */
part?: number, }>, kinds: Array<"Intensity" | "Colour" | "Position" | "Beam" | "StopFx">, values_only?: boolean, of?: Array<"Intensity" | "Colour" | "Position" | { "Gobo": number } | { "Control": number } | { "Raw": number }>, } } }>, show_id?: number, 
/**
 * As in `Send`.
 */
step?: number, } } | { "ShowPlace": { layout: string, 
/**
 * The id of the page ([`ShownPage`]).
 */
page: number, 
/**
 * While the layout shows, a controller is the control surface of the programmer.
 */
programs: boolean, 
/**
 * The `turn` of the picture that the desk shows. The place is not mirrored when the
 * controller showed another page since.
 */
turn: number, } } | { "Selected": { fixtures: Array<number>, group: string | null, 
/**
 * The `selected` of the picture that the desk shows ([`Controller`]). The selection does not count
 * when the controller selected something since.
 */
seen: number, } } | { "Recording": { waits: boolean, 
/**
 * The name for a new cue stack. With an empty one the name follows the contents.
 */
name: string, 
/**
 * The `recorded` of the picture that the desk shows ([`Controller`]). Nothing changes when the
 * controller turned it on or off since.
 */
seen: number, } } | { "SelectStack": { stack: number, 
/**
 * The show of the window that got the press.
 */
show_id?: number, } } | { "Program": { act: { "Move": { fader: { "Control": number } | { "Channel": { channel: number, band: Band, } }, to: number, } } | { "Aim": { members: Array<Member>, groups: Array<string>, at: [number, number, number], to: [number, number, number] | null, } } | { "SetChannels": { channels: Array<[number, number]>, value: number, } } | { "Confirm": { lines: Array<{ 
/**
 * The values of the line, as `UpdateSources` gave them. So a cue stack that goes on while the
 * list shows does not change the cue that takes them.
 */
sources: Extract<Reply, { UpdateSources: unknown }>["UpdateSources"]["sources"], 
/**
 * Whether a value that the cue has from a palette goes into the palette, and not into the cue.
 */
palette: boolean, }>, cue: { stack: number, cue: number } | null, } }, show_id?: number, step?: number, } };

export type Steps = { undo: { act: "Add" | "Change" | "Rename" | "Move" | "Remove" | "Record" | "Update" | "Edit" | "Set" | "Release" | "Accept" | "Reject" | "Split" | "Reset" | "Fill", of: "Fixture" | "Type" | "Group" | "Palette" | "Fx" | "Page" | "CueStack" | "Cue" | "Button" | "Control" | "Controller" | "Mapping" | "Song" | "Phase" | "Take" | "Action" | "Stage" | "Wall" | "Booth" | "Truss" | "Room" | "Haze" | "PhaseStack" | "Rule" | "Layout" | "Output" | "Setting" | "Values" | "Level" | "GroupMaster" | "GrandMaster", 
/**
 * The name of the first thing, or an empty text. A cue with no name has the name of its cue stack.
 */
name: string, 
/**
 * How many things: 1 for a setting. Of [`Part::Values`] the fixtures, 0 when it says none.
 */
count: number, 
/**
 * Of [`Part::Values`], what the values are of: "Intensity", "Colour". Empty for the others.
 */
properties: Array<string>, } | null, redo: { act: "Add" | "Change" | "Rename" | "Move" | "Remove" | "Record" | "Update" | "Edit" | "Set" | "Release" | "Accept" | "Reject" | "Split" | "Reset" | "Fill", of: "Fixture" | "Type" | "Group" | "Palette" | "Fx" | "Page" | "CueStack" | "Cue" | "Button" | "Control" | "Controller" | "Mapping" | "Song" | "Phase" | "Take" | "Action" | "Stage" | "Wall" | "Booth" | "Truss" | "Room" | "Haze" | "PhaseStack" | "Rule" | "Layout" | "Output" | "Setting" | "Values" | "Level" | "GroupMaster" | "GrandMaster", 
/**
 * The name of the first thing, or an empty text. A cue with no name has the name of its cue stack.
 */
name: string, 
/**
 * How many things: 1 for a setting. Of [`Part::Values`] the fixtures, 0 when it says none.
 */
count: number, 
/**
 * Of [`Part::Values`], what the values are of: "Intensity", "Colour". Empty for the others.
 */
properties: Array<string>, } | null, 
/**
 * `Undo` changes the light now.
 */
live: boolean, };

export type LitNow = { find: Array<number>, highlight: Array<number>, };

export type WaitingChange = { of: Changed, name: string, 
/**
 * He removed the thing. Else it has other settings.
 */
removed: boolean, used: { stacks: number, songs: number, all_songs: boolean, 
/**
 * The controls of MIDI controllers.
 */
controls: number, }, 
/**
 * As he accepted it, and as it is now: `null` for what has no setting to show.
 */
was: { "Fixture": { universe: number, address: number, maker: string, model: string, mode: string, panel: Panel | null, } } | { "Colour": Rgb } | { "Universes": Array<number> } | null, now: { "Fixture": { universe: number, address: number, maker: string, model: string, mode: string, panel: Panel | null, } } | { "Colour": Rgb } | { "Universes": Array<number> } | null, 
/**
 * What cues use of a fixture and its new type or mode does not have.
 */
lost: Array<{ name: string, cues: number, }>, };

export type Changed = { "Fixture": number } | { "Group": string } | { "ColourPalette": string } | { "PositionPalette": string } | { "CueStack": number } | { "Output": number } | { "Controller": number };

export type Command = { "SetChannel": { channel: ChannelNumbers, value: number, } } | { "ReleaseChannel": { channel: ChannelNumbers, } } | "ReleaseChannels" | { "SetChannels": { target: Target, channels: Array<[number, number]>, value: number, } } | { "ReleaseFixtureChannels": { target: Target, channels: Array<[number, number]>, fade: Real, } } | "ReleaseAll" | { "Blackout": { on: boolean, press?: Press, } } | { "SetMaster": { level: number, } } | { "AddGroupMaster": { group: string, } } | { "RemoveGroupMaster": { group: string, } } | { "SetGroupMaster": { group: string, level: number, } } | { "SetOutput": { output: OutputNumber, kind: OutputKind, universes: Array<number>, rate: Rate | null, } } | { "AddOutput": { kind: OutputKind, universes: Array<number>, } } | { "RemoveOutput": { output: OutputNumber, } } | { "TestChannels": { output: OutputNumber, channels: Array<[number, number]>, value: number, } } | { "EndTest": { output: OutputNumber, } } | { "Patch": { name: string, maker: string, model: string, mode: string, at: ChannelNumbers, } } | { "PatchMany": { name: string, maker: string, model: string, mode: string, at: ChannelNumbers, quantity: number, 
/**
 * The group that they go into. A group that is not there is a new one.
 */
into?: string, 
/**
 * The number of the first one, and each other one has the next number. With none, they get
 * the numbers after the highest one. Refused with `NumberInUse`.
 */
number?: number, 
/**
 * What the engine does with the name.
 */
naming?: Naming, } } | { "PatchStrip": { name: string, pixels: Pixels, color: Color, at: ChannelNumbers, } } | { "PatchPanel": { name: string, panel: Panel, at: ChannelNumbers, quantity: number, 
/**
 * The group that they go into. A group that is not there is a new one.
 */
into?: string, 
/**
 * The number of the first one, and each other one has the next number. With none, they get
 * the numbers after the highest one. Refused with `NumberInUse`.
 */
number?: number, 
/**
 * What the engine does with the name.
 */
naming?: Naming, } } | { "Move": { fixtures: number[], at: ChannelNumbers, in_line?: boolean, } } | { "CopyFixtures": { fixtures: number[], at: ChannelNumbers, quantity: number, } } | { "ChangeType": { fixtures: number[], maker: string, model: string, mode: string, } } | { "ChangePanel": { fixtures: number[], panel: Panel, } } | { "MakeType": { name: string, channels: MadeChannel[], } } | { "EditType": { id: number, name?: string, channels?: MadeChannel[], } } | { "Unpatch": { fixtures: number[], } } | { "Rename": { fixtures: number[], name: string, } } | { "SetNumbers": { fixtures: number[], first: number, } } | { "SetOption": { fixtures: number[], option: { "ExcludeGrandMaster": boolean } | { "ExcludeBlackout": boolean } | { "DimmerCurve": DimmerCurve } | { "MaximumIntensity": number } | { "MinimumPan": number } | { "MaximumPan": number } | { "MinimumTilt": number } | { "MaximumTilt": number } | { "Home": { channel: number, value: number, } }, } } | { "SetIntensity": { target: Target, intensity: number, } } | { "SetColour": { target: Target, red: number, green: number, blue: number, } } | { "ReleaseColour": { target: Target, } } | { "SetProperty": { target: Target, value: Value, } } | { "Spread": { group: string, from: Value, to: Value, } } | { "HoldPalette": { target: Target, palette: number, } } | { "ReleaseProperty": { target: Target, property: Property, fade?: Real, } } | { "Release": { target: Target | null, fade: Real, } } | { "SetGroup": { name: string, members: Array<Member>, } } | { "AddToGroup": { group?: string, fixtures: number[], } } | { "RemoveFromGroup": { group: string, fixtures: number[], } } | { "SetColourPalette": { name: string, red: number, green: number, blue: number, } } | "AddBasicColours" | { "StoreColourPalette": { name: string, colour: Rgb, parts: Record<number, number | "Off" | { Step: number } | { In: { step: number, amount: number } }>, } } | { "ApplyPalette": { target: Target, palette: string, fade: Real, } } | { "SetPositionPalette": { name: string, members: Array<Member>, group?: string, look?: Look, } } | { "ApplyPositionPalette": { target: Target, palette: string, fade: Real, } } | { "RenameGroup": { from: string, to: string, } } | { "RemoveGroup": { name: string, } } | { "RenamePalette": { kind: "Colour" | "Position", from: string, to: string, } } | { "RemovePalette": { kind: "Colour" | "Position", name: string, } } | { "SetGroupGrid": { name: string, columns: number | null, rows: number | null, } } | { "MoveInGroup": { name: string, member: Member, cell: GridCell, } } | { "RemoveStack": { stack: number, } } | "Record" | { "RecordAt": { at: [number, GridCell] | null, name: string, } } | { "RecordCue": { stack: number, } } | { "RecordAndGo": { stack: number, cue: number | null, name?: string, } } | { "EditCue": { stack: number, cue: number, } } | { "UpdateEditedCue": { stack: number, cue: number, } } | { "SetRecordOption": { option: "ChangedAttributes" | "TouchedFixtures" | "FullOutput", } } | { "SetCueOnly": { on: boolean, } } | { "UpdateCue": { stack: number, cue: number, target: Target, property: Property, } } | { "UpdateCueChannels": { stack: number, cue: number, fixture: number, channels: Array<[number, number]>, } } | { "UpdateCueFx": { stack: number, cue: number, keys: Array<number>, } } | "Undo" | { "Accept": { changes: Array<Changed>, } } | { "Reject": { changes: Array<Changed>, } } | "Redo" | "AddPage" | { "SetPageName": { page: number, name: string, } } | { "RemovePage": { page: number, } } | { "SetButtonPress": { stack: number, press: Press, } } | { "LockExecute": { on: boolean, } } | { "SetPriorityLevel": { stack: number, priority: PriorityLevel, } } | { "SetFadeIn": { stack: number, cue: number, seconds: Real, } } | { "SetHold": { stack: number, cue: number, seconds: Real, } } | { "SetFadeOut": { stack: number, seconds: Real, } } | { "SetSoloGroup": { stack: number, group: string, } } | { "SetName": { stack: number, name: string, } } | { "SetTiming": { stack: number, timing: StackTiming, } } | { "SetChaseOrder": { stack: number, order: ChaseOrder, } } | { "SetSpeed": { stack: number, speed: Speed, } } | { "SetTimeUnit": { stack: number, unit: "Seconds" | "Beats", } } | { "PutPhaseStack": { cell: { "Show": { label: "Intro" | "Buildup" | "Drop" | "Breakdown" | "Outro" | null, hit: boolean, } } | { "Song": { of: "Whole" | { "Each": { label: "Intro" | "Buildup" | "Drop" | "Breakdown" | "Outro", } } | { "One": { label: "Intro" | "Buildup" | "Drop" | "Breakdown" | "Outro", number: number, } }, hit: boolean, } }, stack: number, alone: boolean, } } | { "LinkSong": { song: number, stack: number | null, } } | { "RemovePhaseStack": { cell: { "Show": { label: "Intro" | "Buildup" | "Drop" | "Breakdown" | "Outro" | null, hit: boolean, } } | { "Song": { of: "Whole" | { "Each": { label: "Intro" | "Buildup" | "Drop" | "Breakdown" | "Outro", } } | { "One": { label: "Intro" | "Buildup" | "Drop" | "Breakdown" | "Outro", number: number, } }, hit: boolean, } }, stack: number, } } | { "SetNoHit": { of: "Whole" | { "Each": { label: "Intro" | "Buildup" | "Drop" | "Breakdown" | "Outro", } } | { "One": { label: "Intro" | "Buildup" | "Drop" | "Breakdown" | "Outro", number: number, } }, on: boolean, } } | { "SetInstead": { of: "Whole" | { "Each": { label: "Intro" | "Buildup" | "Drop" | "Breakdown" | "Outro", } } | { "One": { label: "Intro" | "Buildup" | "Drop" | "Breakdown" | "Outro", number: number, } }, on: boolean, } } | { "CorrectPhase": { change: { "Put": { at: number, label: "Intro" | "Buildup" | "Drop" | "Breakdown" | "Outro", } } | { "Move": { from: number, to: number, } } | { "Delete": { at: number, } } | { "Back": { at: number, } }, } } | { "EditSongCues": { edit: { "Add": { stacks: Array<[number, number]>, at?: number, } } | { "Place": { cue: number, start: number, end: number, } } | { "FadeIn": { cue: number, seconds: Real | null, } } | { "Pin": { cue: number, on: boolean, } } | { "Copy": { cue: number, } } | { "Delete": { cue: number, } }, } } | { "FillPhases": { all: boolean, } } | { "LabelPlayhead": { label: "Intro" | "Buildup" | "Drop" | "Breakdown" | "Outro", } } | { "EditTake": { take: number, edit: { "Move": { actions: Array<[number, number]>, by: number, } } | { "Delete": { actions: Array<[number, number]>, } } | { "Length": { action: number, length: number, } } | { "Start": { action: number, at: number, } } | { "Off": { action: number, at: number, } } | { "MovePoints": { action: number, first: number, last: number, by: number, up: number, } } | { "AddPoint": { action: number, ms: number, } } | { "RemovePoints": { action: number, first: number, last: number, } } | { "Give": { thing: number, stack: number, } }, } } | { "ChooseTake": { take: number | null, } } | { "SetStackColour": { stack: number, colour: Rgb | null, } } | { "Place": { members: Array<Member>, act: PlaceAct, } } | { "ShapeStrip": { members: Array<Member>, act: StripAct, } } | { "EditRoom": RoomEdit } | { "SetDefaultFadeOut": { seconds: Real, } } | { "MapControl": Mapping } | { "UnmapControl": { input: number, control: string, shift: boolean, } } | { "PressCell": { cell: number, press?: Press | null, } } | { "ReleaseCell": { cell: number, } } | { "PressButton": { stack: number, } } | { "PressMapping": { stack: number, press: Press, } } | { "ReleaseButton": { stack: number, } } | { "SetFader": { stack: number, level: number, } } | { "StartStack": { stack: number, 
/**
 * At once when not given, or on the next beat or bar of the grid: then the
 * play waits, and plays from the frame of that crossing.
 */
when?: When, 
/**
 * With no Fade in: the output shows the full values of the cue at the first frame
 * of the play (A 42).
 */
at_once?: boolean, 
/**
 * How much of the intensity of the cue shows, 255 full when not given: the level
 * of the fader of the cue stack (A 45).
 */
level?: number, } } | { "Go": { stack: number, } } | { "GoToCue": { stack: number, cue: number, } } | { "BackStack": { stack: number, } } | { "StopStack": { stack: number, } } | "StopAll" | { "Find": { fixtures: number[], } } | { "Highlight": { fixtures: number[], } } | { "ReleaseHold": { play: PlayId, } } | { "SetOtherEnd": { other_end: OtherEnd, } } | { "SetInternalTempo": { bpm: Bpm, } } | { "SetBeatOffset": { offset: number, } } | { "SetStartOnAudio": { on: boolean, } } | { "SetAutoDj": { on: boolean, } } | { "SetBpmRange": { range: "From72To144" | "From100To200", } } | { "SetAudioInput": { input: string | null, } } | { "SetReportPeriod": { period: number, } } | "TapTempo" | "SetDownbeat" | "AutomaticTempo";

export type ChannelNumbers = { universe: number, address: number, };

export type OutputNumber = number;

export type OutputKind = { "Ddp": { address: string, 
/**
 * Whole pixels only: RGB sends 510 of a universe's 512 channels, RGBW all 512.
 */
color: Color, } } | { "ArtNet": { address: string, 
/**
 * The Art-Net universe of the lowest universe of the output, 0 to 32767. The others follow it.
 */
first: number, } } | { "DmxUsbPro": { adapter: Adapter, } };

export type Adapter = number;

export type OutputDevice = { kind: OutputDeviceKind, 
/**
 * The IP address with its port, or the USB serial number.
 */
address: string, 
/**
 * The number of a DMX USB Pro, as an output has it.
 */
adapter: number | null, 
/**
 * The name that the device gives itself. Empty when it gives none.
 */
name: string, 
/**
 * The maker that the device gives itself. Empty when it gives none.
 */
maker: string, 
/**
 * The number of its LEDs, when it says it.
 */
leds: number | null, 
/**
 * The pixel panel that fits: its columns, its rows and its colours, when it says them. A strip has 1
 * row.
 */
panel: Panel | null, 
/**
 * The Art-Net universe of the first port of an Art-Net node, when it says it.
 */
first: number | null, 
/**
 * Its LEDs from the first one to the last one that a fixture uses. Only of a device on the network
 * with an output.
 */
pixels: number | null, state: OutputDeviceState, 
/**
 * The output that uses it.
 */
output: OutputNumber | null, 
/**
 * The other output that sends to it now, in the state `InUse`.
 */
used_by: OutputNumber | null, };

export type OutputDeviceKind = "Ddp" | "ArtNet" | "DmxUsbPro";

export type OutputDeviceState = "Found" | "Opening" | "Answers" | "NoAnswer" | "Lost" | "InUse";

export type Color = "Rgb" | "Rgbw";

export type Rate = "30" | "44" | "60";

export type Reply = "Accepted" | "Kept" | { "Patched": { fixture: number, 
/**
 * All of them, when the command added more than 1.
 */
fixtures?: Array<number>, } } | { "Copied": { fixtures: Array<number>, cues: number, } } | { "Started": { play: PlayId, } } | { "Grabbed": { grab: GrabId, } } | { "Aimed": { far: number, } } | { "Screen": { screen: number, } } | { "Made": { made: Array<{ kind: "Stack" | "Cue" | "Fixture" | "Group" | "Input" | "Output" | "Page" | "Cell" | "Fx" | "Palette" | "Rule" | "Hand", id: number, 
/**
 * A part of a fixture: 0 is its own light, else 1 + the head, on a panel 1 + row x 1,024 + column. A
 * part of a group is its place in the order of the grid, from 1. `None`: all of it.
 */
part?: number, }>, } } | { "Things": { show_id: number, all: boolean, things: Array<{ id: number, is: { "Stack": { name: string, 
/**
 * Nobody typed the name, so it follows the contents of its first cue (`rig::names`).
 */
auto_name?: boolean, priority: PriorityLevel, 
/**
 * In seconds.
 */
fade_out: Real, 
/**
 * An empty name is no solo group.
 */
solo_group: string | null, order: ChaseOrder, speed: Speed, unit: "Seconds" | "Beats", 
/**
 * `None` for the first colour of its light.
 */
colour: Rgb | null, 
/**
 * What the operator wrote about it.
 */
note: string, } } | { "Cue": { 
/**
 * The number of its cue stack.
 */
stack: number, name: string, 
/**
 * Nobody typed the name, so it follows the contents (`rig::names`).
 */
auto_name?: boolean, 
/**
 * In seconds, as the Hold.
 */
fade_in: Real, hold: Real, 
/**
 * With Go it keeps its Hold for later. A new cue takes this from the last cue of its cue stack, and the first one
 * waits for Go.
 */
next: "Go" | "Hold", 
/**
 * The cue stacks that it contains, in the order in which they were added: on a channel its own values
 * win, then the first of these.
 */
contains?: Array<{ stack: number, advance: "AsCues" | "Automatic" | "Go", 
/**
 * In place of the order of the cue stack.
 */
order: "Loop" | "OneTime" | "PingPong" | "Random", 
/**
 * From this cue on, the cue stack is not in the cue stack any more (tracking).
 */
release?: boolean, }>, 
/**
 * Its values, by fixture and by group, and its FX.
 */
values?: Values, } } | { "Input": { name: string, 
/**
 * `None` for a port that fits the profile.
 */
port: { name: string, 
/**
 * The number that macOS gives it: 2 controllers of the same kind have the same name.
 */
id: number, } | null, 
/**
 * The name of its MIDI profile.
 */
profile: string, 
/**
 * The text of a profile file that the operator loaded. It is the profile then.
 */
own: string | null, 
/**
 * The id of the page of Execute that it shows. `None` for the page that the desk shows.
 */
page: number | null, } } | { "Output": { 
/**
 * The number that a command names, from 1. A new output with none gets the first free one.
 */
number: number, name: string, 
/**
 * `None` for an output that has no address yet: it sends nothing.
 */
device: OutputKind | null, universes: Array<number>, 
/**
 * `None` for the rate of the device.
 */
rate: Rate | null, 
/**
 * The pixel format for DDP, which the output keeps while it sends another type.
 */
ddp_color: Color | null, } } | { "Page": { 
/**
 * `None`: the page shows its number.
 */
name: string | null, columns: number, rows: number, } } | { "Cell": { page: number, 
/**
 * The column and the row of its top left corner, from 1.
 */
cell: [column: number, row: number], columns: number, rows: number, 
/**
 * The cue stack that it plays.
 */
stack: number | null, 
/**
 * What it is in the place of a cue stack: it has one of the 2.
 */
control: { "GroupMaster": { group: string, } } | "TapTempo" | { "XyPad": { group: string, } } | { "ColourPalettes": { group: string, } } | { "Speed": { stack: number, } } | { "Do": ButtonFunction } | null, press: Press, held: HeldPress, playback: Playback, start: When, } } | { "Fx": { name: string, fx: Fx, } } | { "Palette": { name: string, values: Array<{ "Amount": { of: "Intensity" | "Colour" | "Position" | { "Gobo": number } | { "Control": number } | { "Raw": number }, at: Real, } } | { "Colour": { red: Real, green: Real, blue: Real, } } | { "Position": { "Angles": { pan: Real, tilt: Real, } } } | { "Choice": { of: "Intensity" | "Colour" | "Position" | { "Gobo": number } | { "Control": number } | { "Raw": number }, is: "Open" | { "Gobo": { picture?: string, slot: number, } } | { "Shake": { picture?: string, slot: number, } } | { "Turn": "Stop" | "Clockwise" | "CounterClockwise" | "Index" } | { "Prism": { faces: number, } } | { "Flash": { kind: "Strobe" | "Pulse" | "RampUp" | "RampDown", random?: boolean, } } | { "Named": string }, 
/**
 * In percent, for a choice that has an amount.
 */
amount?: Real, } } | { "Palette": number } | { "PatchPalette": { kind: "Colour" | "Position", number: number, } } | { "Setting": { of: "Intensity" | "Colour" | "Position" | { "Gobo": number } | { "Control": number } | { "Raw": number }, setting: "Off" | { "Amount": number } | { "Step": number } | { "In": { step: number, amount: number, } }, } } | { "Raw": { channel: number, value: number, } } | { "Release": "Intensity" | "Colour" | "Position" | { "Gobo": number } | { "Control": number } | { "Raw": number } }>, } } | { "Rule": { place: { 
/**
 * Phases that follow each other.
 */
path: Array<{ 
/**
 * `None`: any phase.
 */
is: "Intro" | "Buildup" | "Drop" | "Breakdown" | "Outro" | null, 
/**
 * Each phase but this one. It also fits before the first phase and after the last one.
 */
not: boolean, }>, 
/**
 * The step of `path` in which the rule plays, from 0.
 */
at: number, 
/**
 * `None`: the full phase.
 */
span: { edge: "Start" | "End", bars: number, } | null, 
/**
 * `None`: each phase of its kind.
 */
nth: { "Number": number } | "Last" | null, 
/**
 * `None`: each tempo.
 */
bpm: { least: number | null, most: number | null, } | null, }, 
/**
 * Each 1 time. A rule with none plays nowhere.
 */
stacks: Array<number>, pick: "Random" | "InOrder" | "NoRepeat", 
/**
 * It selects again after this many bars. `None`: 1 time for each phase.
 */
every: number | null, 
/**
 * The rule stays in the list and does not play.
 */
off: boolean, } } | { "Hand": { rows: Array<{ on: Array<{ kind: "Stack" | "Cue" | "Fixture" | "Group" | "Input" | "Output" | "Page" | "Cell" | "Fx" | "Palette" | "Rule" | "Hand", id: number, 
/**
 * A part of a fixture: 0 is its own light, else 1 + the head, on a panel 1 + row x 1,024 + column. A
 * part of a group is its place in the order of the grid, from 1. `None`: all of it.
 */
part?: number, }>, what: { "Amount": { of: "Intensity" | "Colour" | "Position" | { "Gobo": number } | { "Control": number } | { "Raw": number }, at: Real, } } | { "Colour": { red: Real, green: Real, blue: Real, } } | { "Position": { "Angles": { pan: Real, tilt: Real, } } } | { "Choice": { of: "Intensity" | "Colour" | "Position" | { "Gobo": number } | { "Control": number } | { "Raw": number }, is: "Open" | { "Gobo": { picture?: string, slot: number, } } | { "Shake": { picture?: string, slot: number, } } | { "Turn": "Stop" | "Clockwise" | "CounterClockwise" | "Index" } | { "Prism": { faces: number, } } | { "Flash": { kind: "Strobe" | "Pulse" | "RampUp" | "RampDown", random?: boolean, } } | { "Named": string }, 
/**
 * In percent, for a choice that has an amount.
 */
amount?: Real, } } | { "Palette": number } | { "PatchPalette": { kind: "Colour" | "Position", number: number, } } | { "Setting": { of: "Intensity" | "Colour" | "Position" | { "Gobo": number } | { "Control": number } | { "Raw": number }, setting: "Off" | { "Amount": number } | { "Step": number } | { "In": { step: number, amount: number, } }, } } | { "Raw": { channel: number, value: number, } } | { "Release": "Intensity" | "Colour" | "Position" | { "Gobo": number } | { "Control": number } | { "Raw": number } }, 
/**
 * The value of the last place. The places between get the values between.
 */
to?: { "Amount": { of: "Intensity" | "Colour" | "Position" | { "Gobo": number } | { "Control": number } | { "Raw": number }, at: Real, } } | { "Colour": { red: Real, green: Real, blue: Real, } } | { "Position": { "Angles": { pan: Real, tilt: Real, } } } | { "Choice": { of: "Intensity" | "Colour" | "Position" | { "Gobo": number } | { "Control": number } | { "Raw": number }, is: "Open" | { "Gobo": { picture?: string, slot: number, } } | { "Shake": { picture?: string, slot: number, } } | { "Turn": "Stop" | "Clockwise" | "CounterClockwise" | "Index" } | { "Prism": { faces: number, } } | { "Flash": { kind: "Strobe" | "Pulse" | "RampUp" | "RampDown", random?: boolean, } } | { "Named": string }, 
/**
 * In percent, for a choice that has an amount.
 */
amount?: Real, } } | { "Palette": number } | { "PatchPalette": { kind: "Colour" | "Position", number: number, } } | { "Setting": { of: "Intensity" | "Colour" | "Position" | { "Gobo": number } | { "Control": number } | { "Raw": number }, setting: "Off" | { "Amount": number } | { "Step": number } | { "In": { step: number, amount: number, } }, } } | { "Raw": { channel: number, value: number, } } | { "Release": "Intensity" | "Colour" | "Position" | { "Gobo": number } | { "Control": number } | { "Raw": number } }, }>, fx?: Array<FxRow>, } }, }>, 
/**
 * The ids of a kind that has an order of its own.
 */
order: { [key in "Stack" | "Cue" | "Fixture" | "Group" | "Input" | "Output" | "Page" | "Cell" | "Fx" | "Palette" | "Rule" | "Hand"]?: Array<number> }, removed: Array<{ kind: "Stack" | "Cue" | "Fixture" | "Group" | "Input" | "Output" | "Page" | "Cell" | "Fx" | "Palette" | "Rule" | "Hand", id: number, 
/**
 * A part of a fixture: 0 is its own light, else 1 + the head, on a panel 1 + row x 1,024 + column. A
 * part of a group is its place in the order of the grid, from 1. `None`: all of it.
 */
part?: number, }>, } } | { "Profiles": { profiles: Array<{ name: string, maker: string, }>, } } | { "ProfileControls": { controls: Array<{ name: string, kind: "Pad" | "Key" | "Shift" | "Fader" | "Knob", 
/**
 * Its column and its row in the drawing.
 */
place: [number, number] | null, 
/**
 * Its message, for example "CC 7, channel 2".
 */
sends: string, 
/**
 * What it does with no mapping.
 */
first: MappingAction | null, }> | null, } } | "Alive" | "Stopping" | "Failed" | { "Refused": { reason: Refusal, } } | { "Picture": { 
/**
 * On the heap, because it has 86 KB and each reply moves through many tasks.
 */
state: State, project: Project, library: Library, 
/**
 * The number of the last DMX USB Pro that the engine finds now, 0 when there is none: its place in
 * the order of the USB serial numbers of all adapters that are found or in the show.
 */
adapters: number, 
/**
 * The IP address of each DDP device that the engine finds now, with its port, in
 * order: for example `"192.168.1.50:4048"`.
 */
ddp: Array<string>, 
/**
 * The devices that an output can send to: those of the outputs by number, then the others.
 */
devices: Array<OutputDevice>, 
/**
 * A search that a client asked for with [`Request::SearchNetwork`] runs.
 */
searching: boolean, 
/**
 * The audio inputs that the engine finds now, the one that the operator selected, and
 * its state (AUDIO-INPUT-DEVICE).
 */
audio_input: { 
/**
 * The name of each audio input that the engine finds, in the order of the system.
 */
devices: Array<string>, 
/**
 * The name that the operator selected, or `None` for no input. The engine may not find it.
 */
chosen: string | null, state: "Off" | "Lost" | "Asked" | "Refused" | "Silent" | "Sound", 
/**
 * The level of the sound in dB, from -60 to 0.
 */
level: number, }, 
/**
 * The decks of VirtualDJ, and the time between two of their reports (VDJ-DECKS).
 */
virtualdj: { 
/**
 * The time between two reports that the operator set, in ms from 1 to 1000.
 */
report_period: number, 
/**
 * The TCP port of this desk for VirtualDJ. `None` while the desk does not listen.
 */
port: number | null, 
/**
 * `None` while VirtualDJ is not connected.
 */
mixer: { 
/**
 * From 0, all the way to deck 1, to 1.
 */
crossfader: number | null, 
/**
 * Each deck that VirtualDJ has, from deck 1.
 */
decks: Array<{ 
/**
 * Whether the deck has a song.
 */
loaded: boolean, playing: boolean, 
/**
 * Whether it is the master deck.
 */
master: boolean, title: string | null, artist: string | null, 
/**
 * The length of the song in seconds.
 */
length: number | null, 
/**
 * The tempo in beats a minute, with the pitch in it.
 */
bpm: number | null, 
/**
 * The place in the song, in ms at the speed of the song file.
 */
elapsed: number | null, 
/**
 * The time to the end of the song, in ms at the pitch.
 */
remains: number | null, 
/**
 * The place in the song in beats, from its first beat.
 */
beat: number | null, 
/**
 * What the desk found for the song file of the deck. `None` while the deck has no song or
 * VirtualDJ sent no path.
 */
song: "Reading" | "Unread" | "NotInList" | "NotMp3" | { "InList": { song: number, } } | null, 
/**
 * Whether nothing plays at any time of the song: it has no cue, no cue stack for its phases, nothing
 * recorded, and no rule of Auto-DJ while Auto-DJ is on. `false` while the song is not in the list.
 */
no_cues: boolean, 
/**
 * The Song link of the song (DECK-SHOWS): the cue stacks that This song has for the Whole
 * song. No key while the song has none.
 */
link?: Array<number>, 
/**
 * Why the show of the song does not play, while PERFORM is on and the desk has no room for it. No
 * key while it has room.
 */
no_room?: Refusal, 
/**
 * The level that the crossfader gives the show of the deck, in percent (DECK-SHOWS). No key
 * while PERFORM is off and while the deck has no show that gives light.
 */
show_level?: number, }>, } | null, }, 
/**
 * Every patched fixture, by number.
 */
patch: Array<Patched>, 
/**
 * The fixtures that are no LED pixel fixtures, by id: a channel of their mode sets no red,
 * green, blue or white, so an output for LED pixels shows it as a colour.
 */
no_led: Array<number>, 
/**
 * Every group, in the order they were made.
 */
groups: Array<Grouped>, 
/**
 * What a value can set on each group, in the order of the groups.
 */
group_properties: Array<{ group: string, 
/**
 * Each one that a light of a fixture in the group shows.
 */
properties: Array<Property>, }>, 
/**
 * Every group master of Playback, in the order they were added (A 37).
 */
group_masters: Array<GroupMaster>, 
/**
 * Every colour palette, in the order they were made.
 */
palettes: Array<ColourPalette>, 
/**
 * Every position palette, in the order they were made.
 */
position_palettes: Array<PositionPalette>, 
/**
 * Every fixture type that the operator made, in the order that he made them.
 */
types: Array<MadeType>, 
/**
 * Every saved cue stack, by number.
 */
cues: Array<SavedCue>, 
/**
 * Every button of Execute, by cue stack.
 */
buttons: Array<Button>, 
/**
 * Every control in a cell of Execute that is not a cue stack, in the order of
 * putting (A 138).
 */
controls: Array<{ 
/**
 * The id of its cell.
 */
id: number, page: number, cell: GridCell, columns: number, rows: number, control: { "GroupMaster": { group: string, } } | "TapTempo" | { "XyPad": { group: string, } } | { "ColourPalettes": { group: string, } } | { "Speed": { stack: number, } } | { "Do": ButtonFunction }, }>, 
/**
 * The size, the id and the name of each page of Execute, Page 1 first: at least 1 page (A 149,
 * PAGE-NAMES).
 */
pages: Array<[columns: number, rows: number, id: number, name?: string]>, 
/**
 * Whether Execute is locked (Q23).
 */
locked: boolean, 
/**
 * What `Undo` and `Redo` do next.
 */
steps: Steps, 
/**
 * The fixtures of Find and Highlight.
 */
lit: LitNow, 
/**
 * The cue stack that the last Record made, `null` when there is none, once the programmer
 * holds a value again and once the show does not have it (RECORD-RESULT).
 */
recorded: number | null, 
/**
 * Whether the switch "Cue only" is on ([`Command::SetCueOnly`]).
 */
cue_only: boolean, 
/**
 * The priority level of every saved cue stack, by cue stack.
 */
priorities: Array<StackPriority>, 
/**
 * The Fade out of every saved cue stack, by cue stack.
 */
fade_outs: Array<StackFadeOut>, 
/**
 * The solo group of each saved cue stack in a solo group, by cue stack (A 48).
 */
solo_groups: Array<StackSoloGroup>, 
/**
 * The order of each saved cue stack, by cue stack (A 52).
 */
chase_orders: Array<StackChaseOrder>, 
/**
 * The timing of each saved cue stack, by cue stack (A 54).
 */
timings: Array<SavedTiming>, 
/**
 * The Speed of each saved cue stack, by cue stack (A 132).
 */
speeds: Array<{ stack: number, speed: Speed, }>, 
/**
 * The Time unit of each saved cue stack, by cue stack (CHASE-BEATS).
 */
time_units: Array<{ stack: number, unit: "Seconds" | "Beats", }>, 
/**
 * The cue stacks of the phases, in the show file and in This song (SONG-SHOW).
 */
phase_stacks: { show: Array<{ label: "Intro" | "Buildup" | "Drop" | "Breakdown" | "Outro" | null, cue_stacks: Array<number>, hit: Array<number>, }>, 
/**
 * Empty while no song is open.
 */
song: Array<{ of: "Whole" | { "Each": { label: "Intro" | "Buildup" | "Drop" | "Breakdown" | "Outro", } } | { "One": { label: "Intro" | "Buildup" | "Drop" | "Breakdown" | "Outro", number: number, } }, cue_stacks: Array<number>, hit: Array<number> | null, instead: boolean, }>, }, 
/**
 * The cue stacks of the show of the open song that sound now, from the lowest level.
 * None while the show does not play (SONG-SHOW).
 */
song_stacks: Array<{ level: "ShowFile" | "Rules" | "WholeSong" | "EachPhase" | "OnePhase" | "Hit" | "Cues" | "Take" | "TakeValues" | "LaterCues", stack: number, 
/**
 * The channels that it holds, in percent of the channels that have a source.
 */
control: number, 
/**
 * The values that it gives in each frame at most.
 */
load: number, 
/**
 * The level of its fader while the take has it on: `null` in its Fade out, and for each cue
 * stack that the take does not play.
 */
take: number | null, 
/**
 * The deck that has the song of the show, from 1. No key while PERFORM is off and while no
 * deck has it.
 */
deck?: number, 
/**
 * The level that the crossfader gives the show, in percent. No key while PERFORM is off.
 */
show_level?: number, }>, 
/**
 * The songs that give light now, the one that plays first.
 */
playing_songs: Array<{ 
/**
 * Its place in `songs`, counted from 0.
 */
song: number, 
/**
 * The deck that has it, from 1. `None` while PERFORM is off and while no deck has it.
 */
deck: number | null, 
/**
 * Whether it is the master song of `GLOSSARY.md`.
 */
master: boolean, 
/**
 * The level that the crossfader and the volume give its cues, in percent. `None` while PERFORM is off.
 */
level: number | null, 
/**
 * Whether it plays. Else its light stands.
 */
runs: boolean, 
/**
 * Whether its light stays on because the song that plays has no cues.
 */
stays_on: boolean, 
/**
 * Whether nothing plays at any time of the song: it has no cue, no cue stack for its phases and
 * nothing recorded.
 */
no_cues: boolean, 
/**
 * Its cue stacks that sound now, the highest first.
 */
stacks: Array<{ stack: number, 
/**
 * The rule of Auto-DJ that plays it. No key for a cue of the song and for a recorded cue stack.
 */
rule?: number, 
/**
 * What others have of the channels to which its cue gives a value: cue stacks above it, also other ones of
 * the song, and the programmer. No key while nobody has one.
 */
overridden?: { stack: number, 
/**
 * The cue stacks that have these channels. `None` is the programmer.
 */
by: Array<number | null>, 
/**
 * Whether it has no other channel.
 */
all: boolean, }, }>, 
/**
 * Whether cue stacks that the operator started have all channels of `stacks`.
 */
overridden: boolean, }>, 
/**
 * The cue stacks that wait under a newer one.
 */
covered: Array<{ stack: number, under: number, }>, 
/**
 * The cue stacks that others override now, fully or partly.
 */
overridden: Array<{ stack: number, 
/**
 * The cue stacks that have these channels. `None` is the programmer.
 */
by: Array<number | null>, 
/**
 * Whether it has no other channel.
 */
all: boolean, }>, 
/**
 * The colour of each saved cue stack that has one, by cue stack (A 242).
 */
colours: Array<{ stack: number, colour: Rgb, set: boolean, }>, 
/**
 * The cue stacks whose light flashes: a song gives a new cue of one at most 2 bars.
 */
flashes: Array<number>, 
/**
 * The Default Fade out: the Fade out of each new cue stack, in seconds (M21).
 */
default_fade_out: Real, 
/**
 * The layouts that the operator stored, in the order of storing (A 72).
 */
layouts: Array<StoredLayout>, 
/**
 * The screens that clients stored, in the order of their ids.
 */
screens: Array<{ id: number, name: string, data: string, }>, 
/**
 * The room of the Visualizer with the place of each fixture (VISUALIZER-ROOM).
 */
room: RoomPicture, 
/**
 * The mappings of the controls of the MIDI controllers (Q37).
 */
mappings: Array<Mapping>, 
/**
 * The changes that wait until the operator accepts or rejects them.
 */
waiting: Array<WaitingChange>, 
/**
 * The cues of the show of each song that has one.
 */
song_cues: Array<{ 
/**
 * The audio hash of the song.
 */
song: string, 
/**
 * In the order of their song time.
 */
cues: Array<{ 
/**
 * The number of the cue in the list of the song: the edits of the cues name it.
 */
cue: number, 
/**
 * The time in ms from the start of the song at which the cue plays.
 */
time: number, 
/**
 * How long it plays, in ms.
 */
length: number, 
/**
 * The cue stack that it plays.
 */
stack: number, 
/**
 * The phase that it belongs to.
 */
phase: { label: "Intro" | "Buildup" | "Drop" | "Breakdown" | "Outro", number: number, offset: number, } | null, 
/**
 * It keeps its time when its phase moves.
 */
pinned: boolean, 
/**
 * The Fade in in s with which the song starts it: its own one, or that of the first cue of its
 * cue stack.
 */
fade_in: Real, }>, 
/**
 * The name of the take that the song plays, `null` when it plays none.
 */
take: string | null, 
/**
 * The time at which the operator recorded its newest take, in ms after 1970: `null` when it has none.
 */
recorded: number | null, }>, 
/**
 * The phases of each song that has only those of the operator (PHASE-EDIT): the desk has no
 * data of it. For each other song, `songs` has them with his corrections.
 */
song_phases: Array<{ 
/**
 * The audio hash of the song.
 */
song: string, 
/**
 * In the order of the song. A phase that the operator corrected is from `Bossylights`.
 */
phases: Array<{ label: "Intro" | "Buildup" | "Drop" | "Breakdown" | "Outro", 
/**
 * Its place among the phases of its list with this label, counted from 1.
 */
number: number, 
/**
 * The first bar, counted from 0. In a song with no beat grid the time `start`.
 */
start_bar: number, 
/**
 * The first bar after the phase. In a song with no beat grid the time `end`.
 */
end_bar: number, 
/**
 * In ms from the start of the song.
 */
start: number, end: number, 
/**
 * In percent, 50 when the analysis does not know. `None` for a correction.
 */
confidence: number | null, from: "Bossylights" | "Musicky" | "VirtualDj" | "Analysis", 
/**
 * A correction of Bossylights whose time the analysis changed since the operator made it (PHASE-PROJECT).
 */
changed: boolean, }>, }>, auto_dj: { on: boolean, 
/**
 * What each rule does, the top one first.
 */
rules: Array<{ rule: number, is: "Off" | "Empty" | { "Never": { by: number | null, } } | "NoSong" | "Here" | "UnderOwn" | { "Under": { by: number, } } | { "Later": { bars: number, } } | "NotInSong" | { "Not": { why: { "Step": number } | "Nth" | "Tempo", } } | "BarsOver" | "NotAgain" | "End", }>, 
/**
 * The place in the pieces of the open song of the one at the Playhead. `None` while no song is open,
 * and after its end.
 */
piece: number | null, 
/**
 * What the open song plays next, with the rules or with none, also while Auto-DJ is off. `None`:
 * no more cue stack starts or stops, and no next song plays.
 */
coming: { "Stacks": { bars: number, stacks: Array<number>, rule: number | null, } } | { "NextSong": { bars: number, } } | null, 
/**
 * A cue of the open song itself with an intensity plays at the Playhead: no rule plays.
 */
own: boolean, 
/**
 * The part of the bars of all songs in which nothing plays, in percent: no rule, and no cue stack of
 * the song itself.
 */
empty: number, }, 
/**
 * What the rules of Auto-DJ select in each song of the Song list, also while it is off.
 */
song_rules: Array<{ 
/**
 * The audio hash of the song.
 */
song: string, 
/**
 * `None` also while the desk still reads the data of the song.
 */
note: "NoPhases" | null, 
/**
 * From the start of the song to its end.
 */
pieces: Array<{ 
/**
 * The first bar, counted from 0. In a song with no beat grid a bar lasts 4 s.
 */
start_bar: number, 
/**
 * The first bar after it.
 */
end_bar: number, 
/**
 * In ms from the start of the song.
 */
start: number, end: number, 
/**
 * The place of its phase in the phases of the song, from 0.
 */
phase: number, 
/**
 * The id of the rule. `None`: no rule plays.
 */
rule: number | null, 
/**
 * The other rules that fit there, the top one first.
 */
under: Array<number>, 
/**
 * The cue stack that the rule selects.
 */
stack: number | null, }>, 
/**
 * The times in which the song plays a cue of its own with an intensity, in order and with no overlap: there
 * the rules play nothing.
 */
own: Array<{ start: number, end: number, }>, 
/**
 * The bars in which nothing plays: no rule, and no cue stack of the song itself.
 */
empty: Array<{ start: number, end: number, }>, }>, 
/**
 * Every song of the Song list, in the order of adding.
 */
songs: Array<{ 
/**
 * The path of the audio file on the engine. `null` for a recording: it has no file.
 */
path: string | null, 
/**
 * The audio hash of the file: two files with the same audio are one song.
 */
hash: string, 
/**
 * The title in the tag of the file, or the name of the file when the tag has no title.
 */
title: string, 
/**
 * The artist in the tag of the file. Empty when the desk knows none.
 */
artist: string, 
/**
 * The length of the audio in ms.
 */
length: number, 
/**
 * The grid on which the bars of the song count, in its show and on each screen. `null` while no
 * source gives one.
 */
grid: { 
/**
 * The time of bar 1, in ms from the start of the song.
 */
bar_1_ms: number, 
/**
 * The time between 2 beats, in ms. It can have a fraction: 128 BPM is 468.75 ms.
 */
period_ms: number, } | null, 
/**
 * Whether the song counts on the grid of the analysis, and the analysis is not sure of it.
 */
check_grid: boolean, 
/**
 * The data that another program made for the song (SONG-DATA).
 */
data: "None" | "NewForm" | "Unread" | "Reading" | { "Read": { 
/**
 * The grid that the bars of the phases count on: its bar 1 is bar 0 of a phase.
 */
grid: { 
/**
 * The time of bar 1, in ms from the start of the song.
 */
bar_1_ms: number, 
/**
 * The time between 2 beats, in ms. It can have a fraction: 128 BPM is 468.75 ms.
 */
period_ms: number, }, grid_from: "Bossylights" | "Musicky" | "VirtualDj" | "Analysis", 
/**
 * The grid of each source that has one, in the order in which the sources count: the
 * first one is `grid`.
 */
grids: Array<{ from: "Bossylights" | "Musicky" | "VirtualDj" | "Analysis", grid: { 
/**
 * The time of bar 1, in ms from the start of the song.
 */
bar_1_ms: number, 
/**
 * The time between 2 beats, in ms. It can have a fraction: 128 BPM is 468.75 ms.
 */
period_ms: number, }, }>, 
/**
 * The confidence of the analysis in the grid, in percent. `None` where a correction
 * decided the grid.
 */
grid_confidence: number | null, 
/**
 * The phases in the order of the song. The first one starts at 0, and the last one ends
 * at the length of the song.
 */
phases: Array<{ label: "Intro" | "Buildup" | "Drop" | "Breakdown" | "Outro", 
/**
 * Its place among the phases of its list with this label, counted from 1.
 */
number: number, 
/**
 * The first bar, counted from 0. In a song with no beat grid the time `start`.
 */
start_bar: number, 
/**
 * The first bar after the phase. In a song with no beat grid the time `end`.
 */
end_bar: number, 
/**
 * In ms from the start of the song.
 */
start: number, end: number, 
/**
 * In percent, 50 when the analysis does not know. `None` for a correction.
 */
confidence: number | null, from: "Bossylights" | "Musicky" | "VirtualDj" | "Analysis", 
/**
 * A correction of Bossylights whose time the analysis changed since the operator made it (PHASE-PROJECT).
 */
changed: boolean, }>, 
/**
 * The corrections that the phases and the grid go without.
 */
left_out: Array<{ of: "Bossylights" | "Musicky" | "VirtualDj" | "Analysis", 
/**
 * Whether the file has a form that the desk does not know. Else the desk cannot read it.
 */
new_form: boolean, }>, } }, }>, 
/**
 * The open song of the layout Song and its Playhead (SONG-OPEN).
 */
open_song: { 
/**
 * The place in `songs` of the open song, counted from 0. `None` while no song is open.
 */
song: number | null, 
/**
 * The place of the Playhead in the open song, in ms from its start. 0 when a song opens.
 */
playhead: number, 
/**
 * Whether the Playhead runs: Play shows pressed (SONG-PLAY-RUN).
 */
runs: boolean, 
/**
 * The speed of the player of the desk: 1 is normal.
 */
speed: number, 
/**
 * Whether PERFORM is on: the Playhead follows VirtualDJ, and no press on Play, Pause or Jump
 * moves it (SONG-PERFORM), but for `waits`.
 */
perform: boolean, 
/**
 * Whether PERFORM is on and waits for the first deck, and the player of the desk has the song: Play,
 * Pause and Jump work, and the song sounds.
 */
waits: boolean, 
/**
 * The deck that the Playhead follows. `None` while PERFORM is off, and while no deck of
 * VirtualDJ plays the open song.
 */
follows: { 
/**
 * The number of the deck, from 1.
 */
deck: number, 
/**
 * Its pitch, in millionths of the speed of the song file: 1 000 000 is 100 %.
 */
pitch: number, 
/**
 * Whether VirtualDJ is connected. After a lost link the Playhead runs on.
 */
linked: boolean, 
/**
 * Whether the grid that VirtualDJ gives the song is another one than the grid on which the song
 * counts (PHASE-GRID).
 */
other_grid: boolean, } | null, }, 
/**
 * The song that plays: the header of the Timeline, the Song list, the sound and Record live read it.
 */
song_that_plays: { 
/**
 * Its place in `songs`, counted from 0. `None` while there is no such song, and while the desk does not
 * know the song of the master deck.
 */
song: number | null, 
/**
 * The deck that has it, from 1. `None` while PERFORM is off and while no deck has it.
 */
deck: number | null, 
/**
 * The place of its Playhead, in ms from its start.
 */
playhead: number, 
/**
 * Whether its Playhead runs.
 */
runs: boolean, 
/**
 * It grows with each action that sets its place: the song opens, Play, a jump. A window sets the place of
 * its sound then, and only then.
 */
placed: number, 
/**
 * Why Record live stores no press into it now. `None` while it stores each press, or would with Record
 * live on.
 */
not_stored: "NoSong" | "Holds" | "NoDeck" | "Unread" | "NotMp3" | null, }, 
/**
 * Record live of the open song (RECORD-LIVE).
 */
record_live: { on: boolean, 
/**
 * The take that the open song plays, `null` when it plays none. No key when only `tail` is
 * other than in the last message.
 */
take?: { name: string, 
/**
 * Each thing one time.
 */
things: Array<{ "Stack": { 
/**
 * The number of the cue stack: `None` when it is not in the show.
 */
stack?: number, 
/**
 * The name that it had last.
 */
name: string, } } | { "GroupMaster": string } | "Grand Master" | "Blackout" | { "Palette": { kind: "Colour" | "Position", name: string, target: Target, } } | { "Programmer": { target?: Target, property?: Property, } } | "All">, actions: Array<{ 
/**
 * The song time in ms.
 */
at: number, 
/**
 * The place in [`Take::things`].
 */
thing: number, did: { "On": { 
/**
 * It started so many ms before: it was on before the pass.
 */
age?: number, 
/**
 * The cue of each of its rows of Go and Back, counted from 0.
 */
cues?: Array<number>, 
/**
 * The id of the cue that it starts with: Go to cue started it.
 */
cue?: number, 
/**
 * The level of its fader: `None` is full.
 */
level?: number, 
/**
 * Its Fade in ends so many ms after the action, or at its own end.
 */
full?: number, } } | { "Off": { at_once?: boolean, } } | { "Held": { length: number, full?: number, at_once?: boolean, } } | { "Line": Array<[number, number]> } | { "Go": { row?: number, } } | { "Back": { row?: number, } } | { "GoTo": { cue: number, } } | { "Apply": { fade?: number, } } | { "Values": Array<[number, Value]> } | "Release" | "Release all", 
/**
 * The hand had the thing over the take, up to so many ms after the action. So what other actions
 * do up to then goes below it.
 */
over?: number, 
/**
 * After that it is over the rest of the take as a part of each earlier pass that ended later, up
 * to so many ms after the action. In the order of time.
 */
then?: Array<number>, }>, 
/**
 * The time at which its last pass started, in ms after 1970. `null` when the file does not have it.
 */
recorded: number | null, } | null, 
/**
 * The takes of the open song, in the order in which it got them. It comes with `take`.
 */
takes?: Array<{ take: number, name: string, 
/**
 * The song plays it.
 */
plays: boolean, }>, 
/**
 * The times in which `take` has each of its things on, as the desk plays it. No key when they are
 * as in the last message.
 */
times?: Array<{ 
/**
 * The place in [`Take::things`].
 */
thing: number, 
/**
 * The song times in ms: `end` is `null` when it stays on.
 */
start: number, end: number | null, }>, 
/**
 * Why the song does not play the last pass, or why the last pass is in no take.
 */
refused: Refusal | null, 
/**
 * The actions that are in no take yet. With `take` all of them, else those that are other
 * than in the last message.
 */
tail: Array<{ 
/**
 * Its number, counted from 0. It keeps the number when it changes.
 */
number: number, thing: { "Stack": { 
/**
 * The number of the cue stack: `None` when it is not in the show.
 */
stack?: number, 
/**
 * The name that it had last.
 */
name: string, } } | { "GroupMaster": string } | "Grand Master" | "Blackout" | { "Palette": { kind: "Colour" | "Position", name: string, target: Target, } } | { "Programmer": { target?: Target, property?: Property, } } | "All", 
/**
 * The song time in ms.
 */
at: number, did: { "On": { 
/**
 * It started so many ms before: it was on before the pass.
 */
age?: number, 
/**
 * The cue of each of its rows of Go and Back, counted from 0.
 */
cues?: Array<number>, 
/**
 * The id of the cue that it starts with: Go to cue started it.
 */
cue?: number, 
/**
 * The level of its fader: `None` is full.
 */
level?: number, 
/**
 * Its Fade in ends so many ms after the action, or at its own end.
 */
full?: number, } } | { "Off": { at_once?: boolean, } } | { "Held": { length: number, full?: number, at_once?: boolean, } } | { "Line": Array<[number, number]> } | { "Go": { row?: number, } } | { "Back": { row?: number, } } | { "GoTo": { cue: number, } } | { "Apply": { fade?: number, } } | { "Values": Array<[number, Value]> } | "Release" | "Release all", }>, }, 
/**
 * The MIDI controller, and what it mirrors (Q37).
 */
controller: { 
/**
 * The profile of the first controller that works. `None` while there is none.
 */
name: string | null, 
/**
 * Those of the show in the order of their ids, then those that nothing uses.
 */
devices: Array<{ 
/**
 * The port with its cable, else the port that the show has.
 */
port: { name: string, 
/**
 * The number that macOS gives it: 2 controllers of the same kind have the same name.
 */
id: number, } | null, state: "Found" | "Opening" | "Answers" | "Lost", 
/**
 * Its id in the show. `None` while nothing uses it.
 */
input: number | null, 
/**
 * Its name in the show. A controller that nothing uses has the name of its profile, else of its port.
 */
name: string, 
/**
 * The name of its MIDI profile. The desk proposes it for a controller that nothing uses.
 */
profile: string, 
/**
 * The id of the page of Execute that it shows. `None` for the page that the desk shows.
 */
page: number | null, 
/**
 * Nothing uses it, and it sent the last message of all such controllers.
 */
pressed: boolean, 
/**
 * Nothing uses it, and another controller with a cable has its profile: only a press tells the
 * operator which one of them this is.
 */
alike: boolean, test: { 
/**
 * Its controls have no function: they only show their messages.
 */
functions_off: boolean, 
/**
 * All its LEDs show red, green, blue and white, 1 second each.
 */
leds: boolean, }, 
/**
 * Its faders that do not control their level yet.
 */
waits: Array<{ control: string, sets: { "Stack": { stack: number, } } | { "GroupMaster": { group: string, } } | "GrandMaster", 
/**
 * The level now, from 0 to 255.
 */
level: number, 
/**
 * The operator moves it up to get to `level`, else down.
 */
up: boolean, }>, }>, 
/**
 * How many times the controller showed another page. The desk shows `page` when it goes up.
 */
turn: number, 
/**
 * The layout that the desk shows.
 */
layout: string, 
/**
 * The id of the page of Execute that the desk shows ([`crate::ShownPage`]).
 */
page: number, 
/**
 * How many times a control or a button of a page changed the selection of the programmer. The desk
 * takes that selection when it goes up.
 */
selected: number, 
/**
 * The cue stack that Go, Back and Stop work on: the one that the operator started or selected last, on
 * the desk or on a controller. A Flash does not count.
 */
go: number | null, 
/**
 * Record waits for a press on a cell of a page.
 */
records: boolean, 
/**
 * How many times a control or a button of a page turned Record on or off. The desk takes `records` when it
 * goes up.
 */
recorded: number, 
/**
 * The programmer has something to record.
 */
holds: boolean, 
/**
 * How many times a control refused Record because the programmer has nothing to record. The desk says why
 * when it goes up.
 */
refused: number, 
/**
 * How many times a pad sent on the other port of its controller. The desk says `other_mode_says` when it goes up.
 */
other_mode: number, other_mode_says: string, 
/**
 * The state and the colour of each function that stays on until a later press.
 */
functions: Array<{ function: ButtonFunction, state: "Off" | "On" | "Waits", colour: "White" | "Yellow" | "Red" | "Pink", }>, }, 
/**
 * The choice for the session log, and its file (SESSION-LOG).
 */
session_log: { choice: "Off" | "Metrics" | "Traces", 
/**
 * The path of the file of this session. `None` before the first choice that is not `Off`.
 */
file: string | null, 
/**
 * The collector, also at `Off`: then it gets nothing.
 */
collector: string | null, 
/**
 * Whether the collector took the last request. `None` while there was none.
 */
answers: boolean | null, 
/**
 * Whether the log ended because the disk refused the file: until the disk takes a choice.
 */
refused: boolean, }, 
/**
 * The Musicky folder, and what the desk reads below it (SETTINGS).
 */
musicky: { 
/**
 * Empty with no folder.
 */
folder: string, 
/**
 * Whether it is the folder of an operator who selected no other one.
 */
is_default: boolean, analysis: { path: string, songs: { "Count": number } | "NotFound" | "Unread", }, corrections: { path: string, songs: { "Count": number } | "NotFound" | "Unread", }, 
/**
 * The title of a song whose corrected phases the desk could not write: it tries again.
 */
not_saved: string | null, }, 
/**
 * Doctor. `None` when the engine has none (`--doctor-checks`, `--doctor`).
 */
doctor: { 
/**
 * The 1 thing that is open, for the button Doctor.
 */
open: string, 
/**
 * PERFORM is on, so Doctor only reads.
 */
reads: boolean, 
/**
 * The engine cannot write the results: they end with the engine.
 */
unwritten: boolean, 
/**
 * Each line that stays until the desk is as before a check.
 */
stays: Array<string>, now: "Nothing" | { "Rehearsal": { check: string, name: string, 
/**
 * What the check can take away.
 */
can: string, 
/**
 * What plays now.
 */
plays: string, } } | { "Step": { 
/**
 * The name of the check.
 */
name: string, 
/**
 * Which step or which light it is, and how many there are.
 */
place: string, 
/**
 * What the operator does. `None` once the desk saw it.
 */
does: string | null, look: string, 
/**
 * What the desk waits for, or what it saw. `None` when only the answer ends the step.
 */
until: string | null, 
/**
 * The button that permits the light of Doctor, before the step.
 */
permit: { button: string, 
/**
 * What Doctor does with the lights.
 */
says: string, 
/**
 * Why Doctor can have no light now.
 */
off: string | null, } | null, 
/**
 * What the desk saw in this step that does not end it.
 */
others: Array<string>, stuck: { 
/**
 * What the desk did not see.
 */
missing: string, 
/**
 * What to try.
 */
tries: string | null, 
/**
 * The result of an end now.
 */
ends: "Right" | "Not right" | "Good enough" | "Not known", } | null, question: { text: string, 
/**
 * The answer of an operator who saw nothing.
 */
unseen: string, form: { "Picture": { lights: Array<string>, none: string, } } | { "Choice": Array<[string, string]> } | { "Compare": { pictures: Array<[string, Array<string>]>, none: string, } } | "Slider", } | null, 
/**
 * The time of what the desk saw, in ms since 1970, when the operator answers from his memory.
 */
memory: number | null, } }, tonight: { "Question": { part: string, question: { text: string, 
/**
 * The answer of an operator who saw nothing.
 */
unseen: string, form: { "Picture": { lights: Array<string>, none: string, } } | { "Choice": Array<[string, string]> } | { "Compare": { pictures: Array<[string, Array<string>]>, none: string, } } | "Slider", }, } } | { "NotRight": { verdict: "Right" | "Not right" | "Good enough" | "Not known", 
/**
 * The end of the run, in ms since 1970. `None` for the show of tonight, which counts now.
 */
at: number | null, 
/**
 * How far the proof goes.
 */
reach: string, 
/**
 * The build that gave the facts.
 */
build: string, 
/**
 * The rules that find a fault, and those with a limit.
 */
rules: Array<{ name: string, parts: Array<{ part: string, 
/**
 * What the rule says of the part, as a sentence.
 */
says: string, standing: "Right" | "Fault" | "Accepted", 
/**
 * The operator can accept it.
 */
accept: boolean, }>, 
/**
 * Each limit of the rule. The operator can change it.
 */
limits: Array<{ name: string, value: number, 
/**
 * The words after the number, such as `ms` or `of 10`.
 */
unit: string, from: number, to: number, step: number, 
/**
 * It is the first number of the desk, and not a number of the operator.
 */
first: boolean, 
/**
 * The worst number of this check.
 */
measured: number | null, 
/**
 * The number that makes the fault right.
 */
allow: number | null, }>, 
/**
 * The layout that has the setting to change.
 */
open: string | null, }>, 
/**
 * Each part with no fact.
 */
missing: Array<string>, 
/**
 * Each rule that the rig cannot use.
 */
unused: Array<string>, } } | { "Remembered": { check: string, at: number, says: string, questions: number, } } | { "Check": string } | { "Ready": { says: string, } }, checks: Array<{ id: string, name: string, group: "Before the show" | "Rehearsal" | "The desk alone", 
/**
 * What is new for the operator, while he has to do it. For a check that the desk decides
 * alone, what it needs.
 */
news: string | null, 
/**
 * How long it takes the operator.
 */
time: string, 
/**
 * What the operator does, step by step. Empty for a check with no step.
 */
does: Array<string>, 
/**
 * What the check can take away, and what plays now.
 */
can: string, 
/**
 * The output that is necessary for the check and is not there.
 */
away: string | null, result: { verdict: "Right" | "Not right" | "Good enough" | "Not known", 
/**
 * The end of the run, in ms since 1970. `None` for the show of tonight, which counts now.
 */
at: number | null, 
/**
 * How far the proof goes.
 */
reach: string, 
/**
 * The build that gave the facts.
 */
build: string, 
/**
 * The rules that find a fault, and those with a limit.
 */
rules: Array<{ name: string, parts: Array<{ part: string, 
/**
 * What the rule says of the part, as a sentence.
 */
says: string, standing: "Right" | "Fault" | "Accepted", 
/**
 * The operator can accept it.
 */
accept: boolean, }>, 
/**
 * Each limit of the rule. The operator can change it.
 */
limits: Array<{ name: string, value: number, 
/**
 * The words after the number, such as `ms` or `of 10`.
 */
unit: string, from: number, to: number, step: number, 
/**
 * It is the first number of the desk, and not a number of the operator.
 */
first: boolean, 
/**
 * The worst number of this check.
 */
measured: number | null, 
/**
 * The number that makes the fault right.
 */
allow: number | null, }>, 
/**
 * The layout that has the setting to change.
 */
open: string | null, }>, 
/**
 * Each part with no fact.
 */
missing: Array<string>, 
/**
 * Each rule that the rig cannot use.
 */
unused: Array<string>, } | null, }>, 
/**
 * The `id` of the check of a rehearsal that comes next.
 */
next: string | null, 
/**
 * The faults that the desk found alone in the normal work.
 */
found: Array<{ 
/**
 * The `id` and the name of its check.
 */
id: string, name: string, says: string, }>, 
/**
 * What the normal work left for later, the newest one last.
 */
later: Array<{ 
/**
 * The time in ms since 1970.
 */
at: number, says: string, what: { "Check": string } | { "Mark": { plays: string, question: { text: string, 
/**
 * The answer of an operator who saw nothing.
 */
unseen: string, form: { "Picture": { lights: Array<string>, none: string, } } | { "Choice": Array<[string, string]> } | { "Compare": { pictures: Array<[string, Array<string>]>, none: string, } } | "Slider", }, } }, }>, 
/**
 * Doctor keeps facts of the normal work.
 */
facts: boolean, 
/**
 * The commit of the engine. `None` for a development build.
 */
build: string | null, } | null, 
/**
 * The attribute that shows and the selection.
 */
programmer: { attribute: "Intensity" | "Colour" | "Position" | "Beam" | "FX" | "Channels" | "Palettes", 
/**
 * The selected fixtures, in the order of selection.
 */
fixtures: Array<number>, 
/**
 * The group whose button selected them, `None` for fixtures that were selected one by one.
 */
group: string | null, 
/**
 * Whether the selection got a value: the next press on a fixture starts a new selection.
 */
applied: boolean, 
/**
 * The selected fixtures with the maker, the model and the mode of the one that `shows`, else of
 * the first one. The value of a channel goes to them.
 */
alike: Array<number>, 
/**
 * The first channel of the page of the attribute Channels, from 1 in the fixture.
 */
channel: number, 
/**
 * The first selected fixture that has the attribute: the view Programmer shows its controls.
 * `None` when no selected fixture has the attribute.
 */
shows: number | null, 
/**
 * The light, from 1, whose values the faders of Intensity, Colour and Position show: the first
 * selected light of the fixture that `shows` which has the attribute. `None` for the others.
 */
light: number | null, 
/**
 * How many of the selected fixtures take a colour palette.
 */
coloured: number, 
/**
 * What the programmer holds for groups that have no light for it.
 */
groups: Array<HeldGroup>, 
/**
 * The controls of the attribute that a selected fixture has, by their number. A selected group
 * with no fixture has each fader.
 */
controls: Array<{ number: number, name: string, kind: "Fader" | "Buttons", 
/**
 * The number at its top. Its bottom is 0.
 */
most: number, unit: string, 
/**
 * How far one step goes.
 */
step: Real, 
/**
 * Its choices, as the first fixture has them. Off is the first one.
 */
steps: Array<{ 
/**
 * What [`Act::Press`] sends. 0 is Off. A strobe, a pulse and a ramp have the same number on each
 * type, and each other choice has its place in the list.
 */
step: number, name: string, }>, 
/**
 * The number of the step that all the selected lights show. `None` when they show none of them or
 * different ones.
 */
picked: number | null, 
/**
 * The number from which a move starts: `lowest`, and with no number the one at rest.
 */
start: Real, 
/**
 * The lowest and the highest value of the selected lights: what the programmer holds, else what
 * the light shows before the masters and Blackout. `None` when no light has a number.
 */
lowest: Real | null, highest: Real | null, 
/**
 * Whether the programmer holds it on a selected light.
 */
held: boolean, 
/**
 * Whether a selected light is at Off.
 */
off: boolean, 
/**
 * How many of the selected fixtures have it, and how many are selected.
 */
fixtures: number, of: number, }>, 
/**
 * What the last change on the MIDI controller set. Each press ends it.
 */
ring: Array<{ "Control": number } | { "Channel": { channel: number, band: Band, } } | { "Stack": { stack: number, } } | { "GroupMaster": { group: string, } } | "GrandMaster">, }, 
/**
 * Whether the patch, the groups and the cue stacks are kept in a show file.
 */
show: ShowFile, 
/**
 * Whether changes are lost when the engine stops now. The question before a quit says it.
 */
lost_at_quit: boolean, show_id: number, 
/**
 * The name of the show file without its extension. `None` while the show has no file,
 * and until the engine tells the file of a new show.
 */
show_name: string | null, 
/**
 * The folder of the show file. `None` as `show_name`.
 */
show_folder: string | null, recent_files: Array<string>, 
/**
 * The copies of the show file. `None` while the show has no file or the engine keeps
 * no copies, and until the engine tells the file of a new show.
 */
copies: { 
/**
 * The time of each copy in ms since 1970, the newest first. The time is also the name
 * of the copy on the wire.
 */
times: Array<number>, 
/**
 * The engine could not write the copy of the last saved state.
 */
failed: boolean, } | null, 
/**
 * The files and the folders that the engine waits for: macOS asks the operator whether the
 * app may use a folder, or a disk is slow or gone. The oldest wait is first.
 */
file_waits: Array<string>, 
/**
 * The cue stacks that `PlayAgain` starts, by cue stack, in the order of their starts.
 * Empty when there is nothing to play again.
 */
play_again: Array<number>, 
/**
 * The levels that the raw channels hold, universe by universe.
 */
universes: Array<Array<number>>, 
/**
 * The bytes of the last frame, every universe: what the outputs send.
 */
frame: Array<Array<number>>, 
/**
 * Every light that holds a part, by number.
 */
lights: Array<HeldLight>, 
/**
 * Every channel that the programmer holds in Channels, as runs of held channels
 * (PROGRAMMER-CHANNELS).
 */
held_channels: Array<{ universe: number, address: number, count: number, }>, 
/**
 * The Record option of the programmer (A 126).
 */
record_option: "ChangedAttributes" | "TouchedFixtures" | "FullOutput", 
/**
 * The work of the running parts of the engine.
 */
load: { 
/**
 * The Playhead of the open song: its work in each frame of the engine in which it ran,
 * so its count is the number of these frames (SONG-PLAYHEAD-LOAD, A 173).
 */
playhead: { count: number, mean: { secs: number, nanos: number }, median: { secs: number, nanos: number }, p95: { secs: number, nanos: number }, p99: { secs: number, nanos: number }, worst: { secs: number, nanos: number }, } | null, 
/**
 * How far the calculated song time of the deck that has the open song was from each song
 * time that the deck reported while it played (SONG-FOLLOW-LOAD). A jump of the deck counts
 * too. These are times of the song, and not the work of a part.
 */
playhead_error: { count: number, mean: { secs: number, nanos: number }, median: { secs: number, nanos: number }, p95: { secs: number, nanos: number }, p99: { secs: number, nanos: number }, worst: { secs: number, nanos: number }, } | null, 
/**
 * The time of each audio hash that the engine made. An answer from the cache adds none.
 */
audio_hash: { count: number, mean: { secs: number, nanos: number }, median: { secs: number, nanos: number }, p95: { secs: number, nanos: number }, p99: { secs: number, nanos: number }, worst: { secs: number, nanos: number }, } | null, 
/**
 * The time of each reading of the song data: one reading takes each song of the Song list.
 */
song_data: { count: number, mean: { secs: number, nanos: number }, median: { secs: number, nanos: number }, p95: { secs: number, nanos: number }, p99: { secs: number, nanos: number }, worst: { secs: number, nanos: number }, } | null, 
/**
 * The link to VirtualDJ (A 186). The field is always there.
 */
link: { 
/**
 * The time from the arrival of the bytes of a message to the engine frame that uses its
 * beat or its tempo: one count for each such message.
 */
latency: { count: number, mean: { secs: number, nanos: number }, median: { secs: number, nanos: number }, p95: { secs: number, nanos: number }, p99: { secs: number, nanos: number }, worst: { secs: number, nanos: number }, } | null, 
/**
 * The work of the decoder for a message that it read to its end, also a message that
 * gives no beat and no tempo.
 */
work: { count: number, mean: { secs: number, nanos: number }, median: { secs: number, nanos: number }, p95: { secs: number, nanos: number }, p99: { secs: number, nanos: number }, worst: { secs: number, nanos: number }, } | null, 
/**
 * The messages that the grammar of JSON stopped before their end.
 */
refused: number, }, undo: { steps: number, 
/**
 * Their memory in bytes. The things that the show has too do not count.
 */
bytes: number, }, 
/**
 * The time of each search for devices on the network.
 */
network_search: { count: number, mean: { secs: number, nanos: number }, median: { secs: number, nanos: number }, p95: { secs: number, nanos: number }, p99: { secs: number, nanos: number }, worst: { secs: number, nanos: number }, } | null, }, } } | { "Changed": { 
/**
 * The engine time at which the engine sent it, in ns since the engine started: `Drew`
 * gives it back.
 */
at: number, 
/**
 * It has no plays: `plays` has those that changed.
 */
state: State, 
/**
 * The running cue stacks that changed since the last message, and those that ended.
 */
plays?: { 
/**
 * The new ones and those with another value, by slot.
 */
changed: Array<Play>, 
/**
 * The slots with no play now.
 */
ended: Array<number>, }, project: Project, library: Library, 
/**
 * The number of the last DMX USB Pro that the engine finds now, 0 when there is none: its place in
 * the order of the USB serial numbers of all adapters that are found or in the show.
 */
adapters: number, 
/**
 * The IP address of each DDP device that the engine finds now, with its port, in
 * order: for example `"192.168.1.50:4048"`.
 */
ddp: Array<string>, 
/**
 * The devices that an output can send to: those of the outputs by number, then the others.
 */
devices?: Array<OutputDevice>, 
/**
 * A search that a client asked for with [`Request::SearchNetwork`] runs.
 */
searching: boolean, 
/**
 * The audio inputs that the engine finds now, the one that the operator selected, and
 * its state (AUDIO-INPUT-DEVICE).
 */
audio_input: { 
/**
 * The name of each audio input that the engine finds, in the order of the system.
 */
devices: Array<string>, 
/**
 * The name that the operator selected, or `None` for no input. The engine may not find it.
 */
chosen: string | null, state: "Off" | "Lost" | "Asked" | "Refused" | "Silent" | "Sound", 
/**
 * The level of the sound in dB, from -60 to 0.
 */
level: number, }, 
/**
 * The decks of VirtualDJ, and the time between two of their reports, when they changed
 * since the last message, else `None` (VDJ-DECKS).
 */
virtualdj: { 
/**
 * The time between two reports that the operator set, in ms from 1 to 1000.
 */
report_period: number, 
/**
 * The TCP port of this desk for VirtualDJ. `None` while the desk does not listen.
 */
port: number | null, 
/**
 * `None` while VirtualDJ is not connected.
 */
mixer: { 
/**
 * From 0, all the way to deck 1, to 1.
 */
crossfader: number | null, 
/**
 * Each deck that VirtualDJ has, from deck 1.
 */
decks: Array<{ 
/**
 * Whether the deck has a song.
 */
loaded: boolean, playing: boolean, 
/**
 * Whether it is the master deck.
 */
master: boolean, title: string | null, artist: string | null, 
/**
 * The length of the song in seconds.
 */
length: number | null, 
/**
 * The tempo in beats a minute, with the pitch in it.
 */
bpm: number | null, 
/**
 * The place in the song, in ms at the speed of the song file.
 */
elapsed: number | null, 
/**
 * The time to the end of the song, in ms at the pitch.
 */
remains: number | null, 
/**
 * The place in the song in beats, from its first beat.
 */
beat: number | null, 
/**
 * What the desk found for the song file of the deck. `None` while the deck has no song or
 * VirtualDJ sent no path.
 */
song: "Reading" | "Unread" | "NotInList" | "NotMp3" | { "InList": { song: number, } } | null, 
/**
 * Whether nothing plays at any time of the song: it has no cue, no cue stack for its phases, nothing
 * recorded, and no rule of Auto-DJ while Auto-DJ is on. `false` while the song is not in the list.
 */
no_cues: boolean, 
/**
 * The Song link of the song (DECK-SHOWS): the cue stacks that This song has for the Whole
 * song. No key while the song has none.
 */
link?: Array<number>, 
/**
 * Why the show of the song does not play, while PERFORM is on and the desk has no room for it. No
 * key while it has room.
 */
no_room?: Refusal, 
/**
 * The level that the crossfader gives the show of the deck, in percent (DECK-SHOWS). No key
 * while PERFORM is off and while the deck has no show that gives light.
 */
show_level?: number, }>, } | null, } | null, 
/**
 * The whole patch when it changed since the last message, else `None`.
 */
patch: Array<Patched> | null, 
/**
 * The fixtures that are no LED pixel fixtures when the patch changed since the last message,
 * else `None`.
 */
no_led: Array<number> | null, 
/**
 * Every group when the patch changed since the last message, else `None`.
 */
groups: Array<Grouped> | null, 
/**
 * What a value can set on each group when the patch changed since the last message, else
 * `None`.
 */
group_properties: Array<{ group: string, 
/**
 * Each one that a light of a fixture in the group shows.
 */
properties: Array<Property>, }> | null, 
/**
 * Every group master of Playback when the patch changed since the last message,
 * else `None`.
 */
group_masters: Array<GroupMaster> | null, 
/**
 * Every colour palette when the patch changed since the last message, else `None`.
 */
palettes: Array<ColourPalette> | null, 
/**
 * Every position palette when the patch changed since the last message, else
 * `None`.
 */
position_palettes: Array<PositionPalette> | null, 
/**
 * Every fixture type that the operator made, when the patch changed since the last message,
 * else `None`.
 */
types: Array<MadeType> | null, 
/**
 * Every saved cue stack when they changed since the last message, else `None`.
 */
cues: Array<SavedCue> | null, 
/**
 * Every button of Execute when the show changed since the last message, else
 * `None`.
 */
buttons: Array<Button> | null, 
/**
 * Every control in a cell of Execute that is not a cue stack when the show changed
 * since the last message, else `None` (A 138).
 */
controls: Array<{ 
/**
 * The id of its cell.
 */
id: number, page: number, cell: GridCell, columns: number, rows: number, control: { "GroupMaster": { group: string, } } | "TapTempo" | { "XyPad": { group: string, } } | { "ColourPalettes": { group: string, } } | { "Speed": { stack: number, } } | { "Do": ButtonFunction }, }> | null, 
/**
 * The size, the id and the name of each page of Execute when the show changed since the last
 * message, else `None` (A 149, PAGE-NAMES).
 */
pages: Array<[columns: number, rows: number, id: number, name?: string]> | null, 
/**
 * Whether Execute is locked (Q23) when it changed since the last message, else
 * `None`.
 */
locked: boolean | null, 
/**
 * What `Undo` and `Redo` do next when it changed since the last message, else `None`.
 */
steps: Steps | null, 
/**
 * The fixtures of Find and Highlight when they changed since the last message, else `None`.
 */
lit: LitNow | null, 
/**
 * The cue stack that the last Record made, or `null`, when it changed since the last
 * message. No key when it did not.
 */
recorded?: number | null, 
/**
 * `cue_only` when it changed since the last message, else `None`.
 */
cue_only: boolean | null, 
/**
 * Whether a MIDI controller of the show was pressed or moved since the last message. The
 * window then shows its texts at once.
 */
controller_input: boolean, 
/**
 * The priority level of every saved cue stack when the show changed since the last
 * message, else `None`.
 */
priorities: Array<StackPriority> | null, 
/**
 * The Fade out of every saved cue stack when the show changed since the last message,
 * else `None`.
 */
fade_outs: Array<StackFadeOut> | null, 
/**
 * The solo group of each saved cue stack in a solo group when the show changed since
 * the last message, else `None` (A 48).
 */
solo_groups: Array<StackSoloGroup> | null, 
/**
 * The order of each saved cue stack when the show changed since the last
 * message, else `None` (A 52).
 */
chase_orders: Array<StackChaseOrder> | null, 
/**
 * The timing of each saved cue stack when the show changed since the last
 * message, else `None` (A 54).
 */
timings: Array<SavedTiming> | null, 
/**
 * The Speed of each saved cue stack when the show changed since the last message,
 * else `None` (A 132).
 */
speeds: Array<{ stack: number, speed: Speed, }> | null, 
/**
 * The Time unit of each saved cue stack when the show changed since the last message,
 * else `None` (CHASE-BEATS).
 */
time_units: Array<{ stack: number, unit: "Seconds" | "Beats", }> | null, 
/**
 * The cue stacks of the phases when they changed since the last message, else `None`.
 */
phase_stacks: { show: Array<{ label: "Intro" | "Buildup" | "Drop" | "Breakdown" | "Outro" | null, cue_stacks: Array<number>, hit: Array<number>, }>, 
/**
 * Empty while no song is open.
 */
song: Array<{ of: "Whole" | { "Each": { label: "Intro" | "Buildup" | "Drop" | "Breakdown" | "Outro", } } | { "One": { label: "Intro" | "Buildup" | "Drop" | "Breakdown" | "Outro", number: number, } }, cue_stacks: Array<number>, hit: Array<number> | null, instead: boolean, }>, } | null, 
/**
 * The cue stacks of the show of the open song when they changed since the last
 * message, else `None`.
 */
song_stacks: Array<{ level: "ShowFile" | "Rules" | "WholeSong" | "EachPhase" | "OnePhase" | "Hit" | "Cues" | "Take" | "TakeValues" | "LaterCues", stack: number, 
/**
 * The channels that it holds, in percent of the channels that have a source.
 */
control: number, 
/**
 * The values that it gives in each frame at most.
 */
load: number, 
/**
 * The level of its fader while the take has it on: `null` in its Fade out, and for each cue
 * stack that the take does not play.
 */
take: number | null, 
/**
 * The deck that has the song of the show, from 1. No key while PERFORM is off and while no
 * deck has it.
 */
deck?: number, 
/**
 * The level that the crossfader gives the show, in percent. No key while PERFORM is off.
 */
show_level?: number, }> | null, 
/**
 * The songs that give light now, when they changed since the last message, else `None`.
 */
playing_songs: Array<{ 
/**
 * Its place in `songs`, counted from 0.
 */
song: number, 
/**
 * The deck that has it, from 1. `None` while PERFORM is off and while no deck has it.
 */
deck: number | null, 
/**
 * Whether it is the master song of `GLOSSARY.md`.
 */
master: boolean, 
/**
 * The level that the crossfader and the volume give its cues, in percent. `None` while PERFORM is off.
 */
level: number | null, 
/**
 * Whether it plays. Else its light stands.
 */
runs: boolean, 
/**
 * Whether its light stays on because the song that plays has no cues.
 */
stays_on: boolean, 
/**
 * Whether nothing plays at any time of the song: it has no cue, no cue stack for its phases and
 * nothing recorded.
 */
no_cues: boolean, 
/**
 * Its cue stacks that sound now, the highest first.
 */
stacks: Array<{ stack: number, 
/**
 * The rule of Auto-DJ that plays it. No key for a cue of the song and for a recorded cue stack.
 */
rule?: number, 
/**
 * What others have of the channels to which its cue gives a value: cue stacks above it, also other ones of
 * the song, and the programmer. No key while nobody has one.
 */
overridden?: { stack: number, 
/**
 * The cue stacks that have these channels. `None` is the programmer.
 */
by: Array<number | null>, 
/**
 * Whether it has no other channel.
 */
all: boolean, }, }>, 
/**
 * Whether cue stacks that the operator started have all channels of `stacks`.
 */
overridden: boolean, }> | null, 
/**
 * The cue stacks that wait under a newer one, when they changed since the last message, else
 * `None`.
 */
covered: Array<{ stack: number, under: number, }> | null, 
/**
 * The cue stacks that others override now, when they changed since the last message, else
 * `None`.
 */
overridden: Array<{ stack: number, 
/**
 * The cue stacks that have these channels. `None` is the programmer.
 */
by: Array<number | null>, 
/**
 * Whether it has no other channel.
 */
all: boolean, }> | null, 
/**
 * The colour of each saved cue stack that has one when the show changed since the
 * last message, else `None` (A 242).
 */
colours: Array<{ stack: number, colour: Rgb, set: boolean, }> | null, 
/**
 * The cue stacks whose light flashes when the show changed since the last message, else
 * `None`.
 */
flashes: Array<number> | null, 
/**
 * The Default Fade out when the show changed since the last message, else `None`.
 */
default_fade_out: Real | null, 
/**
 * The stored layouts when the show changed since the last message, else `None`
 * (A 72).
 */
layouts: Array<StoredLayout> | null, 
/**
 * The screens that changed since the last message, else `None`.
 */
screens: { put: Array<{ id: number, name: string, data: string, }>, gone: Array<number>, } | null, 
/**
 * The room of the Visualizer when it changed since the last message, else `None`.
 */
room: RoomPicture | null, 
/**
 * The mappings when the show changed since the last message, else `None` (Q37).
 */
mappings: Array<Mapping> | null, 
/**
 * The changes that wait when the list changed since the last message, else `None`.
 */
waiting: Array<WaitingChange> | null, 
/**
 * The cues of the show of each song when the show changed since the last message,
 * else `None`.
 */
song_cues: Array<{ 
/**
 * The audio hash of the song.
 */
song: string, 
/**
 * In the order of their song time.
 */
cues: Array<{ 
/**
 * The number of the cue in the list of the song: the edits of the cues name it.
 */
cue: number, 
/**
 * The time in ms from the start of the song at which the cue plays.
 */
time: number, 
/**
 * How long it plays, in ms.
 */
length: number, 
/**
 * The cue stack that it plays.
 */
stack: number, 
/**
 * The phase that it belongs to.
 */
phase: { label: "Intro" | "Buildup" | "Drop" | "Breakdown" | "Outro", number: number, offset: number, } | null, 
/**
 * It keeps its time when its phase moves.
 */
pinned: boolean, 
/**
 * The Fade in in s with which the song starts it: its own one, or that of the first cue of its
 * cue stack.
 */
fade_in: Real, }>, 
/**
 * The name of the take that the song plays, `null` when it plays none.
 */
take: string | null, 
/**
 * The time at which the operator recorded its newest take, in ms after 1970: `null` when it has none.
 */
recorded: number | null, }> | null, 
/**
 * These phases when they changed since the last message, else `None`.
 */
song_phases: Array<{ 
/**
 * The audio hash of the song.
 */
song: string, 
/**
 * In the order of the song. A phase that the operator corrected is from `Bossylights`.
 */
phases: Array<{ label: "Intro" | "Buildup" | "Drop" | "Breakdown" | "Outro", 
/**
 * Its place among the phases of its list with this label, counted from 1.
 */
number: number, 
/**
 * The first bar, counted from 0. In a song with no beat grid the time `start`.
 */
start_bar: number, 
/**
 * The first bar after the phase. In a song with no beat grid the time `end`.
 */
end_bar: number, 
/**
 * In ms from the start of the song.
 */
start: number, end: number, 
/**
 * In percent, 50 when the analysis does not know. `None` for a correction.
 */
confidence: number | null, from: "Bossylights" | "Musicky" | "VirtualDj" | "Analysis", 
/**
 * A correction of Bossylights whose time the analysis changed since the operator made it (PHASE-PROJECT).
 */
changed: boolean, }>, }> | null, 
/**
 * Auto-DJ when it changed since the last message, else `None`.
 */
auto_dj: { on: boolean, 
/**
 * What each rule does, the top one first.
 */
rules: Array<{ rule: number, is: "Off" | "Empty" | { "Never": { by: number | null, } } | "NoSong" | "Here" | "UnderOwn" | { "Under": { by: number, } } | { "Later": { bars: number, } } | "NotInSong" | { "Not": { why: { "Step": number } | "Nth" | "Tempo", } } | "BarsOver" | "NotAgain" | "End", }>, 
/**
 * The place in the pieces of the open song of the one at the Playhead. `None` while no song is open,
 * and after its end.
 */
piece: number | null, 
/**
 * What the open song plays next, with the rules or with none, also while Auto-DJ is off. `None`:
 * no more cue stack starts or stops, and no next song plays.
 */
coming: { "Stacks": { bars: number, stacks: Array<number>, rule: number | null, } } | { "NextSong": { bars: number, } } | null, 
/**
 * A cue of the open song itself with an intensity plays at the Playhead: no rule plays.
 */
own: boolean, 
/**
 * The part of the bars of all songs in which nothing plays, in percent: no rule, and no cue stack of
 * the song itself.
 */
empty: number, } | null, 
/**
 * What the rules select in each song when the Song list changed since the last message, else `None`.
 */
song_rules: Array<{ 
/**
 * The audio hash of the song.
 */
song: string, 
/**
 * `None` also while the desk still reads the data of the song.
 */
note: "NoPhases" | null, 
/**
 * From the start of the song to its end.
 */
pieces: Array<{ 
/**
 * The first bar, counted from 0. In a song with no beat grid a bar lasts 4 s.
 */
start_bar: number, 
/**
 * The first bar after it.
 */
end_bar: number, 
/**
 * In ms from the start of the song.
 */
start: number, end: number, 
/**
 * The place of its phase in the phases of the song, from 0.
 */
phase: number, 
/**
 * The id of the rule. `None`: no rule plays.
 */
rule: number | null, 
/**
 * The other rules that fit there, the top one first.
 */
under: Array<number>, 
/**
 * The cue stack that the rule selects.
 */
stack: number | null, }>, 
/**
 * The times in which the song plays a cue of its own with an intensity, in order and with no overlap: there
 * the rules play nothing.
 */
own: Array<{ start: number, end: number, }>, 
/**
 * The bars in which nothing plays: no rule, and no cue stack of the song itself.
 */
empty: Array<{ start: number, end: number, }>, }> | null, 
/**
 * What the rules select in each song in which it changed since the last message, while the Song list
 * has the same songs.
 */
changed_song_rules: Array<{ 
/**
 * The audio hash of the song.
 */
song: string, 
/**
 * `None` also while the desk still reads the data of the song.
 */
note: "NoPhases" | null, 
/**
 * From the start of the song to its end.
 */
pieces: Array<{ 
/**
 * The first bar, counted from 0. In a song with no beat grid a bar lasts 4 s.
 */
start_bar: number, 
/**
 * The first bar after it.
 */
end_bar: number, 
/**
 * In ms from the start of the song.
 */
start: number, end: number, 
/**
 * The place of its phase in the phases of the song, from 0.
 */
phase: number, 
/**
 * The id of the rule. `None`: no rule plays.
 */
rule: number | null, 
/**
 * The other rules that fit there, the top one first.
 */
under: Array<number>, 
/**
 * The cue stack that the rule selects.
 */
stack: number | null, }>, 
/**
 * The times in which the song plays a cue of its own with an intensity, in order and with no overlap: there
 * the rules play nothing.
 */
own: Array<{ start: number, end: number, }>, 
/**
 * The bars in which nothing plays: no rule, and no cue stack of the song itself.
 */
empty: Array<{ start: number, end: number, }>, }>, 
/**
 * Every song of the Song list when it changed since the last message, else `None`.
 */
songs: Array<{ 
/**
 * The path of the audio file on the engine. `null` for a recording: it has no file.
 */
path: string | null, 
/**
 * The audio hash of the file: two files with the same audio are one song.
 */
hash: string, 
/**
 * The title in the tag of the file, or the name of the file when the tag has no title.
 */
title: string, 
/**
 * The artist in the tag of the file. Empty when the desk knows none.
 */
artist: string, 
/**
 * The length of the audio in ms.
 */
length: number, 
/**
 * The grid on which the bars of the song count, in its show and on each screen. `null` while no
 * source gives one.
 */
grid: { 
/**
 * The time of bar 1, in ms from the start of the song.
 */
bar_1_ms: number, 
/**
 * The time between 2 beats, in ms. It can have a fraction: 128 BPM is 468.75 ms.
 */
period_ms: number, } | null, 
/**
 * Whether the song counts on the grid of the analysis, and the analysis is not sure of it.
 */
check_grid: boolean, 
/**
 * The data that another program made for the song (SONG-DATA).
 */
data: "None" | "NewForm" | "Unread" | "Reading" | { "Read": { 
/**
 * The grid that the bars of the phases count on: its bar 1 is bar 0 of a phase.
 */
grid: { 
/**
 * The time of bar 1, in ms from the start of the song.
 */
bar_1_ms: number, 
/**
 * The time between 2 beats, in ms. It can have a fraction: 128 BPM is 468.75 ms.
 */
period_ms: number, }, grid_from: "Bossylights" | "Musicky" | "VirtualDj" | "Analysis", 
/**
 * The grid of each source that has one, in the order in which the sources count: the
 * first one is `grid`.
 */
grids: Array<{ from: "Bossylights" | "Musicky" | "VirtualDj" | "Analysis", grid: { 
/**
 * The time of bar 1, in ms from the start of the song.
 */
bar_1_ms: number, 
/**
 * The time between 2 beats, in ms. It can have a fraction: 128 BPM is 468.75 ms.
 */
period_ms: number, }, }>, 
/**
 * The confidence of the analysis in the grid, in percent. `None` where a correction
 * decided the grid.
 */
grid_confidence: number | null, 
/**
 * The phases in the order of the song. The first one starts at 0, and the last one ends
 * at the length of the song.
 */
phases: Array<{ label: "Intro" | "Buildup" | "Drop" | "Breakdown" | "Outro", 
/**
 * Its place among the phases of its list with this label, counted from 1.
 */
number: number, 
/**
 * The first bar, counted from 0. In a song with no beat grid the time `start`.
 */
start_bar: number, 
/**
 * The first bar after the phase. In a song with no beat grid the time `end`.
 */
end_bar: number, 
/**
 * In ms from the start of the song.
 */
start: number, end: number, 
/**
 * In percent, 50 when the analysis does not know. `None` for a correction.
 */
confidence: number | null, from: "Bossylights" | "Musicky" | "VirtualDj" | "Analysis", 
/**
 * A correction of Bossylights whose time the analysis changed since the operator made it (PHASE-PROJECT).
 */
changed: boolean, }>, 
/**
 * The corrections that the phases and the grid go without.
 */
left_out: Array<{ of: "Bossylights" | "Musicky" | "VirtualDj" | "Analysis", 
/**
 * Whether the file has a form that the desk does not know. Else the desk cannot read it.
 */
new_form: boolean, }>, } }, }> | null, 
/**
 * The open song and its Playhead when they changed since the last message, else `None`
 * (SONG-OPEN).
 */
open_song: { 
/**
 * The place in `songs` of the open song, counted from 0. `None` while no song is open.
 */
song: number | null, 
/**
 * The place of the Playhead in the open song, in ms from its start. 0 when a song opens.
 */
playhead: number, 
/**
 * Whether the Playhead runs: Play shows pressed (SONG-PLAY-RUN).
 */
runs: boolean, 
/**
 * The speed of the player of the desk: 1 is normal.
 */
speed: number, 
/**
 * Whether PERFORM is on: the Playhead follows VirtualDJ, and no press on Play, Pause or Jump
 * moves it (SONG-PERFORM), but for `waits`.
 */
perform: boolean, 
/**
 * Whether PERFORM is on and waits for the first deck, and the player of the desk has the song: Play,
 * Pause and Jump work, and the song sounds.
 */
waits: boolean, 
/**
 * The deck that the Playhead follows. `None` while PERFORM is off, and while no deck of
 * VirtualDJ plays the open song.
 */
follows: { 
/**
 * The number of the deck, from 1.
 */
deck: number, 
/**
 * Its pitch, in millionths of the speed of the song file: 1 000 000 is 100 %.
 */
pitch: number, 
/**
 * Whether VirtualDJ is connected. After a lost link the Playhead runs on.
 */
linked: boolean, 
/**
 * Whether the grid that VirtualDJ gives the song is another one than the grid on which the song
 * counts (PHASE-GRID).
 */
other_grid: boolean, } | null, } | null, 
/**
 * The song that plays when it changed since the last message, else `None`.
 */
song_that_plays: { 
/**
 * Its place in `songs`, counted from 0. `None` while there is no such song, and while the desk does not
 * know the song of the master deck.
 */
song: number | null, 
/**
 * The deck that has it, from 1. `None` while PERFORM is off and while no deck has it.
 */
deck: number | null, 
/**
 * The place of its Playhead, in ms from its start.
 */
playhead: number, 
/**
 * Whether its Playhead runs.
 */
runs: boolean, 
/**
 * It grows with each action that sets its place: the song opens, Play, a jump. A window sets the place of
 * its sound then, and only then.
 */
placed: number, 
/**
 * Why Record live stores no press into it now. `None` while it stores each press, or would with Record
 * live on.
 */
not_stored: "NoSong" | "Holds" | "NoDeck" | "Unread" | "NotMp3" | null, } | null, 
/**
 * Record live when it changed since the last message, else `None` (RECORD-LIVE).
 */
record_live: { on: boolean, 
/**
 * The take that the open song plays, `null` when it plays none. No key when only `tail` is
 * other than in the last message.
 */
take?: { name: string, 
/**
 * Each thing one time.
 */
things: Array<{ "Stack": { 
/**
 * The number of the cue stack: `None` when it is not in the show.
 */
stack?: number, 
/**
 * The name that it had last.
 */
name: string, } } | { "GroupMaster": string } | "Grand Master" | "Blackout" | { "Palette": { kind: "Colour" | "Position", name: string, target: Target, } } | { "Programmer": { target?: Target, property?: Property, } } | "All">, actions: Array<{ 
/**
 * The song time in ms.
 */
at: number, 
/**
 * The place in [`Take::things`].
 */
thing: number, did: { "On": { 
/**
 * It started so many ms before: it was on before the pass.
 */
age?: number, 
/**
 * The cue of each of its rows of Go and Back, counted from 0.
 */
cues?: Array<number>, 
/**
 * The id of the cue that it starts with: Go to cue started it.
 */
cue?: number, 
/**
 * The level of its fader: `None` is full.
 */
level?: number, 
/**
 * Its Fade in ends so many ms after the action, or at its own end.
 */
full?: number, } } | { "Off": { at_once?: boolean, } } | { "Held": { length: number, full?: number, at_once?: boolean, } } | { "Line": Array<[number, number]> } | { "Go": { row?: number, } } | { "Back": { row?: number, } } | { "GoTo": { cue: number, } } | { "Apply": { fade?: number, } } | { "Values": Array<[number, Value]> } | "Release" | "Release all", 
/**
 * The hand had the thing over the take, up to so many ms after the action. So what other actions
 * do up to then goes below it.
 */
over?: number, 
/**
 * After that it is over the rest of the take as a part of each earlier pass that ended later, up
 * to so many ms after the action. In the order of time.
 */
then?: Array<number>, }>, 
/**
 * The time at which its last pass started, in ms after 1970. `null` when the file does not have it.
 */
recorded: number | null, } | null, 
/**
 * The takes of the open song, in the order in which it got them. It comes with `take`.
 */
takes?: Array<{ take: number, name: string, 
/**
 * The song plays it.
 */
plays: boolean, }>, 
/**
 * The times in which `take` has each of its things on, as the desk plays it. No key when they are
 * as in the last message.
 */
times?: Array<{ 
/**
 * The place in [`Take::things`].
 */
thing: number, 
/**
 * The song times in ms: `end` is `null` when it stays on.
 */
start: number, end: number | null, }>, 
/**
 * Why the song does not play the last pass, or why the last pass is in no take.
 */
refused: Refusal | null, 
/**
 * The actions that are in no take yet. With `take` all of them, else those that are other
 * than in the last message.
 */
tail: Array<{ 
/**
 * Its number, counted from 0. It keeps the number when it changes.
 */
number: number, thing: { "Stack": { 
/**
 * The number of the cue stack: `None` when it is not in the show.
 */
stack?: number, 
/**
 * The name that it had last.
 */
name: string, } } | { "GroupMaster": string } | "Grand Master" | "Blackout" | { "Palette": { kind: "Colour" | "Position", name: string, target: Target, } } | { "Programmer": { target?: Target, property?: Property, } } | "All", 
/**
 * The song time in ms.
 */
at: number, did: { "On": { 
/**
 * It started so many ms before: it was on before the pass.
 */
age?: number, 
/**
 * The cue of each of its rows of Go and Back, counted from 0.
 */
cues?: Array<number>, 
/**
 * The id of the cue that it starts with: Go to cue started it.
 */
cue?: number, 
/**
 * The level of its fader: `None` is full.
 */
level?: number, 
/**
 * Its Fade in ends so many ms after the action, or at its own end.
 */
full?: number, } } | { "Off": { at_once?: boolean, } } | { "Held": { length: number, full?: number, at_once?: boolean, } } | { "Line": Array<[number, number]> } | { "Go": { row?: number, } } | { "Back": { row?: number, } } | { "GoTo": { cue: number, } } | { "Apply": { fade?: number, } } | { "Values": Array<[number, Value]> } | "Release" | "Release all", }>, } | null, 
/**
 * The MIDI controller, and what it mirrors, when they changed since the last message,
 * else `None` (Q37).
 */
controller: { 
/**
 * The profile of the first controller that works. `None` while there is none.
 */
name: string | null, 
/**
 * Those of the show in the order of their ids, then those that nothing uses.
 */
devices: Array<{ 
/**
 * The port with its cable, else the port that the show has.
 */
port: { name: string, 
/**
 * The number that macOS gives it: 2 controllers of the same kind have the same name.
 */
id: number, } | null, state: "Found" | "Opening" | "Answers" | "Lost", 
/**
 * Its id in the show. `None` while nothing uses it.
 */
input: number | null, 
/**
 * Its name in the show. A controller that nothing uses has the name of its profile, else of its port.
 */
name: string, 
/**
 * The name of its MIDI profile. The desk proposes it for a controller that nothing uses.
 */
profile: string, 
/**
 * The id of the page of Execute that it shows. `None` for the page that the desk shows.
 */
page: number | null, 
/**
 * Nothing uses it, and it sent the last message of all such controllers.
 */
pressed: boolean, 
/**
 * Nothing uses it, and another controller with a cable has its profile: only a press tells the
 * operator which one of them this is.
 */
alike: boolean, test: { 
/**
 * Its controls have no function: they only show their messages.
 */
functions_off: boolean, 
/**
 * All its LEDs show red, green, blue and white, 1 second each.
 */
leds: boolean, }, 
/**
 * Its faders that do not control their level yet.
 */
waits: Array<{ control: string, sets: { "Stack": { stack: number, } } | { "GroupMaster": { group: string, } } | "GrandMaster", 
/**
 * The level now, from 0 to 255.
 */
level: number, 
/**
 * The operator moves it up to get to `level`, else down.
 */
up: boolean, }>, }>, 
/**
 * How many times the controller showed another page. The desk shows `page` when it goes up.
 */
turn: number, 
/**
 * The layout that the desk shows.
 */
layout: string, 
/**
 * The id of the page of Execute that the desk shows ([`crate::ShownPage`]).
 */
page: number, 
/**
 * How many times a control or a button of a page changed the selection of the programmer. The desk
 * takes that selection when it goes up.
 */
selected: number, 
/**
 * The cue stack that Go, Back and Stop work on: the one that the operator started or selected last, on
 * the desk or on a controller. A Flash does not count.
 */
go: number | null, 
/**
 * Record waits for a press on a cell of a page.
 */
records: boolean, 
/**
 * How many times a control or a button of a page turned Record on or off. The desk takes `records` when it
 * goes up.
 */
recorded: number, 
/**
 * The programmer has something to record.
 */
holds: boolean, 
/**
 * How many times a control refused Record because the programmer has nothing to record. The desk says why
 * when it goes up.
 */
refused: number, 
/**
 * How many times a pad sent on the other port of its controller. The desk says `other_mode_says` when it goes up.
 */
other_mode: number, other_mode_says: string, 
/**
 * The state and the colour of each function that stays on until a later press.
 */
functions: Array<{ function: ButtonFunction, state: "Off" | "On" | "Waits", colour: "White" | "Yellow" | "Red" | "Pink", }>, } | null, 
/**
 * The choice for the session log, and its file, when they changed since the last message,
 * else `None`.
 */
session_log: { choice: "Off" | "Metrics" | "Traces", 
/**
 * The path of the file of this session. `None` before the first choice that is not `Off`.
 */
file: string | null, 
/**
 * The collector, also at `Off`: then it gets nothing.
 */
collector: string | null, 
/**
 * Whether the collector took the last request. `None` while there was none.
 */
answers: boolean | null, 
/**
 * Whether the log ended because the disk refused the file: until the disk takes a choice.
 */
refused: boolean, } | null, 
/**
 * The Musicky folder when it, or what the desk reads below it, changed since the last
 * message, else `None`.
 */
musicky: { 
/**
 * Empty with no folder.
 */
folder: string, 
/**
 * Whether it is the folder of an operator who selected no other one.
 */
is_default: boolean, analysis: { path: string, songs: { "Count": number } | "NotFound" | "Unread", }, corrections: { path: string, songs: { "Count": number } | "NotFound" | "Unread", }, 
/**
 * The title of a song whose corrected phases the desk could not write: it tries again.
 */
not_saved: string | null, } | null, 
/**
 * Doctor when it changed since the last message, else `None`.
 */
doctor: { 
/**
 * The 1 thing that is open, for the button Doctor.
 */
open: string, 
/**
 * PERFORM is on, so Doctor only reads.
 */
reads: boolean, 
/**
 * The engine cannot write the results: they end with the engine.
 */
unwritten: boolean, 
/**
 * Each line that stays until the desk is as before a check.
 */
stays: Array<string>, now: "Nothing" | { "Rehearsal": { check: string, name: string, 
/**
 * What the check can take away.
 */
can: string, 
/**
 * What plays now.
 */
plays: string, } } | { "Step": { 
/**
 * The name of the check.
 */
name: string, 
/**
 * Which step or which light it is, and how many there are.
 */
place: string, 
/**
 * What the operator does. `None` once the desk saw it.
 */
does: string | null, look: string, 
/**
 * What the desk waits for, or what it saw. `None` when only the answer ends the step.
 */
until: string | null, 
/**
 * The button that permits the light of Doctor, before the step.
 */
permit: { button: string, 
/**
 * What Doctor does with the lights.
 */
says: string, 
/**
 * Why Doctor can have no light now.
 */
off: string | null, } | null, 
/**
 * What the desk saw in this step that does not end it.
 */
others: Array<string>, stuck: { 
/**
 * What the desk did not see.
 */
missing: string, 
/**
 * What to try.
 */
tries: string | null, 
/**
 * The result of an end now.
 */
ends: "Right" | "Not right" | "Good enough" | "Not known", } | null, question: { text: string, 
/**
 * The answer of an operator who saw nothing.
 */
unseen: string, form: { "Picture": { lights: Array<string>, none: string, } } | { "Choice": Array<[string, string]> } | { "Compare": { pictures: Array<[string, Array<string>]>, none: string, } } | "Slider", } | null, 
/**
 * The time of what the desk saw, in ms since 1970, when the operator answers from his memory.
 */
memory: number | null, } }, tonight: { "Question": { part: string, question: { text: string, 
/**
 * The answer of an operator who saw nothing.
 */
unseen: string, form: { "Picture": { lights: Array<string>, none: string, } } | { "Choice": Array<[string, string]> } | { "Compare": { pictures: Array<[string, Array<string>]>, none: string, } } | "Slider", }, } } | { "NotRight": { verdict: "Right" | "Not right" | "Good enough" | "Not known", 
/**
 * The end of the run, in ms since 1970. `None` for the show of tonight, which counts now.
 */
at: number | null, 
/**
 * How far the proof goes.
 */
reach: string, 
/**
 * The build that gave the facts.
 */
build: string, 
/**
 * The rules that find a fault, and those with a limit.
 */
rules: Array<{ name: string, parts: Array<{ part: string, 
/**
 * What the rule says of the part, as a sentence.
 */
says: string, standing: "Right" | "Fault" | "Accepted", 
/**
 * The operator can accept it.
 */
accept: boolean, }>, 
/**
 * Each limit of the rule. The operator can change it.
 */
limits: Array<{ name: string, value: number, 
/**
 * The words after the number, such as `ms` or `of 10`.
 */
unit: string, from: number, to: number, step: number, 
/**
 * It is the first number of the desk, and not a number of the operator.
 */
first: boolean, 
/**
 * The worst number of this check.
 */
measured: number | null, 
/**
 * The number that makes the fault right.
 */
allow: number | null, }>, 
/**
 * The layout that has the setting to change.
 */
open: string | null, }>, 
/**
 * Each part with no fact.
 */
missing: Array<string>, 
/**
 * Each rule that the rig cannot use.
 */
unused: Array<string>, } } | { "Remembered": { check: string, at: number, says: string, questions: number, } } | { "Check": string } | { "Ready": { says: string, } }, checks: Array<{ id: string, name: string, group: "Before the show" | "Rehearsal" | "The desk alone", 
/**
 * What is new for the operator, while he has to do it. For a check that the desk decides
 * alone, what it needs.
 */
news: string | null, 
/**
 * How long it takes the operator.
 */
time: string, 
/**
 * What the operator does, step by step. Empty for a check with no step.
 */
does: Array<string>, 
/**
 * What the check can take away, and what plays now.
 */
can: string, 
/**
 * The output that is necessary for the check and is not there.
 */
away: string | null, result: { verdict: "Right" | "Not right" | "Good enough" | "Not known", 
/**
 * The end of the run, in ms since 1970. `None` for the show of tonight, which counts now.
 */
at: number | null, 
/**
 * How far the proof goes.
 */
reach: string, 
/**
 * The build that gave the facts.
 */
build: string, 
/**
 * The rules that find a fault, and those with a limit.
 */
rules: Array<{ name: string, parts: Array<{ part: string, 
/**
 * What the rule says of the part, as a sentence.
 */
says: string, standing: "Right" | "Fault" | "Accepted", 
/**
 * The operator can accept it.
 */
accept: boolean, }>, 
/**
 * Each limit of the rule. The operator can change it.
 */
limits: Array<{ name: string, value: number, 
/**
 * The words after the number, such as `ms` or `of 10`.
 */
unit: string, from: number, to: number, step: number, 
/**
 * It is the first number of the desk, and not a number of the operator.
 */
first: boolean, 
/**
 * The worst number of this check.
 */
measured: number | null, 
/**
 * The number that makes the fault right.
 */
allow: number | null, }>, 
/**
 * The layout that has the setting to change.
 */
open: string | null, }>, 
/**
 * Each part with no fact.
 */
missing: Array<string>, 
/**
 * Each rule that the rig cannot use.
 */
unused: Array<string>, } | null, }>, 
/**
 * The `id` of the check of a rehearsal that comes next.
 */
next: string | null, 
/**
 * The faults that the desk found alone in the normal work.
 */
found: Array<{ 
/**
 * The `id` and the name of its check.
 */
id: string, name: string, says: string, }>, 
/**
 * What the normal work left for later, the newest one last.
 */
later: Array<{ 
/**
 * The time in ms since 1970.
 */
at: number, says: string, what: { "Check": string } | { "Mark": { plays: string, question: { text: string, 
/**
 * The answer of an operator who saw nothing.
 */
unseen: string, form: { "Picture": { lights: Array<string>, none: string, } } | { "Choice": Array<[string, string]> } | { "Compare": { pictures: Array<[string, Array<string>]>, none: string, } } | "Slider", }, } }, }>, 
/**
 * Doctor keeps facts of the normal work.
 */
facts: boolean, 
/**
 * The commit of the engine. `None` for a development build.
 */
build: string | null, } | null, 
/**
 * The attribute that shows and the selection when they changed since the last message,
 * else `None`.
 */
programmer: { attribute: "Intensity" | "Colour" | "Position" | "Beam" | "FX" | "Channels" | "Palettes", 
/**
 * The selected fixtures, in the order of selection.
 */
fixtures: Array<number>, 
/**
 * The group whose button selected them, `None` for fixtures that were selected one by one.
 */
group: string | null, 
/**
 * Whether the selection got a value: the next press on a fixture starts a new selection.
 */
applied: boolean, 
/**
 * The selected fixtures with the maker, the model and the mode of the one that `shows`, else of
 * the first one. The value of a channel goes to them.
 */
alike: Array<number>, 
/**
 * The first channel of the page of the attribute Channels, from 1 in the fixture.
 */
channel: number, 
/**
 * The first selected fixture that has the attribute: the view Programmer shows its controls.
 * `None` when no selected fixture has the attribute.
 */
shows: number | null, 
/**
 * The light, from 1, whose values the faders of Intensity, Colour and Position show: the first
 * selected light of the fixture that `shows` which has the attribute. `None` for the others.
 */
light: number | null, 
/**
 * How many of the selected fixtures take a colour palette.
 */
coloured: number, 
/**
 * What the programmer holds for groups that have no light for it.
 */
groups: Array<HeldGroup>, 
/**
 * The controls of the attribute that a selected fixture has, by their number. A selected group
 * with no fixture has each fader.
 */
controls: Array<{ number: number, name: string, kind: "Fader" | "Buttons", 
/**
 * The number at its top. Its bottom is 0.
 */
most: number, unit: string, 
/**
 * How far one step goes.
 */
step: Real, 
/**
 * Its choices, as the first fixture has them. Off is the first one.
 */
steps: Array<{ 
/**
 * What [`Act::Press`] sends. 0 is Off. A strobe, a pulse and a ramp have the same number on each
 * type, and each other choice has its place in the list.
 */
step: number, name: string, }>, 
/**
 * The number of the step that all the selected lights show. `None` when they show none of them or
 * different ones.
 */
picked: number | null, 
/**
 * The number from which a move starts: `lowest`, and with no number the one at rest.
 */
start: Real, 
/**
 * The lowest and the highest value of the selected lights: what the programmer holds, else what
 * the light shows before the masters and Blackout. `None` when no light has a number.
 */
lowest: Real | null, highest: Real | null, 
/**
 * Whether the programmer holds it on a selected light.
 */
held: boolean, 
/**
 * Whether a selected light is at Off.
 */
off: boolean, 
/**
 * How many of the selected fixtures have it, and how many are selected.
 */
fixtures: number, of: number, }>, 
/**
 * What the last change on the MIDI controller set. Each press ends it.
 */
ring: Array<{ "Control": number } | { "Channel": { channel: number, band: Band, } } | { "Stack": { stack: number, } } | { "GroupMaster": { group: string, } } | "GrandMaster">, } | null, 
/**
 * Whether the patch, the groups and the cue stacks are kept in a show file.
 */
show: ShowFile, 
/**
 * Whether changes are lost when the engine stops now. The question before a quit says it.
 */
lost_at_quit: boolean, show_id: number, 
/**
 * The name of the show file when it changed since the last message, else `None`.
 */
show_name: string | null, 
/**
 * As `show_name`.
 */
show_folder: string | null, recent_files: Array<string> | null, 
/**
 * The copies of the show file when the files of the show changed since the last
 * message, else `None`.
 */
copies: { 
/**
 * The time of each copy in ms since 1970, the newest first. The time is also the name
 * of the copy on the wire.
 */
times: Array<number>, 
/**
 * The engine could not write the copy of the last saved state.
 */
failed: boolean, } | null, 
/**
 * As in the picture, when they changed since the last message, else `None`.
 */
file_waits: Array<string> | null, 
/**
 * The cue stacks that `PlayAgain` starts when they changed since the last message,
 * else `None`.
 */
play_again: Array<number> | null, channels: Array<ChannelLevel>, 
/**
 * The bytes of this frame, every universe: the whole frame each time, never a
 * change (DP5.1).
 */
frame: Array<Array<number>>, 
/**
 * Every light whose held parts changed, as it holds them now: a part let go is
 * `None`.
 */
lights: Array<HeldLight>, 
/**
 * Every channel that the programmer holds in Channels when one more or one less is held
 * since the last message, else `None`. The value of each is in `channels`.
 */
held_channels: Array<{ universe: number, address: number, count: number, }> | null, 
/**
 * The Record option of the programmer when it changed since the last message, else
 * `None` (A 126).
 */
record_option: "ChangedAttributes" | "TouchedFixtures" | "FullOutput" | null, 
/**
 * The work of the running parts of the engine when it changed since the last
 * message, else `None`.
 */
load: { 
/**
 * The Playhead of the open song: its work in each frame of the engine in which it ran,
 * so its count is the number of these frames (SONG-PLAYHEAD-LOAD, A 173).
 */
playhead: { count: number, mean: { secs: number, nanos: number }, median: { secs: number, nanos: number }, p95: { secs: number, nanos: number }, p99: { secs: number, nanos: number }, worst: { secs: number, nanos: number }, } | null, 
/**
 * How far the calculated song time of the deck that has the open song was from each song
 * time that the deck reported while it played (SONG-FOLLOW-LOAD). A jump of the deck counts
 * too. These are times of the song, and not the work of a part.
 */
playhead_error: { count: number, mean: { secs: number, nanos: number }, median: { secs: number, nanos: number }, p95: { secs: number, nanos: number }, p99: { secs: number, nanos: number }, worst: { secs: number, nanos: number }, } | null, 
/**
 * The time of each audio hash that the engine made. An answer from the cache adds none.
 */
audio_hash: { count: number, mean: { secs: number, nanos: number }, median: { secs: number, nanos: number }, p95: { secs: number, nanos: number }, p99: { secs: number, nanos: number }, worst: { secs: number, nanos: number }, } | null, 
/**
 * The time of each reading of the song data: one reading takes each song of the Song list.
 */
song_data: { count: number, mean: { secs: number, nanos: number }, median: { secs: number, nanos: number }, p95: { secs: number, nanos: number }, p99: { secs: number, nanos: number }, worst: { secs: number, nanos: number }, } | null, 
/**
 * The link to VirtualDJ (A 186). The field is always there.
 */
link: { 
/**
 * The time from the arrival of the bytes of a message to the engine frame that uses its
 * beat or its tempo: one count for each such message.
 */
latency: { count: number, mean: { secs: number, nanos: number }, median: { secs: number, nanos: number }, p95: { secs: number, nanos: number }, p99: { secs: number, nanos: number }, worst: { secs: number, nanos: number }, } | null, 
/**
 * The work of the decoder for a message that it read to its end, also a message that
 * gives no beat and no tempo.
 */
work: { count: number, mean: { secs: number, nanos: number }, median: { secs: number, nanos: number }, p95: { secs: number, nanos: number }, p99: { secs: number, nanos: number }, worst: { secs: number, nanos: number }, } | null, 
/**
 * The messages that the grammar of JSON stopped before their end.
 */
refused: number, }, undo: { steps: number, 
/**
 * Their memory in bytes. The things that the show has too do not count.
 */
bytes: number, }, 
/**
 * The time of each search for devices on the network.
 */
network_search: { count: number, mean: { secs: number, nanos: number }, median: { secs: number, nanos: number }, p95: { secs: number, nanos: number }, p99: { secs: number, nanos: number }, worst: { secs: number, nanos: number }, } | null, } | null, } } | { "Types": { types: Array<{ maker: string, model: string, 
/**
 * The name of its kind in the definition.
 */
kind: string, modes: Array<ModeSize>, 
/**
 * The place in `modes`, from 0, of the mode for a new fixture: of those that can do the most
 * for the light the one with the most channels, or one with the same channels in the usual
 * order (`rig::usual_mode`).
 */
mode: number, }>, } } | { "Fixture": { maker: string, model: string, kind: FixtureKind, modes: Array<ModeChannels>, 
/**
 * The properties that a value can set on the fixture in each of `modes`.
 */
takes: Array<Array<{ property: Property, attribute: "Intensity" | "Colour" | "Position" | "Beam" | "FX" | "Channels" | "Palettes", }>>, } } | { "FreeName": { name: string, } } | { "FxScripts": { scripts: Array<{ file: string, name: string, colours: number, 
/**
 * It follows the music.
 */
music: boolean, properties: Array<{ name: string, display: string, kind: { "List": Array<string> } | { "Range": { min: number, max: number, } } | { "Float": { limits: [number, number] | null, } } | "Text", value: string, 
/**
 * The setting changes the picture only while all of these are met.
 */
needs: Array<{ name: string, values: Array<string>, }>, }>, }>, failures: Array<{ 
/**
 * The full path of the file, or of the folder when the engine cannot read the folder.
 */
path: string, why: { "CannotRead": { with: number | null, } } | "NotAFile" | { "Syntax": { text: string, } } | { "Contract": { text: string, } } | { "ThrownAtStart": { text: string, } } | { "Thrown": { text: string, } } | "Limit" | { "Setting": { name: string, } }, }>, } } | { "Bodies": { bodies: Array<Body>, } } | { "Lights": { fixtures: Array<StageLight>, 
/**
 * Each fixture with a channel in a universe that no output sends.
 */
no_output: Array<number>, } } | { "Light": { id: number, 
/**
 * [`Show::sets_intensity`].
 */
sets_intensity: boolean, at: Array<{ ms: number, 
/**
 * In the order of the patch.
 */
fixtures: Array<StageLight>, 
/**
 * Each FX whose script gives no good picture here.
 */
scripts: Array<{ stack: number, cue: number, at: number, shows: "Waits" | "NoAnswer" | { "Fault": { "CannotRead": { with: number | null, } } | "NotAFile" | { "Syntax": { text: string, } } | { "Contract": { text: string, } } | { "ThrownAtStart": { text: string, } } | { "Thrown": { text: string, } } | "Limit" | { "Setting": { name: string, } } }, }>, }>, } } | { "Choices": { id: number, controls: Array<{ of: "Intensity" | "Colour" | "Position" | { "Gobo": number } | { "Control": number } | { "Raw": number }, 
/**
 * The light of each fixture that it sets, from 1, when the lamps of a fixture have a channel each, for
 * example the strobe of the spot and the strobe of the wash.
 */
part?: number, name: string, group: "Intensity" | "Colour" | "Position" | "Beam" | "Other", unit?: string, 
/**
 * The amount at the top, in its unit.
 */
most?: number, 
/**
 * How far the position goes, in degrees: the longest travel of all types.
 */
travel?: { pan: number, tilt: number, }, ranges: Array<{ what: { "Amount": { of: "Intensity" | "Colour" | "Position" | { "Gobo": number } | { "Control": number } | { "Raw": number }, at: Real, } } | { "Colour": { red: Real, green: Real, blue: Real, } } | { "Position": { "Angles": { pan: Real, tilt: Real, } } } | { "Choice": { of: "Intensity" | "Colour" | "Position" | { "Gobo": number } | { "Control": number } | { "Raw": number }, is: "Open" | { "Gobo": { picture?: string, slot: number, } } | { "Shake": { picture?: string, slot: number, } } | { "Turn": "Stop" | "Clockwise" | "CounterClockwise" | "Index" } | { "Prism": { faces: number, } } | { "Flash": { kind: "Strobe" | "Pulse" | "RampUp" | "RampDown", random?: boolean, } } | { "Named": string }, 
/**
 * In percent, for a choice that has an amount.
 */
amount?: Real, } } | { "Palette": number } | { "PatchPalette": { kind: "Colour" | "Position", number: number, } } | { "Setting": { of: "Intensity" | "Colour" | "Position" | { "Gobo": number } | { "Control": number } | { "Raw": number }, setting: "Off" | { "Amount": number } | { "Step": number } | { "In": { step: number, amount: number, } }, } } | { "Raw": { channel: number, value: number, } } | { "Release": "Intensity" | "Colour" | "Position" | { "Gobo": number } | { "Control": number } | { "Raw": number } }, name: string, 
/**
 * The file of the picture in the fixture library.
 */
picture?: string, 
/**
 * Red, green and blue of each colour.
 */
colours?: Array<[number, number, number]>, 
/**
 * The values of the channel from 0 to 100 %. The first one is the higher one when the file goes from fast
 * to slow.
 */
values?: [number, number], 
/**
 * The channel of `values`, from 1 in the first type of the selection, for a choice of a wheel or a prism
 * that moves.
 */
channel?: number, 
/**
 * The operator can also set an amount.
 */
amount?: boolean, }>, 
/**
 * How many of the selected fixtures have it.
 */
has: number, 
/**
 * How many fixtures are selected.
 */
from: number, 
/**
 * The value of the first light with the control: the one in the programmer, else the one before the
 * masters and Blackout. `None` between 2 ranges.
 */
now: { "Amount": { of: "Intensity" | "Colour" | "Position" | { "Gobo": number } | { "Control": number } | { "Raw": number }, at: Real, } } | { "Colour": { red: Real, green: Real, blue: Real, } } | { "Position": { "Angles": { pan: Real, tilt: Real, } } } | { "Choice": { of: "Intensity" | "Colour" | "Position" | { "Gobo": number } | { "Control": number } | { "Raw": number }, is: "Open" | { "Gobo": { picture?: string, slot: number, } } | { "Shake": { picture?: string, slot: number, } } | { "Turn": "Stop" | "Clockwise" | "CounterClockwise" | "Index" } | { "Prism": { faces: number, } } | { "Flash": { kind: "Strobe" | "Pulse" | "RampUp" | "RampDown", random?: boolean, } } | { "Named": string }, 
/**
 * In percent, for a choice that has an amount.
 */
amount?: Real, } } | { "Palette": number } | { "PatchPalette": { kind: "Colour" | "Position", number: number, } } | { "Setting": { of: "Intensity" | "Colour" | "Position" | { "Gobo": number } | { "Control": number } | { "Raw": number }, setting: "Off" | { "Amount": number } | { "Step": number } | { "In": { step: number, amount: number, } }, } } | { "Raw": { channel: number, value: number, } } | { "Release": "Intensity" | "Colour" | "Position" | { "Gobo": number } | { "Control": number } | { "Raw": number } } | null, 
/**
 * 2 lights have different values.
 */
mixed: boolean, 
/**
 * The programmer has a value for 1 light or more.
 */
held: boolean, }>, lost: Array<{ on: { kind: "Stack" | "Cue" | "Fixture" | "Group" | "Input" | "Output" | "Page" | "Cell" | "Fx" | "Palette" | "Rule" | "Hand", id: number, 
/**
 * A part of a fixture: 0 is its own light, else 1 + the head, on a panel 1 + row x 1,024 + column. A
 * part of a group is its place in the order of the grid, from 1. `None`: all of it.
 */
part?: number, }, 
/**
 * Its place in the selection, from 0.
 */
row: number, why: "NotInShow" | "NoPart" | { "NoChannel": "Intensity" | "Colour" | "Position" | { "Gobo": number } | { "Control": number } | { "Raw": number } } | { "NoChoice": "Open" | { "Gobo": { picture?: string, slot: number, } } | { "Shake": { picture?: string, slot: number, } } | { "Turn": "Stop" | "Clockwise" | "CounterClockwise" | "Index" } | { "Prism": { faces: number, } } | { "Flash": { kind: "Strobe" | "Pulse" | "RampUp" | "RampDown", random?: boolean, } } | { "Named": string } } | "PastTheEnd", }>, slower?: boolean, } } | { "CueContents": { id: number, lines: Array<{ kind: "Intensity" | "Colour" | "Position" | "Beam" | "StopFx", 
/**
 * The groups, the largest first, then the fixtures and the parts of fixtures.
 */
on: Array<{ kind: "Stack" | "Cue" | "Fixture" | "Group" | "Input" | "Output" | "Page" | "Cell" | "Fx" | "Palette" | "Rule" | "Hand", id: number, 
/**
 * A part of a fixture: 0 is its own light, else 1 + the head, on a panel 1 + row x 1,024 + column. A
 * part of a group is its place in the order of the grid, from 1. `None`: all of it.
 */
part?: number, }>, 
/**
 * How many fixtures have it.
 */
fixtures: number, is: { "Value": { what: { "Amount": { of: "Intensity" | "Colour" | "Position" | { "Gobo": number } | { "Control": number } | { "Raw": number }, at: Real, } } | { "Colour": { red: Real, green: Real, blue: Real, } } | { "Position": { "Angles": { pan: Real, tilt: Real, } } } | { "Choice": { of: "Intensity" | "Colour" | "Position" | { "Gobo": number } | { "Control": number } | { "Raw": number }, is: "Open" | { "Gobo": { picture?: string, slot: number, } } | { "Shake": { picture?: string, slot: number, } } | { "Turn": "Stop" | "Clockwise" | "CounterClockwise" | "Index" } | { "Prism": { faces: number, } } | { "Flash": { kind: "Strobe" | "Pulse" | "RampUp" | "RampDown", random?: boolean, } } | { "Named": string }, 
/**
 * In percent, for a choice that has an amount.
 */
amount?: Real, } } | { "Palette": number } | { "PatchPalette": { kind: "Colour" | "Position", number: number, } } | { "Setting": { of: "Intensity" | "Colour" | "Position" | { "Gobo": number } | { "Control": number } | { "Raw": number }, setting: "Off" | { "Amount": number } | { "Step": number } | { "In": { step: number, amount: number, } }, } } | { "Raw": { channel: number, value: number, } } | { "Release": "Intensity" | "Colour" | "Position" | { "Gobo": number } | { "Control": number } | { "Raw": number } }, 
/**
 * The value of the last place of a spread.
 */
to?: { "Amount": { of: "Intensity" | "Colour" | "Position" | { "Gobo": number } | { "Control": number } | { "Raw": number }, at: Real, } } | { "Colour": { red: Real, green: Real, blue: Real, } } | { "Position": { "Angles": { pan: Real, tilt: Real, } } } | { "Choice": { of: "Intensity" | "Colour" | "Position" | { "Gobo": number } | { "Control": number } | { "Raw": number }, is: "Open" | { "Gobo": { picture?: string, slot: number, } } | { "Shake": { picture?: string, slot: number, } } | { "Turn": "Stop" | "Clockwise" | "CounterClockwise" | "Index" } | { "Prism": { faces: number, } } | { "Flash": { kind: "Strobe" | "Pulse" | "RampUp" | "RampDown", random?: boolean, } } | { "Named": string }, 
/**
 * In percent, for a choice that has an amount.
 */
amount?: Real, } } | { "Palette": number } | { "PatchPalette": { kind: "Colour" | "Position", number: number, } } | { "Setting": { of: "Intensity" | "Colour" | "Position" | { "Gobo": number } | { "Control": number } | { "Raw": number }, setting: "Off" | { "Amount": number } | { "Step": number } | { "In": { step: number, amount: number, } }, } } | { "Raw": { channel: number, value: number, } } | { "Release": "Intensity" | "Colour" | "Position" | { "Gobo": number } | { "Control": number } | { "Raw": number } }, 
/**
 * The name of the palette that gives the value.
 */
palette?: string, 
/**
 * The name of the colour when no palette gives it, and of both colours of a spread.
 */
colour?: string, } } | { "Fx": { key: number, fx: { "Own": Fx } | { "Stored": number } | "Off", } }, 
/**
 * The id of the earlier cue that the cue has it from (tracking). `None` for a value of the cue itself.
 */
from?: number, }>, 
/**
 * Whether the cue shows something other than the cue before it.
 */
changes: boolean, } } | { "Load": { outputs: Array<{ output: OutputNumber, lateness: { count: number, mean: { secs: number, nanos: number }, median: { secs: number, nanos: number }, p95: { secs: number, nanos: number }, p99: { secs: number, nanos: number }, worst: { secs: number, nanos: number }, } | null, press: { count: number, mean: { secs: number, nanos: number }, median: { secs: number, nanos: number }, p95: { secs: number, nanos: number }, p99: { secs: number, nanos: number }, worst: { secs: number, nanos: number }, } | null, wait: { overdue: { secs: number, nanos: number }, press: { secs: number, nanos: number } | null, last_gap: { duration: { secs: number, nanos: number }, missed: number, } | null, }, 
/**
 * The time from the arrival of the last press to its frame at the device (REAL-DELAY).
 */
last_press: { secs: number, nanos: number } | null, }>, playhead: { count: number, mean: { secs: number, nanos: number }, median: { secs: number, nanos: number }, p95: { secs: number, nanos: number }, p99: { secs: number, nanos: number }, worst: { secs: number, nanos: number }, } | null, playhead_error: { count: number, mean: { secs: number, nanos: number }, median: { secs: number, nanos: number }, p95: { secs: number, nanos: number }, p99: { secs: number, nanos: number }, worst: { secs: number, nanos: number }, } | null, 
/**
 * Each FX that runs, with its work and the pictures of its script.
 */
fx: Array<{ 
/**
 * Its cue stack, its cue and its place in the cue, each from 1. No cue stack: the show of a song.
 * The session log has the load, and no name of the show.
 */
stack: number | null, cue: number, place: number, 
/**
 * The work of each frame of the engine since it started, with the pictures that came for it.
 */
work: { count: number, mean: { secs: number, nanos: number }, worst: { secs: number, nanos: number }, } | null, 
/**
 * `None` for an FX with no script.
 */
picture?: { 
/**
 * How long each picture took.
 */
took: { count: number, mean: { secs: number, nanos: number }, worst: { secs: number, nanos: number }, } | null, 
/**
 * How old the picture was in each frame of the light that showed it.
 */
age: { count: number, mean: { secs: number, nanos: number }, worst: { secs: number, nanos: number }, } | null, 
/**
 * The frames that the script did not draw, because it was too slow.
 */
missed: number, }, }>, all_scripts: { 
/**
 * How long each picture took.
 */
took: { count: number, mean: { secs: number, nanos: number }, median: { secs: number, nanos: number }, p95: { secs: number, nanos: number }, p99: { secs: number, nanos: number }, worst: { secs: number, nanos: number }, } | null, 
/**
 * How old the picture was in each frame of the light that showed it.
 */
age: { count: number, mean: { secs: number, nanos: number }, median: { secs: number, nanos: number }, p95: { secs: number, nanos: number }, p99: { secs: number, nanos: number }, worst: { secs: number, nanos: number }, } | null, 
/**
 * The scripts that missed a frame because no thread was free, and that still wait.
 */
waiting: number, 
/**
 * How old the oldest picture of these scripts is.
 */
oldest: { secs: number, nanos: number } | null, 
/**
 * The memory of the scripts in bytes.
 */
memory: number, }, 
/**
 * The script of each FX that runs, and each script that does not answer a preview.
 */
scripts: Array<{ file: string, 
/**
 * It draws for a preview, and not for the stage.
 */
preview: boolean, 
/**
 * The cue stack of the FX. `None` for a preview, and in the show of a song.
 */
stack: number | null, 
/**
 * The frames in 1 second that it did not draw.
 */
missed: number, 
/**
 * `false` when it gave no picture for 1 second.
 */
answers: boolean, 
/**
 * Why it did not draw the last frame.
 */
fault: { "CannotRead": { with: number | null, } } | "NotAFile" | { "Syntax": { text: string, } } | { "Contract": { text: string, } } | { "ThrownAtStart": { text: string, } } | { "Thrown": { text: string, } } | "Limit" | { "Setting": { name: string, } } | null, }>, audio_hash: { count: number, mean: { secs: number, nanos: number }, median: { secs: number, nanos: number }, p95: { secs: number, nanos: number }, p99: { secs: number, nanos: number }, worst: { secs: number, nanos: number }, } | null, 
/**
 * The work of the audio input on each push of samples of the device.
 */
audio_input: { count: number, mean: { secs: number, nanos: number }, median: { secs: number, nanos: number }, p95: { secs: number, nanos: number }, p99: { secs: number, nanos: number }, worst: { secs: number, nanos: number }, } | null, 
/**
 * The latency of each MIDI controller of the show, from its message to the command.
 */
controllers: Array<{ 
/**
 * Its id in the show. The session log has the load, and no name of the show.
 */
input: number, 
/**
 * The time from its message to the command. `None` before its first command.
 */
latency: { count: number, mean: { secs: number, nanos: number }, median: { secs: number, nanos: number }, p95: { secs: number, nanos: number }, p99: { secs: number, nanos: number }, worst: { secs: number, nanos: number }, } | null, }>, 
/**
 * The work of the midi thread on each read of bytes of a controller.
 */
controller: { count: number, mean: { secs: number, nanos: number }, median: { secs: number, nanos: number }, p95: { secs: number, nanos: number }, p99: { secs: number, nanos: number }, worst: { secs: number, nanos: number }, } | null, song_data: { count: number, mean: { secs: number, nanos: number }, median: { secs: number, nanos: number }, p95: { secs: number, nanos: number }, p99: { secs: number, nanos: number }, worst: { secs: number, nanos: number }, } | null, 
/**
 * The time of each calculation of the light of a song for its waveform.
 */
song_light: { count: number, mean: { secs: number, nanos: number }, median: { secs: number, nanos: number }, p95: { secs: number, nanos: number }, p99: { secs: number, nanos: number }, worst: { secs: number, nanos: number }, } | null, link: { 
/**
 * The time from the arrival of the bytes of a message to the engine frame that uses its
 * beat or its tempo: one count for each such message.
 */
latency: { count: number, mean: { secs: number, nanos: number }, median: { secs: number, nanos: number }, p95: { secs: number, nanos: number }, p99: { secs: number, nanos: number }, worst: { secs: number, nanos: number }, } | null, 
/**
 * The work of the decoder for a message that it read to its end, also a message that
 * gives no beat and no tempo.
 */
work: { count: number, mean: { secs: number, nanos: number }, median: { secs: number, nanos: number }, p95: { secs: number, nanos: number }, p99: { secs: number, nanos: number }, worst: { secs: number, nanos: number }, } | null, 
/**
 * The messages that the grammar of JSON stopped before their end.
 */
refused: number, }, previews: { 
/**
 * The topics that all connections watch now.
 */
watched: number, 
/**
 * The time of each round that calculated a light: all topics, one after the other.
 */
round: { count: number, mean: { secs: number, nanos: number }, median: { secs: number, nanos: number }, p95: { secs: number, nanos: number }, p99: { secs: number, nanos: number }, worst: { secs: number, nanos: number }, } | null, 
/**
 * How old each light was when it left the engine: the time since the engine frame that it is
 * calculated from.
 */
age: { count: number, mean: { secs: number, nanos: number }, median: { secs: number, nanos: number }, p95: { secs: number, nanos: number }, p99: { secs: number, nanos: number }, worst: { secs: number, nanos: number }, } | null, 
/**
 * The scripts that wait because no thread is free.
 */
waiting: number, 
/**
 * The memory of the scripts in bytes.
 */
memory: number, 
/**
 * The scripts that did not answer in the last round.
 */
no_answer: number, }, 
/**
 * The time of each round that calculated the controls of a topic of `Watch`, for 1 picture.
 */
choices: { count: number, mean: { secs: number, nanos: number }, median: { secs: number, nanos: number }, p95: { secs: number, nanos: number }, p99: { secs: number, nanos: number }, worst: { secs: number, nanos: number }, } | null, 
/**
 * How each window draws the Visualizer or the pictures of the rig.
 */
visualizer: { two_d: Array<{ frames_per_second: number, frame_time: { secs: number, nanos: number }, }>, three_d: Array<{ frames_per_second: number, frame_time: { secs: number, nanos: number }, }>, }, } } | { "Engine": { 
/**
 * The engine time at the question, in ms since the engine started.
 */
at: number, 
/**
 * The records that the engine lost in a full ring since it started.
 */
lost: number, 
/**
 * The text of the rules that count, when the question asks for it.
 */
text: string | null, 
/**
 * Whether the engine has a place for an own file of rules (`--engine-rules`).
 */
own: boolean, 
/**
 * All that happened before this time is in the answer.
 */
as_of: number, read: { records: number, 
/**
 * How often it compared a part with a rule.
 */
steps: number, }, errors: Array<{ 
/**
 * Counted from 1.
 */
line: number, why: string, }>, 
/**
 * The name of each rule that counts.
 */
rules: Array<string>, views: Array<{ name: string, 
/**
 * The kinds of parts that show.
 */
parts: Array<"engine" | "window" | "controller" | "virtualdj" | "audio" | "press" | "tempo" | "playhead" | "programmer" | "cuestack" | "song" | "fx" | "frame" | "output" | "light" | "group">, 
/**
 * `data`, `control` or `press`.
 */
lines: string, 
/**
 * `measure`, `control` or `press`.
 */
shows: string, }>, needs: Array<{ part: { kind: "engine" | "window" | "controller" | "virtualdj" | "audio" | "press" | "tempo" | "playhead" | "programmer" | "cuestack" | "song" | "fx" | "frame" | "output" | "light" | "group", number: number, }, need: "needed" | "optional", connected: boolean, }>, 
/**
 * The number of each incident of the last 10 minutes, in the order of their starts.
 */
ids: Array<number>, 
/**
 * The incidents that changed since the time of the question, in the same order.
 */
incidents: Array<{ id: number, 
/**
 * 2 cue stacks or more take the same light from each other.
 */
cause: Array<{ kind: "engine" | "window" | "controller" | "virtualdj" | "audio" | "press" | "tempo" | "playhead" | "programmer" | "cuestack" | "song" | "fx" | "frame" | "output" | "light" | "group", number: number, }>, 
/**
 * The lights that the programmer holds, when it is the cause.
 */
held: Array<{ kind: "engine" | "window" | "controller" | "virtualdj" | "audio" | "press" | "tempo" | "playhead" | "programmer" | "cuestack" | "song" | "fx" | "frame" | "output" | "light" | "group", number: number, }>, 
/**
 * What the rule says of the cause.
 */
says: string, start: number, end: number, 
/**
 * It has a finding now.
 */
open: boolean, reaches: "desk" | "show" | "light", 
/**
 * In the order of their starts.
 */
findings: Array<{ part: { kind: "engine" | "window" | "controller" | "virtualdj" | "audio" | "press" | "tempo" | "playhead" | "programmer" | "cuestack" | "song" | "fx" | "frame" | "output" | "light" | "group", number: number, }, rule: string, says: string, start: number, 
/**
 * The end of the last reading with the fault.
 */
end: number, 
/**
 * The worst value, and the usual value from before the finding, in ms. `None` for a rule
 * that compares with no usual value.
 */
worst: number | null, usual: number | null, }>, }>, 
/**
 * The parts that the picture shows.
 */
parts: Array<{ 
/**
 * `absent`, `ok`, `held`, `lost` or `again`.
 */
state: string, 
/**
 * Whether it gives values: `false` for a cue stack that ended, and for the song and the
 * Playhead while the song does not run.
 */
runs: boolean, 
/**
 * The newest value of what the engine measures there first, in ms or as a count. The time
 * between data is the usual one.
 */
value: number | null, 
/**
 * The lights that it controls now. A light that cue stacks take from each other is of each one.
 */
controls: Array<{ kind: "engine" | "window" | "controller" | "virtualdj" | "audio" | "press" | "tempo" | "playhead" | "programmer" | "cuestack" | "song" | "fx" | "frame" | "output" | "light" | "group", number: number, }>, 
/**
 * Who controls it, for a light or a group that a part controls.
 */
holders: { intensity: Array<{ kind: "engine" | "window" | "controller" | "virtualdj" | "audio" | "press" | "tempo" | "playhead" | "programmer" | "cuestack" | "song" | "fx" | "frame" | "output" | "light" | "group", number: number, }>, colour: Array<{ kind: "engine" | "window" | "controller" | "virtualdj" | "audio" | "press" | "tempo" | "playhead" | "programmer" | "cuestack" | "song" | "fx" | "frame" | "output" | "light" | "group", number: number, }>, position: Array<{ kind: "engine" | "window" | "controller" | "virtualdj" | "audio" | "press" | "tempo" | "playhead" | "programmer" | "cuestack" | "song" | "fx" | "frame" | "output" | "light" | "group", number: number, }>, } | null, 
/**
 * The lights of a group that show as the group.
 */
lights: number, 
/**
 * What follows the handoff of an output. The server fills it in.
 */
after_handoff: AfterHandoff | null, kind: "engine" | "window" | "controller" | "virtualdj" | "audio" | "press" | "tempo" | "playhead" | "programmer" | "cuestack" | "song" | "fx" | "frame" | "output" | "light" | "group", number: number, }>, 
/**
 * The lines between them. `None` while they are as at the time of the question before.
 */
lines: Array<{ from: { kind: "engine" | "window" | "controller" | "virtualdj" | "audio" | "press" | "tempo" | "playhead" | "programmer" | "cuestack" | "song" | "fx" | "frame" | "output" | "light" | "group", number: number, }, to: { kind: "engine" | "window" | "controller" | "virtualdj" | "audio" | "press" | "tempo" | "playhead" | "programmer" | "cuestack" | "song" | "fx" | "frame" | "output" | "light" | "group", number: number, }, 
/**
 * Whether a fault of `from` can give one of `to` ([`Graph::results`]).
 */
carries: boolean, }> | null, 
/**
 * The cue stacks that do not show.
 */
hidden: number, 
/**
 * The frames that the device of each output took in the last second before `as_of`.
 */
sent: Array<{ part: { kind: "engine" | "window" | "controller" | "virtualdj" | "audio" | "press" | "tempo" | "playhead" | "programmer" | "cuestack" | "song" | "fx" | "frame" | "output" | "light" | "group", number: number, }, frames: number, }>, 
/**
 * The commands of the operator in the last second before `as_of`: the presses, the moves of a
 * fader and the edits that the engine plays.
 */
commands: number, 
/**
 * The last presses, the newest first.
 */
presses: Array<{ 
/**
 * When it arrived at the engine.
 */
at: number, 
/**
 * What it does, for example Blackout: a term of the glossary.
 */
act: string, 
/**
 * The input that gave it. `None` for a press that the engine gives itself.
 */
from: { kind: "engine" | "window" | "controller" | "virtualdj" | "audio" | "press" | "tempo" | "playhead" | "programmer" | "cuestack" | "song" | "fx" | "frame" | "output" | "light" | "group", number: number, } | null, 
/**
 * The cue stack, the song or the programmer that it changes. `None` for another press, for
 * example on the Master.
 */
play: { kind: "engine" | "window" | "controller" | "virtualdj" | "audio" | "press" | "tempo" | "playhead" | "programmer" | "cuestack" | "song" | "fx" | "frame" | "output" | "light" | "group", number: number, } | null, 
/**
 * Until the engine took it.
 */
read: number, 
/**
 * Until the engine frame that has it started.
 */
wait: number, 
/**
 * The work of this engine frame.
 */
frame: number, 
/**
 * The last output that sends, and the time until it took a frame with the press. `None`
 * while an output has not. An output that was never connected does not count.
 */
output: { part: { kind: "engine" | "window" | "controller" | "virtualdj" | "audio" | "press" | "tempo" | "playhead" | "programmer" | "cuestack" | "song" | "fx" | "frame" | "output" | "light" | "group", number: number, }, after: number, } | null, 
/**
 * The outputs that did not take it yet.
 */
waits: Array<{ kind: "engine" | "window" | "controller" | "virtualdj" | "audio" | "press" | "tempo" | "playhead" | "programmer" | "cuestack" | "song" | "fx" | "frame" | "output" | "light" | "group", number: number, }>, }>, 
/**
 * The values of the picked part.
 */
readings: Array<{ 
/**
 * The word of the measure in the rules.
 */
measure: string, now: number | null, usual: number | null, most: number | null, 
/**
 * The values of the first measure, each with the time of its reading in ms.
 */
values: Array<[number, number]>, }>, } } | { "Controls": { fixture: number, cells: Array<Cell>, 
/**
 * Its channels with strobes or speeds, as the attribute Beam shows them.
 */
speeds: Array<{ name: string, channel: number, 
/**
 * Whether it flashes the light: the strobes show before the prism.
 */
strobe: boolean, faders: Array<{ label: string, band: Band, }>, }>, 
/**
 * How far it pans and tilts: 0 on an axis that it does not have.
 */
travel: Degrees, 
/**
 * The properties that a value can set on it.
 */
takes: Array<{ property: Property, attribute: "Intensity" | "Colour" | "Position" | "Beam" | "FX" | "Channels" | "Palettes", }>, } } | { "Places": { at: Array<ChannelNumbers>, } } | { "Fills": { buttons: number, } } | { "SaveFailed": { why: SaveFailure, } } | { "OpenFailed": { why: Unopened, } } | { "Sent": { output: number, 
/**
 * Each universe in the bytes, one after the other, and how many of its channels. In a test
 * the first 512 bytes are the channels of the test, whatever the universes are.
 */
universes: Array<[number, number]>, bytes: Array<number>, } } | { "RecordName": { name: string, } } | { "UpdateSources": { sources: Array<{ held: { Light: { light: number, property: Property } } | { Channels: { fixture: number, first: number, last: number } }, cue: { stack: number, cue: number, palette: string | null } | null }>, active: Array<{ stack: number, cue: number }>, } } | { "AddFolderFailed": { with: number | null, } };

export type SaveFailure = "ChooseFile" | "InvalidPath" | "AlreadyExists" | "CannotWrite" | "EmptyName" | "SlashInName";

export type AfterHandoff = Array<HandoffPart>;

export type HandoffPart = { stage: string, span: HandoffSpan, };

export type HandoffSpan = { "Computed": { low_us: number, high_us: number, source: string, } } | "NotKnown";

export type Refusal = "NotACommand" | { "NoSuchUniverse": { universes: number, } } | "NoSuchAddress" | "QueueFull" | "TickFailed" | { "CannotOpen": { why: OpenFailure, } } | "NoSuchFixture" | "Opening" | { "TooFast": { most: Rate, } } | { "TooManyUniverses": { most: number, } } | "NoSuchMode" | { "PastTheEnd": { channels: number, } } | { "Overlaps": { fixture: number, } } | { "NumberInUse": { fixture: number, } } | "NoLightsLeft" | "NotPatched" | "NoSuchLight" | "NoSuchChannel" | "OutsideTravel" | "AboveFull" | "NoSuchGroup" | "NoSuchPalette" | { "AlreadyStored": { palette: number, } } | "NoSuchScreen" | "InvalidStackName" | "InvalidName" | "InvalidPageName" | "LastPage" | { "GridSize": { most: number, } } | "OutsideGrid" | "ControlInLastColumn" | "ControlInLastRow" | "CellTaken" | "Locked" | "DoctorReads" | "DoctorNeedsQuiet" | "LastCue" | "NotInGroup" | "InvalidField" | "NotInShow" | { "PortInUse": { input: number, } } | { "InvalidProfile": { line: number, } } | "NoSuchStack" | { "NoSuchCue": { stack: number, cue: number, } } | "NoSuchOutput" | "StackCycle" | { "StackInUse": { stack: number, } } | "EmptyProgrammer" | "NothingToUndo" | "NothingToRedo" | "NothingToGo" | { "Unsupported": { light: number, property: Property, } } | "Stale" | "EmptyGroup" | { "TooManyWaiting": { most: number, } } | "Perform" | "NoNextPhase" | "NoRoomInPhase" | "PlaysThere" | { "OutsideTheRoom": { most: number, } } | { "OverHalfTurn": { most: number, } } | { "RoomLength": { least: number, most: number, } } | { "ThingLength": { least: number, most: number, } } | "NoPixels" | { "StripLength": { least: number, most: number, } } | { "StripSegments": { most: number, } } | { "TooMuchHaze": { most: number, } } | "NothingToSpace" | "NoSuchTruss" | "NoSuchThing";

export type OpenFailure = { "Device": { with: number | null, } } | "Thread" | "Unavailable";

export type State = { 
/**
 * Frames computed since the engine started.
 */
frame: number, 
/**
 * What the system gave the output thread. Asked once, when the thread starts.
 */
priority: Priority, 
/**
 * While on, every channel that follows Blackout goes to its dark. The held levels
 * stay. On while the latch is on or any connection holds it (`blackout_hold`).
 */
blackout: boolean, 
/**
 * Who keeps Blackout on: the latch and how many connections hold it.
 */
blackout_hold: BlackoutHold, 
/**
 * How much shows of every channel that follows Master: 255 full.
 */
master: number, 
/**
 * The outputs, by number. `None` where no output is set.
 */
outputs: Array<Output | null>, 
/**
 * The show playing or kept, by slot.
 */
plays: Array<Play>, 
/**
 * Whether `StopAll` stops something: a play, also the show of a song, PERFORM, or a test of an output. Only a
 * picture has it.
 */
stops: boolean, 
/**
 * The Mixer's settings as this frame applies them.
 */
rules: MixRules, 
/**
 * The beat clock, settled to the frame's time.
 */
clock: Reading, };

export type BlackoutHold = { latched: boolean, holders: number, };

export type Priority = "RealTime" | { "BestEffort": { reason: BestEffort, } };

export type BestEffort = { "Refused": { code: number, } } | "NotSupported";

export type Levels = number[];

export type ChannelLevel = { universe: number, address: number, value: number, };

export type HeldLight = { light: number, intensity: number | null, colour: Rgb | null, position: Position | null, 
/**
 * Whether something holds each gobo wheel of it, wheel 1 first. The frame has the values.
 */
gobos: [boolean, boolean, boolean], 
/**
 * What it holds of each control.
 */
controls?: Record<number, number | "Off" | { Step: number } | { In: { step: number, amount: number } }>, };

export type Rgb = { red: number, green: number, blue: number, };

export type Light = { intensity: number | null, colour: Rgb | null, position: Position | null, 
/**
 * The slot of each gobo wheel, wheel 1 first.
 */
gobos: [number | null, number | null, number | null], controls?: Record<number, number | "Off" | { Step: number } | { In: { step: number, amount: number } }>, };

export type Position = { pan: number, tilt: number, };

export type Gobo = { wheel: Wheel, slot: number, };

export type Wheel = number;

export type Property = "Intensity" | "Colour" | "Position" | { "Gobo": Wheel } | { "Control": number };

export type Value = { "Intensity": number } | { "Colour": Rgb } | { "Position": Position } | { "Gobo": Gobo } | { "Control": { control: number, setting: "Off" | { "Amount": number } | { "Step": number } | { "In": { step: number, amount: number, } }, } };

export type GrabId = { generation: number, };

export type SavedCue = { stack: number, name: string, cue: Cue, 
/**
 * The groups that it has values or FX for, by their ids. 0 is All. A picture has them, and a file does not.
 */
groups: Array<number>, 
/**
 * A picture has it, and a file does not.
 */
shows: CueShows, };

export type CueShows = { 
/**
 * The ids of the fixtures that it has values or FX for.
 */
fixtures: Array<number>, 
/**
 * Each of its FX: the id of the cue that stores it, and the key of its row there.
 */
fx: Array<[number, number]>, 
/**
 * The cue stacks that it contains.
 */
contains: Array<number>, };

export type StackPriority = { stack: number, priority: PriorityLevel, };

export type StackFadeOut = { stack: number, seconds: Real, };

export type StackSoloGroup = { stack: number, group: string, };

export type ChaseOrder = "Loop" | "OneTime" | "PingPong" | "Random";

export type StackChaseOrder = { stack: number, order: ChaseOrder, };

export type StackTiming = "Chase" | "Cue";

export type SavedTiming = { stack: number, timing: StackTiming, };

export type View = "Execute" | "Masters" | "Running" | "Programmer" | "Patch" | "Outputs" | "Show file" | "Why" | "Song list" | "Attribute" | "Fixture selection" | "Phases" | "Timeline" | "Engine" | "Visualizer";

export type StoredLayout = { name: string, columns: number, rows: number, regions: Array<{ view: View, at: [number, number, number, number], draws?: "2D" | "3D" }>, };

export type PlaceAct = { "To": { axis: "X" | "Y" | "Z", mm: number, } } | { "By": { by: [number, number, number], } } | { "AngleTo": { axis: "X" | "Y" | "Z", angle: number, } } | { "AngleBy": { axis: "X" | "Y" | "Z", angle: number, } } | "Hang" | "Stand" | "BackToRow" | { "Grid": { columns: number, across: number, down: number, upright: boolean, zigzag: boolean, } } | { "On": { on: Surface, at: [number, number, number] | null, } } | "ByKind" | { "SpaceEvenly": { full: boolean, } };

export type StripAct = { "Length": number } | { "SegmentLength": number } | { "Segments": number } | { "Rows": number } | { "Width": number } | { "RowSpacing": number } | { "Height": number } | { "Start": "Left" | "Right" } | { "Zigzag": boolean } | "General";

export type RoomEdit = { "Side": { side: "Left" | "Right" | "Back" | "Front", to: number, } } | { "Height": number } | { "Width": number } | { "Depth": number } | { "Haze": number } | { "Add": "Wall" | "Booth" } | { "Put": { thing: number, to: { "At": [number, number] } | { "Turn": number } | { "Size": [number, number, number] }, } } | { "Remove": { thing: number, } } | "AddTruss" | { "PutTruss": { truss: number, to: { "Height": number } | { "Z": number }, } } | { "RemoveTruss": { truss: number, } };

export type RoomPicture = { size: { sides: [number, number, number, number], height: number, }, 
/**
 * The haze of the picture in percent.
 */
haze: number, things: Array<{ 
/**
 * Its number, from 1.
 */
thing: number, kind: "Wall" | "Booth", 
/**
 * The X and the Z of its middle.
 */
at: [number, number], 
/**
 * Its angle around the upright axis.
 */
turn: number, 
/**
 * Its width, its height and its depth.
 */
size: [number, number, number], }>, trusses: Array<{ 
/**
 * Its number, from 1.
 */
truss: number, height: number, z: number, }>, rows: Array<{ group: string | null, fixtures: Array<number>, }>, 
/**
 * The place of each fixture, by number.
 */
places: Array<{ fixture: number, at: [number, number, number], turn: [number, number, number], own: boolean, 
/**
 * What carries it. `None`: it is in the air.
 */
on: Surface | null, sort: "Head" | "Lamp" | "Panel" | "Strip" | "Hazer", }>, 
/**
 * The form of each strip and panel, by number.
 */
shapes: Array<{ fixture: number, own: boolean, 
/**
 * The length of one segment, in micrometres.
 */
segment_length: number, 
/**
 * From the top of one row to the top of the next, in mm. It is the row spacing, or the width of a
 * row when that is more: rows do not overlap.
 */
row_step: number, 
/**
 * The head of each segment, row by row from the top left, and `None` for a segment that no head
 * lights. No order: segment n shows head n, and each segment has a head.
 */
order: Array<number | null> | null, 
/**
 * The heads that have no segment.
 */
unused: number, 
/**
 * The segments that have no head.
 */
unpatched: number, 
/**
 * The segments of one row. All rows together have at most [`Self::SEGMENTS`].
 */
segments: number, rows: number, 
/**
 * The length and the width of one row, in mm.
 */
length: number, width: number, 
/**
 * From one row to the next, in mm.
 */
row_spacing: number, 
/**
 * Where the first segment is.
 */
start: "Left" | "Right", 
/**
 * Each second row goes back.
 */
zigzag: boolean, }>, 
/**
 * The place of each group with no fixture.
 */
stand_ins: Array<{ 
/**
 * The id of the group.
 */
group: number, at: [number, number, number], turn: [number, number, number], }>, };

export type Surface = { "Truss": number } | "Floor" | "Left" | "Right" | "Back";

export type Look = { at: [number, number, number], to: [number, number, number] | null, };

export type ButtonFunction = "Go" | "Back" | "Stop" | "StopAll" | "ReleaseAll" | "Release" | "NextPage" | "PreviousPage" | "Play" | "RecordLive" | "Record" | "Perform" | "AutoDj" | "Blackout" | { "Group": { group: string, } };

export type Mapping = { 
/**
 * The id of the controller in the show.
 */
input: number, 
/**
 * The name of the control in the MIDI profile of the controller.
 */
control: string, shift: boolean, action: MappingAction, 
/**
 * Only `Stack` and `Blackout` use it.
 */
press: Press | null, colour: Rgb | null, ready: ReadyLed | null, running: RunningLed | null, };

export type MappingAction = { "Layout": { name: string, } } | { "Page": { page: number, } } | { "Stack": { stack: number, } } | { "Cell": { page: number, cell: GridCell, } } | "Blackout" | "TapTempo" | { "Level": { "Stack": { stack: number, } } | { "GroupMaster": { group: string, } } | "GrandMaster" } | { "Do": ButtonFunction } | "Nothing";

export type ControlFunction = { "Act": MappingAction } | { "Button": { stack: number, } } | { "Select": { "Attribute": { attribute: "Intensity" | "Colour" | "Position" | "Beam" | "FX" | "Channels" | "Palettes", } } | { "Fixture": { fixture: number, } } | { "Group": { group: string, } } } | { "Record": { stack: number | null, } } | { "Value": { "Control": number } | { "Channel": { channel: number, band: Band, } } } | { "Colour": [number, number, number] } | { "Shows": { "Stack": { stack: number, } } | { "GroupMaster": { group: string, } } | "GrandMaster" } | { "Speed": { stack: number, } };

export type ControlNow = { control: string, does: ControlFunction | null, with_shift: ControlFunction | null, 
/**
 * The value of the programmer that this fader sets with no mapping, while its mapping gives it another
 * function.
 */
instead: { "Control": number } | { "Channel": { channel: number, band: Band, } } | null, };

export type PadNow = { 
/**
 * The number of the page, from 1.
 */
page: number, cell: GridCell, 
/**
 * `None`: the pad does nothing.
 */
does: ControlFunction | null, };

export type ReadyLed = "Off" | "Dim" | "Bright";

export type RunningLed = "Bright" | "Blink";

export type Cue = { entries: Array<CueEntry>, groups?: Array<{ group: string, values: CueValues }>, channels?: Array<{ fixture: number, channel: number, count: number, value: number }>, fade_in: Real, hold: Real, note: string, refers_to?: number, };

export type Values = { rows: Array<{ on: Array<{ kind: "Stack" | "Cue" | "Fixture" | "Group" | "Input" | "Output" | "Page" | "Cell" | "Fx" | "Palette" | "Rule" | "Hand", id: number, 
/**
 * A part of a fixture: 0 is its own light, else 1 + the head, on a panel 1 + row x 1,024 + column. A
 * part of a group is its place in the order of the grid, from 1. `None`: all of it.
 */
part?: number, }>, what: { "Amount": { of: "Intensity" | "Colour" | "Position" | { "Gobo": number } | { "Control": number } | { "Raw": number }, at: Real, } } | { "Colour": { red: Real, green: Real, blue: Real, } } | { "Position": { "Angles": { pan: Real, tilt: Real, } } } | { "Choice": { of: "Intensity" | "Colour" | "Position" | { "Gobo": number } | { "Control": number } | { "Raw": number }, is: "Open" | { "Gobo": { picture?: string, slot: number, } } | { "Shake": { picture?: string, slot: number, } } | { "Turn": "Stop" | "Clockwise" | "CounterClockwise" | "Index" } | { "Prism": { faces: number, } } | { "Flash": { kind: "Strobe" | "Pulse" | "RampUp" | "RampDown", random?: boolean, } } | { "Named": string }, 
/**
 * In percent, for a choice that has an amount.
 */
amount?: Real, } } | { "Palette": number } | { "PatchPalette": { kind: "Colour" | "Position", number: number, } } | { "Setting": { of: "Intensity" | "Colour" | "Position" | { "Gobo": number } | { "Control": number } | { "Raw": number }, setting: "Off" | { "Amount": number } | { "Step": number } | { "In": { step: number, amount: number, } }, } } | { "Raw": { channel: number, value: number, } } | { "Release": "Intensity" | "Colour" | "Position" | { "Gobo": number } | { "Control": number } | { "Raw": number } }, 
/**
 * The value of the last place. The places between get the values between.
 */
to?: { "Amount": { of: "Intensity" | "Colour" | "Position" | { "Gobo": number } | { "Control": number } | { "Raw": number }, at: Real, } } | { "Colour": { red: Real, green: Real, blue: Real, } } | { "Position": { "Angles": { pan: Real, tilt: Real, } } } | { "Choice": { of: "Intensity" | "Colour" | "Position" | { "Gobo": number } | { "Control": number } | { "Raw": number }, is: "Open" | { "Gobo": { picture?: string, slot: number, } } | { "Shake": { picture?: string, slot: number, } } | { "Turn": "Stop" | "Clockwise" | "CounterClockwise" | "Index" } | { "Prism": { faces: number, } } | { "Flash": { kind: "Strobe" | "Pulse" | "RampUp" | "RampDown", random?: boolean, } } | { "Named": string }, 
/**
 * In percent, for a choice that has an amount.
 */
amount?: Real, } } | { "Palette": number } | { "PatchPalette": { kind: "Colour" | "Position", number: number, } } | { "Setting": { of: "Intensity" | "Colour" | "Position" | { "Gobo": number } | { "Control": number } | { "Raw": number }, setting: "Off" | { "Amount": number } | { "Step": number } | { "In": { step: number, amount: number, } }, } } | { "Raw": { channel: number, value: number, } } | { "Release": "Intensity" | "Colour" | "Position" | { "Gobo": number } | { "Control": number } | { "Raw": number } }, }>, fx?: Array<FxRow>, };

export type FxRow = { 
/**
 * The same number after a change: the FX goes on and does not start again. 0 in a new row.
 */
key?: number, on: Array<{ kind: "Stack" | "Cue" | "Fixture" | "Group" | "Input" | "Output" | "Page" | "Cell" | "Fx" | "Palette" | "Rule" | "Hand", id: number, 
/**
 * A part of a fixture: 0 is its own light, else 1 + the head, on a panel 1 + row x 1,024 + column. A
 * part of a group is its place in the order of the grid, from 1. `None`: all of it.
 */
part?: number, }>, 
/**
 * Places in `on` that it leaves out. The others keep their part of the picture.
 */
without?: Array<Ref>, fx: { "Own": Fx } | { "Stored": number } | "Off", };

export type Ref = { kind: "Stack" | "Cue" | "Fixture" | "Group" | "Input" | "Output" | "Page" | "Cell" | "Fx" | "Palette" | "Rule" | "Hand", id: number, 
/**
 * A part of a fixture: 0 is its own light, else 1 + the head, on a panel 1 + row x 1,024 + column. A
 * part of a group is its place in the order of the grid, from 1. `None`: all of it.
 */
part?: number, };

export type Fx = { 
/**
 * The lowest one first.
 */
layers: Array<Layer>, 
/**
 * What the picture sets. The other channels keep their values. A movement sets pan and tilt and needs no
 * name here.
 */
drives: Array<"Intensity" | "Colour" | "Position" | { "Gobo": number } | { "Control": number } | { "Raw": number }>, white: "Rgb" | "Rgbw" | "RgbwBrighter", 
/**
 * Rows and columns of its own. `None`: those of the group, of the fixture, or 1 line.
 */
grid?: { columns: number, rows: number, cells: Array<[Ref, number]>, }, };

export type Layer = { 
/**
 * The same number after a change, as [`FxRow::key`]. Each layer of an FX has another one.
 */
key: number, on: boolean, draws: "Colour" | { "Script": string } | { "Move": { shape: "Circle" | "Eight" | "Line" | "Line2" | "Diamond" | "Square" | "SquareChoppy" | "SquareTrue" | "Leaf", width: number, height: number, turn: number, spread: number, } }, 
/**
 * The settings of the script that he changed.
 */
settings: { [key in string]: string }, colours: Array<{ red: Real, green: Real, blue: Real, }>, invert: boolean, 
/**
 * The colour under the cells that are dark.
 */
background: { red: Real, green: Real, blue: Real, } | null, 
/**
 * In percent.
 */
level: Real, 
/**
 * The intensity that a dark light and a full light of the script get, in percent.
 */
least: Real, most: Real, join: "Normal" | "Mask" | "Add" | "Subtract", gives: "Colour" | "Brightness", 
/**
 * 1 is the speed of the script itself.
 */
speed: Real, follows: "Tempo" | "Seconds" | "Steps", order: "Loop" | "PingPong" | "Once" | "Random", back: boolean, 
/**
 * The length of 1 round. This time and those of `hold` and the fades are in beats, or in seconds when the
 * layer follows them.
 */
round: Real, fade_in: Real, hold: Real, fade_out: Real, turn: "None" | "Quarter" | "Half" | "ThreeQuarters", mirror: { horizontal: boolean, vertical: boolean, blend: "Flip" | "Max" | "Average" | "Add", }, 
/**
 * How far the picture moves to the right and down, in cells.
 */
x: number, y: number, on_beat: { effect: "Mirror" | "Invert" | "Blackout" | "Whiteout", selection: "Downbeat" | "Walk" | "Random", along: "Rows" | "Columns", } | null, };

export type CueEntry = { light: number, count: number, values: CueValues, };

export type CueValues = { intensity: Real | null, colour: CueColour | null, 
/**
 * The colour palette that gives the colour, in place of `colour`: its number, from 1
 * in the order the palettes were made (Q21). A new colour of the palette changes the cue.
 */
colour_palette: number | null, position: CuePosition | null, 
/**
 * The position palette that gives the position, in place of `position`: its number,
 * from 1 in the order the palettes were made (Q21). The palette holds the position of
 * each light. A new position of the palette changes the cue.
 */
position_palette: number | null, 
/**
 * The slot of each gobo wheel, wheel 1 first.
 */
gobos: [number | null, number | null, number | null], 
/**
 * The value of each control (ALL-FADERS), each amount in percent. A colour palette also gives
 * each part of the colour that it has and that is not here.
 */
controls?: Record<number, number | "Off" | { Step: number } | { In: { step: number, amount: number } }>, };

export type CueColour = { red: Real, green: Real, blue: Real, };

export type CuePosition = { pan: Real, tilt: Real, };

export type Real = number;

export type Percent = number;

export type Speed = "Half" | "Normal" | "Double";

export type PlayId = { slot: number, generation: number, };

export type Play = { play: PlayId, stack: number, priority: PriorityLevel, 
/**
 * The picture has the answer that the window needs: whether it waits for its Start.
 */
waits: boolean, 
/**
 * In beats, as the picture shows it.
 */
start: number, 
/**
 * The level of the fader of its cue stack: the picture shows it.
 */
level: number, 
/**
 * Each row of Go and Back, from the row of its cue stack, with its active cue and the
 * cue that Go starts next, counted from 1 as in the commands: the picture shows them
 * (A 58, A 146, A 147). A play of a cue stack with chase timing has none. Only a
 * picture has them: the tick sets them from the plan of the play when it publishes the
 * state ([`Plays::set_rows`]).
 */
rows: Array<{ stack: number, cue: number, next: number | null }>, 
/**
 * The cue of its cue stack that shows, counted from 1, also with chase timing. Only a picture has it,
 * as the rows.
 */
cue: number | null, 
/**
 * How long this cue still stays, in whole seconds or beats, as its cue stack counts: the next one comes by
 * itself then. `None` for a cue that waits for Go. Only a picture has it, as the rows.
 */
next_in: number | null, 
/**
 * This cue is still in its Fade in. Only a picture has it, as the rows.
 */
fades: boolean, };

export type PriorityLevel = "Low" | "Normal" | "High";

export type When = "Now" | "Beat" | "Bar";

export type Bpm = number;

export type Reading = { 
/**
 * The tempo in charge.
 */
bpm: number, 
/**
 * The internal feed's tempo.
 */
feed: Bpm, source: "Feed" | "OneTap" | "Tapped", 
/**
 * Where the tempo comes from now.
 */
from: "Number" | "Audio" | "VirtualDJ" | "Song", 
/**
 * False from the 4th tap in a regular tempo on, until the operator selects Automatic.
 */
automatic: boolean, 
/**
 * The taps that count for the end of Automatic: 0 to 3. They start again after 2 s with no tap.
 */
taps: number, 
/**
 * The Beat offset of the source Audio, in ms.
 */
beat_offset: number, bpm_state: "Confirmed" | "NotConfirmed" | "NoBeat", 
/**
 * Whether a launch with Start Beat or Bar waits for the beats of Audio while Audio is
 * the source.
 */
start_on_audio: boolean, 
/**
 * The BPM range of the source Audio.
 */
bpm_range: "From72To144" | "From100To200", 
/**
 * Where the grid is, in beats: a whole number is a beat, a multiple of four a bar.
 */
beat: number, 
/**
 * Beats elapsed since the engine started. A play's own beat is this less its start.
 */
elapsed: number, };

export type MixRules = { other_end: OtherEnd, };

export type OtherEnd = "Reveal" | "Stay";

export type Output = { rate: Rate, status: Status, counters: Counters, 
/**
 * It sends its test in place of the light of the show.
 */
testing: boolean, };

export type Status = "NotFound" | "Connecting" | "Running" | { "Reconnecting": { failures: number, } };

export type Counters = { accepted: number, dropped: number, failed: number, 
/**
 * Intervals more than [`OFF_BEAT`] away from the period.
 */
off_beat: number, };

export type Library = "NoFolder" | "Reading" | { "Read": { read: number, failed: number, } } | "CannotOpen";

export type ModeSize = { name: string, channels: number, };

export type ModeChannels = { name: string, channels: Array<NamedChannel>, 
/**
 * The grid the definition gives this mode, left out: the mode has no grid (#395).
 */
left_out: LeftOutLayout | null, };

export type LeftOutLayout = { width: number, height: number, heads: number, };

export type NamedChannel = { name: string, function: ChannelFunction, };

export type Asked = "Maker" | "Model";

export type Cell = { cell: number | null, count: number, stride: number, controls: Array<Control>, channels: Array<ChannelRule>, };

export type Control = { "Colour": { parts: Array<ColourPart>, } } | { "Position": { pan: Axis | null, tilt: Axis | null, degrees: Degrees | null, } } | { "Choice": { label: string, value: ControlValue, guarded: boolean, choices: Array<ChoiceItem>, } } | { "Level": { label: string, does: ChannelFunction, value: ControlValue, guarded: boolean, } };

export type ColourPart = { role: ChannelFunction, label: string, value: ControlValue, };

export type ControlValue = { "Byte": { channel: ChannelNumbers, } } | { "Word": { coarse: ChannelNumbers, fine: ChannelNumbers, } };

export type Axis = { value: ControlValue, travel: Band, beyond: Array<ChoiceItem>, };

export type Degrees = { pan: number, tilt: number, };

export type ChoiceItem = { label: string, low: number, high: number, byte: number, gobo: Gobo | null, band: Band | null, does: Does | null, };

export type Band = { low: number, high: number, sense: Sense, };

export type Sense = "Rising" | "Falling";

export type Does = "Open" | "Closed" | { "Strobe": { pace: Pace, } } | { "Colour": { colour: RangeColour, } } | { "Colours": { first: RangeColour, second: RangeColour, } } | { "Rotation": { turn: Turn, } } | { "Prism": { faces: number | null, } } | "PrismOff" | { "Gobo": { picture: string | null, shakes: boolean, } } | "LampOn" | "LampOff" | "Reset" | { "Runs": { direction: Direction, } };

export type RangeColour = { red: number, green: number, blue: number, };

export type Direction = "Up" | "Down";

export type Pace = "Unsaid" | { "Goes": { direction: Direction, } } | "Random" | { "Hertz": { from: number, to: number, } } | { "RandomGoes": { direction: Direction, } };

export type Turn = "Stop" | "Indexed" | { "Clockwise": { pace: Pace, } } | { "CounterClockwise": { pace: Pace, } };

export type ChannelRule = { channel: ChannelNumbers, name: string, function: ChannelFunction, 
/**
 * Its value when nothing sets it.
 */
rest: number, 
/**
 * Its value under Blackout.
 */
dark: number, change: Change, ties: Ties, follows: ChannelFollows, travel: Band, 
/**
 * The other half of its 16-bit pair.
 */
pair: ChannelNumbers | null, 
/**
 * The channel it acts on (a fine control, a dimmer of one emitter).
 */
acts_on: ChannelNumbers | null, 
/**
 * What each part of its values does, as its file names it, lowest first.
 */
ranges: Array<{ low: number, high: number, label: string }>, };

export type Change = "Fade" | "Jump";

export type Ties = "Latest" | "Highest";

export type ChannelFollows = { master: boolean, blackout: boolean, };

export type Problem = "NotText" | { "NotXml": string } | "Declarations" | { "TooLarge": { bytes: number, most: number, } } | { "WrongRoot": string } | { "Missing": string } | { "BadNumber": { what: string, text: string, } } | { "UnknownChannel": string } | { "DuplicateNumber": number } | { "SkippedNumber": number } | { "BackwardsRange": { min: number, max: number, } } | { "HeadPastEnd": { head: number, channel: number, channels: number, } } | { "ActsOnPastEnd": { channel: number, channels: number, } } | { "CellsShifted": { by: number, } } | { "LayoutTooSmall": { width: number, height: number, heads: number, } } | "NoMode" | { "NoModeKept": Array<Refused> };

export type Refused = { mode: string, 
/**
 * The line in the file, counted from 1.
 */
line: number, problem: Problem, };

export type FixtureKind = "ColorChanger" | "Dimmer" | "Effect" | "Fan" | "Flower" | "Hazer" | "Laser" | "LedBarBeams" | "LedBarPixels" | "MovingHead" | "Other" | "Scanner" | "Smoke" | "Strobe" | { "Unlisted": { name: string, } };

export type ChannelFunction = "Dimmer" | "Red" | "Green" | "Blue" | "White" | "Amber" | "Uv" | "Indigo" | "Lime" | "Cyan" | "Magenta" | "Yellow" | "Hue" | "Saturation" | "Lightness" | "Value" | "ColorTemperature" | "Pan" | "Tilt" | "Zoom" | "Focus" | "Iris" | "Frost" | "Gobo" | "ColorWheel" | "Strobe" | "Shutter" | "Prism" | "Speed" | "Effect" | "Control" | "NoFunction" | { "Other": { name: string, } };

export type Project = { 
/**
 * The outputs, by number. `None` where none is set.
 */
outputs: Array<ProjectOutput | null>, };

export type ProjectOutput = { "Kind": { kind: OutputKind, universes: Array<number>, } } | { "Attached": { universes: Array<number>, } };

export type Target = { "Light": { light: number, } } | { "Fixture": { fixture: number, } } | { "Group": { group: string, } } | { "Members": { members: Array<Member>, } };

export type Patched = { 
/**
 * Its id, from 1. Kept while it is patched.
 */
fixture: number, 
/**
 * The number that the operator sees and sets.
 */
number: number, name: string, maker: string, model: string, mode: string, 
/**
 * Its first channel.
 */
universe: number, address: number, channels: number, 
/**
 * The runs of its channels over the full space, counted from 0: the first one of each, and
 * how many. A pixel panel can leave the end of a universe free.
 */
runs: Array<ChannelRun>, 
/**
 * Its lights, numbered from `first` (counted from 1).
 */
first: number, lights: number, 
/**
 * The grid of its heads, `None` for a fixture without heads or a definition that
 * gives none that fits. Its heads are its last lights, row by row.
 */
layout: Layout | null, 
/**
 * What a pixel panel is. `None` for each other fixture.
 */
panel: Panel | null, options: FixtureOptions, };

export type Pixels = number;

export type Naming = "Group" | "Number" | "Keep";

export type NewFixture = { "Type": { maker: string, model: string, mode: string, } } | { "Panel": Panel } | { "CopyOf": number[] } | { "MoveOf": number[] };

export type MadeType = { id: number, name: string, 
/**
 * The kind that follows from its channels, as the library names it: "Moving Head".
 */
kind: string, channels: Array<MadeChannel>, };

export type MadeChannel = { does: Work, name?: string, };

export type Work = "NotUsed" | "Dimmer" | "Strobe" | "Red" | "Green" | "Blue" | "White" | "Amber" | "Uv" | "Lime" | "Cyan" | "Magenta" | "Yellow" | "ColourWheel" | "Pan" | "PanFine" | "Tilt" | "TiltFine" | "Speed" | "Gobo" | "Prism" | "Focus" | "Zoom" | "Iris" | "Frost" | "Program" | "Haze" | "Control" | "Unknown";

export type Panel = { columns: Pixels, rows: Pixels, color: PixelOrder, wiring: Wiring, };

export type PixelOrder = "Rgb" | "Grb" | "Bgr" | "Rgbw" | "Grbw";

export type Wiring = { corner: Corner, wire: Wire, along: Along, split: Split, };

export type Corner = "TopLeft" | "TopRight" | "BottomLeft" | "BottomRight";

export type Wire = "Zigzag" | "Snake";

export type Along = "Rows" | "Columns";

export type Split = "Fill" | "FullPixels" | "FullRows";

export type ChannelRun = { start: number, count: number, };

export type HeldGroup = { group: string, 
/**
 * As a light with the number 0, which pans 540 and tilts 270 degrees.
 */
held: HeldLight, };

export type Layout = { width: number, height: number, };

export type FixtureOptions = { 
/**
 * The Grand Master does not scale its channels.
 */
exclude_grand_master: boolean, 
/**
 * Blackout does not set its channels to dark, but it turns off each laser.
 */
exclude_blackout: boolean, 
/**
 * The home value of a channel replaces the value at rest of its definition.
 */
home: Array<Home>, 
/**
 * The pan limits in degrees: a pan outside them goes out as the limit. `None` is the
 * full travel of its definition.
 */
pan: Limits | null, 
/**
 * The tilt limits in degrees, as `pan`.
 */
tilt: Limits | null, 
/**
 * The curve that changes the intensity of its lights before their channels take it
 * (A 12).
 */
dimmer_curve: DimmerCurve, 
/**
 * The highest intensity of its lights at the output, in percent: 0 to 100.
 */
maximum_intensity: number, };

export type Home = { 
/**
 * Its channel in the mode, counted from 1.
 */
channel: number, value: number, };

export type Limits = { min: number, max: number, };

export type DimmerCurve = "Linear" | "SquareLaw";

export type Member = { "Light": { light: number, } } | { "Fixture": { fixture: number, } };

export type GridCell = [number, number];

export type Button = { 
/**
 * The id of its cell.
 */
id: number, stack: number, page: number, cell: GridCell, columns: number, rows: number, press: Press, held: HeldPress, playback: Playback, 
/**
 * When a press that starts the cue stack plays it: at once, or on the next beat or
 * bar of the tempo (A 134).
 */
start: When, };

export type Press = "Hybrid" | "Toggle" | "Flash" | "Go";

export type HeldPress = "AtOnce" | "FadeTimes";

export type Playback = "Button" | "Fader";

export type Grid = { columns: number, rows: number, 
/**
 * The cell of each member, in the order of the members. No two members share a cell.
 */
cells: Array<GridCell>, };

export type Grouped = { 
/**
 * It stays with another name, and no other group gets it.
 */
id: number, name: string, 
/**
 * In the order they were set.
 */
members: Array<Member>, 
/**
 * A new group is a list: a grid of one row, its members in their order.
 */
grid: Grid, };

export type GroupMaster = { group: string, level: number, };

export type ColourPalette = { name: string, colour: Rgb, light?: Rgb, };

export type PositionPalette = { name: string, 
/**
 * The mean of the positions that it holds, for its picture.
 */
at: Position, };

export type ShowFile = "None" | "Kept" | "Saving" | "NotSaved" | "Gone" | { "LeftAlone": { why: Unopened, } };

export type Unopened = "CannotRead" | "OldFormat" | { "Broken": { line: number, column: number, } } | { "Taken": { fixture: number, } } | { "Thing": { kind: "Stack" | "Cue" | "Fixture" | "Group" | "Input" | "Output" | "Page" | "Cell" | "Fx" | "Palette" | "Rule" | "Hand", id: number, 
/**
 * Empty when the file has no name for it.
 */
name: string, 
/**
 * The cue stack of a cue. `None` for a cue stack, and when the file does not have it.
 */
stack: { id: number, name: string, } | null, field: string, } } | { "StackTaken": { stack: number, } } | { "Refused": { reason: Refusal, } };

export type Waveform = { 
/**
 * The number of peaks in 1 s.
 */
rate: number, 
/**
 * The peaks from the start of the song. 255 is the highest peak of the song.
 */
peaks: Array<number>, 
/**
 * In the order of their start.
 */
bars: Array<BarStems>, };

export type SongLight = { 
/**
 * The colour that most fixtures have, while at least half of the fixtures give light.
 */
most: [number, number, number] | null, 
/**
 * The next colour, or the first one while fewer fixtures give light.
 */
few: [number, number, number] | null, };

export type BarStems = { 
/**
 * The start of the bar in ms from the start of the song.
 */
start: number, 
/**
 * Kick, bass, instruments, vocal and hihat: 255 is the level 1.
 */
levels: [number, number, number, number, number], };

export type Body = { fixture: number, form: Form, 
/**
 * How many heads give light.
 */
heads: number, 
/**
 * The columns of a fixture whose heads are the pixels of a grid, row by row.
 */
columns: number | null, 
/**
 * What the file does not say, so the desk assumes it.
 */
estimates: Array<Estimate>, 
/**
 * The picture of each gobo that has one.
 */
gobos: Array<GoboPicture>, };

export type Form = "Hazer" | "Panel" | "Mover" | "Bar" | "Lamp" | "Plain";

export type Estimate = "Size" | "Beam" | "Travel" | "Flash";

export type StageLight = { fixture: number, 
/**
 * Red, green and blue of each head, with its level.
 */
rgb: Array<number>, 
/**
 * The intensity of the brightest head, from 0 to 100. `None`: it gives no light.
 */
percent: number | null, 
/**
 * Where each head points and how its beam looks. A `Panel` has one for all its pixels.
 */
heads: Array<Aim>, 
/**
 * How much fog or haze comes out, from 0 to 255. `None`: it makes none.
 */
haze: number | null, };

export type Aim = { 
/**
 * Degrees from the middle.
 */
pan: number, 
/**
 * Degrees from the middle.
 */
tilt: number, 
/**
 * Degrees from one side of the beam to the other.
 */
width: number, 
/**
 * The gobo in the beam. `None`: open.
 */
gobo: Gobo | null, 
/**
 * The turns of the gobo in 1000 seconds: more than 0 is clockwise.
 */
spin: number, 
/**
 * Where the focus is, from 0 to 100. `None`: it has no focus.
 */
focus: number | null, 
/**
 * The beams that a prism makes. 0: no prism.
 */
facets: number, 
/**
 * The flashes in 1000 seconds. 0: it does not flash.
 */
flash: number, 
/**
 * How far the iris is open, from 0 to 100. 100: it has no iris.
 */
iris: number, 
/**
 * How soft a frost makes the edge of the beam, from 0 to 100: the larger one of 2 frosts.
 */
soft: number, };

export type GoboPicture = { gobo: Gobo, picture: string, };

export const API_VERSION = 100;

export const CLOSE_STOPPED = 1001;

export const BASIC_COLOURS = [
  { name: "Red", colour: { red: 65535, green: 0, blue: 0 } },
  { name: "Orange", colour: { red: 65535, green: 23593, blue: 0 } },
  { name: "Amber", colour: { red: 65535, green: 41942, blue: 6553 } },
  { name: "Warm white", colour: { red: 65535, green: 58195, blue: 47185 } },
  { name: "White", colour: { red: 65535, green: 65535, blue: 65535 } },
  { name: "Cyan", colour: { red: 0, green: 65535, blue: 65535 } },
  { name: "Blue", colour: { red: 0, green: 0, blue: 65535 } },
  { name: "Green", colour: { red: 0, green: 65535, blue: 0 } },
  { name: "Magenta", colour: { red: 65535, green: 3277, blue: 51838 } },
  { name: "Violet", colour: { red: 36044, green: 6553, blue: 65535 } },
] as const;

export const SCRIPTS = {
  audioaurora: "Aurora",
  audiobands: "Bands",
  audiobandsmatrix: "Band columns",
  audiobarcode: "Barcode",
  audiobasslaser: "Bass laser",
  audiobeatcolors: "Beat colours",
  audiobladepower: "Light blade",
  audiobleep: "Sound trace",
  audioblocks: "Blocks",
  audioblurz: "Soft spots",
  audiobpmbar: "Beat bar",
  audiobuildup: "Buildup",
  audiocellular: "Cells",
  audiochaser: "Chaser",
  audioconcentric: "Rings",
  audiocrawler: "Crawler",
  audiodigitalrain: "Digital rain",
  audiodjlight: "DJ light",
  audioenergy: "Energy",
  audioenergy2: "Energy 2",
  audioequalizer: "Equalizer",
  audioequalizer2d: "Equalizer 2D",
  audiofilter: "Loudness",
  audiofire: "Fire",
  audiofireworks: "Fireworks",
  audioflame: "Flame",
  audioflowfield: "Flow",
  audiogameoflife: "Game of life",
  audioglitch: "Glitch",
  audioglitch2: "Glitch 2",
  audiogravimeter: "Gravity meter",
  audiohierarchy: "Bass, mid, high",
  audiohueshift: "Hue shift",
  audiolava: "Lava lamp",
  audiomagnitude: "Loudness gradient",
  audiomarching: "Marching",
  audiomelt: "Melt",
  audiomeltsparkle: "Melt and sparkle",
  audiomulticolorbar: "Colour bar",
  audionoise: "Coloured noise",
  audiopitchspectrum: "Pitch",
  audioplasma: "Music plasma",
  audiopower: "Bass and sparks",
  audiopuddles: "Puddles",
  audioreaction: "Coral",
  audioreactor: "Reactor",
  audioscan: "Scan",
  audioscanflare: "Scan and flare",
  audioscanmulti: "Triple scan",
  audioshockwave: "Shockwave",
  audioshot: "Shots",
  audiosmoke: "Smoke",
  audiosoap: "Soap",
  audiospectralblocks: "Spectrum blocks",
  audiospectrum: "Spectrum",
  audiosplittower: "Split towers",
  audiospotlight: "Spotlights",
  audiostrobe: "Music strobe",
  audiotunnel: "Tunnel",
  audiovortex: "Vortex",
  audiovumeter: "Level meter",
  audiowater: "Water",
  audiowaterfall: "Waterfall",
  huefade: "Colour fade",
  huegradient: "Gradient",
  huemetro: "Metronome",
  huepixels: "Pixels",
  huerainbow: "Rainbow lines",
  huerandomflash: "Random flash",
  huesinglecolor: "Solid colour",
  shapechase: "Chase",
  shapenoise: "Noise",
  shapeplasma: "Plasma",
  shapepulse: "Pulse",
  shaperainbow: "Rainbow",
  shapesparkle: "Sparkle",
  shapestrobe: "Strobe",
  shapewave: "Wave",
} as const;

export const MOVEMENTS = {
  "Circle": "Circle",
  "Eight": "Eight",
  "Line": "Line",
  "Diagonal line": "Line2",
  "Diamond": "Diamond",
  "Square": "Square",
  "Square, stepped": "SquareChoppy",
  "Square, corners": "SquareTrue",
  "Leaf": "Leaf",
} as const;

export const LIMITS = {
  angle: [-1800,1800],
  art_net_universe: [0,32767],
  beat_offset: [-200,200],
  coordinate: [-100000,100000],
  fixture_number: [1,4294967295],
  fx_offset: [-2147483648,2147483647],
  grid_cells: 65535,
  haze: [0,100],
  layout_columns: [6,16],
  layout_rows: [4,12],
  name_bytes: 128,
  report_period: [1,1000],
  room_side: [1000,100000],
  seconds: [0,429496],
  song_time: [0,4294967295],
  strip_length: [1,100000],
  strip_row_spacing: [0,100000],
  strip_segments: [1,65535],
  tempo: [30,300],
  thing_size: [10,100000],
  truss_least: 500,
} as const;

export const LAYOUTS = ["Show","Programmer","Patch","Outputs","Stage","Song","Engine"] as const;

export const JOIN_HIDES = {
  Normal: true,
  Mask: false,
  Add: false,
  Subtract: false,
} as const;

export const VALUES = {
  BpmRange: ["From72To144","From100To200"],
  BpmState: ["Confirmed","NotConfirmed","NoBeat"],
  ChaseOrder: ["Loop","OneTime","PingPong","Random"],
  Color: ["Rgb","Rgbw"],
  DimmerCurve: ["Linear","SquareLaw"],
  HeldPress: ["AtOnce","FadeTimes"],
  InputState: ["Off","Lost","Asked","Refused","Silent","Sound"],
  Playback: ["Button","Fader"],
  Press: ["Hybrid","Toggle","Flash","Go"],
  PriorityLevel: ["Low","Normal","High"],
  RecordOption: ["ChangedAttributes","TouchedFixtures","FullOutput"],
  Source: ["Feed","OneTap","Tapped"],
  Speed: ["Half","Normal","Double"],
  StackTiming: ["Chase","Cue"],
  TempoSource: ["Number","Audio","VirtualDJ","Song"],
  TimeUnit: ["Seconds","Beats"],
  When: ["Now","Beat","Bar"],
  Wire: ["Zigzag","Snake"],
  Split: ["Fill","FullPixels","FullRows"],
  PixelOrder: ["Rgb","Grb","Bgr","Rgbw","Grbw"],
  Corner: ["TopLeft","TopRight","BottomLeft","BottomRight"],
  Along: ["Rows","Columns"],
} as const;
