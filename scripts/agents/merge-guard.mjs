// Calculations for the merge guard (#609), a PreToolUse hook on Bash: only `npm run land` turns auto-merge on.
// It reads the words of a command as a shell splits them. Text in quotes is one word, never a command, so a mail or
// a comment that names `gh pr merge` passes. A command inside a string (`bash -c "..."`) is not read: a known gap.
import { basename } from "node:path";

const OPERATORS = ["&&", "||", "$(", ";", "|", "&", "\n", "(", ")", "`"];

/** The simple commands of a shell command line, each as its words with the quotes removed. */
export function commandsOf(line) {
  const commands = [];
  let words = [];
  let word = null;
  const endWord = () => {
    if (word !== null) words.push(word);
    word = null;
  };
  const endCommand = () => {
    endWord();
    if (words.length) commands.push(words);
    words = [];
  };
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    const operator = OPERATORS.find((o) => line.startsWith(o, i));
    if (operator) {
      endCommand();
      i += operator.length - 1;
    } else if (c === " " || c === "\t") endWord();
    else if (c === "'") {
      const end = line.indexOf("'", i + 1);
      const stop = end === -1 ? line.length : end;
      word = (word ?? "") + line.slice(i + 1, stop);
      i = stop;
    } else if (c === '"') {
      word ??= "";
      for (i++; i < line.length && line[i] !== '"'; i++) word += line[i] === "\\" && i + 1 < line.length ? line[++i] : line[i];
    } else if (c === "\\" && i + 1 < line.length) word = (word ?? "") + line[++i];
    else word = (word ?? "") + c;
  }
  endCommand();
  return commands;
}

// Words that run the command after them.
const PREFIXES = ["env", "time", "command", "nohup", "xargs", "exec", "builtin", "{"];

/** The words after `gh` without its repository option, or null when the command is not gh. */
function ghArgs(words) {
  let start = 0;
  while (start < words.length && (PREFIXES.includes(words[start]) || /^[A-Za-z_]\w*=/.test(words[start]))) start++;
  const rest = words.slice(start);
  if (!rest.length || basename(rest[0]) !== "gh") return null;
  const args = [];
  for (let i = 1; i < rest.length; i++) {
    if (rest[i] === "-R" || rest[i] === "--repo") i++;
    else if (!rest[i].startsWith("--repo=")) args.push(rest[i]);
  }
  return args;
}

/** Whether gh with these words merges a pull request or turns auto-merge on. */
function merges(args) {
  if (args[0] === "pr" && args[1] === "merge") return !args.includes("--disable-auto");
  if (args[0] === "api") return args.some((w) => /enablePullRequestAutoMerge|mergePullRequest/.test(w) || /(^|\/)pulls\/\d+\/merge$/.test(w));
  if (args[0] === "alias" && args[1] === "set") return args.slice(2).some((w) => /(^|\bgh\s+)pr\s+merge\b/.test(w) && !/--disable-auto/.test(w));
  return false;
}

/** Why the command is denied, or null. env: the pane's environment; only an agent pane (TUIOS_PANE_ID) is guarded. */
export function denial(command, env) {
  if (!env.TUIOS_PANE_ID) return null;
  const hit = commandsOf(command).map(ghArgs).find((args) => args && merges(args));
  return hit ? `only npm run land turns auto-merge on: it checks the verify record, the approval and the check report (#609). Not: gh ${hit.join(" ")}` : null;
}
