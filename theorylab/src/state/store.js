import { createStore } from "zustand/vanilla";
import { applyCommand } from "../engine/commands.js";
import { createInitialState } from "../engine/defaults.js";
import {
  commitSnapshot,
  createTimeline,
  travelTo,
} from "../engine/history.js";
import { stepSimulation } from "../engine/simulation.js";

const newTimeline = () =>
  createTimeline(createInitialState(), {
    label: "lab opened",
    limit: 500,
  });

export const labStore = createStore((set, get) => ({
  timeline: newTimeline(),
  running: false,
  autoDelayMs: 16,
  panel: "console",
  selectedChannel: 0,
  selectedOutput: "ddp-matrix",
  notice: null,

  dispatch: (command) => {
    const { timeline } = get();
    const result = applyCommand(timeline.present, command);
    if (result.refused) {
      set({ notice: { kind: "refused", text: result.refused } });
      return false;
    }
    set({
      timeline: commitSnapshot(
        timeline,
        result.state,
        command.label ?? command.type,
      ),
      notice: { kind: "accepted", text: command.label ?? command.type },
    });
    return true;
  },

  stepForward: () => {
    const { timeline } = get();
    if (timeline.cursor < timeline.snapshots.length - 1) {
      set({ timeline: travelTo(timeline, timeline.cursor + 1) });
      return;
    }
    const next = stepSimulation(timeline.present);
    set({
      timeline: commitSnapshot(
        timeline,
        next,
        `tick ${next.performance.tick}`,
      ),
    });
  },

  stepBack: () => {
    const { timeline } = get();
    if (timeline.cursor > 0) {
      set({ timeline: travelTo(timeline, timeline.cursor - 1) });
    }
  },

  travel: (cursor) => {
    set((current) => ({
      timeline: travelTo(current.timeline, cursor),
    }));
  },

  toggleRunning: () => set((current) => ({ running: !current.running })),

  stop: () => set({ running: false }),

  setAutoDelay: (delay) =>
    set({ autoDelayMs: Math.max(1, Math.round(Number(delay) || 16)) }),

  setPanel: (panel) => set({ panel }),

  selectChannel: (selectedChannel) => set({ selectedChannel }),

  selectOutput: (selectedOutput) => set({ selectedOutput }),

  setHistoryLimit: (limit) => {
    const { timeline } = get();
    const normalized = Math.max(20, Math.floor(Number(limit) || 500));
    const snapshots = timeline.snapshots.slice(-normalized);
    set({
      timeline: {
        ...timeline,
        limit: normalized,
        snapshots,
        cursor: Math.min(timeline.cursor, snapshots.length - 1),
      },
    });
  },

  clearNotice: () => set({ notice: null }),

  reset: () =>
    set({
      timeline: newTimeline(),
      running: false,
      panel: "console",
      selectedChannel: 0,
      selectedOutput: "ddp-matrix",
      notice: { kind: "accepted", text: "Lab reset." },
    }),

  importState: (text) => {
    try {
      const parsed = JSON.parse(text);
      const imported = parsed.state ?? parsed;
      if (
        !isLabState(imported)
      ) {
        throw new Error("The file does not contain a lab snapshot.");
      }
      set((current) => ({
        timeline: commitSnapshot(
          current.timeline,
          imported,
          "snapshot imported",
        ),
        running: false,
        notice: {
          kind: "accepted",
          text: "Lab snapshot imported.",
        },
      }));

      function isLabState(state) {
        const project = state?.project;
        const performance = state?.performance;
        return (
          project !== null &&
          project !== undefined &&
          [
            "channels",
            "pairs",
            "looks",
            "matrices",
            "scripts",
            "pads",
            "outputs",
          ].every((field) => Array.isArray(project[field])) &&
          Number.isInteger(project.channelCount) &&
          project.channelCount > 0 &&
          performance !== null &&
          performance !== undefined &&
          Number.isInteger(performance.tick) &&
          Number.isFinite(performance.timeMs) &&
          Number.isFinite(performance.beat) &&
          [
            "plays",
            "manualOffers",
            "outputStates",
            "activeScripts",
            "commandLog",
            "modifiers",
          ].every((field) => Array.isArray(performance[field])) &&
          performance.outputStates.length === project.outputs.length
        );
      }
    } catch (error) {
      set({
        notice: {
          kind: "refused",
          text: error instanceof Error ? error.message : "Import failed.",
        },
      });
    }
  },
}));
