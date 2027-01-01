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
  if (number !== undefined && number < least) return `Minimum: ${least}`;
  if (number !== undefined && number > most) return `Maximum: ${most}`;
  if (number !== undefined && (!whole || Number.isInteger(number))) return undefined;
  const range = most < Infinity ? `${least} to ${most}` : least > -Infinity ? `${least} or higher` : "not valid";
  return `${whole ? "Whole number" : "Number"}: ${range}`;
}
