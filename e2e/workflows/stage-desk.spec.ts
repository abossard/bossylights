import type { Locator } from "@playwright/test";
import { query, send } from "../api";
import { type Lit, litAt } from "../delta";
import { actionOf, drag, middleOf, openDesk, widgetOf } from "../desk";
import { expect, test } from "../engine";
import { afterEngine } from "../settled";

const OUTPUT = 12;
/** The fixtures of the garage rig, by hand from the show file. */
const [MOVER, UV, BALL, STROBE, MATRIX] = [1, 3, 4, 5, 6];
// The Mover is at 1/1: its dimmers are the channels 6 and 14, and its Color macro, the channel 21, rests at 5.
const FULL: Lit = { "1/1": 128, "1/3": 128, "1/6": 255, "1/14": 255, "1/19": 255, "1/21": 5, "1/31": 128, "1/33": 96 };

/** Where the beam of the Mover meets the level `height`, as X and Z in mm. It pans 540 and tilts 190 degrees on the channels 1 to 4, turns 0.44 m from its mounting point, and pans before it tilts, as the picture draws it. */
function beamAt({ at, turn }: { at: readonly number[]; turn: readonly number[] }, lit: Lit, height: number): [x: number, z: number] | undefined {
  const angle = (channel: number, travel: number) => (((lit[`1/${channel}`] ?? 0) * 256 + (lit[`1/${channel + 1}`] ?? 0)) / 65535 - 0.5) * travel * (Math.PI / 180);
  const [pan, tilt] = [angle(1, 540), angle(3, 190)];
  type Three = [number, number, number];
  const around = (axis: 0 | 1 | 2, by: number, from: Three): Three => {
    const [one, other] = [(axis + 1) % 3, (axis + 2) % 3] as [number, number];
    const to: Three = [...from];
    to[one] = from[one]! * Math.cos(by) - from[other]! * Math.sin(by);
    to[other] = from[one]! * Math.sin(by) + from[other]! * Math.cos(by);
    return to;
  };
  const inRoom = (way: Three) => [2, 0, 1].reduce((now, axis) => around(axis as 0 | 1 | 2, ((turn[axis]! / 10) * Math.PI) / 180, now), way);
  const [pivot, way] = [inRoom([0, 440, 0]), inRoom(around(1, pan, around(0, tilt, [0, 1, 0])))];
  const start = [0, 1, 2].map((axis) => at[axis]! + pivot[axis]!) as Three;
  const long = (height - start[1]) / way[1];
  return long > 0 ? [start[0] + way[0] * long, start[2] + way[2] * long] : undefined;
}

// The layout Stage of the new window:
// - region "Stage fixtures": the list "Fixtures" with an option for each fixture, the button "Add all to the stage" for those that are not on the stage, and the buttons of the groups;
// - region "Stage": the picture of the room, with the choice "View" and the name of each fixture that is on the stage;
// - region "Stage details": the fields of the selected fixtures, or those of the room.
// No edit of the room changes a DMX value. Point, Fan and Home change the pan and the tilt.
test("the layout Stage: the operator puts the fixtures in the room, moves and turns them, spaces them evenly, sets the size of the panel and of the room, and the DMX values stay", async ({ page, engine: ENGINE, network }) => {
  const device = await network.plug("Strip");
  expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: [1], rate: null } })).toBe("Accepted");
  expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture: MOVER } }, intensity: 65535 } })).toHaveProperty("Grabbed");
  const roomOf = async () => (await query(ENGINE)).room;
  const placeOf = async (id: number) => (await roomOf()).places.find(({ fixture }) => fixture === id)!;
  const expectOutput = (why: string) => afterEngine(() => litAt(ENGINE, OUTPUT, [1]), why).toEqual({ first: 1, full: true, lit: FULL });

  await openDesk(page, ENGINE, "Stage");
  const [list, room, details] = ["Stage fixtures", "Stage", "Stage details"].map((name) => widgetOf(page, name)) as [Locator, Locator, Locator];
  const option = (name: string) => list.getByRole("option", { name, exact: true });
  const nameIn = (name: string) => room.getByText(name, { exact: true });
  const fill = async (label: string, text: string) => {
    const field = details.getByRole("textbox", { name: label, exact: true });
    await field.fill(text);
    await field.press("Enter");
  };
  await expectOutput("before the first press");

  // The list shows the number of the patch, and the search finds a fixture by it.
  expect(await send(ENGINE, { SetNumbers: { fixtures: [MOVER], first: 501 } })).toBe("Accepted");
  await expect(option("Mover")).toContainText("No. 501");
  const search = list.getByRole("searchbox", { name: "Search the stage fixtures" });
  await search.fill("501");
  await expect(list.getByRole("option")).toHaveText(["MoverNo. 501"]);
  await search.fill("");

  // A drag from the list puts a fixture where the pointer is. The others stay in the list "Not on the stage yet".
  await expect(nameIn("Mover")).toHaveCount(0);
  const middle = await middleOf(room.getByRole("img", { name: "3D", exact: true }));
  await drag(page, await middleOf(option("Mover")), { x: middle.x, y: middle.y + 60 });
  await afterEngine(async () => (await placeOf(MOVER)).own, "the drag gives the Mover its place").toBe(true);
  await expect(nameIn("Mover")).toBeVisible();
  expect((await placeOf(BALL)).own, "the Ball has no place yet").toBe(false);

  // He adds a truss. Add all to the stage puts each other fixture where its kind belongs: the Ball, which moves, on the truss, and the others on the floor. Then he hangs the Mover on the truss, and the list shows it there.
  await details.getByRole("button", { name: "Clear selection", exact: true }).click();
  await details.getByRole("button", { name: "Add truss", exact: true }).click();
  await fill("Height of Truss 1", "3 m");
  await fill("Truss 1 from the back wall", "0.5 m");
  const [left, , back] = (await roomOf()).size.sides;
  const truss = { truss: 1, height: 3000, z: back + 500 };
  await afterEngine(async () => (await roomOf()).trusses, "the truss").toEqual([truss]);
  await list.getByRole("button", { name: "Add all to the stage", exact: true }).click();
  await afterEngine(async () => (await roomOf()).places.filter(({ fixture }) => fixture !== MOVER).map(({ fixture, on, own }) => [fixture, own, on]), "Add all to the stage").toEqual([2, 3, 4, 5, 6, 7, 8, 9].map((id) => [id, true, id === BALL ? { Truss: 1 } : "Floor"]));
  await option("Ball").click();
  await details.getByRole("button", { name: "Floor", exact: true }).click();
  await option("Mover").click();
  await details.getByRole("button", { name: "Truss 1", exact: true }).click();
  await fill("From the left wall", "1 m");
  await afterEngine(async () => placeOf(MOVER), "the Mover hangs on the truss").toMatchObject({ at: [left + 1000, truss.height, truss.z], turn: [0, 0, 1800], on: { Truss: 1 } });
  await expect(list.getByRole("region", { name: "Truss 1", exact: true }).getByRole("option")).toHaveText(/Mover/);

  // A drag in the picture moves it along the truss, and stops at its end. A drag down puts it on the back wall or the floor. Undo takes each one back.
  const before = await placeOf(MOVER);
  const from = await middleOf(nameIn("Mover"));
  // Its name is 12 px over the place where it hangs, and its body is under this place.
  // Escape during a drag puts it back, and it stays selected.
  await drag(page, { x: from.x, y: from.y + 22 }, { x: from.x + 80, y: from.y + 22 }, () => page.keyboard.press("Escape"));
  await afterEngine(async () => placeOf(MOVER), "Escape takes the drag back").toEqual(before);
  await expect(option("Mover")).toHaveAttribute("aria-selected", "true");
  for (const [to, sees, after] of [
    [{ x: from.x + 80, y: from.y + 22 }, "along the truss", async () => { const { at, on } = await placeOf(MOVER); return at[0] > before.at[0] && at[1] === truss.height && JSON.stringify(on) === JSON.stringify({ Truss: 1 }); }],
    [{ x: from.x + 80, y: from.y + 142 }, "to the back wall", async () => { const { at, on, turn } = await placeOf(MOVER); return on === "Back" && at[2] === back && at[1] < truss.height && turn[0] === 900; }],
  ] as const) {
    await drag(page, { x: from.x, y: from.y + 22 }, to);
    await afterEngine(after, `the drag moves the Mover ${sees}`).toBe(true);
    await page.keyboard.press("Meta+z");
    await afterEngine(async () => placeOf(MOVER), `Undo takes the drag ${sees} back`).toEqual(before);
  }

  // He turns it, and spaces 3 lamps evenly.
  await fill("Turn", "45");
  await afterEngine(async () => (await placeOf(MOVER)).turn, "the Mover is turned").toEqual([0, 450, 1800]);
  const across = async (id: number, text: string) => { await option((await query(ENGINE)).patch.find(({ fixture }) => fixture === id)!.name).click(); await fill("From the left wall", text); };
  await across(BALL, "1 m");
  await across(UV, "1.2 m");
  await across(STROBE, "4 m");
  await option("Ball").click({ modifiers: ["Meta"] });
  await option("UV wash").click({ modifiers: ["Meta"] });
  await actionOf(page, "Space evenly").click();
  await afterEngine(async () => (await placeOf(UV)).at[0] - (await placeOf(BALL)).at[0], "the UV wash is in the middle between the Ball and the Strobe").toBe(1500);

  // All lamps on the floor, also the hazer that he did not select, get the same distance over the full floor.
  await details.getByRole("button", { name: "Space all fixtures on the floor evenly", exact: true }).click();
  await afterEngine(async () => {
    const across = (await roomOf()).places.filter(({ on, sort }) => on === "Floor" && sort !== "Strip" && sort !== "Panel").map(({ at }) => at[0]).sort((one, other) => one - other);
    return [across.length, new Set(across.slice(1).map((x, at) => Math.round((x - across[at]!) / 10))).size];
  }, "the 4 lamps on the floor have 1 distance").toEqual([4, 1]);
  await page.keyboard.press("Meta+z");

  // From above a drag goes over the floor, and the height stays. A drag beside all fixtures selects those in the frame.
  await room.getByRole("radio", { name: "Above", exact: true }).click();
  const [lamp, there] = [await placeOf(UV), await middleOf(nameIn("UV wash"))];
  await drag(page, { x: there.x, y: there.y - 12 }, { x: there.x + 40, y: there.y + 48 });
  await afterEngine(async () => { const { at } = await placeOf(UV); return [at[0] > lamp.at[0], at[1] === lamp.at[1], at[2] > lamp.at[2]]; }, "the drag from above moves the UV wash to the right and to the front").toEqual([true, true, true]);
  await expect(nameIn("UV wash")).toBeVisible();
  const box = (await room.getByRole("img", { name: "3D", exact: true }).boundingBox())!;
  await drag(page, { x: box.x + 4, y: box.y + 4 }, { x: box.x + box.width - 4, y: box.y + box.height - 4 });
  await expect(list.getByRole("option", { selected: true }), "the frame is around all fixtures").toHaveCount(9);

  // The room shows the light of the output: the picture changes when the Mover goes dark, and is the same again when it is back at full.
  const shot = () => room.getByRole("img", { name: "3D", exact: true }).screenshot();
  const moverTo = (intensity: number) => send(ENGINE, { SetIntensity: { target: { Fixture: { fixture: MOVER } }, intensity } });
  const lit = await shot();
  await moverTo(0);
  await expect.poll(async () => (await shot()).equals(lit), "the room shows no light of the Mover").toBe(false);
  await moverTo(65535);
  await expect.poll(async () => (await shot()).equals(lit), "the room shows the light of the Mover again").toBe(true);

  // All selects each fixture that gives light. New group makes a group with no fixtures yet, as in the Programmer.
  await list.getByRole("button", { name: "All", exact: true }).click();
  await expect(list.getByRole("option", { selected: true })).toHaveCount(8);
  await list.getByRole("button", { name: "New group", exact: true }).click();
  await afterEngine(async () => (await query(ENGINE)).groups.at(-1)?.members, "the new group").toEqual([]);
  await option("Mover").click();

  // The size of the panel, and of the room with a booth in it.
  await option("LED Matrix line 1").click();
  await fill("Width", "3 m");
  await fill("Height of the panel", "0.5 m");
  await afterEngine(async () => { const form = (await roomOf()).shapes.find(({ fixture }) => fixture === MATRIX)!; return [form.length, form.width + (form.rows - 1) * form.row_step]; }, "the size of the panel").toEqual([3000, 500]);
  await details.getByRole("button", { name: "Clear selection", exact: true }).click();
  await fill("Width", "5 m");
  await details.getByRole("button", { name: "Add booth", exact: true }).click();
  await fill("Width of Booth 1", "1.5 m");
  await afterEngine(async () => { const { size: { sides }, things } = await roomOf(); return [sides[1] - sides[0], things.map(({ kind, size }) => [kind, size[0]])]; }, "the room and its booth").toEqual([5000, [["Booth", 1500]]]);

  // No fixture is outside the smaller room.
  const outside = async () => { const { places, size: { sides: [west, east, rear, near], height } } = await roomOf(); return places.filter(({ own, at: [x, y, z] }) => own && (x < west || x > east || y > height || z < rear || z > near)).length; };
  await afterEngine(outside, "all fixtures are inside the room").toBe(0);

  // With no fixture selected, a drag from the front moves the truss down with the Mover on it. Undo takes both back.
  const hung = await placeOf(MOVER);
  await room.getByRole("radio", { name: "Front", exact: true }).click();
  // The truss is from 8 to 24 px over the mounting point of the Mover, and its name is 12 px over this point. The drag starts beside the name.
  const bar = await middleOf(nameIn("Mover"));
  await drag(page, { x: bar.x + 70, y: bar.y + 9 }, { x: bar.x + 70, y: bar.y + 69 });
  await afterEngine(async () => { const { trusses } = await roomOf(); const { at } = await placeOf(MOVER); return [trusses[0]!.height < truss.height, at[1] === trusses[0]!.height, at[0] === hung.at[0]]; }, "the truss goes down with the Mover").toEqual([true, true, true]);
  await page.keyboard.press("Meta+z");
  await afterEngine(async () => placeOf(MOVER), "Undo takes the truss and the Mover back").toEqual(hung);

  // Point: with the Mover selected, a press on the floor sends its pan and tilt. The test turns the bytes back into a beam and looks where it meets the floor: at the place where the UV wash was.
  const { sides } = (await roomOf()).size;
  const free = (sides[1] - sides[0]) * 0.26;
  await across(UV, `${free / 1000} m`);
  await afterEngine(async () => (await placeOf(UV)).at[0] - sides[0], "the UV wash is where nothing else stands").toBeCloseTo(free, -1);
  await option("Mover").click();
  const [target, label] = [(await placeOf(UV)).at, await middleOf(nameIn("UV wash"))];
  await option("UV wash").click();
  await actionOf(page, "Remove from the stage").click();
  await expect(nameIn("UV wash")).toHaveCount(0);
  await option("Mover").click();
  const spot = { x: label.x, y: label.y - 12 };
  const far = async (point: readonly number[]) => { const { lit } = await litAt(ENGINE, OUTPUT, [1]); const at = beamAt(await placeOf(MOVER), lit, point[1]!); return at ? Math.hypot(at[0] - point[0]!, at[1] - point[2]!) : Infinity; };
  await page.mouse.click(spot.x, spot.y);
  await afterEngine(() => far(target), "the beam meets the floor at the press, in mm").toBeLessThan(150);
  await expect(room.getByTestId("aim")).toHaveCount(1);
  await expect(details).toContainText(/Pan -?\d+° Tilt -?\d+° from the middle/);
  await expect(room.getByTestId("dark-way"), "the Mover has light, so its beam shows where it looks").toHaveCount(0);

  // Head height: the beam goes through the point 1.6 m over the same place. Undo takes it back to the floor.
  await details.getByRole("button", { name: "Head height", exact: true }).click();
  await page.mouse.click(spot.x, spot.y);
  await afterEngine(() => far([target[0], 1600, target[2]]), "the beam goes to the face of the person, in mm").toBeLessThan(150);
  await expect(room.getByTestId("person")).toBeVisible();
  await page.keyboard.press("Meta+z");
  await afterEngine(() => far(target), "Undo gives the point on the floor back").toBeLessThan(150);
  await details.getByRole("button", { name: "Floor level", exact: true }).click();

  // Fan: the Mover and the Ball look along the line that he draws, the left one at its left end.
  await option("Ball").click();
  await details.getByRole("button", { name: "Truss 1", exact: true }).click();
  await option("Mover").click({ modifiers: ["Meta"] });
  await expect(room.getByTestId("dark-way"), "the Ball has no light, so a line shows where it looks").toHaveCount(1);
  await actionOf(page, "Fan").click();
  await drag(page, { x: spot.x, y: spot.y }, { x: spot.x + 200, y: spot.y });
  await expect(room.getByTestId("aim")).toHaveCount(2);
  const isLeft = (await placeOf(MOVER)).at[0] < (await placeOf(BALL)).at[0];
  await afterEngine(async () => (await far(target)) < 150, "the Mover looks at the left end when it is the left head").toBe(isLeft);
  await actionOf(page, "Point").click();

  // Home: straight away from the truss.
  await actionOf(page, "Home").click();
  await afterEngine(async () => { const { at } = await placeOf(MOVER); return far([at[0], 0, at[2]]); }, "Home looks straight down").toBeLessThan(50);
  await page.keyboard.press("Meta+Backspace");
  await afterEngine(async () => { const { lit } = await litAt(ENGINE, OUTPUT, [1]); return lit["1/1"]; }, "Release gives the position back").toBe(128);
  expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture: MOVER } }, intensity: 65535 } })).toHaveProperty("Grabbed");

  // Remove from the stage takes the place away, and the fixture stays in the patch.
  await option("Mover").click();
  await actionOf(page, "Remove from the stage").click();
  await afterEngine(async () => (await placeOf(MOVER)).own, "the Mover has no place").toBe(false);
  await expect(nameIn("Mover")).toHaveCount(0);
  await expectOutput("no edit of the room changes a DMX value");
});
