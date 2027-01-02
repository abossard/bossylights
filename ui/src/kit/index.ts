// The kit: the primitives, named by what they are for (issue #102). Every control of the behaviour table
// is one of them with props, or a few of them together. Each is a view: props in, a gesture out. None imports the engine.
//
// | primitive | is for                                    | kinds                                   |
// |-----------|-------------------------------------------|-----------------------------------------|
// | Button    | do it, or switch it                       | action, toggle                          |
// | Fader     | set one value                             |                                         |
// | XY        | set two values at once                    | position, colour                        |
// | Picker    | choose one of a few                       | tabs, segments, cards, pictures, list   |
// | Field     | give a value in words or in steps         | text, search, steps                     |
// | Status    | read a state. Never pressed               | lamp, pill, flag, value                 |
//
// Stack and Note are the parts that a view is built from (Layout.tsx, layout.css). `DeskContext` gives them, and each control in them, what they ask the desk.
// Confirm is a Button that does its work at the second press. Fold is the heading of a part that opens in a long list. InPlace is a text that turns into a Field. Name is a name that keeps the number at its end.
// LiveRoom is the rig in a room. Facts are names with values, in a list or a table, and Opens is a line that opens such a panel.
// Notice is an error or a notice: the thing, what is wrong, its facts and the button that corrects it. Empty is an empty widget: its buttons and some words.
import "./kit.css";
import "./layout.css";

export { isDoubleClick } from "./asking.ts";
export { Button, type ButtonProps, type ToggleMark, type ToggleState } from "./Button.tsx";
export { Confirm, CONFIRM } from "./Confirm.tsx";
export { DeskContext, type Desk } from "./desk.ts";
export { Empty } from "./Empty.tsx";
export { type DragEnds, dragHandlers } from "./dragging.ts";
export { type Fact, Facts, Opens } from "./Facts.tsx";
export { Fader } from "./Fader.tsx";
export { Field, type FieldProps } from "./Field.tsx";
export { Fold } from "./Fold.tsx";
export { InPlace, type InPlaceProps } from "./InPlace.tsx";
export { Name } from "./Name.tsx";
export { Note, Stack } from "./Layout.tsx";
export { Notice } from "./Notice.tsx";
export { type Held, LiveRoom, type LiveRoomKeys } from "./LiveRoom.tsx";
export { type RoomAxis, type RoomPart, type RoomPoint, samePart } from "./machines.ts";
export { rangeFault, readNumber } from "./number.ts";
export { along, calm } from "./playing.ts";
export { Disc, named, Picker, type PickerKind, type PickOption } from "./Picker.tsx";
export { Status, type StatusFill, type StatusKind, type StatusProps } from "./Status.tsx";
export { XY, type XYKind } from "./XY.tsx";
export { keepInStrip } from "./strip.ts";
export { colourAt, keyStep, spotOf, type PercentColour, offWith, ownLook, saidOnce, selectAll, type Colour, type Off, type OwnColour, type Pressable, type Signal } from "./common.ts";
export { Gobo } from "./Gobo.tsx";
export { HiddenSelected } from "./HiddenSelected.tsx";
