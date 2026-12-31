/** Why no engine answers, as each view says it: after a quit (`stopped`), or after a fault. */
export const engineGone = (stopped: boolean) => (stopped ? "Bossylights quit: all fixtures are dark" : "Engine not connected");
/** Why a control is off then, by the id of the fault line. The line says it once for all controls (#433), so no control changes its size and moves another one. */
export const ENGINE_GONE = { by: "fault-line" };
