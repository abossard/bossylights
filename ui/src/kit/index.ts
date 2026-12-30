// The kit: ten primitives, named by what they are for (issue #102). Every control of the behaviour table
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
// | Item      | a thing where it lives: pick it, open it  | row, tile, cell, entry, chip, strip     |
// | Block     | a thing placed in time or on a grid       | bar, frame                              |
// | Handle    | the edge of a thing: only dragged         | edge, corner                            |
// | Preview   | see it before it plays. Never pressed     | matrix                                  |
//
// View, Row, Stack, List, ListRow, Found, Cells, Cell, Reading, Meter, Facts, Form and Note are the parts that a view is built from (Layout.tsx, layout.css): only they place things. `DeskContext` gives them, and each control in them, what they ask the desk.
// Confirm is a Button that does its work at the second press. Fold is the heading of a part that opens in a long list. InPlace is a text that turns into a Field.
//
// Cover, LayoutButton, SelectionButton, PaletteButton, LivePicture, LivePictures, LiveRoom and FxPreview are parts of the desk and not controls, so they are not in the table: the cover of Arrange on a view,
// the button of one layout in the bar, of one group or fixture and of one palette (each a Button with props), the light of one fixture and of a rig as it is now, the rig in a room, and the picture that an FX draws now.
import "./kit.css";
import "./layout.css";
import "./fx-preview.css";

export { isDoubleClick } from "./asking.ts";
export { Block, type BlockProps } from "./Block.tsx";
export { Button, type ButtonProps, type ToggleMark, type ToggleState } from "./Button.tsx";
export { Confirm } from "./Confirm.tsx";
export { Cover } from "./Cover.tsx";
export { DeskContext, type Desk } from "./desk.ts";
export { type DragEnds, dragHandlers } from "./dragging.ts";
export { Fader } from "./Fader.tsx";
export { Field, type FieldProps } from "./Field.tsx";
export { Fold } from "./Fold.tsx";
export { FxPreview } from "./FxPreview.tsx";
export { Handle } from "./Handle.tsx";
export { InPlace, type InPlaceProps } from "./InPlace.tsx";
export { Item, type ItemKind, type ItemProps } from "./Item.tsx";
export { Cell, Cells, Facts, Form, Found, List, ListRow, Meter, Note, Reading, Row, Stack, View } from "./Layout.tsx";
export { LayoutButton } from "./LayoutButton.tsx";
export { LivePicture, LivePictures } from "./LivePicture.tsx";
export { type Held, LiveRoom, type LiveRoomKeys } from "./LiveRoom.tsx";
export { type Asked, type Hand, type HandEvent, handKey, handStep, type RoomAxis, type RoomPart, type RoomPoint, samePart, WATCHING } from "./machines.ts";
export { rangeFault, readNumber } from "./number.ts";
export { PaletteButton } from "./PaletteButton.tsx";
export { Disc, named, Picker, type PickerKind, type PickOption } from "./Picker.tsx";
export { Preview, type PreviewProps } from "./Preview.tsx";
export { SelectionButton } from "./SelectionButton.tsx";
export { Status, type StatusFill, type StatusKind, type StatusProps } from "./Status.tsx";
export { XY, type XYKind } from "./XY.tsx";
export { keepInStrip, keepPlace, keepRoomy } from "./strip.ts";
export { COLOURS, colourAt, spotOf, type PercentColour, offWith, ownLook, saidOnce, type Colour, type Off, type OwnColour, type Pressable, type Signal, type Standing } from "./common.ts";
export { Gobo } from "./Gobo.tsx";
