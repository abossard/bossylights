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
// ViewHead, Cover, LayoutButton, SelectionButton, PaletteButton and LivePicture are parts of the desk and not controls, so they are not in the table: the name of a view at the top of its pane, the cover of Arrange on a view,
// the button of one layout in the bar, of one group or fixture and of one palette (each a Button with props), and the light of one fixture as it is now.
import "./kit.css";

export { Block, type BlockProps } from "./Block.tsx";
export { Button, type ButtonProps, type ToggleMark, type ToggleState } from "./Button.tsx";
export { Cover } from "./Cover.tsx";
export { Fader } from "./Fader.tsx";
export { Field, type FieldProps } from "./Field.tsx";
export { Handle } from "./Handle.tsx";
export { Item, type ItemKind, type ItemProps } from "./Item.tsx";
export { LayoutButton } from "./LayoutButton.tsx";
export { LivePicture } from "./LivePicture.tsx";
export { PaletteButton } from "./PaletteButton.tsx";
export { Disc, named, Picker, type PickerKind, type PickOption } from "./Picker.tsx";
export { Preview, type PreviewProps } from "./Preview.tsx";
export { SelectionButton } from "./SelectionButton.tsx";
export { Status, type StatusFill, type StatusKind, type StatusProps } from "./Status.tsx";
export { ViewHead } from "./ViewHead.tsx";
export { XY, type XYKind } from "./XY.tsx";
export { COLOURS, offWith, ownLook, type Colour, type Off, type OwnColour, type Pressable, type Signal, type Standing } from "./common.ts";
