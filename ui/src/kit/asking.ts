// An action that asks 1 time takes a second press. The second click of a double-click is no such press: the operator had no time to read the question.
let isDouble = false;
window.addEventListener("click", ({ detail }) => { isDouble = detail > 1; }, true);
window.addEventListener("keydown", () => { isDouble = false; }, true);

/** Whether the press now is the second click of a double-click. */
export const isDoubleClick = (): boolean => isDouble;
