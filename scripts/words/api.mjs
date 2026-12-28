// The words of the API before and after OLD-WORDS, so that `npm run compare` can speak to an engine of both.
import { readFileSync } from "node:fs";

const { renames } = JSON.parse(readFileSync(new URL("names.json", import.meta.url), "utf8"));
const names = renames.filter(({ kind, in: places }) => kind === "API word" && !places).map(({ old, new: neu }) => [old, neu]);
const TO_OLD = new Map([...names.map(([old, neu]) => [neu, old]), ["stack", "look"], ["stacks", "looks"]]);
const TO_NEW = new Map([...names, ["look", "stack"], ["looks", "cues"]]);

/** `value` with each key and each text that is a word of `words` as its other word. */
function translated(value, words) {
  if (typeof value === "string") return words.get(value) ?? value;
  if (Array.isArray(value)) return value.map((each) => translated(each, words));
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([key, each]) => [words.get(key) ?? key, translated(each, words)]));
}

/** Whether `reply` is a picture of an engine with the old words. */
export const isOldPicture = (reply) => typeof reply === "object" && "Picture" in reply && "looks" in reply.Picture;
export const requestInOldWords = (request) => translated(request, TO_OLD);
export const replyInNewWords = (reply) => translated(reply, TO_NEW);
