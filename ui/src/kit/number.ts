// The 1 reading of each number that the operator types: a comma and a point both work. A reason names the limit. Calculations only.

/** The number of a text such as `15`, `1.75`, `1,75` or `-3`. Undefined for another text. */
export function readNumber(text: string): number | undefined {
  const typed = text.trim();
  return /^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/.test(typed) ? Number(typed.replace(",", ".")) : undefined;
}

export interface Range {
  least?: number | undefined;
  most?: number | undefined;
  /** A whole number only. */
  whole?: boolean;
}

/** Why `text` is no number of the range, or undefined when it is one. */
export function rangeFault(text: string, { least = -Infinity, most = Infinity, whole = false }: Range = {}): string | undefined {
  const number = readNumber(text);
  if (number !== undefined && number < least) return `The minimum is ${least}`;
  if (number !== undefined && number > most) return `The maximum is ${most}`;
  if (number !== undefined && (!whole || Number.isInteger(number))) return undefined;
  const range = most < Infinity ? ` from ${least} to ${most}` : least > -Infinity ? ` of ${least} or higher` : "";
  return `Type a ${whole ? "whole " : ""}number${range}`;
}
